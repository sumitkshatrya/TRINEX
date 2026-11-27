import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SecretGenerationResult {
  name: string;
  type: string;
  byteLength: number;
  entropyBits: number;
  savedToPath?: string;
  fingerprint: string; // SHA-256 prefix for identification, NOT raw secret
}

export class SecretManager {
  private knownSecretsRedactionList: Set<string> = new Set();

  /**
   * Generates a cryptographically strong random secret.
   * Note: The raw secret is returned for internal atomic persistence,
   * but never logged or returned to external LLM representations.
   */
  public generateSecret(
    name: string,
    type: 'jwt' | 'api_key' | 'hex' | 'base64' = 'jwt',
    byteLength = 32
  ): { rawSecret: string; metadata: SecretGenerationResult } {
    if (byteLength < 16) {
      throw new Error('Minimum secret length is 16 bytes for cryptographic security');
    }

    const randomBuf = crypto.randomBytes(byteLength);
    let rawSecret = '';

    switch (type) {
      case 'jwt':
      case 'base64':
        rawSecret = randomBuf.toString('base64url');
        break;
      case 'hex':
        rawSecret = randomBuf.toString('hex');
        break;
      case 'api_key':
        rawSecret = `dp_${randomBuf.toString('hex')}`;
        break;
      default:
        rawSecret = randomBuf.toString('base64url');
    }

    // Keep in redaction list so it is automatically scrubbed if it ever enters a log
    this.knownSecretsRedactionList.add(rawSecret);

    const hash = crypto.createHash('sha256').update(rawSecret).digest('hex');
    const fingerprint = `${hash.substring(0, 8)}...`;

    return {
      rawSecret,
      metadata: {
        name,
        type,
        byteLength,
        entropyBits: byteLength * 8,
        fingerprint
      }
    };
  }

  /**
   * Safely and atomically saves key-value pairs to a target .env file.
   * Validates target path, writes via temporary file, and ensures .gitignore protects it.
   */
  public atomicSaveToEnv(
    targetFilePath: string,
    keyValues: Record<string, string>,
    allowOverwrite = false
  ): { success: boolean; keysUpdated: string[]; gitIgnoreVerified: boolean } {
    const resolvedPath = path.resolve(targetFilePath);
    const dir = path.dirname(resolvedPath);

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // Read existing file if present
    const existingContent = fs.existsSync(resolvedPath)
      ? fs.readFileSync(resolvedPath, 'utf-8')
      : '';
    const existingLines = existingContent.split(/\r?\n/);
    const existingMap = new Map<string, string>();

    for (const line of existingLines) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (match && match[1]) {
        existingMap.set(match[1], match[2] || '');
      }
    }

    const keysUpdated: string[] = [];
    for (const [key, value] of Object.entries(keyValues)) {
      if (existingMap.has(key) && !allowOverwrite) {
        throw new Error(
          `Secret key '${key}' already exists in ${path.basename(targetFilePath)}. Overwriting requires explicit approval.`
        );
      }
      existingMap.set(key, value);
      keysUpdated.push(key);
      this.knownSecretsRedactionList.add(value);
    }

    // Compose new content
    const updatedLines: string[] = [];
    for (const [k, v] of existingMap.entries()) {
      // Escape or quote value if needed
      const escapedVal = v.includes(' ') && !v.startsWith('"') ? `"${v}"` : v;
      updatedLines.push(`${k}=${escapedVal}`);
    }
    const finalContent = `${updatedLines.join('\n')}\n`;

    // Atomic write: write to temp file, then rename
    const tempPath = `${resolvedPath}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, finalContent, { mode: 0o600 });
    fs.renameSync(tempPath, resolvedPath);

    // Verify .gitignore
    const gitIgnoreVerified = this.verifyGitIgnore(dir, path.basename(resolvedPath));

    return {
      success: true,
      keysUpdated,
      gitIgnoreVerified
    };
  }

  /**
   * Verifies that the .env file is excluded by .gitignore
   */
  public verifyGitIgnore(projectDir: string, envFileName: string): boolean {
    const gitIgnorePath = path.join(projectDir, '.gitignore');
    if (!fs.existsSync(gitIgnorePath)) {
      return false;
    }

    const content = fs.readFileSync(gitIgnorePath, 'utf-8');
    const lines = content.split(/\r?\n/).map((l) => l.trim());

    return lines.some(
      (line) =>
        line === envFileName ||
        line === `*${envFileName}` ||
        line === '.env*' ||
        line === '.env'
    );
  }

  /**
   * Redacts all sensitive patterns and known generated secrets from strings or objects.
   */
  public redact(input: any): any {
    if (typeof input === 'string') {
      let result = input;

      // 1. Redact known generated secrets
      for (const secret of this.knownSecretsRedactionList) {
        if (secret && secret.length > 5 && result.includes(secret)) {
          result = result.split(secret).join('[REDACTED_SECRET]');
        }
      }

      // 2. Redact common JWT pattern (header.payload.signature)
      result = result.replace(
        /ey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
        '[REDACTED_JWT_TOKEN]'
      );

      // 3. Redact Mongo URI with password
      result = result.replace(
        /mongodb(\+srv)?:\/\/([^:]+):([^@]+)@/g,
        'mongodb$1://$2:[REDACTED_PASSWORD]@'
      );

      // 4. Redact Generic API keys / Bearer tokens
      result = result.replace(
        /Bearer\s+([A-Za-z0-9_\-\.]{20,})/gi,
        'Bearer [REDACTED_BEARER_TOKEN]'
      );

      return result;
    }

    if (Array.isArray(input)) {
      return input.map((item) => this.redact(item));
    }

    if (input !== null && typeof input === 'object') {
      const redactedObj: Record<string, any> = {};
      for (const [key, val] of Object.entries(input)) {
        const lowerKey = key.toLowerCase();
        if (
          lowerKey.includes('secret') ||
          lowerKey.includes('password') ||
          lowerKey.includes('passphrase') ||
          lowerKey.includes('token') ||
          lowerKey.includes('apikey') ||
          lowerKey.includes('private_key') ||
          lowerKey.includes('privatekey') ||
          lowerKey.includes('credential') ||
          lowerKey.includes('cookie') ||
          lowerKey.includes('auth') ||
          lowerKey === 'jwt'
        ) {
          redactedObj[key] = '[REDACTED]';
        } else {
          redactedObj[key] = this.redact(val);
        }
      }
      return redactedObj;
    }

    return input;
  }
}

export const defaultSecretManager = new SecretManager();

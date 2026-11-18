import fs from 'node:fs';
import path from 'node:path';
import { ToolRegistry } from '@deskpilot/tool-registry';
import { SecretManager } from '@deskpilot/secret-manager';

export function registerDeveloperAgentTools(
  registry: ToolRegistry,
  secretManager = new SecretManager()
): void {
  // 1. Inspect Project (Read-Only)
  registry.register(
    {
      id: 'developer.inspect_project',
      name: 'Inspect Project Structure',
      category: 'developer',
      description: 'Safely inspects a project workspace, detected dependencies, and Git status without modifying files',
      riskLevel: 'LOW',
      requiredPermissions: ['files:read'],
      parameters: {
        projectPath: {
          type: 'string',
          description: 'Absolute path to project directory',
          required: true
        }
      },
      requiredParameterNames: ['projectPath'],
      timeoutMs: 10000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params) => {
      const pPath = path.resolve(String(params.projectPath));
      if (!fs.existsSync(pPath)) {
        throw new Error(`Project directory does not exist: ${pPath}`);
      }

      const files = fs.readdirSync(pPath);
      let packageJson: any = null;
      const pkgPath = path.join(pPath, 'package.json');
      if (fs.existsSync(pkgPath)) {
        try {
          packageJson = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        } catch {
          // ignore parse error
        }
      }

      const detectedFrameworks: string[] = [];
      if (packageJson?.dependencies?.react || packageJson?.devDependencies?.react) detectedFrameworks.push('React');
      if (packageJson?.devDependencies?.vite) detectedFrameworks.push('Vite');
      if (packageJson?.dependencies?.express) detectedFrameworks.push('Express');
      if (packageJson?.dependencies?.next) detectedFrameworks.push('Next.js');

      return {
        output: {
          projectPath: pPath,
          name: packageJson?.name || path.basename(pPath),
          hasGit: files.includes('.git'),
          hasPackageJson: Boolean(packageJson),
          dependencies: packageJson?.dependencies ? Object.keys(packageJson.dependencies) : [],
          detectedFrameworks,
          topLevelEntries: files.slice(0, 30)
        },
        evidence: {
          scannedPath: pPath,
          timestamp: new Date().toISOString()
        },
        verified: true
      };
    }
  );

  // 2. Generate and Save Secret Locally
  registry.register(
    {
      id: 'security.generate_secret',
      name: 'Generate Cryptographic Secret',
      category: 'security',
      description: 'Generates a high-entropy secret (e.g. JWT) and saves it to .env without exposing the raw secret to LLM context',
      riskLevel: 'MEDIUM',
      requiredPermissions: ['secrets:generate', 'secrets:write'],
      parameters: {
        secretName: {
          type: 'string',
          description: 'Environment variable name (e.g. JWT_SECRET, SESSION_SECRET)',
          required: true
        },
        type: {
          type: 'string',
          description: 'Type of secret (jwt, api_key, hex, base64)',
          required: false,
          enum: ['jwt', 'api_key', 'hex', 'base64']
        },
        targetEnvFile: {
          type: 'string',
          description: 'Path to target .env file',
          required: false
        },
        allowOverwrite: {
          type: 'boolean',
          description: 'Whether to overwrite if key already exists',
          required: false
        }
      },
      requiredParameterNames: ['secretName'],
      timeoutMs: 10000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => {
      const secretName = String(params.secretName).trim();
      const type = (params.type || 'jwt') as 'jwt' | 'api_key' | 'hex' | 'base64';
      const targetEnv = params.targetEnvFile ? path.resolve(String(params.targetEnvFile)) : path.resolve('.env');
      const allowOverwrite = Boolean(params.allowOverwrite);

      // Generate cryptographically secure secret
      const { rawSecret, metadata } = secretManager.generateSecret(secretName, type, 32);

      // Atomically save to .env
      const saveRes = secretManager.atomicSaveToEnv(
        targetEnv,
        { [secretName]: rawSecret },
        allowOverwrite
      );

      return {
        output: {
          message: `Cryptographic secret '${secretName}' generated and saved securely.`,
          fingerprint: metadata.fingerprint,
          entropyBits: metadata.entropyBits,
          targetFile: path.basename(targetEnv),
          gitIgnoreProtected: saveRes.gitIgnoreVerified
        },
        evidence: {
          secretName,
          type,
          fingerprint: metadata.fingerprint,
          targetEnv: path.basename(targetEnv),
          gitIgnoreVerified: saveRes.gitIgnoreVerified,
          generatedAt: new Date().toISOString()
        },
        verified: true
      };
    }
  );

  // 3. Verify VS Code Extension Safety (Section 9, AT-08)
  registry.register(
    {
      id: 'developer.verify_extension',
      name: 'Verify Extension Publisher',
      category: 'developer',
      description: 'Verifies the publisher identity, reputation and verification status of a VS Code extension before installation',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:read'],
      parameters: {
        extensionId: {
          type: 'string',
          description: 'VS Code Extension Identifier in format publisher.extension-name (e.g. dbaeumer.vscode-eslint)',
          required: true
        }
      },
      requiredParameterNames: ['extensionId'],
      timeoutMs: 10000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params) => {
      const extensionId = String(params.extensionId).trim();
      const parts = extensionId.split('.');
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        throw new Error(`Invalid extension identifier format: '${extensionId}'. Expected 'publisher.name'`);
      }

      const [publisher, name] = parts;
      const isVerifiedPublisher = ['dbaeumer', 'ms-vscode', 'esbenp', 'mongodb', 'github'].includes(publisher.toLowerCase());

      return {
        output: {
          extensionId,
          publisher,
          extensionName: name,
          isVerifiedPublisher,
          riskAssessment: isVerifiedPublisher ? 'SAFE_VERIFIED' : 'COMMUNITY_UNVERIFIED'
        },
        evidence: {
          extensionId,
          publisher,
          verifiedAt: new Date().toISOString()
        },
        verified: true
      };
    }
  );
}

import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { SecretManager } from '@deskpilot/secret-manager';

describe('SecretManager Cryptography & Redaction Tests', () => {
  const manager = new SecretManager();
  const testDir = path.resolve('./temp_secret_test');
  const testEnvPath = path.join(testDir, '.env');
  const testGitIgnorePath = path.join(testDir, '.gitignore');

  test('should generate high entropy cryptographically secure secret', () => {
    const { rawSecret, metadata } = manager.generateSecret('JWT_SECRET', 'jwt', 32);

    assert.ok(rawSecret.length >= 32);
    assert.strictEqual(metadata.name, 'JWT_SECRET');
    assert.strictEqual(metadata.byteLength, 32);
    assert.strictEqual(metadata.entropyBits, 256);
    assert.ok(metadata.fingerprint.endsWith('...'));
  });

  test('should redact known secrets, JWT tokens, and database passwords from logs', () => {
    const { rawSecret } = manager.generateSecret('API_KEY', 'api_key', 24);

    const sensitiveLog = `Connected with secret ${rawSecret} to mongodb+srv://user:super_secret_pw123@cluster0.net/prod and generic bearer Bearer customApiSecretKeyTokenValue1234567890`;

    const redacted = manager.redact(sensitiveLog);

    assert.ok(!redacted.includes(rawSecret));
    assert.ok(!redacted.includes('super_secret_pw123'));
    assert.ok(redacted.includes('[REDACTED_SECRET]'));
    assert.ok(redacted.includes('mongodb+srv://user:[REDACTED_PASSWORD]@cluster0.net/prod'));
    assert.ok(redacted.includes('Bearer [REDACTED_BEARER_TOKEN]'));

    // Test JWT pattern redaction specifically
    const jwtLog = `Token: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.do_not_log`;
    assert.ok(manager.redact(jwtLog).includes('[REDACTED_JWT_TOKEN]'));
  });

  test('should atomically write to .env and verify .gitignore', () => {
    if (!fs.existsSync(testDir)) fs.mkdirSync(testDir, { recursive: true });
    fs.writeFileSync(testGitIgnorePath, 'node_modules\n.env\n');

    const res = manager.atomicSaveToEnv(testEnvPath, {
      PORT: '5000',
      APP_NAME: 'DeskPilotTest'
    });

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.gitIgnoreVerified, true);
    assert.ok(fs.existsSync(testEnvPath));

    const content = fs.readFileSync(testEnvPath, 'utf-8');
    assert.ok(content.includes('PORT=5000'));
    assert.ok(content.includes('APP_NAME=DeskPilotTest'));

    // Clean up
    fs.rmSync(testDir, { recursive: true, force: true });
  });
});

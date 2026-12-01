import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { ToolRegistry } from '@deskpilot/tool-registry';
import { PermissionEngine } from '@deskpilot/permission-engine';
import { MissionEngine } from '@deskpilot/mission-engine';
import { DigitalContextGraph } from '@deskpilot/context-graph';
import { SecretManager } from '@deskpilot/secret-manager';
import { resolveClientLaunchUrls, validateExternalNavigationUrl } from '@deskpilot/voice-engine';
import { PersistenceManager } from '../../apps/api/src/persistence.js';
import { BackendVoiceSessionManager } from '../../apps/api/src/services/voice-session-manager.js';
import { CommandOrchestrator } from '../../apps/api/src/services/command-orchestrator.js';
import { createCommandsRouter } from '../../apps/api/src/routes/commands.js';
import { createAppsRouter } from '../../apps/api/src/routes/apps.js';
import { createPermissionsRouter } from '../../apps/api/src/routes/permissions.js';
import { createHealthRouter } from '../../apps/api/src/routes/health.js';
import { createVoiceRouter, normalizeAudioMimeType } from '../../apps/api/src/routes/voice.js';
import { authenticateRequest } from '../../apps/api/src/middleware/auth.js';

function createTestAppState(tmpDir: string) {
  const persistence = new PersistenceManager(tmpDir);
  const voiceSessionManager = new BackendVoiceSessionManager(persistence);
  const toolRegistry = new ToolRegistry();
  const permissionEngine = new PermissionEngine(persistence.getData().preAuthorizedScopes);
  permissionEngine.grantPreAuthorization('browser:navigate');
  permissionEngine.grantPreAuthorization('secrets:generate');
  const missionEngine = new MissionEngine(toolRegistry, permissionEngine);
  const contextGraph = new DigitalContextGraph();
  const secretManager = new SecretManager();
  const auditLogs: any[] = [];

  const state: any = {
    persistence,
    voiceSessionManager,
    toolRegistry,
    permissionEngine,
    missionEngine,
    contextGraph,
    secretManager,
    auditLogs,
    memoryEntries: persistence.getData().memories,
    skills: persistence.getData().skills,
    appScanner: { scan: async () => [] },
    processManager: { listRunningProcesses: async () => [{ pid: 101, name: 'node.exe', windowTitle: 'TRINEX' }] },
    logAudit: (actor: string, action: string, target: string, risk: any, outcome: any, details = {}) => {
      const entry = {
        id: `audit_${Date.now()}_${Math.random()}`,
        timestamp: new Date().toISOString(),
        actor,
        action,
        targetResource: target,
        riskLevel: risk,
        outcome,
        details: secretManager.redact(details)
      };
      auditLogs.unshift(entry);
      return entry;
    }
  };

  // Register test tool mocks mirroring production tool contracts
  toolRegistry.registerOrUpdate(
    {
      id: 'windows.discover_apps',
      name: 'Discover Apps',
      category: 'system',
      description: 'Discover installed apps',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:discover'],
      parameters: {},
      requiredParameterNames: [],
      timeoutMs: 5000,
      isIdempotent: true,
      requiresVerification: true
    },
    async () => ({ output: { apps: [] }, verified: true })
  );

  toolRegistry.registerOrUpdate(
    {
      id: 'windows.launch_app',
      name: 'Launch App',
      category: 'system',
      description: 'Launch application or URL',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:launch'],
      parameters: { appNameOrPath: { type: 'string', description: 'Target', required: true }, args: { type: 'array', description: 'Args', required: false } },
      requiredParameterNames: ['appNameOrPath'],
      timeoutMs: 5000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => ({
      output: {
        launched: params.appNameOrPath,
        clientAction: /^https?:\/\//i.test(String(params.appNameOrPath))
          ? { type: 'open_url', url: params.appNameOrPath }
          : undefined
      },
      verified: true
    })
  );

  toolRegistry.registerOrUpdate(
    {
      id: 'windows.list_processes',
      name: 'List Processes',
      category: 'system',
      description: 'List processes',
      riskLevel: 'LOW',
      requiredPermissions: ['system:diagnostics'],
      parameters: {},
      requiredParameterNames: [],
      timeoutMs: 5000,
      isIdempotent: true,
      requiresVerification: true
    },
    async () => ({ output: { count: 1 }, verified: true })
  );

  toolRegistry.registerOrUpdate(
    {
      id: 'windows.open_folder',
      name: 'Open Folder',
      category: 'filesystem',
      description: 'Open folder',
      riskLevel: 'LOW',
      requiredPermissions: ['files:read'],
      parameters: { folderPath: { type: 'string', description: 'Path', required: false }, inVsCode: { type: 'boolean', description: 'Code', required: false } },
      requiredParameterNames: [],
      timeoutMs: 5000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params) => ({ output: { folder: params.folderPath || '.' }, verified: true })
  );

  toolRegistry.registerOrUpdate(
    {
      id: 'developer.inspect_project',
      name: 'Inspect Project',
      category: 'developer',
      description: 'Inspect project',
      riskLevel: 'LOW',
      requiredPermissions: ['files:read'],
      parameters: { projectPath: { type: 'string', description: 'Path', required: true } },
      requiredParameterNames: ['projectPath'],
      timeoutMs: 5000,
      isIdempotent: true,
      requiresVerification: true
    },
    async () => ({ output: { framework: 'typescript' }, verified: true })
  );

  toolRegistry.registerOrUpdate(
    {
      id: 'security.generate_secret',
      name: 'Generate Secret',
      category: 'security',
      description: 'Generate secret',
      riskLevel: 'MEDIUM',
      requiredPermissions: ['secrets:generate'],
      parameters: { secretName: { type: 'string', description: 'Name', required: true } },
      requiredParameterNames: ['secretName'],
      timeoutMs: 5000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => ({ output: { secretName: params.secretName }, verified: true })
  );

  toolRegistry.registerOrUpdate(
    {
      id: 'browser.search_jobs',
      name: 'Search Jobs',
      category: 'browser',
      description: 'Search jobs',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:launch'],
      parameters: {},
      requiredParameterNames: [],
      timeoutMs: 5000,
      isIdempotent: true,
      requiresVerification: true
    },
    async () => ({ output: { jobs: [] }, verified: true })
  );

  toolRegistry.registerOrUpdate(
    {
      id: 'browser.auto_apply_job',
      name: 'Auto Apply Job',
      category: 'browser',
      description: 'Apply to job',
      riskLevel: 'HIGH',
      requiredPermissions: ['browser:interact'],
      parameters: {},
      requiredParameterNames: [],
      timeoutMs: 5000,
      isIdempotent: false,
      requiresVerification: true
    },
    async () => ({ output: { applied: true }, verified: true })
  );

  toolRegistry.registerOrUpdate(
    {
      id: 'test.throws_error',
      name: 'Throws Error',
      category: 'system',
      description: 'Throws error to verify stack redaction',
      riskLevel: 'LOW',
      requiredPermissions: ['system:diagnostics'],
      parameters: {},
      requiredParameterNames: [],
      timeoutMs: 5000,
      isIdempotent: true,
      requiresVerification: false
    },
    async () => {
      throw new Error('Synthetic internal failure');
    }
  );

  state.commandOrchestrator = new CommandOrchestrator(state);
  return state;
}

describe('Command Orchestrator, Security Middleware & Execution Parity Suite', () => {
  test('URL validation prevents arbitrary guessing and unsafe protocols', () => {
    assert.strictEqual(validateExternalNavigationUrl('javascript:alert(1)').valid, false);
    assert.strictEqual(validateExternalNavigationUrl('file:///etc/passwd').valid, false);
    assert.strictEqual(validateExternalNavigationUrl('https://www.youtube.com').valid, true);

    assert.deepStrictEqual(resolveClientLaunchUrls('open youtube'), ['https://www.youtube.com']);
    assert.deepStrictEqual(resolveClientLaunchUrls('open google'), ['https://www.google.com']);
    assert.deepStrictEqual(resolveClientLaunchUrls('open github'), ['https://github.com']);
    assert.deepStrictEqual(resolveClientLaunchUrls('open gmail'), ['https://mail.google.com']);
    // Must NOT guess arbitrary domain like https://www.randomword.com
    assert.deepStrictEqual(resolveClientLaunchUrls('open randomword in browser'), []);
  });

  test('CommandOrchestrator classifies and executes all 10 intent categories with parity between Execute button and Voice', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-cmd-orch-'));
    const state = createTestAppState(tmpDir);
    const orch: CommandOrchestrator = state.commandOrchestrator;

    // 1. Browser navigation (voice + execute_button parity)
    const navVoice = await orch.execute({ input: 'Open YouTube', source: 'voice' });
    assert.strictEqual(navVoice.intent, 'browser_navigation');
    assert.ok(navVoice.commandId.startsWith('cmd_'));

    const navBtn = await orch.execute({
      input: 'Open GitHub',
      source: 'execute_button',
      clientHandledActions: [{ url: 'https://github.com', opened: true, via: 'window_open' }]
    });
    assert.strictEqual(navBtn.intent, 'browser_navigation');
    assert.strictEqual(navBtn.status, 'completed');
    assert.strictEqual(navBtn.verificationEvidence.verified, true);

    // Popup blocked must NEVER claim completed/opened
    const navBlocked = await orch.execute({
      input: 'Open Google',
      source: 'execute_button',
      clientHandledActions: [{ url: 'https://www.google.com', opened: false, popupBlocked: true }]
    });
    assert.strictEqual(navBlocked.status, 'blocked_popup');
    assert.strictEqual(navBlocked.verificationEvidence.verified, false);

    // Client verification callback on voice popup-blocked
    const verifiedBlocked = orch.verifyClientOutcome(navVoice.commandId, {
      url: 'https://www.youtube.com',
      opened: false,
      popupBlocked: true
    });
    assert.strictEqual(verifiedBlocked?.status, 'blocked_popup');
    assert.strictEqual(verifiedBlocked?.verificationEvidence.verified, false);

    // 2. Desktop app launch
    const appRes = await orch.execute({ input: 'Open Notepad', source: 'voice' });
    assert.strictEqual(appRes.intent, 'desktop_app_launch');
    assert.strictEqual(appRes.status, 'completed');

    // 3. Internal dashboard navigation
    const uiNav = await orch.execute({ input: 'Mission Control kholo', source: 'voice' });
    assert.strictEqual(uiNav.intent, 'internal_navigation');
    assert.strictEqual(uiNav.status, 'completed');
    assert.strictEqual(uiNav.clientActions[0]?.section, 'mission_control');

    // 4. File operations
    const fileRes = await orch.execute({ input: 'mera es project ka folder open karo', source: 'execute_button' });
    assert.strictEqual(fileRes.intent, 'file_operations');
    assert.strictEqual(fileRes.status, 'completed');

    // 5. Project inspection
    const inspRes = await orch.execute({ input: 'Inspect project', source: 'execute_button' });
    assert.strictEqual(inspRes.intent, 'project_inspection');
    assert.strictEqual(inspRes.status, 'completed');

    // 6. Coding operations
    const codeRes = await orch.execute({ input: 'JWT secret generate karo', source: 'voice' });
    assert.strictEqual(codeRes.intent, 'coding_operations');
    assert.strictEqual(codeRes.status, 'completed');

    // 7. System diagnostics
    const diagRes = await orch.execute({ input: 'List running processes', source: 'voice' });
    assert.strictEqual(diagRes.intent, 'system_diagnostics');
    assert.strictEqual(diagRes.status, 'completed');

    // 8. Mission execution (destructive HIGH risk requires approval!)
    const missionRes = await orch.execute({
      input: 'Wellfound par frontend developer job search karo aur auto apply karo',
      source: 'execute_button'
    });
    assert.strictEqual(missionRes.intent, 'mission_execution');
    assert.strictEqual(missionRes.status, 'awaiting_approval');

    // 9. Voice conversation + conversation memory
    const conv1 = await orch.execute({ input: 'Who are you?', source: 'voice', userId: 'u1' });
    assert.strictEqual(conv1.intent, 'voice_conversation');
    assert.strictEqual(conv1.status, 'completed');
    assert.ok(conv1.spokenResponse?.includes('TRINEX'));

    const conv2 = await orch.execute({ input: 'What did I ask last?', source: 'voice', userId: 'u1' });
    assert.strictEqual(conv2.intent, 'voice_conversation');
    assert.ok(conv2.spokenResponse?.includes('Who are you'));

    // 10. Settings operations (memory save + emergency stop)
    const memRes = await orch.execute({ input: 'Remember that I prefer TypeScript strict mode', source: 'voice' });
    assert.strictEqual(memRes.intent, 'settings_operations');
    assert.strictEqual(memRes.status, 'completed');

    // Duplicate command prevention
    const dup1 = await orch.execute({ input: 'Inspect project', source: 'voice' });
    const dup2 = await orch.execute({ input: 'Inspect project', source: 'voice' });
    assert.strictEqual(dup2.result?.deduplicated, true);
    assert.strictEqual(dup2.result?.originalCommandId, dup1.commandId);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('Authentication, RBAC, no hardcoded human approval, stack-trace redaction & MIME validation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-sec-'));
    const state = createTestAppState(tmpDir);

    const prevAuth = process.env.AUTH_REQUIRED;
    const prevAdmin = process.env.TRINEX_API_TOKEN;
    const prevViewer = process.env.TRINEX_VIEWER_TOKEN;

    process.env.AUTH_REQUIRED = 'true';
    process.env.TRINEX_API_TOKEN = 'test-admin-secret-token-123';
    process.env.TRINEX_VIEWER_TOKEN = 'test-viewer-token-456';

    const app = express();
    app.use(express.json());
    const apiV1 = express.Router();
    apiV1.use(createHealthRouter(state));
    apiV1.use(authenticateRequest({ allowPublicHealth: true }));
    apiV1.use(createCommandsRouter(state));
    apiV1.use(createAppsRouter(state));
    apiV1.use(createPermissionsRouter(state));
    apiV1.use(createVoiceRouter(state));
    app.use('/api/v1', apiV1);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as any).port;
    const base = `http://127.0.0.1:${port}/api/v1`;

    try {
      // Public health & metrics work
      const healthRes = await fetch(`${base}/health`);
      assert.strictEqual(healthRes.status, 200);

      // Unauthenticated protected request -> 401
      const unauthCmd = await fetch(`${base}/commands/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'Open YouTube', source: 'execute_button' })
      });
      assert.strictEqual(unauthCmd.status, 401);

      // Viewer role cannot execute commands or reset emergency stop -> 403
      const viewerCmd = await fetch(`${base}/commands/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-viewer-token-456'
        },
        body: JSON.stringify({ input: 'Open YouTube', source: 'execute_button' })
      });
      assert.strictEqual(viewerCmd.status, 403);

      // Admin token succeeds
      const adminCmd = await fetch(`${base}/commands/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-admin-secret-token-123'
        },
        body: JSON.stringify({ input: 'List running processes', source: 'execute_button' })
      });
      assert.strictEqual(adminCmd.status, 200);
      const adminData = await adminCmd.json();
      assert.strictEqual(adminData.success, true);

      // /apps/launch respects revoked scope (no hardcoded confirmedByHuman: true!)
      state.permissionEngine.revokePreAuthorization('apps:launch');
      const launchDenied = await fetch(`${base}/apps/launch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-admin-secret-token-123'
        },
        body: JSON.stringify({ appNameOrPath: 'notepad' })
      });
      assert.strictEqual(launchDenied.status, 403);

      // ToolRegistry never leaks errorStack
      const errExec = await state.toolRegistry.execute(
        'test.throws_error',
        {},
        { missionId: 'm', stepId: 's', caller: 'user', confirmedByHuman: false },
        state.permissionEngine
      );
      assert.strictEqual(errExec.success, false);
      assert.strictEqual((errExec.evidence as any)?.errorStack, undefined);

      // Audio MIME normalization & rejection of non-audio MIME
      assert.strictEqual(normalizeAudioMimeType('audio/mp4; codecs="mp4a.40.2"').normalizedMime, 'audio/mp4');
      assert.strictEqual(normalizeAudioMimeType('audio/webm;codecs=opus').ext, 'webm');
      assert.strictEqual(normalizeAudioMimeType('text/html').valid, false);

      const badMimeRes = await fetch(`${base}/voice/transcribe-audio`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-admin-secret-token-123'
        },
        body: JSON.stringify({ audioBase64: 'AAAA', mimeType: 'text/html' })
      });
      assert.strictEqual(badMimeRes.status, 400);

      // Voice diagnostics endpoint
      const diagRes = await fetch(`${base}/voice/diagnostics`, {
        headers: { Authorization: 'Bearer test-admin-secret-token-123' }
      });
      assert.strictEqual(diagRes.status, 200);
      const diagJson = await diagRes.json();
      assert.ok(Array.isArray(diagJson.providerHealth));
      assert.ok(diagJson.supportedUploadMimeTypes.includes('audio/mp4'));
    } finally {
      server.close();
      if (prevAuth === undefined) delete process.env.AUTH_REQUIRED;
      else process.env.AUTH_REQUIRED = prevAuth;
      if (prevAdmin === undefined) delete process.env.TRINEX_API_TOKEN;
      else process.env.TRINEX_API_TOKEN = prevAdmin;
      if (prevViewer === undefined) delete process.env.TRINEX_VIEWER_TOKEN;
      else process.env.TRINEX_VIEWER_TOKEN = prevViewer;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

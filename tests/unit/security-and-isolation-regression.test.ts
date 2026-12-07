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
import { AppState } from '../../apps/api/src/state.js';
import { PersistenceManager } from '../../apps/api/src/persistence.js';
import { authenticateRequest } from '../../apps/api/src/middleware/auth.js';
import { createProjectsRouter } from '../../apps/api/src/routes/projects.js';
import { createCommandsRouter } from '../../apps/api/src/routes/commands.js';
import { createPermissionsRouter } from '../../apps/api/src/routes/permissions.js';
import { createVoiceRouter } from '../../apps/api/src/routes/voice.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startTestServer(app: express.Express): Promise<{
  server: http.Server;
  baseUrl: string;
}> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}/api/v1`
  };
}

describe('Security, Auth, Tenant Isolation & Bounded State Regressions', () => {
  test('1. Auth enforcement, admin self-registration block, and LOCAL_AGENT_AUTH_TOKEN least privilege', async () => {
    const tmp = makeTempDir('trinex-sec-auth-');
    const prevEnv = {
      AUTH_REQUIRED: process.env.AUTH_REQUIRED,
      TRINEX_API_TOKEN: process.env.TRINEX_API_TOKEN,
      LOCAL_AGENT_AUTH_TOKEN: process.env.LOCAL_AGENT_AUTH_TOKEN,
      DATA_DIR: process.env.DATA_DIR
    };
    let server: http.Server | null = null;

    try {
      process.env.AUTH_REQUIRED = 'true';
      process.env.TRINEX_API_TOKEN = 'test_super_admin_secret_token_12345';
      process.env.LOCAL_AGENT_AUTH_TOKEN = 'test_local_agent_secret_token_67890';
      process.env.DATA_DIR = tmp;

      const state = new AppState();
      // Mock OS-interacting tools so the unit test stays fast and never launches real apps
      state.toolRegistry.registerOrUpdate(
        {
          id: 'windows.discover_apps',
          name: 'Discover Apps',
          category: 'system',
          description: 'Mock discover apps',
          riskLevel: 'LOW',
          requiredPermissions: ['apps:discover'],
          parameters: {},
          requiredParameterNames: [],
          timeoutMs: 2000,
          isIdempotent: true,
          requiresVerification: true
        },
        async () => ({ output: { apps: [] }, verified: true })
      );
      state.toolRegistry.registerOrUpdate(
        {
          id: 'windows.launch_app',
          name: 'Launch App',
          category: 'system',
          description: 'Mock launch app',
          riskLevel: 'LOW',
          requiredPermissions: ['apps:launch'],
          parameters: { appNameOrPath: { type: 'string', description: 'Target', required: true } },
          requiredParameterNames: ['appNameOrPath'],
          timeoutMs: 2000,
          isIdempotent: false,
          requiresVerification: true
        },
        async (params) => ({ output: { launched: params.appNameOrPath }, verified: true })
      );
      const app = express();
      app.use(express.json());
      app.use('/api/v1', authenticateRequest({ allowPublicHealth: true, allowPublicAuth: true }));
      app.use('/api/v1', createProjectsRouter(state));
      app.use('/api/v1', createPermissionsRouter(state));

      const started = await startTestServer(app);
      server = started.server;
      const baseUrl = started.baseUrl;

      // Protected route rejects unauthenticated caller when AUTH_REQUIRED=true
      const unauthPerms = await fetch(`${baseUrl}/permissions`);
      assert.strictEqual(unauthPerms.status, 401);

      // Self-registering as admin without admin credentials is blocked (403)
      const selfAdmin = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'rogue_admin',
          password: 'password123',
          role: 'admin'
        })
      });
      assert.strictEqual(selfAdmin.status, 403);

      // Registering as operator succeeds even when AUTH_REQUIRED=true (allowPublicAuth: true)
      const selfOp = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'normal_operator',
          password: 'password123',
          role: 'operator'
        })
      });
      assert.strictEqual(selfOp.status, 201);

      // Login endpoint works when AUTH_REQUIRED=true
      const loginRes = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'normal_operator',
          password: 'password123'
        })
      });
      const loginJson = (await loginRes.json()) as any;
      assert.strictEqual(loginRes.status, 200);
      assert.strictEqual(loginJson.success, true);

      // Operator token cannot register an admin user either
      const opRegisterAdmin = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${loginJson.token}`
        },
        body: JSON.stringify({
          username: 'escalated_admin',
          password: 'password123',
          role: 'admin'
        })
      });
      assert.strictEqual(opRegisterAdmin.status, 403);

      // Explicit admin token CAN provision another admin user
      const adminCreateAdmin = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.TRINEX_API_TOKEN}`
        },
        body: JSON.stringify({
          username: 'provisioned_admin',
          password: 'password123',
          role: 'admin'
        })
      });
      assert.strictEqual(adminCreateAdmin.status, 201);

      // LOCAL_AGENT_AUTH_TOKEN has operator role (NOT admin): allowed read /permissions, denied admin-only pre-authorize
      const localReadPerms = await fetch(`${baseUrl}/permissions`, {
        headers: { Authorization: `Bearer ${process.env.LOCAL_AGENT_AUTH_TOKEN}` }
      });
      assert.strictEqual(localReadPerms.status, 200);

      const localEscalatePerms = await fetch(`${baseUrl}/permissions/pre-authorize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.LOCAL_AGENT_AUTH_TOKEN}`
        },
        body: JSON.stringify({ scope: 'filesystem:write', enabled: true })
      });
      assert.strictEqual(localEscalatePerms.status, 403);
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      process.env.AUTH_REQUIRED = prevEnv.AUTH_REQUIRED;
      process.env.TRINEX_API_TOKEN = prevEnv.TRINEX_API_TOKEN;
      process.env.LOCAL_AGENT_AUTH_TOKEN = prevEnv.LOCAL_AGENT_AUTH_TOKEN;
      process.env.DATA_DIR = prevEnv.DATA_DIR;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('2. Project execute enforces promptId ownership & approval (no promptId bypass)', async () => {
    const tmp = makeTempDir('trinex-sec-proj-');
    const prevDataDir = process.env.DATA_DIR;
    const prevAuthReq = process.env.AUTH_REQUIRED;
    let server: http.Server | null = null;

    try {
      const storeDir = path.join(tmp, 'store');
      const projDir = path.join(tmp, 'sample-proj');
      fs.mkdirSync(projDir, { recursive: true });
      fs.writeFileSync(
        path.join(projDir, 'package.json'),
        JSON.stringify({ name: 'sample-proj', version: '1.0.0' }),
        'utf8'
      );

      process.env.DATA_DIR = storeDir;
      process.env.AUTH_REQUIRED = 'true';

      const state = new AppState();
      // Mock OS-interacting tools so the unit test stays fast and never launches real apps
      state.toolRegistry.registerOrUpdate(
        {
          id: 'windows.discover_apps',
          name: 'Discover Apps',
          category: 'system',
          description: 'Mock discover apps',
          riskLevel: 'LOW',
          requiredPermissions: ['apps:discover'],
          parameters: {},
          requiredParameterNames: [],
          timeoutMs: 2000,
          isIdempotent: true,
          requiresVerification: true
        },
        async () => ({ output: { apps: [] }, verified: true })
      );
      state.toolRegistry.registerOrUpdate(
        {
          id: 'windows.launch_app',
          name: 'Launch App',
          category: 'system',
          description: 'Mock launch app',
          riskLevel: 'LOW',
          requiredPermissions: ['apps:launch'],
          parameters: { appNameOrPath: { type: 'string', description: 'Target', required: true } },
          requiredParameterNames: ['appNameOrPath'],
          timeoutMs: 2000,
          isIdempotent: false,
          requiresVerification: true
        },
        async (params) => ({ output: { launched: params.appNameOrPath }, verified: true })
      );
      const app = express();
      app.use(express.json());
      app.use('/api/v1', authenticateRequest({ allowPublicHealth: true, allowPublicAuth: true }));
      app.use('/api/v1', createProjectsRouter(state));

      const started = await startTestServer(app);
      server = started.server;
      const baseUrl = started.baseUrl;

      const regRes = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'proj_owner', password: 'password123', role: 'operator' })
      });
      const regJson = (await regRes.json()) as any;
      assert.strictEqual(regRes.status, 201);
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`
      };

      const createProj = await fetch(`${baseUrl}/projects/register`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ rootPath: projDir })
      });
      const projJson = (await createProj.json()) as any;
      assert.strictEqual(createProj.status, 201);
      const projectId = projJson.project.id;

      // Unknown promptId must return 404 instead of bypassing prompt approval check
      const bogusExec = await fetch(`${baseUrl}/projects/${projectId}/execute`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          promptId: 'prompt_nonexistent_bypass',
          approved: true,
          edits: [],
          runTests: false,
          runBuildAndLint: false
        })
      });
      assert.strictEqual(bogusExec.status, 404);

      // Generate real prompt (initially unapproved)
      const genPrompt = await fetch(`${baseUrl}/projects/${projectId}/prompt`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ goalHint: 'Fix lint warning', saveToProject: false })
      });
      const genJson = (await genPrompt.json()) as any;
      assert.strictEqual(genPrompt.status, 201);
      const promptId = genJson.prompt.promptId;

      // Executing unapproved real promptId must return 403
      const unapprovedExec = await fetch(`${baseUrl}/projects/${projectId}/execute`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          promptId,
          approved: true,
          edits: [],
          runTests: false,
          runBuildAndLint: false
        })
      });
      assert.strictEqual(unapprovedExec.status, 403);

      // Approve promptId then execute succeeds (200)
      const approveRes = await fetch(`${baseUrl}/projects/${projectId}/prompts/${promptId}/approve`, {
        method: 'POST',
        headers: authHeaders
      });
      assert.strictEqual(approveRes.status, 200);

      const approvedExec = await fetch(`${baseUrl}/projects/${projectId}/execute`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          promptId,
          approved: true,
          edits: [],
          runTests: false,
          runBuildAndLint: false
        })
      });
      assert.strictEqual(approvedExec.status, 200);
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      process.env.DATA_DIR = prevDataDir;
      process.env.AUTH_REQUIRED = prevAuthReq;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('3. Authenticated non-admin isolation across commands history, memory, verify-client, and voice config', async () => {
    const tmp = makeTempDir('trinex-sec-isolation-');
    const prevDataDir = process.env.DATA_DIR;
    const prevAuthReq = process.env.AUTH_REQUIRED;
    let server: http.Server | null = null;

    try {
      process.env.DATA_DIR = tmp;
      process.env.AUTH_REQUIRED = 'true';

      const state = new AppState();
      // Mock OS-interacting tools so the unit test stays fast and never launches real apps
      state.toolRegistry.registerOrUpdate(
        {
          id: 'windows.discover_apps',
          name: 'Discover Apps',
          category: 'system',
          description: 'Mock discover apps',
          riskLevel: 'LOW',
          requiredPermissions: ['apps:discover'],
          parameters: {},
          requiredParameterNames: [],
          timeoutMs: 2000,
          isIdempotent: true,
          requiresVerification: true
        },
        async () => ({ output: { apps: [] }, verified: true })
      );
      state.toolRegistry.registerOrUpdate(
        {
          id: 'windows.launch_app',
          name: 'Launch App',
          category: 'system',
          description: 'Mock launch app',
          riskLevel: 'LOW',
          requiredPermissions: ['apps:launch'],
          parameters: { appNameOrPath: { type: 'string', description: 'Target', required: true } },
          requiredParameterNames: ['appNameOrPath'],
          timeoutMs: 2000,
          isIdempotent: false,
          requiresVerification: true
        },
        async (params) => ({ output: { launched: params.appNameOrPath }, verified: true })
      );
      const app = express();
      app.use(express.json());
      app.use('/api/v1', authenticateRequest({ allowPublicHealth: true, allowPublicAuth: true }));
      app.use('/api/v1', createProjectsRouter(state));
      app.use('/api/v1', createCommandsRouter(state));
      app.use('/api/v1', createVoiceRouter(state));

      const started = await startTestServer(app);
      server = started.server;
      const baseUrl = started.baseUrl;

      const regA = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'tenant_alice', password: 'password123', role: 'operator' })
      });
      const jsonA = (await regA.json()) as any;
      assert.strictEqual(regA.status, 201);

      const regB = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'tenant_bob', password: 'password123', role: 'operator' })
      });
      const jsonB = (await regB.json()) as any;
      assert.strictEqual(regB.status, 201);

      // Alice runs a command
      const cmdA = await fetch(`${baseUrl}/commands/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jsonA.token}`
        },
        body: JSON.stringify({ input: 'open notepad', source: 'execute_button' })
      });
      const cmdAJson = (await cmdA.json()) as any;
      assert.ok(cmdAJson.command?.commandId);

      // Bob runs a command (spoofing userId in body must not attach it to Alice)
      const cmdB = await fetch(`${baseUrl}/commands/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jsonB.token}`
        },
        body: JSON.stringify({
          input: 'open calculator',
          source: 'execute_button',
          userId: jsonA.user.userId
        })
      });
      const cmdBJson = (await cmdB.json()) as any;
      assert.ok(cmdBJson.command?.commandId);

      // Alice sees only Alice's commands in history & memory
      const aliceHist = await fetch(`${baseUrl}/commands/history`, {
        headers: { Authorization: `Bearer ${jsonA.token}` }
      });
      const aliceHistJson = (await aliceHist.json()) as any;
      assert.strictEqual(aliceHistJson.commands.length, 1);
      assert.strictEqual(aliceHistJson.commands[0].commandId, cmdAJson.command.commandId);

      // Bob querying ?userId=alice still gets only Bob's memory
      const bobMemSpoof = await fetch(
        `${baseUrl}/commands/memory?userId=${encodeURIComponent(jsonA.user.userId)}`,
        {
          headers: { Authorization: `Bearer ${jsonB.token}` }
        }
      );
      const bobMemJson = (await bobMemSpoof.json()) as any;
      assert.ok(
        bobMemJson.turns.every((t: any) => !String(t.input || '').includes('open notepad')),
        'Bob must not read Alice conversation memory'
      );

      // Bob cannot call verify-client on Alice's commandId
      const bobVerifyAlice = await fetch(
        `${baseUrl}/commands/${cmdAJson.command.commandId}/verify-client`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${jsonB.token}`
          },
          body: JSON.stringify({ url: 'https://example.com', opened: true })
        }
      );
      assert.strictEqual(bobVerifyAlice.status, 404);

      // Voice config update by Alice passing Bob's userId must still scope to Alice
      const voicePutA = await fetch(`${baseUrl}/voice/config`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jsonA.token}`
        },
        body: JSON.stringify({
          userId: jsonB.user.userId,
          voiceProvider: 'windows_sapi'
        })
      });
      assert.strictEqual(voicePutA.status, 200);
      const voicePutJson = (await voicePutA.json()) as any;
      assert.strictEqual(voicePutJson.voiceConfig.userId, jsonA.user.userId);

      // Bob requesting Alice's voice config via query param still receives Bob's config
      const voiceGetB = await fetch(
        `${baseUrl}/voice/config?userId=${encodeURIComponent(jsonA.user.userId)}`,
        {
          headers: { Authorization: `Bearer ${jsonB.token}` }
        }
      );
      assert.strictEqual(voiceGetB.status, 200);
      const voiceGetBJson = (await voiceGetB.json()) as any;
      assert.strictEqual(voiceGetBJson.voiceConfig.userId, jsonB.user.userId);
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      process.env.DATA_DIR = prevDataDir;
      process.env.AUTH_REQUIRED = prevAuthReq;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('4. PersistenceManager honors DATA_DIR and engine histories stay bounded', () => {
    const tmp = makeTempDir('trinex-bounded-');
    const customDir = path.join(tmp, 'custom-store');
    const prevDataDir = process.env.DATA_DIR;

    try {
      process.env.DATA_DIR = customDir;
      const pm = new PersistenceManager();
      pm.saveAuditLogs([
        {
          id: 'a1',
          timestamp: new Date().toISOString(),
          actor: 'test',
          action: 'check',
          targetResource: 'store',
          riskLevel: 'LOW',
          outcome: 'SUCCESS',
          details: {}
        }
      ]);
      pm.flushSync();
      assert.ok(fs.existsSync(path.join(customDir, 'deskpilot-store.json')));

      // Bounded PermissionEngine approvalHistory (<= 500)
      const perm = new PermissionEngine();
      const dummyTool: any = {
        id: 'tool_dummy',
        name: 'Dummy',
        category: 'system',
        description: 'Dummy tool',
        riskLevel: 'HIGH',
        requiredPermissions: ['files:write'],
        parameters: {},
        requiredParameterNames: [],
        timeoutMs: 5000,
        isIdempotent: false,
        requiresVerification: false
      };
      for (let i = 0; i < 550; i++) {
        const req = perm.createApprovalRequest(`m_${i}`, `s_${i}`, dummyTool, {}, 'reason');
        perm.resolveApproval(req.id, true, 'tester');
      }
      assert.strictEqual((perm as any).approvalHistory.length, 500);

      // Bounded MissionEngine missions map (<= 500 when completed missions exceed cap)
      const registry = new ToolRegistry();
      const missionEngine = new MissionEngine(registry, perm);
      for (let i = 0; i < 540; i++) {
        const m = missionEngine.createMission(`prompt ${i}`, `intent ${i}`, 'outcome', []);
        missionEngine.cancelMission(m.id, 'cleanup');
      }
      assert.ok(missionEngine.listMissions().length <= 500);
    } finally {
      process.env.DATA_DIR = prevDataDir;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

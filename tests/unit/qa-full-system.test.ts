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
import { CodeEvolver } from '@deskpilot/architect-agent';
import { WindowsProcessManager } from '@deskpilot/windows-agent';
import { AudioPlaybackManager } from '../../apps/web/src/services/AudioPlaybackManager.js';
import { PersistenceManager } from '../../apps/api/src/persistence.js';
import { BackendVoiceSessionManager } from '../../apps/api/src/services/voice-session-manager.js';
import { createHealthRouter } from '../../apps/api/src/routes/health.js';
import { createPermissionsRouter } from '../../apps/api/src/routes/permissions.js';
import { createToolsRouter } from '../../apps/api/src/routes/tools.js';
import { createMemoryRouter } from '../../apps/api/src/routes/memory.js';
import { createMissionsRouter } from '../../apps/api/src/routes/missions.js';
import { createResourcesRouter } from '../../apps/api/src/routes/resources.js';
import { createSkillsRouter } from '../../apps/api/src/routes/skills.js';
import { createAdvisorRouter } from '../../apps/api/src/routes/advisor.js';

function createIsolatedState(tmpDir: string) {
  const persistence = new PersistenceManager(tmpDir);
  const voiceSessionManager = new BackendVoiceSessionManager(persistence);
  const toolRegistry = new ToolRegistry();
  const permissionEngine = new PermissionEngine(persistence.getData().preAuthorizedScopes);
  const missionEngine = new MissionEngine(toolRegistry, permissionEngine);
  const contextGraph = new DigitalContextGraph();
  const secretManager = new SecretManager();

  const auditLogs: any[] = [];
  const memoryEntries = persistence.getData().memories;
  const skills = persistence.getData().skills;

  const state: any = {
    persistence,
    voiceSessionManager,
    toolRegistry,
    permissionEngine,
    missionEngine,
    contextGraph,
    secretManager,
    auditLogs,
    memoryEntries,
    skills,
    registerSkillAsTool: (skill: any) => {
      toolRegistry.registerOrUpdate(
        {
          id: `skill.${skill.id}`,
          name: skill.name,
          category: 'developer',
          description: skill.description,
          riskLevel: skill.riskLevel,
          requiredPermissions: skill.requiredPermissions,
          parameters: skill.inputSchema || {},
          requiredParameterNames: [],
          timeoutMs: 10000,
          isIdempotent: false,
          requiresVerification: true
        },
        async (params: any) => ({
          output: { skillId: skill.id, forwardedParams: params || {} },
          verified: true
        })
      );
    },
    logAudit: (actor: string, action: string, target: string, risk: any, outcome: any, details = {}) => {
      const entry = {
        id: `audit_${Date.now()}`,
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

  toolRegistry.registerOrUpdate(
    {
      id: 'test.safe_echo',
      name: 'Safe Echo',
      category: 'system',
      description: 'Echoes input cleanly',
      riskLevel: 'LOW',
      requiredPermissions: ['system:diagnostics'],
      parameters: {
        count: { type: 'number', description: 'Finite count', required: false }
      },
      requiredParameterNames: [],
      timeoutMs: 5000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params) => ({ output: { echoed: params }, verified: true })
  );

  toolRegistry.registerOrUpdate(
    {
      id: 'security.generate_secret',
      name: 'Generate Secret',
      category: 'security',
      description: 'Validates secret type enum',
      riskLevel: 'MEDIUM',
      requiredPermissions: ['secrets:generate'],
      parameters: {
        secretName: { type: 'string', description: 'Name', required: true },
        type: { type: 'string', description: 'Type', required: false, enum: ['jwt', 'api_key', 'hex', 'base64'] }
      },
      requiredParameterNames: ['secretName'],
      timeoutMs: 5000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => ({ output: { secretName: params.secretName, type: params.type || 'jwt' }, verified: true })
  );

  return state;
}

describe('Senior QA Full-System Integration, Security & Concurrency Suite', () => {
  test('HTTP API lifecycle: permissions, emergency stop, tools 404/403, health activeMissionsCount, memory & resources', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-qa-api-'));
    const state = createIsolatedState(tmpDir);

    const app = express();
    app.use(express.json());
    app.use('/api/v1', createHealthRouter(state));
    app.use('/api/v1', createPermissionsRouter(state));
    app.use('/api/v1', createToolsRouter(state));
    app.use('/api/v1', createMemoryRouter(state));
    app.use('/api/v1', createMissionsRouter(state));
    app.use('/api/v1', createResourcesRouter(state));
    app.use('/api/v1', createSkillsRouter(state));
    app.use('/api/v1', createAdvisorRouter(state));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as any).port;
    const base = `http://127.0.0.1:${port}/api/v1`;

    try {
      // 1. Create 1 completed mission and 1 awaiting_approval mission -> activeMissionsCount should equal 1, totalMissionsCount = 2
      const completed = state.missionEngine.createMission('Done mission', 'Done', 'OK', [
        { id: 's1', title: 'Echo', description: 'Echo', toolId: 'test.safe_echo', parameters: {}, riskLevel: 'LOW', dependencies: [] }
      ]);
      await state.missionEngine.runMission(completed.id);

      state.toolRegistry.registerOrUpdate(
        {
          id: 'test.high_op',
          name: 'High Op',
          category: 'system',
          description: 'Needs approval',
          riskLevel: 'HIGH',
          requiredPermissions: ['system:admin'],
          parameters: {},
          requiredParameterNames: [],
          timeoutMs: 5000,
          isIdempotent: false,
          requiresVerification: true
        },
        async () => ({ output: 'ok', verified: true })
      );
      const pending = state.missionEngine.createMission('Pending mission', 'Pending', 'Wait', [
        { id: 's_high', title: 'High step', description: 'High', toolId: 'test.high_op', parameters: {}, riskLevel: 'HIGH', dependencies: [] }
      ]);
      await state.missionEngine.runMission(pending.id);
      assert.strictEqual(pending.status, 'awaiting_approval');

      const healthRes = await fetch(`${base}/health`);
      const healthData = await healthRes.json();
      assert.strictEqual(healthRes.status, 200);
      assert.strictEqual(healthData.activeMissionsCount, 1);
      assert.strictEqual(healthData.totalMissionsCount, 2);

      // 2. Pre-authorize validation blocks whitespace/illegal scopes
      const badScopeRes = await fetch(`${base}/permissions/pre-authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: '   ', enabled: true })
      });
      assert.strictEqual(badScopeRes.status, 400);

      const goodScopeRes = await fetch(`${base}/permissions/pre-authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'browser:navigate', enabled: true })
      });
      const goodScopeData = await goodScopeRes.json();
      assert.strictEqual(goodScopeRes.status, 200);
      assert.ok(goodScopeData.preAuthorizedScopes.includes('browser:navigate'));

      // 3. Unknown tool returns 404; Emergency STOP cancels awaiting_approval mission and blocks /tools & /advisor/evolve with 403
      const missingToolRes = await fetch(`${base}/tools/nonexistent.tool/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parameters: {} })
      });
      assert.strictEqual(missingToolRes.status, 404);

      const stopRes = await fetch(`${base}/permissions/emergency-stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'QA circuit breaker check' })
      });
      assert.strictEqual(stopRes.status, 200);
      assert.strictEqual(pending.status, 'cancelled');

      const blockedToolRes = await fetch(`${base}/tools/test.safe_echo/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parameters: {} })
      });
      assert.strictEqual(blockedToolRes.status, 403);

      const blockedEvolveRes = await fetch(`${base}/advisor/evolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featureName: 'Blocked', description: 'Should fail on stop' })
      });
      assert.strictEqual(blockedEvolveRes.status, 403);

      const resetRes = await fetch(`${base}/permissions/emergency-stop/reset`, { method: 'POST' });
      assert.strictEqual(resetRes.status, 200);

      // 4. Memory CRUD & 404 on missing delete
      const memCreate = await fetch(`${base}/memory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'preference', key: 'editor', content: 'VS Code' })
      });
      assert.strictEqual(memCreate.status, 201);
      const memCreatedData = await memCreate.json();

      const memDeleteMissing = await fetch(`${base}/memory/does_not_exist`, { method: 'DELETE' });
      assert.strictEqual(memDeleteMissing.status, 404);

      const memDeleteOk = await fetch(`${base}/memory/${memCreatedData.entry.id}`, { method: 'DELETE' });
      assert.strictEqual(memDeleteOk.status, 200);

      // 5. Resources snapshot & search
      state.contextGraph.addNode({
        id: 'app_code',
        type: 'application',
        name: 'Visual Studio Code',
        path: 'C:\\Program Files\\Code.exe',
        source: 'path',
        metadata: {}
      });
      const resSearch = await fetch(`${base}/resources/search?q=Visual`);
      const resSearchData = await resSearch.json();
      assert.strictEqual(resSearch.status, 200);
      assert.strictEqual(resSearchData.count, 1);
    } finally {
      await state.persistence.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('MissionEngine concurrent double-approve executes approved step strictly once', async () => {
    const registry = new ToolRegistry();
    const permissions = new PermissionEngine(['system:diagnostics']);
    const engine = new MissionEngine(registry, permissions);

    let executionCount = 0;
    registry.register(
      {
        id: 'test.slow_high',
        name: 'Slow High Step',
        category: 'system',
        description: 'High risk async action',
        riskLevel: 'HIGH',
        requiredPermissions: ['system:admin'],
        parameters: {},
        requiredParameterNames: [],
        timeoutMs: 5000,
        isIdempotent: false,
        requiresVerification: true
      },
      async () => {
        executionCount += 1;
        await new Promise((r) => setTimeout(r, 40));
        return { output: { runNumber: executionCount }, verified: true };
      }
    );

    const mission = engine.createMission('Double click test', 'Approve once', 'Executed once', [
      {
        id: 'step_once',
        title: 'Run once',
        description: 'Requires approval',
        toolId: 'test.slow_high',
        parameters: {},
        riskLevel: 'HIGH',
        dependencies: []
      }
    ]);

    await engine.runMission(mission.id);
    assert.strictEqual(mission.status, 'awaiting_approval');

    // Simulate simultaneous concurrent approvals (e.g. double-click / multi-tab race)
    await Promise.all([
      engine.approveStepAndResume(mission.id, 'step_once', 'user_a'),
      engine.approveStepAndResume(mission.id, 'step_once', 'user_b')
    ]);

    assert.strictEqual(executionCount, 1);
    assert.strictEqual(mission.status, 'completed');
  });

  test('ToolRegistry finite number validation, Marketplace secret type contract & Persistence empty-array fidelity', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-qa-persist-'));
    try {
      const registry = new ToolRegistry();

      registry.register(
        {
          id: 'test.num_check',
          name: 'Numeric Check',
          category: 'system',
          description: 'Requires finite number',
          riskLevel: 'LOW',
          requiredPermissions: ['system:diagnostics'],
          parameters: { limit: { type: 'number', description: 'Limit', required: true } },
          requiredParameterNames: ['limit'],
          timeoutMs: 5000,
          isIdempotent: true,
          requiresVerification: true
        },
        async (p) => ({ output: p.limit, verified: true })
      );

      const nanValidation = registry.validateParameters('test.num_check', { limit: Number.NaN });
      assert.strictEqual(nanValidation.valid, false);
      const infValidation = registry.validateParameters('test.num_check', { limit: Infinity });
      assert.strictEqual(infValidation.valid, false);
      const okValidation = registry.validateParameters('test.num_check', { limit: 10 });
      assert.strictEqual(okValidation.valid, true);

      // Verify Marketplace.tsx uses valid secret type enum rather than invalid 'generic'
      const rootDir = fs.existsSync(path.join(process.cwd(), 'apps/web/src/views/Marketplace.tsx'))
        ? process.cwd()
        : path.resolve(process.cwd(), '..');
      const marketplaceSrc = fs.readFileSync(
        path.join(rootDir, 'apps/web/src/views/Marketplace.tsx'),
        'utf-8'
      );
      assert.ok(!marketplaceSrc.includes("type: 'generic'"), 'Marketplace must not pass invalid secret type generic');

      // Verify PersistenceManager preserves explicitly cleared empty skills & memories arrays on reload
      const pm1 = new PersistenceManager(tmpDir);
      pm1.saveSkills([]);
      pm1.saveMemories([]);
      pm1.flushSync();

      const pm2 = new PersistenceManager(tmpDir);
      assert.strictEqual(pm2.getData().skills.length, 0);
      assert.strictEqual(pm2.getData().memories.length, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Security boundaries: CodeEvolver path traversal, ProcessManager PID guards & SecretManager redaction', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-qa-sec-'));
    try {
      const evolver = new CodeEvolver(tmpDir);
      await assert.rejects(
        () => evolver.inspectDirectory('../../outside'),
        /Security violation/
      );
      await assert.rejects(
        () => evolver.readFile('../outside.txt'),
        /Security violation/
      );

      const pm = new WindowsProcessManager();
      assert.strictEqual(await pm.focusWindow(Number.NaN), false);
      assert.strictEqual(await pm.focusWindow(-5), false);
      assert.strictEqual(await pm.closeProcess(0), false);
      assert.strictEqual(await pm.closeProcess(4), false);
      assert.strictEqual(await pm.closeProcess(process.pid), false);
      assert.strictEqual(await pm.closeProcess(12.34), false);

      const sm = new SecretManager();
      const redacted = sm.redact({
        private_key: '-----BEGIN RSA PRIVATE KEY-----',
        passphrase: 'super-secret-passphrase',
        credential: 'admin:pass',
        cookie: 'session=abc',
        jwt: 'header.payload.sig',
        safeField: 'visible'
      });
      assert.strictEqual(redacted.private_key, '[REDACTED]');
      assert.strictEqual(redacted.passphrase, '[REDACTED]');
      assert.strictEqual(redacted.credential, '[REDACTED]');
      assert.strictEqual(redacted.cookie, '[REDACTED]');
      assert.strictEqual(redacted.jwt, '[REDACTED]');
      assert.strictEqual(redacted.safeField, 'visible');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('MissionEngine approveStepAndResume handles self-deleting missions (clear_all & delete_mission) without 500/404 & self-echo catches STT drift', async () => {
    const registry = new ToolRegistry();
    const permissions = new PermissionEngine(['system:diagnostics']);
    const engine = new MissionEngine(registry, permissions);

    registry.register(
      {
        id: 'missions.clear_all',
        name: 'Clear All Missions',
        category: 'system',
        description: 'Clears all missions',
        riskLevel: 'MEDIUM',
        requiredPermissions: ['system:admin'],
        parameters: {},
        requiredParameterNames: [],
        timeoutMs: 5000,
        isIdempotent: true,
        requiresVerification: false
      },
      async () => {
        const deletedCount = engine.clearAllMissions();
        return { output: { success: true, deletedCount }, verified: true };
      }
    );

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-qa-approve-'));
    const state = createIsolatedState(tmpDir);
    const app = express();
    app.use(express.json());
    app.use('/api/v1', createMissionsRouter(state));

    // Register clear_all requiring approval on isolated state too
    state.toolRegistry.registerOrUpdate(
      {
        id: 'missions.clear_all',
        name: 'Clear All Missions',
        category: 'system',
        description: 'Clears all missions',
        riskLevel: 'MEDIUM',
        requiredPermissions: ['system:admin'],
        parameters: {},
        requiredParameterNames: [],
        timeoutMs: 5000,
        isIdempotent: true,
        requiresVerification: false
      },
      async () => {
        const deletedCount = state.missionEngine.clearAllMissions();
        return { output: { success: true, deletedCount }, verified: true };
      }
    );

    state.toolRegistry.registerOrUpdate(
      {
        id: 'missions.delete_mission',
        name: 'Delete Mission',
        category: 'system',
        description: 'Deletes most recent other mission',
        riskLevel: 'MEDIUM',
        requiredPermissions: ['system:admin'],
        parameters: { missionId: { type: 'string', description: 'ID', required: false } },
        requiredParameterNames: [],
        timeoutMs: 5000,
        isIdempotent: true,
        requiresVerification: false
      },
      async (params: any, context: any) => {
        const candidates = state.missionEngine
          .listMissions()
          .filter((m: any) => m.id !== context?.missionId);
        const ok = candidates.length > 0 ? state.missionEngine.deleteMission(candidates[0].id) : false;
        return { output: { success: ok }, verified: ok };
      }
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as any).port;
    const base = `http://127.0.0.1:${port}/api/v1`;

    try {
      // 1. Direct engine check: clear_all inside approveStepAndResume completes without throwing
      const mClearDirect = engine.createMission('Clear all', 'Clear', 'Cleared', [
        { id: 's_clr', title: 'Clear', description: 'Clear', toolId: 'missions.clear_all', parameters: {}, riskLevel: 'MEDIUM', dependencies: [] }
      ]);
      await engine.runMission(mClearDirect.id);
      assert.strictEqual(mClearDirect.status, 'awaiting_approval');
      const approvedDirect = await engine.approveStepAndResume(mClearDirect.id, 's_clr', 'user');
      assert.strictEqual(approvedDirect.status, 'completed');

      // 2. HTTP /missions/:id/approve with delete_mission ('recent') deletes target mission, keeps delete mission completed, returns HTTP 200 (never 500)
      const targetMission = state.missionEngine.createMission('Target mission', 'Target', 'Done', [
        { id: 's_echo', title: 'Echo', description: 'Echo', toolId: 'test.safe_echo', parameters: {}, riskLevel: 'LOW', dependencies: [] }
      ]);
      await state.missionEngine.runMission(targetMission.id);
      // Ensure deleteMission createdAt is newer than targetMission
      await new Promise((r) => setTimeout(r, 15));

      const deleteMission = state.missionEngine.createMission('Delete recent', 'Delete', 'Deleted', [
        { id: 's_del', title: 'Delete', description: 'Delete', toolId: 'missions.delete_mission', parameters: { missionId: 'recent' }, riskLevel: 'MEDIUM', dependencies: [] }
      ]);
      await state.missionEngine.runMission(deleteMission.id);
      assert.strictEqual(deleteMission.status, 'awaiting_approval');

      const approveDelRes = await fetch(`${base}/missions/${deleteMission.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stepId: 's_del' })
      });
      const approveDelData = await approveDelRes.json();
      assert.strictEqual(approveDelRes.status, 200);
      assert.strictEqual(approveDelData.success, true);
      assert.strictEqual(approveDelData.mission.status, 'completed');
      assert.strictEqual(state.missionEngine.getMission(targetMission.id), undefined);

      // 3. Self-echo word-overlap catches phonetic STT drift ("TRINEX" -> "China x")
      const audioMgr = new AudioPlaybackManager('echo_user', {
        speechSynthesis: {
          speaking: false,
          pending: false,
          getVoices: () => [{ name: 'Microsoft Zira Desktop', lang: 'en-US' }],
          speak: (utt: any) => {
            utt.onstart?.();
            utt.onend?.();
          },
          cancel: () => {}
        },
        createUtterance: (text) => ({ text, rate: 1, pitch: 1, volume: 1, lang: 'en-IN', voice: null }),
        fetchFn: (async () => new Response(JSON.stringify({ success: true }), { status: 200 })) as any,
        storage: null,
        createBroadcastChannel: null
      });
      await audioMgr.speak('Good evening! Welcome back to TRINEX. How can I assist you?');
      assert.strictEqual(audioMgr.isLikelySelfEcho('welcome back to China x how can I assist you'), true);
      assert.strictEqual(audioMgr.isLikelySelfEcho('open YouTube'), false);
      audioMgr.dispose();
    } finally {
      await state.persistence.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

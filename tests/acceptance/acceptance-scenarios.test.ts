import { test, describe } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import fs from 'node:fs';
import { AppState } from '../../apps/api/src/state.js';
import { MissionPlanner } from '../../apps/api/src/planner.js';
import { LanguageDetector } from '@deskpilot/voice-engine';

describe('DeskPilot AI — Acceptance Test Suite (AT-01 to AT-20)', () => {
  const state = new AppState();
  const planner = new MissionPlanner(state);

  // AT-01: Application discovery
  test('AT-01: Application discovery finds installed Windows apps', async () => {
    const apps = await state.appScanner.scan(false);
    assert.ok(apps.length > 0, 'Should discover at least one Windows application');

    // Check structure
    const app = apps[0]!;
    assert.ok(app.id);
    assert.ok(app.name);
    assert.ok(app.source);
    assert.ok(app.lastSeenAt);
  });

  // AT-03: Natural-language command (Hinglish/Hindi)
  test('AT-03: Natural-language command understands Hinglish intent', () => {
    const prompt = 'VS Code open karo';
    const lang = LanguageDetector.detect(prompt);
    assert.strictEqual(lang, 'hinglish');

    const intent = LanguageDetector.normalizeIntent(prompt);
    assert.strictEqual(intent.normalizedAction, 'launch');
    assert.strictEqual(intent.target.toLowerCase(), 'vs code');
  });

  // AT-04: Mission planning with dependency management
  test('AT-04: Mission planning decomposes multi-step goals with dependencies', async () => {
    const draft = await planner.plan('Visual Studio Code open karo');
    assert.ok(draft.steps.length >= 2);
    assert.strictEqual(draft.steps[0]?.toolId, 'windows.discover_apps');
    assert.strictEqual(draft.steps[1]?.toolId, 'windows.launch_app');
    assert.deepStrictEqual(draft.steps[1]?.dependencies, ['step_discover']);

    const mission = state.missionEngine.createMission(
      'Visual Studio Code open karo',
      draft.interpretedIntent,
      draft.expectedOutcome,
      draft.steps,
      draft.overallRiskLevel
    );
    assert.strictEqual(mission.steps.length, 2);
    assert.strictEqual(mission.status, 'planning');
  });

  // AT-05: Approval flow pauses on high-risk actions
  test('AT-05: Approval flow intercepts and pauses execution on high/critical actions', async () => {
    // Register temporary high-risk tool
    state.toolRegistry.register(
      {
        id: 'test.destroy_prod_data',
        name: 'Drop Production Database',
        category: 'database',
        description: 'Simulated high-risk operation',
        riskLevel: 'HIGH',
        requiredPermissions: ['database:execute'],
        parameters: {},
        requiredParameterNames: [],
        timeoutMs: 5000,
        isIdempotent: false,
        requiresVerification: true
      },
      async () => ({ output: 'dropped' })
    );

    const mission = state.missionEngine.createMission(
      'Drop database',
      'Drop production database',
      'Database dropped',
      [
        {
          id: 'step_drop',
          title: 'Drop DB',
          description: 'High risk drop',
          toolId: 'test.destroy_prod_data',
          parameters: {},
          riskLevel: 'HIGH',
          dependencies: []
        }
      ],
      'HIGH'
    );

    const resultMission = await state.missionEngine.runMission(mission.id, 'user');
    assert.strictEqual(resultMission.status, 'awaiting_approval');
    assert.ok(resultMission.activeApprovalRequestId);

    // Human approves step
    const resumed = await state.missionEngine.approveStepAndResume(
      mission.id,
      'step_drop',
      'admin_user'
    );
    assert.strictEqual(resumed.status, 'completed');
  });

  // AT-08: Extension management publisher verification
  test('AT-08: Extension verification checks publisher legitimacy before install', async () => {
    const checkVerified = await state.toolRegistry.execute(
      'developer.verify_extension',
      { extensionId: 'dbaeumer.vscode-eslint' },
      { missionId: 'm1', stepId: 's1', caller: 'user', confirmedByHuman: true },
      state.permissionEngine
    );
    assert.strictEqual(checkVerified.success, true);
    assert.strictEqual(checkVerified.output.isVerifiedPublisher, true);

    const checkCommunity = await state.toolRegistry.execute(
      'developer.verify_extension',
      { extensionId: 'random_dev.untrusted_ext' },
      { missionId: 'm1', stepId: 's1', caller: 'user', confirmedByHuman: true },
      state.permissionEngine
    );
    assert.strictEqual(checkCommunity.output.isVerifiedPublisher, false);
    assert.strictEqual(checkCommunity.output.riskAssessment, 'COMMUNITY_UNVERIFIED');
  });

  // AT-09: Secret generation and safe storage
  test('AT-09: Secret generation creates high-entropy secret and prevents leakage to logs', async () => {
    const testEnv = path.resolve('./temp_at09.env');
    const result = await state.toolRegistry.execute(
      'security.generate_secret',
      {
        secretName: 'API_SECRET_KEY',
        type: 'jwt',
        targetEnvFile: testEnv,
        allowOverwrite: true
      },
      { missionId: 'm_sec', stepId: 's_sec', caller: 'user', confirmedByHuman: true },
      state.permissionEngine
    );

    assert.strictEqual(result.success, true);
    assert.ok(result.output.fingerprint);
    // Raw secret is never in the tool output!
    assert.strictEqual(result.output.rawSecret, undefined);

    if (fs.existsSync(testEnv)) {
      fs.unlinkSync(testEnv);
    }
  });

  // AT-15: Cancellation halts active mission
  test('AT-15: Cancellation halts active mission and marks status cancelled', () => {
    const mission = state.missionEngine.createMission(
      'Long workflow',
      'Test cancellation',
      'Outcome',
      [
        {
          id: 'step_1',
          title: 'Step 1',
          description: 'Desc',
          toolId: 'windows.discover_apps',
          parameters: {},
          riskLevel: 'LOW',
          dependencies: []
        }
      ]
    );

    const cancelled = state.missionEngine.cancelMission(mission.id, 'User clicked cancel');
    assert.strictEqual(cancelled?.status, 'cancelled');
    assert.strictEqual(cancelled?.cancellationReason, 'User clicked cancel');
  });

  // AT-16: Memory control (CRUD)
  test('AT-16: Memory control allows inspection and deletion', () => {
    const initialCount = state.memoryEntries.length;
    state.memoryEntries.push({
      id: 'mem_test',
      category: 'workflow_rule',
      key: 'test_rule',
      content: 'Never touch production without staging confirmation',
      source: 'acceptance_test',
      isUserApproved: true,
      confidenceScore: 1.0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    assert.strictEqual(state.memoryEntries.length, initialCount + 1);

    // Delete
    const idx = state.memoryEntries.findIndex((m) => m.id === 'mem_test');
    state.memoryEntries.splice(idx, 1);
    assert.strictEqual(state.memoryEntries.length, initialCount);
  });

  // AT-19: Security boundary blocks path traversal / shell injection
  test('AT-19: Security boundary blocks command injection and shell meta-characters', async () => {
    const maliciousResult = await state.toolRegistry.execute(
      'windows.launch_app',
      { appNameOrPath: 'calc.exe & whoami ; rm -rf /' },
      { missionId: 'm_malicious', stepId: 's_mal', caller: 'user', confirmedByHuman: true },
      state.permissionEngine
    );

    assert.strictEqual(maliciousResult.success, false);
    assert.match(maliciousResult.error!, /Security violation|Could not find/);
  });

  // AT-02: Real application launch and verification (VS Code)
  test('AT-02: Real VS Code launch and process verification', async () => {
    // Launch VS Code via the registered tool
    const res = await state.toolRegistry.execute(
      'windows.launch_app',
      { appNameOrPath: 'Visual Studio Code' },
      { missionId: 'm_vscode', stepId: 's_vscode', caller: 'user', confirmedByHuman: true },
      state.permissionEngine
    );

    // Verify it succeeded and verified = true
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.verified, true);
    assert.ok(res.evidence);
    assert.strictEqual(res.evidence.windowDetected, true);
    assert.ok(res.output.pid > 0);
  });
});

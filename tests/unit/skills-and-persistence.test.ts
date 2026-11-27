import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { PersistenceManager } from '../../apps/api/src/persistence.js';
import { AppState } from '../../apps/api/src/state.js';
import { MissionPlanner } from '../../apps/api/src/planner.js';
import { SkillDefinition } from '@deskpilot/shared-types';

describe('Skills Engine & Persistent Storage Tests', () => {
  const testDir = path.join(os.tmpdir(), `deskpilot_test_${Date.now()}`);

  before(() => {
    fs.mkdirSync(testDir, { recursive: true });
  });

  after(() => {
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch {}
  });

  test('PersistenceManager loads default skills and memories when file is absent', () => {
    const pm = new PersistenceManager(testDir);
    const data = pm.getData();

    assert.ok(Array.isArray(data.skills));
    assert.ok(data.skills.length >= 2);
    assert.ok(data.skills.some((s) => s.id === 'skill_dev_bootstrap'));

    assert.ok(Array.isArray(data.memories));
    assert.ok(data.memories.some((m) => m.key === 'preferred_language'));
  });

  test('PersistenceManager atomically saves and reloads mutated state', () => {
    const pm = new PersistenceManager(testDir);

    const customSkill: SkillDefinition = {
      id: 'skill_test_custom',
      name: 'Test Automation Pipeline',
      description: 'End-to-end testing pipeline for unit suites',
      version: '1.0.0',
      category: 'Developer',
      riskLevel: 'LOW',
      requiredPermissions: ['system:diagnostics'],
      inputSchema: {},
      outputSchema: {},
      steps: [
        {
          id: 's1',
          name: 'Inspect System',
          toolId: 'windows.discover_apps',
          parameterTemplate: {},
          description: 'Scan installed tooling'
        }
      ],
      status: 'active',
      author: 'unit_test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    pm.saveSkills([customSkill]);
    pm.flushSync();

    // Instantiate a new PersistenceManager pointing to same directory to verify disk reading
    const pmReloaded = new PersistenceManager(testDir);
    const reloadedSkills = pmReloaded.getData().skills;

    assert.strictEqual(reloadedSkills.length, 1);
    assert.strictEqual(reloadedSkills[0]?.id, 'skill_test_custom');
    assert.strictEqual(reloadedSkills[0]?.name, 'Test Automation Pipeline');
  });

  test('AppState registers composite skills as executable tools in ToolRegistry', () => {
    const state = new AppState();

    // Verify default bootstrap skill is registered
    const hasBootstrap = state.toolRegistry.has('skill.skill_dev_bootstrap');
    assert.strictEqual(hasBootstrap, true);

    const definition = state.toolRegistry.get('skill.skill_dev_bootstrap')?.definition;
    assert.ok(definition);
    assert.strictEqual(definition.category, 'developer');
  });

  test('MissionPlanner resolves and decomposes registered skill prompts', async () => {
    const state = new AppState();
    const planner = new MissionPlanner(state);

    const plan = await planner.plan('run bootstrap skill');
    assert.ok(plan.interpretedIntent.includes('Bootstrap Development Environment'));
    assert.ok(plan.steps.length >= 3);
    assert.strictEqual(plan.steps[0]?.toolId, 'windows.discover_apps');
    assert.strictEqual(plan.steps[1]?.toolId, 'windows.launch_app');
    assert.strictEqual(plan.steps[2]?.toolId, 'security.generate_secret');
  });

  test('ToolRegistry supports registerOrUpdate and unregister without duplicate errors', () => {
    const state = new AppState();
    const skill: SkillDefinition = {
      id: 'skill_upsert_test',
      name: 'Upsert Test Skill',
      description: 'Tests idempotent tool upsert and unregister',
      version: '1.0.0',
      category: 'Developer',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:discover'],
      inputSchema: {},
      outputSchema: {},
      steps: [
        {
          id: 's1',
          name: 'Scan',
          toolId: 'windows.discover_apps',
          parameterTemplate: {},
          description: 'Scan'
        }
      ],
      status: 'active',
      author: 'test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    state.registerSkillAsTool(skill);
    state.registerSkillAsTool({ ...skill, name: 'Upsert Test Skill v2' });
    assert.strictEqual(state.toolRegistry.get('skill.skill_upsert_test')?.definition.name, 'Upsert Test Skill v2');

    assert.strictEqual(state.toolRegistry.unregister('skill.skill_upsert_test'), true);
    assert.strictEqual(state.toolRegistry.has('skill.skill_upsert_test'), false);
  });

  test('MissionEngine keeps cancelled status when cancelled during async step execution', async () => {
    const state = new AppState();
    state.toolRegistry.registerOrUpdate(
      {
        id: 'test.slow_step',
        name: 'Slow Step',
        category: 'system',
        description: 'Async slow step',
        riskLevel: 'LOW',
        requiredPermissions: ['system:diagnostics'],
        parameters: {},
        requiredParameterNames: [],
        timeoutMs: 5000,
        isIdempotent: true,
        requiresVerification: false
      },
      async () => {
        await new Promise((r) => setTimeout(r, 40));
        return { output: { ok: true }, verified: true };
      }
    );

    const mission = state.missionEngine.createMission(
      'Slow mission',
      'Test cancel during run',
      'Cancelled',
      [
        {
          id: 's1',
          title: 'Slow',
          description: 'Slow',
          toolId: 'test.slow_step',
          parameters: {},
          riskLevel: 'LOW',
          dependencies: []
        }
      ]
    );

    const runPromise = state.missionEngine.runMission(mission.id);
    await new Promise((r) => setTimeout(r, 10));
    state.missionEngine.cancelMission(mission.id, 'Mid-flight cancel');
    const result = await runPromise;
    assert.strictEqual(result.status, 'cancelled');
  });
});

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
});

import { test, describe } from 'node:test';
import assert from 'node:assert';
import { LanguageDetector } from '@deskpilot/voice-engine';
import { MissionPlanner } from '../../apps/api/src/planner.js';
import { AppState } from '../../apps/api/src/state.js';

describe('Language Engine & Mission Planner Tests', () => {
  const state = new AppState();
  const planner = new MissionPlanner(state);

  test('should detect Hinglish and normalize action target', () => {
    const text = 'VS Code open karo';
    const lang = LanguageDetector.detect(text);
    assert.strictEqual(lang, 'hinglish');

    const normalized = LanguageDetector.normalizeIntent(text);
    assert.strictEqual(normalized.normalizedAction, 'launch');
    assert.strictEqual(normalized.target.toLowerCase(), 'vs code');
  });

  test('should plan multi-step mission for "VS Code open karo" with project folder', async () => {
    const plan = await planner.plan('VS Code open karo');

    assert.ok(plan.steps.length >= 2);
    assert.strictEqual(plan.steps[0]?.toolId, 'windows.discover_apps');
    assert.strictEqual(plan.steps[1]?.toolId, 'windows.launch_app');
    assert.strictEqual(plan.steps[1]?.parameters.appNameOrPath, 'code');
    assert.ok(Array.isArray(plan.steps[1]?.parameters.args));
    assert.ok(plan.steps[1]?.parameters.args.length > 0);
    assert.ok(plan.steps[1]?.dependencies.includes('step_discover'));
  });

  test('should plan project folder launch when user says "mera project open karo" or "folder open karo"', async () => {
    const plan1 = await planner.plan('Trinax, mera project open karo');
    assert.strictEqual(plan1.steps[1]?.toolId, 'windows.launch_app');
    assert.strictEqual(plan1.steps[1]?.parameters.appNameOrPath, 'code');
    assert.ok(plan1.steps[1]?.parameters.args.length > 0);

    const plan2 = await planner.plan('Trinex, folder open karo');
    assert.strictEqual(plan2.steps[1]?.toolId, 'windows.launch_app');
    assert.strictEqual(plan2.steps[1]?.parameters.appNameOrPath, 'code');
  });

  test('should plan web navigation for "well found open karo" and web services', async () => {
    const wellfoundPlan = await planner.plan('Trinex, well found open karo');
    assert.strictEqual(wellfoundPlan.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(wellfoundPlan.steps[0]?.parameters.appNameOrPath, 'https://wellfound.com');

    const chatgptPlan = await planner.plan('chatgpt open karo');
    assert.strictEqual(chatgptPlan.steps[0]?.toolId, 'windows.launch_app');
    assert.strictEqual(chatgptPlan.steps[0]?.parameters.appNameOrPath, 'https://chatgpt.com');
  });

  test('should plan secret generation for "JWT secret generate karke env file mein save karo"', async () => {
    const plan = await planner.plan('JWT secret generate karke env file mein save karo');

    assert.strictEqual(plan.overallRiskLevel, 'MEDIUM');
    assert.strictEqual(plan.steps[0]?.toolId, 'security.generate_secret');
  });
});

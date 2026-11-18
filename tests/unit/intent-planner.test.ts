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

  test('should plan multi-step mission for "VS Code open karo"', async () => {
    const plan = await planner.plan('VS Code open karo');

    assert.ok(plan.steps.length >= 2);
    assert.strictEqual(plan.steps[0]?.toolId, 'windows.discover_apps');
    assert.strictEqual(plan.steps[1]?.toolId, 'windows.launch_app');
    assert.ok(plan.steps[1]?.dependencies.includes('step_discover'));
  });

  test('should plan secret generation for "JWT secret generate karke env file mein save karo"', async () => {
    const plan = await planner.plan('JWT secret generate karke env file mein save karo');

    assert.strictEqual(plan.overallRiskLevel, 'MEDIUM');
    assert.strictEqual(plan.steps[0]?.toolId, 'security.generate_secret');
  });
});

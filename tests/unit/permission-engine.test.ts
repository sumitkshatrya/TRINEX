import { test, describe } from 'node:test';
import assert from 'node:assert';
import { PermissionEngine } from '@deskpilot/permission-engine';
import { ToolDefinition } from '@deskpilot/shared-types';

describe('PermissionEngine Security & Risk Tests', () => {
  const lowRiskTool: ToolDefinition = {
    id: 'test.low_tool',
    name: 'Low Tool',
    category: 'system',
    description: 'A read only test tool',
    riskLevel: 'LOW',
    requiredPermissions: ['system:diagnostics'],
    parameters: {},
    requiredParameterNames: [],
    timeoutMs: 5000,
    isIdempotent: true,
    requiresVerification: false
  };

  const highRiskTool: ToolDefinition = {
    id: 'test.high_tool',
    name: 'High Tool',
    category: 'filesystem',
    description: 'A destructive tool',
    riskLevel: 'HIGH',
    requiredPermissions: ['files:delete'],
    parameters: {},
    requiredParameterNames: [],
    timeoutMs: 5000,
    isIdempotent: false,
    requiresVerification: true
  };

  test('should allow pre-authorized LOW risk tool without human confirmation', () => {
    const engine = new PermissionEngine(['system:diagnostics']);
    const evalResult = engine.evaluate(lowRiskTool, {
      missionId: 'm1',
      stepId: 's1',
      caller: 'user',
      confirmedByHuman: false
    });

    assert.strictEqual(evalResult.granted, true);
    assert.strictEqual(evalResult.requiresApproval, false);
  });

  test('should block HIGH risk tool unless explicitly confirmed by human', () => {
    const engine = new PermissionEngine(['files:delete']);
    // Even if permission scope is present, HIGH risk requires human confirmation
    const evalResult = engine.evaluate(highRiskTool, {
      missionId: 'm1',
      stepId: 's1',
      caller: 'user',
      confirmedByHuman: false
    });

    assert.strictEqual(evalResult.granted, false);
    assert.strictEqual(evalResult.requiresApproval, true);
    assert.match(evalResult.reason, /strictly requires explicit approval/i);

    // When confirmed by human
    const confirmedResult = engine.evaluate(highRiskTool, {
      missionId: 'm1',
      stepId: 's1',
      caller: 'user',
      confirmedByHuman: true
    });
    assert.strictEqual(confirmedResult.granted, true);
  });

  test('should instantly halt all actions when Emergency STOP is triggered', () => {
    const engine = new PermissionEngine(['system:diagnostics']);
    engine.triggerEmergencyStop('User clicked emergency stop');

    assert.strictEqual(engine.isEmergencyStopActive(), true);

    const evalResult = engine.evaluate(lowRiskTool, {
      missionId: 'm1',
      stepId: 's1',
      caller: 'user',
      confirmedByHuman: true
    });

    assert.strictEqual(evalResult.granted, false);
    assert.match(evalResult.reason, /Emergency STOP is active/);

    // Resetting emergency stop restores capability
    engine.resetEmergencyStop();
    assert.strictEqual(engine.isEmergencyStopActive(), false);

    const afterReset = engine.evaluate(lowRiskTool, {
      missionId: 'm1',
      stepId: 's1',
      caller: 'user',
      confirmedByHuman: false
    });
    assert.strictEqual(afterReset.granted, true);
  });
});

import { Router } from 'express';
import { AppState } from '../state.js';

export function createPermissionsRouter(state: AppState): Router {
  const router = Router();

  // Get current permissions & emergency stop status
  router.get('/permissions', (req, res) => {
    res.json({
      success: true,
      emergencyStopActive: state.permissionEngine.isEmergencyStopActive(),
      emergencyStopReason: state.permissionEngine.getEmergencyStopReason(),
      preAuthorizedScopes: state.permissionEngine.getPreAuthorizedScopes(),
      pendingApprovals: state.permissionEngine.listPendingApprovals()
    });
  });

  // Emergency STOP trigger
  router.post('/permissions/emergency-stop', (req, res) => {
    const { reason } = req.body;
    state.permissionEngine.triggerEmergencyStop(reason || 'Emergency STOP triggered via Security Center');

    // Cancel all running missions
    for (const mission of state.missionEngine.listMissions()) {
      if (mission.status === 'executing' || mission.status === 'planning') {
        state.missionEngine.cancelMission(mission.id, 'Aborted: Emergency STOP triggered');
      }
    }

    state.logAudit('user', 'security:emergency_stop', 'system:all', 'CRITICAL', 'INTERCEPTED', {
      reason: reason || 'User invoked Emergency STOP'
    });

    res.json({
      success: true,
      message: 'EMERGENCY STOP TRIGGERED. All actions intercepted and halted.',
      emergencyStopActive: true
    });
  });

  // Emergency STOP reset
  router.post('/permissions/emergency-stop/reset', (req, res) => {
    state.permissionEngine.resetEmergencyStop();
    state.logAudit('user', 'security:emergency_stop_reset', 'system:all', 'HIGH', 'SUCCESS');
    res.json({
      success: true,
      message: 'Emergency STOP cleared. System resumed normal operation.',
      emergencyStopActive: false
    });
  });

  // Pre-authorization toggle
  router.post('/permissions/pre-authorize', (req, res) => {
    const { scope, enabled } = req.body;
    if (!scope) {
      return res.status(400).json({ success: false, error: 'scope is required' });
    }

    if (enabled) {
      state.permissionEngine.grantPreAuthorization(scope);
    } else {
      state.permissionEngine.revokePreAuthorization(scope);
    }

    state.persistence.savePreAuthorizedScopes(state.permissionEngine.getPreAuthorizedScopes());
    state.logAudit('user', enabled ? 'permission:grant' : 'permission:revoke', scope, 'MEDIUM', 'SUCCESS');
    res.json({
      success: true,
      preAuthorizedScopes: state.permissionEngine.getPreAuthorizedScopes()
    });
  });

  return router;
}

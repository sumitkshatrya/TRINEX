import { Router } from 'express';
import { z } from 'zod';
import { AppState } from '../state.js';
import { validateBody } from '../middleware/validation.js';
import { requireRole } from '../middleware/auth.js';

const EmergencyStopSchema = z.object({
  reason: z.string().max(300).optional()
});

const PreAuthorizeSchema = z.object({
  scope: z
    .string()
    .trim()
    .min(1, 'scope is required and cannot be empty')
    .max(100, 'scope exceeds maximum length')
    .regex(/^[a-zA-Z0-9:_-]+$/, 'scope contains invalid characters'),
  enabled: z.boolean()
});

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
  router.post('/permissions/emergency-stop', requireRole('operator'), validateBody(EmergencyStopSchema), (req, res) => {
    const { reason } = req.body;
    state.permissionEngine.triggerEmergencyStop(reason || 'Emergency STOP triggered via Security Center');

    // Cancel all running or awaiting-approval missions
    for (const mission of state.missionEngine.listMissions()) {
      if (
        mission.status === 'executing' ||
        mission.status === 'planning' ||
        mission.status === 'awaiting_approval'
      ) {
        state.missionEngine.cancelMission(mission.id, 'Aborted: Emergency STOP triggered');
      }
    }

    state.logAudit(req.auth?.userId || 'user', 'security:emergency_stop', 'system:all', 'CRITICAL', 'INTERCEPTED', {
      reason: reason || 'User invoked Emergency STOP'
    });

    res.json({
      success: true,
      message: 'EMERGENCY STOP TRIGGERED. All actions intercepted and halted.',
      emergencyStopActive: true
    });
  });

  // Emergency STOP reset
  router.post('/permissions/emergency-stop/reset', requireRole('admin'), (req, res) => {
    state.permissionEngine.resetEmergencyStop();
    state.logAudit(req.auth?.userId || 'user', 'security:emergency_stop_reset', 'system:all', 'HIGH', 'SUCCESS');
    res.json({
      success: true,
      message: 'Emergency STOP cleared. System resumed normal operation.',
      emergencyStopActive: false
    });
  });

  // Pre-authorization toggle
  router.post('/permissions/pre-authorize', requireRole('admin'), validateBody(PreAuthorizeSchema), (req, res) => {
    const { scope, enabled } = req.body;

    if (enabled) {
      state.permissionEngine.grantPreAuthorization(scope);
    } else {
      state.permissionEngine.revokePreAuthorization(scope);
    }

    state.persistence.savePreAuthorizedScopes(state.permissionEngine.getPreAuthorizedScopes());
    state.logAudit(req.auth?.userId || 'user', enabled ? 'permission:grant' : 'permission:revoke', scope, 'MEDIUM', 'SUCCESS');
    res.json({
      success: true,
      preAuthorizedScopes: state.permissionEngine.getPreAuthorizedScopes()
    });
  });

  return router;
}

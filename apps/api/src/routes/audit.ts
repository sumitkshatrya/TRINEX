import { Router } from 'express';
import { AppState } from '../state.js';

export function createAuditRouter(state: AppState): Router {
  const router = Router();

  // List audit logs
  router.get('/audit', (req, res) => {
    res.json({
      success: true,
      count: state.auditLogs.length,
      auditLogs: state.auditLogs
    });
  });

  return router;
}

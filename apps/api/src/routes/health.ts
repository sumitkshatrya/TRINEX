import { Router } from 'express';
import { AppState } from '../state.js';

export function createHealthRouter(state: AppState): Router {
  const router = Router();

  router.get('/health', (req, res) => {
    res.json({
      status: 'healthy',
      brand: 'DeskPilot AI',
      version: '0.1.0',
      uptime: process.uptime(),
      emergencyStop: state.permissionEngine.isEmergencyStopActive(),
      registeredTools: state.toolRegistry.list().length,
      timestamp: new Date().toISOString()
    });
  });

  return router;
}

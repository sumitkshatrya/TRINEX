import { Router } from 'express';
import { AppState } from '../state.js';
import { apiMetrics } from '../middleware/request-telemetry.js';

let isShuttingDown = false;
let wsClientCountProvider: (() => number) | null = null;

export function setShuttingDown(val: boolean) {
  isShuttingDown = val;
}

export function setWsClientCountProvider(fn: () => number) {
  wsClientCountProvider = fn;
}

export function createHealthRouter(state: AppState): Router {
  const router = Router();

  // Comprehensive System Diagnostics
  router.get('/health', (req, res) => {
    const memUsage = process.memoryUsage();
    const allMissions = state.missionEngine.listMissions();
    const activeMissionsCount = allMissions.filter(
      (m) =>
        m.status === 'planning' ||
        m.status === 'executing' ||
        m.status === 'awaiting_approval' ||
        m.status === 'verifying'
    ).length;

    res.json({
      status: 'healthy',
      brand: 'TRINEX AI',
      version: '0.1.0',
      nodeVersion: process.version,
      platform: process.platform,
      executionMode: process.platform === 'win32' ? 'local_desktop' : 'cloud_global',
      uptimeSeconds: Math.floor(process.uptime()),
      emergencyStop: state.permissionEngine.isEmergencyStopActive(),
      registeredToolsCount: state.toolRegistry.list().length,
      activeMissionsCount,
      totalMissionsCount: allMissions.length,
      wsConnectedClients: wsClientCountProvider ? wsClientCountProvider() : 0,
      metrics: apiMetrics.getSnapshot(),
      memory: {
        heapUsedMb: Math.round((memUsage.heapUsed / (1024 * 1024)) * 100) / 100,
        heapTotalMb: Math.round((memUsage.heapTotal / (1024 * 1024)) * 100) / 100,
        rssMb: Math.round((memUsage.rss / (1024 * 1024)) * 100) / 100
      },
      timestamp: new Date().toISOString()
    });
  });

  // Observability & Performance Metrics Endpoint
  router.get('/metrics', (req, res) => {
    const memUsage = process.memoryUsage();
    res.json({
      success: true,
      uptimeSeconds: Math.floor(process.uptime()),
      wsConnectedClients: wsClientCountProvider ? wsClientCountProvider() : 0,
      requests: apiMetrics.getSnapshot(),
      memory: {
        heapUsedMb: Math.round((memUsage.heapUsed / (1024 * 1024)) * 100) / 100,
        rssMb: Math.round((memUsage.rss / (1024 * 1024)) * 100) / 100
      },
      timestamp: new Date().toISOString()
    });
  });

  // Kubernetes / Cloud Liveness Probe
  router.get('/health/liveness', (req, res) => {
    res.json({ status: 'alive', timestamp: new Date().toISOString() });
  });

  // Kubernetes / Cloud Readiness Probe
  router.get('/health/readiness', (req, res) => {
    if (isShuttingDown) {
      return res.status(503).json({ status: 'terminating', message: 'Server is gracefully shutting down' });
    }
    const isStoreAccessible = Boolean(state.persistence.getData());
    if (!isStoreAccessible) {
      return res.status(503).json({ status: 'not_ready', error: 'Persistence storage not accessible' });
    }
    res.json({ status: 'ready', timestamp: new Date().toISOString() });
  });

  return router;
}

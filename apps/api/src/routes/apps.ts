import { Router } from 'express';
import { AppState } from '../state.js';

export function createAppsRouter(state: AppState): Router {
  const router = Router();

  // List or discover apps
  router.get('/apps', async (req, res) => {
    try {
      const force = req.query.refresh === 'true';
      const apps = await state.appScanner.scan(force);

      // Sync into Context Graph
      for (const app of apps) {
        state.contextGraph.addNode({
          id: app.id,
          type: 'application',
          name: app.name,
          path: app.executablePath,
          source: app.source,
          isAuthorized: app.isAuthorized ?? true,
          metadata: {
            aliases: app.aliases,
            publisher: app.publisher,
            version: app.version
          }
        });
      }

      state.logAudit('user', 'apps:discover', 'system:apps', 'LOW', 'SUCCESS', { count: apps.length });
      res.json({ success: true, count: apps.length, apps });
    } catch (err: any) {
      state.logAudit('user', 'apps:discover', 'system:apps', 'LOW', 'FAILURE', { error: err.message });
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Search apps
  router.get('/apps/search', async (req, res) => {
    const q = String(req.query.q || '').toLowerCase().trim();
    const apps = await state.appScanner.scan(false);
    const matches = apps.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.aliases.some((alias) => alias.toLowerCase().includes(q))
    );
    res.json({ success: true, count: matches.length, matches });
  });

  // List running processes
  router.get('/apps/processes', async (req, res) => {
    try {
      const processes = await state.processManager.listRunningProcesses();
      res.json({ success: true, count: processes.length, processes });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Directly launch an app through local agent and verify
  router.post('/apps/launch', async (req, res) => {
    const { appNameOrPath, args } = req.body;
    if (!appNameOrPath) {
      return res.status(400).json({ success: false, error: 'appNameOrPath is required' });
    }

    try {
      const execResult = await state.toolRegistry.execute(
        'windows.launch_app',
        { appNameOrPath, args: args || [] },
        { missionId: 'manual_launch', stepId: 'step_manual', caller: 'user', confirmedByHuman: true },
        state.permissionEngine
      );

      state.logAudit(
        'user',
        'apps:launch',
        appNameOrPath,
        'LOW',
        execResult.success ? 'SUCCESS' : 'FAILURE',
        { output: execResult.output, error: execResult.error }
      );

      res.json(execResult);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
}

import { Router } from 'express';
import { z } from 'zod';
import { AppState } from '../state.js';
import { validateBody, validateQuery } from '../middleware/validation.js';
import { requireRole } from '../middleware/auth.js';

const LaunchAppSchema = z.object({
  appNameOrPath: z.string().min(1, 'appNameOrPath must be a non-empty string').max(512),
  args: z.array(z.string().max(1024)).max(20).optional(),
  confirmedByHuman: z.boolean().optional().default(false)
});

const AppsQuerySchema = z.object({
  refresh: z.enum(['true', 'false']).optional(),
  q: z.string().max(120).optional()
});

export function createAppsRouter(state: AppState): Router {
  const router = Router();

  // List or discover apps
  router.get('/apps', validateQuery(AppsQuerySchema), async (req, res) => {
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

      state.logAudit(req.auth?.userId || 'user', 'apps:discover', 'system:apps', 'LOW', 'SUCCESS', {
        count: apps.length
      });
      res.json({ success: true, count: apps.length, apps });
    } catch (err: any) {
      state.logAudit(req.auth?.userId || 'user', 'apps:discover', 'system:apps', 'LOW', 'FAILURE', {
        error: err.message
      });
      res.status(500).json({ success: false, error: 'Failed to discover applications' });
    }
  });

  // Search apps
  router.get('/apps/search', validateQuery(AppsQuerySchema), async (req, res) => {
    try {
      const q = String(req.query.q || '').slice(0, 120).toLowerCase().trim();
      const apps = await state.appScanner.scan(false);
      const matches = apps.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.aliases.some((alias) => alias.toLowerCase().includes(q))
      );
      res.json({ success: true, count: matches.length, matches });
    } catch {
      res.status(500).json({ success: false, error: 'Failed to search applications' });
    }
  });

  // List running processes
  router.get('/apps/processes', async (req, res) => {
    try {
      const processes = await state.processManager.listRunningProcesses();
      res.json({ success: true, count: processes.length, processes });
    } catch {
      res.status(500).json({ success: false, error: 'Failed to enumerate running processes' });
    }
  });

  // Launch an app through PermissionEngine (never hardcodes confirmedByHuman: true)
  router.post(
    '/apps/launch',
    requireRole('operator'),
    validateBody(LaunchAppSchema),
    async (req, res) => {
      const { appNameOrPath, args, confirmedByHuman } = req.body;
      const trimmedApp = appNameOrPath.trim();
      const isUrl = /^https?:\/\//i.test(trimmedApp);
      if (/[\r\n\0\x00-\x1f]/.test(trimmedApp) || (!isUrl && /[;&|><`$]/.test(trimmedApp))) {
        return res.status(400).json({
          success: false,
          error: 'Security violation: appNameOrPath contains illegal shell characters'
        });
      }
      if (Array.isArray(args) && args.some((a) => /[\r\n\0\x00-\x1f]/.test(String(a)))) {
        return res.status(400).json({
          success: false,
          error: 'Security violation: Launch arguments contain illegal control characters'
        });
      }

      try {
        const sanitizedArgs = Array.isArray(args) ? args.map((a) => String(a)) : [];
        const execResult = await state.toolRegistry.execute(
          'windows.launch_app',
          { appNameOrPath: trimmedApp, args: sanitizedArgs },
          {
            missionId: 'manual_launch',
            stepId: 'step_manual',
            caller: req.auth?.userId || 'user',
            confirmedByHuman: Boolean(confirmedByHuman)
          },
          state.permissionEngine
        );

        state.logAudit(
          req.auth?.userId || 'user',
          'apps:launch',
          trimmedApp,
          'LOW',
          execResult.success ? 'SUCCESS' : 'FAILURE',
          { output: execResult.output, error: execResult.error }
        );

        if (!execResult.success) {
          const isPermissionDenied =
            state.permissionEngine.isEmergencyStopActive() ||
            execResult.evidence?.requiresApproval !== undefined;
          return res.status(isPermissionDenied ? 403 : 422).json(execResult);
        }

        res.json(execResult);
      } catch {
        res.status(500).json({ success: false, error: 'Failed to launch application' });
      }
    }
  );

  return router;
}

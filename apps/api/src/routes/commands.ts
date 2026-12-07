import { Router } from 'express';
import { z } from 'zod';
import { CommandSourceSchema } from '@deskpilot/shared-types';
import { AppState } from '../state.js';
import { validateBody, validateParams } from '../middleware/validation.js';
import { requireRole } from '../middleware/auth.js';

const ExecuteCommandSchema = z.object({
  input: z.string().min(1, 'Command input cannot be empty').max(3000),
  source: CommandSourceSchema.default('execute_button'),
  userId: z.string().min(1).max(64).optional(),
  sessionId: z.string().max(128).optional(),
  confirmedByHuman: z.boolean().optional().default(false),
  clientHandledActions: z
    .array(
      z.object({
        url: z.string().url().max(2048),
        opened: z.boolean(),
        popupBlocked: z.boolean().optional(),
        via: z.enum(['electron_native', 'window_open']).optional()
      })
    )
    .optional()
});

const VerifyClientSchema = z.object({
  url: z.string().min(1).max(2048),
  opened: z.boolean(),
  popupBlocked: z.boolean().optional(),
  error: z.string().max(500).optional()
});

const CommandIdParamSchema = z.object({
  commandId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid commandId')
});

export function createCommandsRouter(state: AppState): Router {
  const router = Router();

  router.post(
    '/commands/execute',
    requireRole('operator'),
    validateBody(ExecuteCommandSchema),
    async (req, res) => {
      try {
        const result = await state.commandOrchestrator.execute({
          ...req.body,
          userId: req.auth?.authenticated
            ? req.auth.userId
            : req.body.userId || req.auth?.userId || 'default',
          callerRole: req.auth?.role || 'operator'
        });
        const statusCode =
          result.status === 'denied'
            ? 403
            : result.status === 'failed'
            ? 422
            : 200;
        res.status(statusCode).json({
          success: result.status !== 'failed' && result.status !== 'denied',
          command: result,
          mission: result.missionId ? state.missionEngine.getMission(result.missionId) || null : null
        });
      } catch (err: any) {
        res.status(500).json({
          success: false,
          error: 'Command execution failed'
        });
      }
    }
  );

  router.post(
    '/commands/:commandId/verify-client',
    requireRole('operator'),
    validateParams(CommandIdParamSchema),
    validateBody(VerifyClientSchema),
    (req, res) => {
      const enforceOwnership = Boolean(req.auth?.authenticated && req.auth.role !== 'admin');
      const updated = state.commandOrchestrator.verifyClientOutcome(
        String(req.params.commandId),
        req.body,
        req.auth?.userId || 'default',
        enforceOwnership
      );
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Command record not found' });
      }
      res.json({ success: true, command: updated });
    }
  );

  router.get('/commands/history', (req, res) => {
    const limit = Number(req.query.limit) || 50;
    const scopedUserId =
      req.auth?.authenticated && req.auth.role !== 'admin' ? req.auth.userId : undefined;
    const history = state.commandOrchestrator.getHistory(limit, scopedUserId);
    res.json({ success: true, count: history.length, commands: history });
  });

  router.get('/commands/memory', (req, res) => {
    const isScopedUser = Boolean(req.auth?.authenticated && req.auth.role !== 'admin');
    const userId = isScopedUser
      ? req.auth!.userId
      : typeof req.query.userId === 'string' && req.query.userId.trim()
      ? req.query.userId.trim()
      : req.auth?.userId || 'default';
    const turns = state.commandOrchestrator.getConversationMemory(userId);
    res.json({ success: true, count: turns.length, turns });
  });

  return router;
}

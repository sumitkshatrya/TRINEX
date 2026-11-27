import { Router } from 'express';
import { z } from 'zod';
import { AppState } from '../state.js';
import { validateBody } from '../middleware/validation.js';

const ExecuteToolSchema = z.object({
  parameters: z.record(z.any()).optional().default({}),
  confirmedByHuman: z.boolean().optional().default(false)
});

export function createToolsRouter(state: AppState): Router {
  const router = Router();

  // List all registered tools
  router.get('/tools', (req, res) => {
    const tools = state.toolRegistry.list();
    res.json({ success: true, count: tools.length, tools });
  });

  // Execute a tool directly with safety validation
  router.post('/tools/:id/execute', validateBody(ExecuteToolSchema), async (req, res) => {
    const toolId = String(req.params.id);
    if (!state.toolRegistry.has(toolId)) {
      return res.status(404).json({
        success: false,
        error: `Tool '${toolId}' not found in registry`
      });
    }

    const { parameters, confirmedByHuman } = req.body;

    try {
      const result = await state.toolRegistry.execute(
        toolId,
        parameters || {},
        {
          missionId: 'direct_call',
          stepId: 'direct_step',
          caller: 'user',
          confirmedByHuman: Boolean(confirmedByHuman)
        },
        state.permissionEngine
      );

      state.logAudit(
        'user',
        'tool:direct_execute',
        toolId,
        'MEDIUM',
        result.success ? 'SUCCESS' : 'FAILURE',
        { parameters, error: result.error }
      );

      if (!result.success) {
        const isPermissionDenied =
          state.permissionEngine.isEmergencyStopActive() ||
          result.evidence?.requiresApproval !== undefined;
        return res.status(isPermissionDenied ? 403 : 422).json(result);
      }

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
}

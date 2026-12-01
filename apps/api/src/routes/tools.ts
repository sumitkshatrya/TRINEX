import { Router } from 'express';
import { z } from 'zod';
import { AppState } from '../state.js';
import { validateBody, validateParams } from '../middleware/validation.js';
import { requireRole } from '../middleware/auth.js';

const ExecuteToolSchema = z.object({
  parameters: z.record(z.any()).optional().default({}),
  confirmedByHuman: z.boolean().optional().default(false)
});

const ToolIdParamSchema = z.object({
  id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9._-]+$/, 'Invalid tool ID')
});

export function createToolsRouter(state: AppState): Router {
  const router = Router();

  // List all registered tools
  router.get('/tools', (req, res) => {
    const tools = state.toolRegistry.list();
    res.json({ success: true, count: tools.length, tools });
  });

  // Execute a tool directly with safety validation
  router.post(
    '/tools/:id/execute',
    requireRole('operator'),
    validateParams(ToolIdParamSchema),
    validateBody(ExecuteToolSchema),
    async (req, res) => {
      const toolId = String(req.params.id);
      if (!state.toolRegistry.has(toolId)) {
        return res.status(404).json({
          success: false,
          error: `Tool '${toolId}' not found in registry`
        });
      }

      const { parameters, confirmedByHuman } = req.body;
      const toolDef = state.toolRegistry.get(toolId)!.definition;
      if (
        (toolDef.riskLevel === 'HIGH' || toolDef.riskLevel === 'CRITICAL') &&
        !confirmedByHuman
      ) {
        return res.status(403).json({
          success: false,
          error: `Tool '${toolId}' has ${toolDef.riskLevel} risk and requires explicit human confirmation (confirmedByHuman: true).`,
          evidence: { requiresApproval: true, riskLevel: toolDef.riskLevel }
        });
      }

      try {
        const result = await state.toolRegistry.execute(
          toolId,
          parameters || {},
          {
            missionId: 'direct_call',
            stepId: 'direct_step',
            caller: req.auth?.userId || 'user',
            confirmedByHuman: Boolean(confirmedByHuman)
          },
          state.permissionEngine
        );

        state.logAudit(
          req.auth?.userId || 'user',
          'tool:direct_execute',
          toolId,
          toolDef.riskLevel,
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
      } catch {
        res.status(500).json({ success: false, error: 'Tool execution failed' });
      }
    }
  );

  return router;
}

import { Router } from 'express';
import { AppState } from '../state.js';

export function createToolsRouter(state: AppState): Router {
  const router = Router();

  // List all registered tools
  router.get('/tools', (req, res) => {
    const tools = state.toolRegistry.list();
    res.json({ success: true, count: tools.length, tools });
  });

  // Execute a tool directly with safety validation
  router.post('/tools/:id/execute', async (req, res) => {
    const toolId = req.params.id;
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

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
}

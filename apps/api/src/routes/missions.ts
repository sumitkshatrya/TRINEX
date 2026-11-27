import { Router } from 'express';
import { z } from 'zod';
import { AppState } from '../state.js';
import { MissionPlanner } from '../planner.js';
import { validateBody } from '../middleware/validation.js';

const CreateMissionSchema = z.object({
  prompt: z.string().min(1, 'Prompt cannot be empty').max(3000, 'Prompt exceeds maximum length of 3000 characters'),
  autoStart: z.boolean().optional()
});

const StepActionSchema = z.object({
  stepId: z.string().min(1, 'stepId is required'),
  reason: z.string().optional()
});

const CancelMissionSchema = z.object({
  reason: z.string().optional()
});

export function createMissionsRouter(state: AppState): Router {
  const router = Router();
  const planner = new MissionPlanner(state);

  // List missions
  router.get('/missions', (req, res) => {
    const list = state.missionEngine.listMissions();
    res.json({ success: true, count: list.length, missions: list });
  });

  // Create new mission from natural language prompt
  router.post('/missions', validateBody(CreateMissionSchema), async (req, res) => {
    const { prompt, autoStart } = req.body;

    try {
      const draft = await planner.plan(prompt);
      const mission = state.missionEngine.createMission(
        prompt,
        draft.interpretedIntent,
        draft.expectedOutcome,
        draft.steps,
        draft.overallRiskLevel
      );

      state.logAudit('user', 'mission:create', mission.id, mission.overallRiskLevel, 'SUCCESS', {
        intent: draft.interpretedIntent,
        stepCount: draft.steps.length
      });

      if (autoStart) {
        // Run asynchronously without blocking response
        state.missionEngine.runMission(mission.id, 'user').catch((err) => {
          console.error(`Error running mission ${mission.id}:`, err);
        });
      }

      res.status(201).json({ success: true, mission });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Get single mission
  router.get('/missions/:id', (req, res) => {
    const missionId = String(req.params.id);
    const mission = state.missionEngine.getMission(missionId);
    if (!mission) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }
    res.json({ success: true, mission });
  });

  // Run or resume mission
  router.post('/missions/:id/run', async (req, res) => {
    const missionId = String(req.params.id);
    const mission = state.missionEngine.getMission(missionId);
    if (!mission) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }

    try {
      const updated = await state.missionEngine.runMission(missionId, 'user');
      res.json({ success: true, mission: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Cancel mission
  router.post('/missions/:id/cancel', validateBody(CancelMissionSchema), (req, res) => {
    const { reason } = req.body;
    const missionId = String(req.params.id);
    const cancelled = state.missionEngine.cancelMission(missionId, reason || 'Cancelled via API');
    if (!cancelled) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }
    state.logAudit('user', 'mission:cancel', missionId, 'LOW', 'CANCELLED', { reason });
    res.json({ success: true, mission: cancelled });
  });

  // Approve pending step
  router.post('/missions/:id/approve', validateBody(StepActionSchema), async (req, res) => {
    const { stepId } = req.body;
    const missionId = String(req.params.id);
    const mission = state.missionEngine.getMission(missionId);
    if (!mission) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }
    if (!mission.steps.some((s) => s.id === stepId)) {
      return res.status(404).json({ success: false, error: `Step '${stepId}' not found` });
    }

    try {
      const resumed = await state.missionEngine.approveStepAndResume(missionId, stepId, 'user');
      state.logAudit('user', 'mission:approve_step', `${missionId}:${stepId}`, 'MEDIUM', 'SUCCESS');
      res.json({ success: true, mission: resumed });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Reject pending step
  router.post('/missions/:id/reject', validateBody(StepActionSchema), (req, res) => {
    const { stepId, reason } = req.body;
    const missionId = String(req.params.id);
    const mission = state.missionEngine.getMission(missionId);
    if (!mission) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }
    if (!mission.steps.some((s) => s.id === stepId)) {
      return res.status(404).json({ success: false, error: `Step '${stepId}' not found` });
    }

    try {
      const rejected = state.missionEngine.rejectStep(missionId, stepId, reason);
      state.logAudit('user', 'mission:reject_step', `${missionId}:${stepId}`, 'MEDIUM', 'DENIED', { reason });
      res.json({ success: true, mission: rejected });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Get mission evidence (Proof of Work)
  router.get('/missions/:id/evidence', (req, res) => {
    const missionId = String(req.params.id);
    const mission = state.missionEngine.getMission(missionId);
    if (!mission) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }
    res.json({
      success: true,
      missionId: mission.id,
      status: mission.status,
      evidence: mission.evidence || null,
      stepsEvidence: mission.steps.map((s) => ({
        stepId: s.id,
        title: s.title,
        toolId: s.toolId,
        status: s.status,
        result: s.result,
        evidence: s.evidence
      }))
    });
  });

  // Delete single mission
  router.delete('/missions/:id', (req, res) => {
    const id = String(req.params.id);
    const deleted = state.missionEngine.deleteMission(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }
    state.logAudit('user', 'mission:delete', id, 'LOW', 'SUCCESS', { id });
    res.json({ success: true, message: `Mission ${id} deleted` });
  });

  // Clear all missions
  router.delete('/missions', (req, res) => {
    const count = state.missionEngine.clearAllMissions();
    state.logAudit('user', 'mission:clear_all', 'all', 'MEDIUM', 'SUCCESS', { deletedCount: count });
    res.json({ success: true, message: `Cleared ${count} missions`, deletedCount: count });
  });

  return router;
}

import { Router } from 'express';
import { z } from 'zod';
import { AppState } from '../state.js';
import { MissionPlanner } from '../planner.js';
import { validateBody, validateParams } from '../middleware/validation.js';
import { requireRole } from '../middleware/auth.js';

const CreateMissionSchema = z.object({
  prompt: z.string().min(1, 'Prompt cannot be empty').max(3000, 'Prompt exceeds maximum length of 3000 characters'),
  autoStart: z.boolean().optional()
});

const StepActionSchema = z.object({
  stepId: z.string().min(1, 'stepId is required').max(128),
  reason: z.string().max(500).optional()
});

const CancelMissionSchema = z.object({
  reason: z.string().max(500).optional()
});

const MissionIdParamSchema = z.object({
  id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid mission ID format')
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
  router.post('/missions', requireRole('operator'), validateBody(CreateMissionSchema), async (req, res) => {
    const { prompt, autoStart } = req.body;
    const actor = req.auth?.userId || 'user';

    try {
      const draft = await planner.plan(prompt, actor);
      const mission = state.missionEngine.createMission(
        prompt,
        draft.interpretedIntent,
        draft.expectedOutcome,
        draft.steps,
        draft.overallRiskLevel
      );

      state.logAudit(actor, 'mission:create', mission.id, mission.overallRiskLevel, 'SUCCESS', {
        intent: draft.interpretedIntent,
        stepCount: draft.steps.length
      });

      if (autoStart) {
        // Run asynchronously without blocking response
        state.missionEngine.runMission(mission.id, actor).catch((err) => {
          console.error(`Error running mission ${mission.id}:`, err);
        });
      }

      res.status(201).json({ success: true, mission });
    } catch {
      res.status(500).json({ success: false, error: 'Failed to plan mission' });
    }
  });

  // Get single mission
  router.get('/missions/:id', validateParams(MissionIdParamSchema), (req, res) => {
    const missionId = String(req.params.id);
    const mission = state.missionEngine.getMission(missionId);
    if (!mission) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }
    res.json({ success: true, mission });
  });

  // Run or resume mission
  router.post('/missions/:id/run', requireRole('operator'), validateParams(MissionIdParamSchema), async (req, res) => {
    const missionId = String(req.params.id);
    const mission = state.missionEngine.getMission(missionId);
    if (!mission) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }

    try {
      const updated = await state.missionEngine.runMission(missionId, req.auth?.userId || 'user');
      res.json({ success: true, mission: updated });
    } catch {
      res.status(500).json({ success: false, error: 'Failed to execute mission' });
    }
  });

  // Cancel mission
  router.post(
    '/missions/:id/cancel',
    requireRole('operator'),
    validateParams(MissionIdParamSchema),
    validateBody(CancelMissionSchema),
    (req, res) => {
      const { reason } = req.body;
      const missionId = String(req.params.id);
      const cancelled = state.missionEngine.cancelMission(missionId, reason || 'Cancelled via API');
      if (!cancelled) {
        return res.status(404).json({ success: false, error: 'Mission not found' });
      }
      state.logAudit(req.auth?.userId || 'user', 'mission:cancel', missionId, 'LOW', 'CANCELLED', { reason });
      res.json({ success: true, mission: cancelled });
    }
  );

  // Approve pending step
  router.post(
    '/missions/:id/approve',
    requireRole('admin'),
    validateParams(MissionIdParamSchema),
    validateBody(StepActionSchema),
    async (req, res) => {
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
        const resumed = await state.missionEngine.approveStepAndResume(
          missionId,
          stepId,
          req.auth?.userId || 'user'
        );
        state.logAudit(
          req.auth?.userId || 'user',
          'mission:approve_step',
          `${missionId}:${stepId}`,
          'MEDIUM',
          'SUCCESS'
        );
        res.json({ success: true, mission: resumed });
      } catch {
        res.status(500).json({ success: false, error: 'Failed to approve step' });
      }
    }
  );

  // Reject pending step
  router.post(
    '/missions/:id/reject',
    requireRole('operator'),
    validateParams(MissionIdParamSchema),
    validateBody(StepActionSchema),
    (req, res) => {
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
        state.logAudit(
          req.auth?.userId || 'user',
          'mission:reject_step',
          `${missionId}:${stepId}`,
          'MEDIUM',
          'DENIED',
          { reason }
        );
        res.json({ success: true, mission: rejected });
      } catch {
        res.status(500).json({ success: false, error: 'Failed to reject step' });
      }
    }
  );

  // Get mission evidence (Proof of Work)
  router.get('/missions/:id/evidence', validateParams(MissionIdParamSchema), (req, res) => {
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
  router.delete('/missions/:id', requireRole('operator'), validateParams(MissionIdParamSchema), (req, res) => {
    const id = String(req.params.id);
    const deleted = state.missionEngine.deleteMission(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Mission not found' });
    }
    state.logAudit(req.auth?.userId || 'user', 'mission:delete', id, 'LOW', 'SUCCESS', { id });
    res.json({ success: true, message: `Mission ${id} deleted` });
  });

  // Clear all missions
  router.delete('/missions', requireRole('admin'), (req, res) => {
    const count = state.missionEngine.clearAllMissions();
    state.logAudit(req.auth?.userId || 'user', 'mission:clear_all', 'all', 'MEDIUM', 'SUCCESS', {
      deletedCount: count
    });
    res.json({ success: true, message: `Cleared ${count} missions`, deletedCount: count });
  });

  return router;
}

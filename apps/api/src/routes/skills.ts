import express from 'express';
import { z } from 'zod';
import { AppState } from '../state.js';
import { SkillDefinition, SkillDefinitionSchema } from '@deskpilot/shared-types';
import { validateBody, validateParams } from '../middleware/validation.js';
import { requireRole } from '../middleware/auth.js';

const MarketplaceInstallSchema = z.object({
  marketplaceSkillId: z.string().min(1, 'marketplaceSkillId is required').max(128),
  skill: SkillDefinitionSchema
});

const SkillIdParamSchema = z.object({
  id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid skill ID')
});

export function createSkillsRouter(state: AppState): express.Router {
  const router = express.Router();

  // 1. List All Active Skills
  router.get('/skills', (req, res) => {
    res.json({
      success: true,
      skills: state.skills
    });
  });

  // 2. Install Skill from Marketplace (registered before :id parameterized routes)
  router.post('/skills/marketplace/install', requireRole('operator'), validateBody(MarketplaceInstallSchema), (req, res) => {
    try {
      const { marketplaceSkillId, skill } = req.body as z.infer<typeof MarketplaceInstallSchema>;

      const existingIdx = state.skills.findIndex((s) => s.id === skill.id);
      if (existingIdx >= 0) {
        state.skills[existingIdx] = skill;
      } else {
        state.skills.unshift(skill);
      }

      state.registerSkillAsTool(skill);
      state.persistence.saveSkills(state.skills);

      const installed = state.persistence.getData().installedMarketplaceSkillIds;
      if (!installed.includes(marketplaceSkillId)) {
        installed.push(marketplaceSkillId);
        state.persistence.saveInstalledMarketplaceSkillIds(installed);
      }

      state.logAudit(req.auth?.userId || 'user', 'INSTALL_MARKETPLACE_SKILL', marketplaceSkillId, skill.riskLevel, 'SUCCESS');

      res.json({
        success: true,
        skill,
        installedMarketplaceSkillIds: installed
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3. Get Single Skill
  router.get('/skills/:id', validateParams(SkillIdParamSchema), (req, res) => {
    const skill = state.skills.find((s) => s.id === req.params.id);
    if (!skill) {
      return res.status(404).json({ success: false, error: 'Skill not found' });
    }
    res.json({ success: true, skill });
  });

  // 3. Create or Update Custom Skill
  router.post('/skills', requireRole('operator'), (req, res) => {
    try {
      const parsed = SkillDefinitionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: 'Invalid skill definition schema',
          details: parsed.error.format()
        });
      }

      const newSkill: SkillDefinition = parsed.data;

      // Check if skill already exists
      const existingIdx = state.skills.findIndex((s) => s.id === newSkill.id);
      if (existingIdx >= 0) {
        state.skills[existingIdx] = newSkill;
      } else {
        state.skills.unshift(newSkill);
      }

      // Register composite tool in ToolRegistry
      state.registerSkillAsTool(newSkill);

      // Persist to disk
      state.persistence.saveSkills(state.skills);

      state.logAudit(req.auth?.userId || 'user', 'CREATE_SKILL', newSkill.id, newSkill.riskLevel, 'SUCCESS', {
        skillName: newSkill.name,
        stepsCount: newSkill.steps.length
      });

      res.status(201).json({
        success: true,
        skill: newSkill
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 4. Run / Trigger Skill Execution
  router.post('/skills/:id/run', requireRole('operator'), validateParams(SkillIdParamSchema), async (req, res) => {
    try {
      const skill = state.skills.find((s) => s.id === req.params.id);
      if (!skill) {
        return res.status(404).json({ success: false, error: `Skill '${req.params.id}' not found` });
      }

      const stepsData = skill.steps.map((st, idx) => ({
        id: `step_${st.id || idx + 1}`,
        title: st.name,
        description: st.description,
        toolId: st.toolId,
        parameters: st.parameterTemplate || {},
        riskLevel: skill.riskLevel,
        dependencies: idx > 0 ? [`step_${skill.steps[idx - 1]!.id || idx}`] : []
      }));

      const mission = state.missionEngine.createMission(
        `Execute Skill: ${skill.name}`,
        `Orchestrate automated pipeline for skill "${skill.name}"`,
        `Complete all ${skill.steps.length} workflow steps safely`,
        stepsData,
        skill.riskLevel
      );

      // Run mission asynchronously in background
      state.missionEngine.runMission(mission.id).catch((err) => {
        console.error(`[SkillsRouter] Background execution failed for ${mission.id}:`, err);
      });

      state.logAudit(req.auth?.userId || 'user', 'RUN_SKILL', skill.id, skill.riskLevel, 'SUCCESS', {
        missionId: mission.id,
        skillName: skill.name
      });

      res.json({
        success: true,
        missionId: mission.id,
        mission
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5. Delete Skill
  router.delete('/skills/:id', requireRole('operator'), validateParams(SkillIdParamSchema), (req, res) => {
    try {
      const targetId = String(req.params.id);
      const initialCount = state.skills.length;
      state.skills = state.skills.filter((s) => s.id !== targetId);

      if (state.skills.length === initialCount) {
        return res.status(404).json({ success: false, error: 'Skill not found' });
      }

      state.toolRegistry.unregister(`skill.${targetId}`);
      state.persistence.saveSkills(state.skills);

      state.logAudit(req.auth?.userId || 'user', 'DELETE_SKILL', targetId, 'LOW', 'SUCCESS');

      res.json({
        success: true,
        message: `Skill ${targetId} removed successfully`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
}

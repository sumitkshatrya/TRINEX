import { Router } from 'express';
import { z } from 'zod';
import { MarketAnalyzer, CodeEvolver } from '@deskpilot/architect-agent';
import { WebResearcher } from '@deskpilot/researcher-agent';
import { AppState } from '../state.js';
import { validateBody, validateQuery } from '../middleware/validation.js';
import { requireRole } from '../middleware/auth.js';

const EvolveFeatureSchema = z.object({
  featureName: z.string().min(1, 'featureName cannot be empty').max(200),
  description: z.string().min(1, 'description cannot be empty').max(2000),
  targetFiles: z.array(z.string().max(300)).max(50).optional()
});

const ResearchQuerySchema = z.object({
  query: z.string().max(300).optional()
});

export function createAdvisorRouter(state: AppState): Router {
  const router = Router();
  const analyzer = new MarketAnalyzer();
  const evolver = new CodeEvolver();
  const researcher = new WebResearcher();

  // 1. Analyze Market Demand & Benchmark against 2026 commercial frontier
  router.get('/advisor/analyze', async (req, res) => {
    try {
      const benchmark = await analyzer.analyze();
      state.logAudit(req.auth?.userId || 'user', 'advisor:analyze_market', 'system', 'LOW', 'SUCCESS', {
        overallScore: benchmark.overallScore,
        maturity: benchmark.marketMaturity
      });

      res.json({
        success: true,
        benchmark
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2. Autonomous Feature Evolution
  router.post('/advisor/evolve', requireRole('admin'), validateBody(EvolveFeatureSchema), async (req, res) => {
    const { featureName, description, targetFiles } = req.body;

    if (state.permissionEngine.isEmergencyStopActive()) {
      state.logAudit(req.auth?.userId || 'user', 'advisor:evolve_project', featureName, 'MEDIUM', 'INTERCEPTED', {
        reason: state.permissionEngine.getEmergencyStopReason()
      });
      return res.status(403).json({
        success: false,
        error: `Action blocked: Emergency STOP is active (${state.permissionEngine.getEmergencyStopReason() || 'Halted'})`
      });
    }

    try {
      const result = await evolver.evolve({
        featureName,
        description,
        category: 'MarketEvolution',
        targetFiles: Array.isArray(targetFiles) ? targetFiles : [],
        expectedImpact: 'Commercial standard upgrade'
      });

      state.logAudit(req.auth?.userId || 'user', 'advisor:evolve_project', featureName, 'MEDIUM', 'SUCCESS', {
        appliedChanges: result.appliedChanges
      });

      res.json({
        success: true,
        result
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3. Research Topic & Competitor Capabilities
  router.get('/advisor/research', validateQuery(ResearchQuerySchema), async (req, res) => {
    const query = String(req.query.query || 'AI Agent 2026').trim().slice(0, 300);
    try {
      const topic = await researcher.queryTopic(query);
      res.json({
        success: true,
        topic
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
}

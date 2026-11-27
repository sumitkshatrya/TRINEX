import { Router } from 'express';
import { AppState } from '../state.js';

export function createResourcesRouter(state: AppState): Router {
  const router = Router();

  // Full snapshot of Digital Context Graph
  router.get('/resources', (req, res) => {
    const snapshot = state.contextGraph.getSnapshot();
    res.json({ success: true, ...snapshot });
  });

  // Search resources in Context Graph
  router.get('/resources/search', (req, res) => {
    const q = String(req.query.q || '').slice(0, 200);
    const results = state.contextGraph.search(q);
    res.json({ success: true, count: results.length, results });
  });

  return router;
}

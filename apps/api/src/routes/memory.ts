import { Router } from 'express';
import { z } from 'zod';
import { AppState } from '../state.js';
import { MemoryEntry } from '@deskpilot/shared-types';
import { validateBody } from '../middleware/validation.js';

const CreateMemorySchema = z.object({
  key: z.string().min(1, 'Key is required and cannot be empty'),
  content: z.string().min(1, 'Content is required and cannot be empty'),
  category: z.string().optional()
});

export function createMemoryRouter(state: AppState): Router {
  const router = Router();

  // List memories
  router.get('/memory', (req, res) => {
    res.json({ success: true, count: state.memoryEntries.length, memory: state.memoryEntries });
  });

  // Add memory entry (user-approved)
  router.post('/memory', validateBody(CreateMemorySchema), (req, res) => {
    const { category, key, content } = req.body;

    const entry: MemoryEntry = {
      id: `mem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      category: category || 'preference',
      key,
      content,
      source: 'user_created',
      isUserApproved: true,
      confidenceScore: 1.0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    state.memoryEntries.push(entry);
    state.persistence.saveMemories(state.memoryEntries);
    state.logAudit('user', 'memory:create', key, 'LOW', 'SUCCESS', { category });
    res.status(201).json({ success: true, entry });
  });

  // Delete memory
  router.delete('/memory/:id', (req, res) => {
    const id = req.params.id;
    const index = state.memoryEntries.findIndex((m) => m.id === id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: 'Memory entry not found' });
    }

    const deleted = state.memoryEntries.splice(index, 1)[0];
    state.persistence.saveMemories(state.memoryEntries);
    state.logAudit('user', 'memory:delete', id, 'LOW', 'SUCCESS');
    res.json({ success: true, deleted });
  });

  return router;
}

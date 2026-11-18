import { z } from 'zod';

export const ContextNodeTypeSchema = z.enum([
  'application',
  'process',
  'directory',
  'file',
  'project',
  'git_repository',
  'database_service',
  'skill',
  'device'
]);
export type ContextNodeType = z.infer<typeof ContextNodeTypeSchema>;

export const ContextEdgeTypeSchema = z.enum([
  'contains',
  'runs',
  'connects_to',
  'depends_on',
  'owns',
  'executes_with',
  'manages'
]);
export type ContextEdgeType = z.infer<typeof ContextEdgeTypeSchema>;

export const ContextNodeSchema = z.object({
  id: z.string(),
  type: ContextNodeTypeSchema,
  name: z.string(),
  path: z.string().optional(),
  metadata: z.record(z.any()).default({}),
  source: z.string().default('discovery'),
  isAuthorized: z.boolean().default(true),
  isStale: z.boolean().default(false),
  discoveredAt: z.string().datetime(),
  updatedAt: z.string().datetime()
});
export type ContextNode = z.infer<typeof ContextNodeSchema>;

export const ContextEdgeSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  targetId: z.string(),
  relation: ContextEdgeTypeSchema,
  weight: z.number().default(1.0),
  metadata: z.record(z.any()).default({})
});
export type ContextEdge = z.infer<typeof ContextEdgeSchema>;

export const ContextGraphSnapshotSchema = z.object({
  nodes: z.array(ContextNodeSchema),
  edges: z.array(ContextEdgeSchema),
  timestamp: z.string().datetime()
});
export type ContextGraphSnapshot = z.infer<typeof ContextGraphSnapshotSchema>;

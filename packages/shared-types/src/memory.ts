import { z } from 'zod';

export const MemoryCategorySchema = z.enum([
  'preference',
  'project_context',
  'workflow_rule',
  'environment_fact',
  'user_instruction'
]);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;

export const MemoryEntrySchema = z.object({
  id: z.string(),
  category: MemoryCategorySchema,
  key: z.string(),
  content: z.string(),
  source: z.string().default('user_dialogue'),
  isUserApproved: z.boolean().default(true),
  confidenceScore: z.number().min(0).max(1).default(1.0),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime()
});
export type MemoryEntry = z.infer<typeof MemoryEntrySchema>;

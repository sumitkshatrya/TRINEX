import { z } from 'zod';
import { RiskLevelSchema } from './tool.js';

export const SkillStatusSchema = z.enum([
  'draft',
  'validating',
  'testing',
  'approved',
  'active',
  'disabled'
]);
export type SkillStatus = z.infer<typeof SkillStatusSchema>;

export const SkillStepDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  toolId: z.string(),
  parameterTemplate: z.record(z.any()),
  description: z.string()
});
export type SkillStepDefinition = z.infer<typeof SkillStepDefinitionSchema>;

export const SkillDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  category: z.string(),
  riskLevel: RiskLevelSchema,
  requiredPermissions: z.array(z.string()),
  inputSchema: z.record(z.any()).default({}),
  outputSchema: z.record(z.any()).default({}),
  steps: z.array(SkillStepDefinitionSchema),
  status: SkillStatusSchema.default('draft'),
  author: z.string().default('user'),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime()
});
export type SkillDefinition = z.infer<typeof SkillDefinitionSchema>;

import { z } from 'zod';

export const RiskLevelSchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const ToolCategorySchema = z.enum([
  'desktop',
  'browser',
  'developer',
  'system',
  'filesystem',
  'database',
  'security',
  'voice'
]);
export type ToolCategory = z.infer<typeof ToolCategorySchema>;

export const ToolParameterPropertySchema = z.object({
  type: z.enum(['string', 'number', 'boolean', 'object', 'array']),
  description: z.string(),
  required: z.boolean().default(false),
  default: z.any().optional(),
  enum: z.array(z.string()).optional()
});
export type ToolParameterProperty = z.infer<typeof ToolParameterPropertySchema>;

export const ToolDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: ToolCategorySchema,
  description: z.string(),
  riskLevel: RiskLevelSchema,
  requiredPermissions: z.array(z.string()),
  parameters: z.record(ToolParameterPropertySchema),
  requiredParameterNames: z.array(z.string()).default([]),
  timeoutMs: z.number().default(30000),
  isIdempotent: z.boolean().default(false),
  requiresVerification: z.boolean().default(true)
});
export type ToolDefinition = z.infer<typeof ToolDefinitionSchema>;

export const ToolExecutionContextSchema = z.object({
  missionId: z.string(),
  stepId: z.string(),
  caller: z.string().default('user'),
  confirmedByHuman: z.boolean().default(false),
  workingDirectory: z.string().optional()
});
export type ToolExecutionContext = z.infer<typeof ToolExecutionContextSchema>;

export const ToolExecutionResultSchema = z.object({
  success: z.boolean(),
  output: z.any(),
  error: z.string().optional(),
  evidence: z.record(z.any()).optional(),
  executionTimeMs: z.number(),
  verified: z.boolean().default(false)
});
export type ToolExecutionResult = z.infer<typeof ToolExecutionResultSchema>;

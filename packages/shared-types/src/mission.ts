import { z } from 'zod';
import { RiskLevelSchema, ToolExecutionResultSchema } from './tool.js';

export const MissionStatusSchema = z.enum([
  'idle',
  'planning',
  'awaiting_approval',
  'executing',
  'verifying',
  'completed',
  'failed',
  'cancelled',
  'paused'
]);
export type MissionStatus = z.infer<typeof MissionStatusSchema>;

export const StepStatusSchema = z.enum([
  'pending',
  'running',
  'awaiting_approval',
  'completed',
  'failed',
  'skipped'
]);
export type StepStatus = z.infer<typeof StepStatusSchema>;

export const MissionStepSchema = z.object({
  id: z.string(),
  order: z.number(),
  title: z.string(),
  description: z.string(),
  toolId: z.string(),
  parameters: z.record(z.any()),
  riskLevel: RiskLevelSchema,
  status: StepStatusSchema.default('pending'),
  dependencies: z.array(z.string()).default([]),
  requiresConfirmation: z.boolean().default(false),
  result: ToolExecutionResultSchema.optional(),
  error: z.string().optional(),
  evidence: z.record(z.any()).optional(),
  startedAt: z.string().datetime().optional(),
  completedAt: z.string().datetime().optional()
});
export type MissionStep = z.infer<typeof MissionStepSchema>;

export const MissionEvidenceSchema = z.object({
  actionLog: z.array(z.string()),
  toolsCalled: z.array(z.string()),
  artifactsCreated: z.array(z.string()).default([]),
  verificationDetails: z.record(z.any()).default({}),
  redacted: z.boolean().default(true)
});
export type MissionEvidence = z.infer<typeof MissionEvidenceSchema>;

export const MissionSchema = z.object({
  id: z.string(),
  userPrompt: z.string(),
  interpretedIntent: z.string(),
  expectedOutcome: z.string(),
  status: MissionStatusSchema.default('planning'),
  overallRiskLevel: RiskLevelSchema.default('LOW'),
  steps: z.array(MissionStepSchema),
  currentStepIndex: z.number().default(0),
  evidence: MissionEvidenceSchema.optional(),
  activeApprovalRequestId: z.string().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  completedAt: z.string().datetime().optional(),
  cancellationReason: z.string().optional()
});
export type Mission = z.infer<typeof MissionSchema>;

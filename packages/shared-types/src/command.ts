import { z } from 'zod';
import { RiskLevelSchema } from './tool.js';

export const CommandSourceSchema = z.enum([
  'execute_button',
  'voice',
  'keyboard',
  'ui_action',
  'automation'
]);
export type CommandSource = z.infer<typeof CommandSourceSchema>;

export const CommandIntentCategorySchema = z.enum([
  'browser_navigation',
  'desktop_app_launch',
  'internal_navigation',
  'file_operations',
  'project_inspection',
  'coding_operations',
  'system_diagnostics',
  'mission_execution',
  'voice_conversation',
  'settings_operations'
]);
export type CommandIntentCategory = z.infer<typeof CommandIntentCategorySchema>;

export const CommandStatusSchema = z.enum([
  'pending',
  'awaiting_approval',
  'executing',
  'completed',
  'failed',
  'blocked_popup',
  'denied'
]);
export type CommandStatus = z.infer<typeof CommandStatusSchema>;

export const CommandClientActionSchema = z.object({
  type: z.enum(['open_url', 'navigate_section', 'voice_control', 'settings_update']),
  url: z.string().optional(),
  section: z.string().optional(),
  label: z.string().optional(),
  payload: z.record(z.any()).optional()
});
export type CommandClientAction = z.infer<typeof CommandClientActionSchema>;

export const CommandVerificationEvidenceSchema = z.object({
  verified: z.boolean(),
  method: z.string(),
  details: z.record(z.any()).optional()
});
export type CommandVerificationEvidence = z.infer<typeof CommandVerificationEvidenceSchema>;

export const CommandExecutionResultSchema = z.object({
  commandId: z.string(),
  source: CommandSourceSchema,
  rawInput: z.string(),
  normalizedInput: z.string(),
  intent: CommandIntentCategorySchema,
  riskLevel: RiskLevelSchema,
  status: CommandStatusSchema,
  startedAt: z.string(),
  completedAt: z.string(),
  result: z.record(z.any()).nullable(),
  error: z.string().nullable(),
  verificationEvidence: CommandVerificationEvidenceSchema,
  missionId: z.string().optional(),
  clientActions: z.array(CommandClientActionSchema).default([]),
  spokenResponse: z.string().optional()
});
export type CommandExecutionResult = z.infer<typeof CommandExecutionResultSchema>;

export interface CommandConversationTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  intent?: CommandIntentCategory;
  commandId?: string;
  timestamp: string;
}

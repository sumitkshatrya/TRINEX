import { z } from 'zod';
import { RiskLevelSchema } from './tool.js';

export const AuditOutcomeSchema = z.enum(['SUCCESS', 'FAILURE', 'DENIED', 'CANCELLED', 'INTERCEPTED']);
export type AuditOutcome = z.infer<typeof AuditOutcomeSchema>;

export const AuditLogEntrySchema = z.object({
  id: z.string(),
  timestamp: z.string().datetime(),
  actor: z.string(),
  action: z.string(),
  targetResource: z.string(),
  riskLevel: RiskLevelSchema,
  outcome: AuditOutcomeSchema,
  details: z.record(z.any()).default({}),
  ipAddress: z.string().optional()
});
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

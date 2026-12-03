import { z } from 'zod';
import { RiskLevelSchema } from './tool.js';

export const PermissionScopeSchema = z.enum([
  'apps:discover',
  'apps:launch',
  'apps:manage',
  'files:read',
  'files:write',
  'files:delete',
  'system:diagnostics',
  'system:command',
  'browser:navigate',
  'browser:interact',
  'secrets:generate',
  'secrets:read',
  'secrets:write',
  'database:inspect',
  'database:execute',
  'skills:create',
  'skills:execute',
  'memory:read',
  'memory:write',
  'projects:discover',
  'projects:open',
  'projects:analyze',
  'projects:write',
  'devices:relay'
]);
export type PermissionScope = z.infer<typeof PermissionScopeSchema>;

export const PermissionGrantSchema = z.object({
  scope: PermissionScopeSchema,
  preAuthorized: z.boolean().default(false),
  grantedAt: z.string().datetime(),
  grantedBy: z.string().default('user'),
  expiresAt: z.string().datetime().optional()
});
export type PermissionGrant = z.infer<typeof PermissionGrantSchema>;

export const ApprovalStatusSchema = z.enum(['pending', 'approved', 'rejected', 'expired']);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

export const ApprovalRequestSchema = z.object({
  id: z.string(),
  missionId: z.string(),
  stepId: z.string(),
  toolId: z.string(),
  actionSummary: z.string(),
  riskLevel: RiskLevelSchema,
  requiredPermissions: z.array(z.string()),
  proposedParameters: z.record(z.any()),
  status: ApprovalStatusSchema.default('pending'),
  requestedAt: z.string().datetime(),
  respondedAt: z.string().datetime().optional(),
  respondedBy: z.string().optional()
});
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

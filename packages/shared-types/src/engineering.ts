import { z } from 'zod';

export const TechCategorySchema = z.enum([
  'frontend',
  'backend',
  'mobile',
  'devops',
  'ai_ml',
  'data',
  'cli',
  'database',
  'testing'
]);
export type TechCategory = z.infer<typeof TechCategorySchema>;

export const DetectedTechnologySchema = z.object({
  name: z.string(),
  category: TechCategorySchema,
  language: z.string(),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string()).default([])
});
export type DetectedTechnology = z.infer<typeof DetectedTechnologySchema>;

export const WorkspaceRootSchema = z.object({
  id: z.string(),
  userId: z.string(),
  path: z.string(),
  label: z.string(),
  authorized: z.boolean().default(true),
  isExternalDrive: z.boolean().default(false),
  platform: z.string().default(process.platform),
  addedAt: z.string().datetime()
});
export type WorkspaceRoot = z.infer<typeof WorkspaceRootSchema>;

export const RegisteredDeviceSchema = z.object({
  deviceId: z.string(),
  userId: z.string(),
  deviceName: z.string(),
  platform: z.enum(['win32', 'darwin', 'linux']),
  status: z.enum(['online', 'offline']).default('online'),
  capabilities: z.array(z.string()).default([]),
  lastHeartbeatAt: z.string().datetime(),
  registeredAt: z.string().datetime()
});
export type RegisteredDevice = z.infer<typeof RegisteredDeviceSchema>;

export const UserAccountSchema = z.object({
  userId: z.string(),
  username: z.string(),
  role: z.enum(['admin', 'operator', 'viewer']).default('operator'),
  passwordHash: z.string(),
  passwordSalt: z.string(),
  createdAt: z.string().datetime(),
  lastActiveAt: z.string().datetime()
});
export type UserAccount = z.infer<typeof UserAccountSchema>;

export const DetectedIDESchema = z.object({
  id: z.string(),
  name: z.string(),
  aliases: z.array(z.string()),
  executablePath: z.string(),
  launchCommand: z.string(),
  platform: z.enum(['win32', 'darwin', 'linux']),
  installed: z.boolean(),
  supportedProjectTypes: z.array(z.string()).default([])
});
export type DetectedIDE = z.infer<typeof DetectedIDESchema>;

export const ProjectRecordSchema = z.object({
  id: z.string(),
  userId: z.string(),
  deviceId: z.string().default('local'),
  name: z.string(),
  normalizedName: z.string(),
  rootPath: z.string(),
  workspaceRootId: z.string().optional(),
  technologies: z.array(DetectedTechnologySchema).default([]),
  languages: z.array(z.string()).default([]),
  frameworks: z.array(z.string()).default([]),
  categories: z.array(TechCategorySchema).default([]),
  packageManagers: z.array(z.string()).default([]),
  hasGit: z.boolean().default(false),
  gitBranch: z.string().optional(),
  preferredIdeId: z.string().optional(),
  lastOpenedAt: z.string().datetime().optional(),
  discoveredAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  source: z.enum(['discovered', 'manual']).default('discovered')
});
export type ProjectRecord = z.infer<typeof ProjectRecordSchema>;

export const ProjectResolutionResultSchema = z.object({
  status: z.enum(['resolved', 'ambiguous', 'not_found']),
  project: ProjectRecordSchema.optional(),
  candidates: z.array(ProjectRecordSchema).default([]),
  clarificationPrompt: z.string().optional()
});
export type ProjectResolutionResult = z.infer<typeof ProjectResolutionResultSchema>;

export const FindingSeveritySchema = z.enum([
  'bug',
  'security_risk',
  'warning',
  'recommendation'
]);
export type FindingSeverity = z.infer<typeof FindingSeveritySchema>;

export const AnalysisFindingSchema = z.object({
  id: z.string(),
  severity: FindingSeveritySchema,
  category: z.string(),
  title: z.string(),
  filePath: z.string(),
  line: z.number().optional(),
  evidence: z.string(),
  rootCause: z.string(),
  proposedFix: z.string(),
  language: z.string().default('generic')
});
export type AnalysisFinding = z.infer<typeof AnalysisFindingSchema>;

export const ProjectAnalysisReportSchema = z.object({
  reportId: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  rootPath: z.string(),
  userId: z.string(),
  analyzedAt: z.string().datetime(),
  summary: z.string(),
  filesScanned: z.number().default(0),
  technologies: z.array(DetectedTechnologySchema).default([]),
  architecture: z.object({
    layers: z.array(z.string()),
    entryPoints: z.array(z.string()),
    apiEndpoints: z.array(z.string()),
    authDetected: z.array(z.string()),
    authzDetected: z.array(z.string()),
    databaseIntegrations: z.array(z.string()),
    middleware: z.array(z.string()),
    validation: z.array(z.string()),
    errorHandling: z.array(z.string()),
    testFrameworks: z.array(z.string()),
    buildConfigs: z.array(z.string()),
    deploymentConfigs: z.array(z.string())
  }),
  findings: z.array(AnalysisFindingSchema).default([]),
  counts: z.object({
    bugs: z.number(),
    securityRisks: z.number(),
    warnings: z.number(),
    recommendations: z.number()
  }),
  capabilities: z.object({
    supportedAnalyzers: z.array(z.string()),
    unsupportedNotes: z.array(z.string())
  })
});
export type ProjectAnalysisReport = z.infer<typeof ProjectAnalysisReportSchema>;

export const GeneratedFixingPromptSchema = z.object({
  promptId: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  reportId: z.string(),
  userId: z.string(),
  createdAt: z.string().datetime(),
  savedPath: z.string().optional(),
  markdown: z.string(),
  approved: z.boolean().default(false),
  approvedBy: z.string().optional(),
  approvedAt: z.string().datetime().optional(),
  requiresDestructiveApproval: z.boolean().default(false),
  destructiveOperations: z.array(z.string()).default([])
});
export type GeneratedFixingPrompt = z.infer<typeof GeneratedFixingPromptSchema>;

export const ProposedFileEditSchema = z.object({
  relativePath: z.string(),
  action: z.enum(['create', 'update', 'delete']),
  content: z.string().optional(),
  reason: z.string()
});
export type ProposedFileEdit = z.infer<typeof ProposedFileEditSchema>;

export const ExecutionCheckpointSchema = z.object({
  checkpointId: z.string(),
  projectId: z.string(),
  userId: z.string(),
  executedAt: z.string().datetime(),
  gitCheckpointCreated: z.boolean(),
  gitCheckpointRef: z.string().optional(),
  preservedUnrelatedChanges: z.boolean(),
  modifiedFiles: z.array(z.string()),
  validationResults: z.array(z.object({ file: z.string(), valid: z.boolean(), note: z.string() })),
  testResult: z.object({
    ran: z.boolean(),
    command: z.string().optional(),
    passed: z.boolean().optional(),
    output: z.string().optional()
  }),
  buildResult: z.object({
    ran: z.boolean(),
    command: z.string().optional(),
    passed: z.boolean().optional(),
    output: z.string().optional()
  }),
  lintResult: z.object({
    ran: z.boolean(),
    command: z.string().optional(),
    passed: z.boolean().optional(),
    output: z.string().optional()
  }),
  summary: z.string()
});
export type ExecutionCheckpoint = z.infer<typeof ExecutionCheckpointSchema>;

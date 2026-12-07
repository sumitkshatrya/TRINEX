import { Router } from 'express';
import { z } from 'zod';
import {
  SafeAutonomousExecutor,
  UniversalAnalysisEngine,
  UniversalIDEDiscovery,
  UniversalPromptGenerator
} from '@deskpilot/developer-agent';
import { AppState } from '../state.js';
import { validateBody, validateParams } from '../middleware/validation.js';
import { requireRole } from '../middleware/auth.js';

const RegisterUserSchema = z.object({
  username: z.string().min(3).max(40),
  password: z.string().min(6).max(128),
  role: z.enum(['admin', 'operator', 'viewer']).optional().default('operator')
});

const DiscoverProjectsSchema = z.object({
  maxDepth: z.number().int().min(1).max(4).optional(),
  deviceId: z.string().max(64).optional()
});

const LoginUserSchema = z.object({
  username: z.string().min(1).max(40),
  password: z.string().min(1).max(128)
});

const AddWorkspaceSchema = z.object({
  path: z.string().min(1).max(512),
  label: z.string().max(120).optional(),
  isExternalDrive: z.boolean().optional().default(false)
});

const RegisterDeviceSchema = z.object({
  deviceName: z.string().min(1).max(120),
  platform: z.enum(['win32', 'darwin', 'linux']).default(
    process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux'
  ),
  capabilities: z.array(z.string().max(64)).max(20).optional().default([])
});

const RegisterProjectSchema = z.object({
  rootPath: z.string().min(1).max(512),
  preferredIdeId: z.string().max(64).optional(),
  deviceId: z.string().max(64).optional()
});

const ResolveProjectSchema = z.object({
  query: z.string().max(300).default('')
});

const OpenProjectSchema = z.object({
  ideQuery: z.string().max(120).optional(),
  deviceId: z.string().max(64).optional()
});

const GeneratePromptSchema = z.object({
  goalHint: z.string().max(500).optional(),
  saveToProject: z.boolean().optional().default(true)
});

const ExecutePromptSchema = z.object({
  promptId: z.string().max(128).optional(),
  approved: z.boolean(),
  destructiveApproved: z.boolean().optional().default(false),
  edits: z
    .array(
      z.object({
        relativePath: z.string().min(1).max(512),
        action: z.enum(['create', 'update', 'delete']),
        content: z.string().optional(),
        reason: z.string().min(1).max(500)
      })
    )
    .max(50)
    .optional()
    .default([]),
  runTests: z.boolean().optional().default(true),
  runBuildAndLint: z.boolean().optional().default(true)
});

const IdParamSchema = z.object({
  id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid ID format')
});

const PromptParamSchema = z.object({
  id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid project ID'),
  promptId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid prompt ID')
});

export function createProjectsRouter(state: AppState): Router {
  const router = Router();
  const ideDiscovery = new UniversalIDEDiscovery();
  const analyzer = new UniversalAnalysisEngine();
  const promptGen = new UniversalPromptGenerator();
  const executor = new SafeAutonomousExecutor();

  const resolveUserId = (req: any): string => req.auth?.userId || 'default';

  // --- Multi-User Auth Routes ---
  router.post('/auth/register', validateBody(RegisterUserSchema), (req, res) => {
    try {
      const { username, password, role } = req.body;
      if (role === 'admin' && !(req.auth?.authenticated && req.auth.role === 'admin')) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Admin privileges required to register an admin account'
        });
      }
      const created = state.tenantManager.registerUser(username, password, role);
      state.logAudit(created.user.userId, 'auth:register', created.user.username, 'LOW', 'SUCCESS');
      res.status(201).json({ success: true, ...created });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  router.post('/auth/login', validateBody(LoginUserSchema), (req, res) => {
    const { username, password } = req.body;
    const authRes = state.tenantManager.authenticateUser(username, password);
    if (!authRes) {
      return res.status(401).json({ success: false, error: 'Invalid username or password' });
    }
    state.logAudit(authRes.user.userId, 'auth:login', authRes.user.username, 'LOW', 'SUCCESS');
    res.json({ success: true, ...authRes });
  });

  router.get('/auth/me', (req, res) => {
    const userId = resolveUserId(req);
    const user = state.tenantManager.getPublicUser(userId);
    res.json({
      success: true,
      auth: req.auth || { userId, role: 'operator', authenticated: false },
      user
    });
  });

  // --- Isolated Authorized Workspace Roots ---
  router.get('/workspaces', (req, res) => {
    const userId = resolveUserId(req);
    const workspaces = state.tenantManager.listWorkspaces(userId);
    res.json({ success: true, count: workspaces.length, workspaces });
  });

  router.post('/workspaces', requireRole('operator'), validateBody(AddWorkspaceSchema), (req, res) => {
    const userId = resolveUserId(req);
    try {
      const ws = state.tenantManager.addWorkspace(userId, req.body.path, {
        label: req.body.label,
        isExternalDrive: req.body.isExternalDrive
      });
      state.logAudit(userId, 'workspace:authorize', ws.path, 'LOW', 'SUCCESS', { workspaceId: ws.id });
      res.status(201).json({ success: true, workspace: ws });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  router.delete(
    '/workspaces/:id',
    requireRole('operator'),
    validateParams(IdParamSchema),
    (req, res) => {
      const userId = resolveUserId(req);
      const removed = state.tenantManager.removeWorkspace(userId, String(req.params.id));
      if (!removed) {
        return res.status(404).json({ success: false, error: 'Workspace not found for current user' });
      }
      res.json({ success: true, message: 'Workspace authorization removed' });
    }
  );

  // --- Authenticated Device Registration & Cloud-to-Local Status ---
  router.get('/devices', (req, res) => {
    const userId = resolveUserId(req);
    const devices = state.tenantManager.listDevices(userId);
    const onlineIds = new Set(state.deviceRelayManager.getOnlineDevicesForUser(userId).map((d) => d.deviceId));
    const enriched = devices.map((d) => ({
      ...d,
      wsConnected: onlineIds.has(d.deviceId)
    }));
    res.json({ success: true, count: enriched.length, devices: enriched });
  });

  router.post('/devices/register', requireRole('operator'), validateBody(RegisterDeviceSchema), (req, res) => {
    const userId = resolveUserId(req);
    const reg = state.tenantManager.registerDevice(
      userId,
      req.body.deviceName,
      req.body.platform,
      req.body.capabilities
    );
    state.logAudit(userId, 'device:register', reg.device.deviceId, 'MEDIUM', 'SUCCESS', {
      platform: reg.device.platform
    });
    res.status(201).json({ success: true, ...reg });
  });

  router.post('/devices/:id/heartbeat', requireRole('operator'), validateParams(IdParamSchema), (req, res) => {
    const userId = resolveUserId(req);
    const dev = state.tenantManager.heartbeatDevice(userId, String(req.params.id));
    if (!dev) {
      return res.status(404).json({ success: false, error: 'Device not found for current user' });
    }
    res.json({ success: true, device: dev });
  });

  // --- Universal IDE Discovery ---
  router.get('/ides', async (req, res) => {
    const force = req.query?.refresh === 'true';
    const ides = await ideDiscovery.discoverInstalledIDEs(force);
    res.json({
      success: true,
      platform: process.platform,
      installedCount: ides.filter((i) => i.installed).length,
      ides
    });
  });

  // --- Universal Project Discovery, Resolution & Lifecycle (Tenant-Isolated) ---
  router.get('/projects', (req, res) => {
    const userId = resolveUserId(req);
    const projects = state.tenantManager.listProjects(userId);
    res.json({ success: true, count: projects.length, projects });
  });

  router.post('/projects/discover', requireRole('operator'), async (req, res) => {
    const userId = resolveUserId(req);
    const parsedBody = DiscoverProjectsSchema.safeParse(req.body && typeof req.body === 'object' ? req.body : {});
    if (!parsedBody.success) {
      return res.status(400).json({
        success: false,
        error: parsedBody.error.issues[0]?.message || 'Invalid project discovery parameters'
      });
    }
    try {
      const deviceId = parsedBody.data.deviceId;
      if (
        deviceId &&
        state.deviceRelayManager.getOnlineDevicesForUser(userId).some((d) => d.deviceId === deviceId)
      ) {
        const remote = await state.deviceRelayManager.dispatchToDevice(userId, deviceId, 'discover_projects', {
          workspaces: state.tenantManager.listWorkspaces(userId)
        });
        return res.json({ success: true, mode: 'device_relay', ...remote });
      }

      const projects = await state.tenantManager.discoverProjectsForUser(userId, {
        maxDepth: parsedBody.data.maxDepth ?? 3
      });
      state.logAudit(userId, 'projects:discover', userId, 'LOW', 'SUCCESS', { count: projects.length });
      res.json({ success: true, count: projects.length, projects });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  router.post('/projects/register', requireRole('operator'), validateBody(RegisterProjectSchema), async (req, res) => {
    const userId = resolveUserId(req);
    try {
      const project = await state.tenantManager.registerManualProject(userId, req.body.rootPath, {
        preferredIdeId: req.body.preferredIdeId,
        deviceId: req.body.deviceId
      });
      state.logAudit(userId, 'projects:register', project.rootPath, 'LOW', 'SUCCESS', {
        projectId: project.id
      });
      res.status(201).json({ success: true, project });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  router.post('/projects/resolve', validateBody(ResolveProjectSchema), (req, res) => {
    const userId = resolveUserId(req);
    const resolution = state.tenantManager.resolveProject(userId, req.body.query);
    res.json({ success: true, resolution });
  });

  router.post(
    '/projects/:id/open',
    requireRole('operator'),
    validateParams(IdParamSchema),
    validateBody(OpenProjectSchema),
    async (req, res) => {
      const userId = resolveUserId(req);
      const project = state.tenantManager.getProjectOwned(userId, String(req.params.id));
      if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found for current user' });
      }

      if (state.permissionEngine.isEmergencyStopActive()) {
        return res.status(403).json({ success: false, error: 'Blocked by Emergency STOP' });
      }

      // If user has an online local device connected in cloud mode, relay local IDE launch
      const targetDeviceId = req.body.deviceId || project.deviceId;
      if (
        targetDeviceId !== 'local' &&
        state.deviceRelayManager.getOnlineDevicesForUser(userId).some((d) => d.deviceId === targetDeviceId)
      ) {
        try {
          const relayRes = await state.deviceRelayManager.dispatchToDevice(
            userId,
            targetDeviceId,
            'open_project_in_ide',
            { projectPath: project.rootPath, ideQuery: req.body.ideQuery, preferredIdeId: project.preferredIdeId }
          );
          state.tenantManager.markProjectOpened(userId, project.id);
          return res.json({ success: true, mode: 'device_relay', ...relayRes });
        } catch (err: any) {
          return res.status(502).json({ success: false, error: err.message });
        }
      }

      const openRes = await ideDiscovery.openProjectInIDE(
        project.rootPath,
        req.body.ideQuery,
        project.preferredIdeId
      );
      if (!openRes.success) {
        return res.status(422).json({ success: false, error: openRes.error });
      }

      state.tenantManager.markProjectOpened(userId, project.id, openRes.ide?.id);
      state.logAudit(userId, 'projects:open_ide', project.rootPath, 'LOW', 'SUCCESS', {
        ide: openRes.ide?.name,
        pid: openRes.pid
      });
      res.json({ success: true, project, ide: openRes.ide, pid: openRes.pid });
    }
  );

  router.post(
    '/projects/:id/analyze',
    requireRole('operator'),
    validateParams(IdParamSchema),
    async (req, res) => {
      const userId = resolveUserId(req);
      const project = state.tenantManager.getProjectOwned(userId, String(req.params.id));
      if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found for current user' });
      }

      try {
        const report = await analyzer.analyzeProject(project);
        state.tenantManager.saveReport(report);
        state.logAudit(userId, 'projects:analyze', project.rootPath, 'LOW', 'SUCCESS', {
          reportId: report.reportId,
          counts: report.counts
        });
        res.json({ success: true, report });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  router.get('/projects/:id/report', validateParams(IdParamSchema), (req, res) => {
    const userId = resolveUserId(req);
    const project = state.tenantManager.getProjectOwned(userId, String(req.params.id));
    if (!project) {
      return res.status(404).json({ success: false, error: 'Project not found for current user' });
    }
    const report = state.tenantManager.getLatestReport(userId, project.id);
    if (!report) {
      return res.status(404).json({ success: false, error: 'No analysis report generated for this project yet' });
    }
    res.json({ success: true, report });
  });

  router.post(
    '/projects/:id/prompt',
    requireRole('operator'),
    validateParams(IdParamSchema),
    validateBody(GeneratePromptSchema),
    async (req, res) => {
      const userId = resolveUserId(req);
      const project = state.tenantManager.getProjectOwned(userId, String(req.params.id));
      if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found for current user' });
      }

      try {
        const report =
          state.tenantManager.getLatestReport(userId, project.id) ||
          (await analyzer.analyzeProject(project));
        state.tenantManager.saveReport(report);
        const prompt = promptGen.generatePrompt(project, report, {
          saveToProject: req.body.saveToProject,
          goalHint: req.body.goalHint
        });
        state.tenantManager.savePrompt(prompt);
        state.logAudit(userId, 'projects:generate_prompt', project.rootPath, 'LOW', 'SUCCESS', {
          promptId: prompt.promptId,
          savedPath: prompt.savedPath
        });
        res.status(201).json({ success: true, prompt, report });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  router.post(
    '/projects/:id/prompts/:promptId/approve',
    requireRole('operator'),
    validateParams(PromptParamSchema),
    (req, res) => {
      const userId = resolveUserId(req);
      const project = state.tenantManager.getProjectOwned(userId, String(req.params.id));
      if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found for current user' });
      }
      const prompt = state.tenantManager.approvePrompt(userId, String(req.params.promptId));
      if (!prompt || prompt.projectId !== project.id) {
        return res.status(404).json({ success: false, error: 'Fixing prompt not found for current user' });
      }
      state.logAudit(userId, 'projects:approve_prompt', prompt.promptId, 'HIGH', 'SUCCESS');
      res.json({ success: true, prompt });
    }
  );

  router.post(
    '/projects/:id/execute',
    requireRole('operator'),
    validateParams(IdParamSchema),
    validateBody(ExecutePromptSchema),
    async (req, res) => {
      const userId = resolveUserId(req);
      const project = state.tenantManager.getProjectOwned(userId, String(req.params.id));
      if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found for current user' });
      }

      if (state.permissionEngine.isEmergencyStopActive()) {
        return res.status(403).json({ success: false, error: 'Blocked by Emergency STOP' });
      }

      if (req.body.promptId) {
        const promptRecord = state.tenantManager.getPromptOwned(userId, req.body.promptId);
        if (!promptRecord || promptRecord.projectId !== project.id) {
          return res.status(404).json({
            success: false,
            error: 'Fixing prompt not found for current user and project.'
          });
        }
        if (!promptRecord.approved) {
          return res.status(403).json({
            success: false,
            error: 'Explicit human approval of the fixing prompt/plan is required before execution.'
          });
        }
      }
      if (!req.body.approved) {
        return res.status(403).json({
          success: false,
          error: 'Explicit human approval of the fixing prompt/plan is required before execution.'
        });
      }

      try {
        const checkpoint = await executor.executeApprovedPlan({
          project,
          userId,
          approved: true,
          destructiveApproved: Boolean(req.body.destructiveApproved),
          edits: req.body.edits,
          runTests: req.body.runTests,
          runBuildAndLint: req.body.runBuildAndLint
        });
        state.logAudit(userId, 'projects:execute_plan', project.rootPath, 'HIGH', 'SUCCESS', {
          checkpointId: checkpoint.checkpointId,
          modifiedFiles: checkpoint.modifiedFiles
        });
        res.json({ success: true, checkpoint });
      } catch (err: any) {
        state.logAudit(userId, 'projects:execute_plan', project.rootPath, 'HIGH', 'DENIED', {
          error: err.message
        });
        res.status(403).json({ success: false, error: err.message });
      }
    }
  );

  router.post(
    '/projects/:id/test',
    requireRole('operator'),
    validateParams(IdParamSchema),
    async (req, res) => {
      const userId = resolveUserId(req);
      const project = state.tenantManager.getProjectOwned(userId, String(req.params.id));
      if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found for current user' });
      }

      const result = await executor.runProjectTests(project);
      state.logAudit(
        userId,
        'projects:run_tests',
        project.rootPath,
        'LOW',
        result.passed === false ? 'FAILURE' : 'SUCCESS',
        { command: result.command }
      );
      res.json({ success: result.passed !== false, result });
    }
  );

  return router;
}

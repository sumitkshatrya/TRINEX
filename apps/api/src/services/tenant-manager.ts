import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  GeneratedFixingPrompt,
  ProjectAnalysisReport,
  ProjectRecord,
  ProjectResolutionResult,
  RegisteredDevice,
  UserAccount,
  WorkspaceRoot
} from '@deskpilot/shared-types';
import {
  ProjectDiscoveryEngine,
  isUnsafeRootScanPath
} from '@deskpilot/developer-agent';
import { PersistenceManager } from '../persistence.js';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSigningSecret(): string {
  return (
    process.env.SESSION_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    EPHEMERAL_SESSION_SECRET
  );
}

export interface SignedTokenClaims {
  kind: 'user' | 'device';
  userId: string;
  role: 'admin' | 'operator' | 'viewer';
  deviceId?: string;
  exp: number;
}

export function issueSignedToken(claims: Omit<SignedTokenClaims, 'exp'>, ttlSeconds = 86400 * 7): string {
  const fullClaims: SignedTokenClaims = {
    ...claims,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  };
  const payloadB64 = Buffer.from(JSON.stringify(fullClaims), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  const prefix = claims.kind === 'device' ? 'trinex_dev' : 'trinex_sess';
  return `${prefix}.${payloadB64}.${sig}`;
}

export function verifySignedToken(token: string): SignedTokenClaims | null {
  if (!token || (!token.startsWith('trinex_sess.') && !token.startsWith('trinex_dev.'))) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [prefix, payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SignedTokenClaims;
    if (
      !claims ||
      typeof claims.userId !== 'string' ||
      !claims.userId.trim() ||
      typeof claims.exp !== 'number' ||
      claims.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    if (prefix === 'trinex_dev' && claims.kind !== 'device') return null;
    if (prefix === 'trinex_sess' && claims.kind !== 'user') return null;
    return claims;
  } catch {
    return null;
  }
}

export class TenantManager {
  private users: UserAccount[] = [];
  private workspaceRoots: WorkspaceRoot[] = [];
  private devices: RegisteredDevice[] = [];
  private projects: ProjectRecord[] = [];
  private reports: ProjectAnalysisReport[] = [];
  private prompts: GeneratedFixingPrompt[] = [];
  private discoveryEngine = new ProjectDiscoveryEngine();

  constructor(private persistence: PersistenceManager) {
    const data = persistence.getData();
    this.users = data.users || [];
    this.workspaceRoots = data.workspaceRoots || [];
    this.devices = data.registeredDevices || [];
    this.projects = data.projects || [];
    this.reports = data.analysisReports || [];
    this.prompts = data.fixingPrompts || [];
  }

  public registerUser(
    username: string,
    password: string,
    role: 'admin' | 'operator' | 'viewer' = 'operator'
  ): { user: Omit<UserAccount, 'passwordHash' | 'passwordSalt'>; token: string } {
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,40}$/.test(cleanUsername)) {
      throw new Error('Username must be 3-40 alphanumeric/underscore/dot characters');
    }
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters');
    }
    if (this.users.some((u) => u.username === cleanUsername)) {
      throw new Error(`Username '${cleanUsername}' is already registered`);
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 32).toString('hex');
    const now = new Date().toISOString();
    const user: UserAccount = {
      userId: `usr_${crypto.randomBytes(8).toString('hex')}`,
      username: cleanUsername,
      role,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: now,
      lastActiveAt: now
    };
    this.users.push(user);
    this.persistence.saveUsers(this.users);

    const token = issueSignedToken({ kind: 'user', userId: user.userId, role: user.role });
    const { passwordHash: _h, passwordSalt: _s, ...publicUser } = user;
    return { user: publicUser, token };
  }

  public authenticateUser(
    username: string,
    password: string
  ): { user: Omit<UserAccount, 'passwordHash' | 'passwordSalt'>; token: string } | null {
    const cleanUsername = username.trim().toLowerCase();
    const user = this.users.find((u) => u.username === cleanUsername);
    if (!user) return null;

    const computed = crypto.scryptSync(password, user.passwordSalt, 32).toString('hex');
    const a = Buffer.from(computed, 'hex');
    const b = Buffer.from(user.passwordHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    user.lastActiveAt = new Date().toISOString();
    this.persistence.saveUsers(this.users);
    const token = issueSignedToken({ kind: 'user', userId: user.userId, role: user.role });
    const { passwordHash: _h, passwordSalt: _s, ...publicUser } = user;
    return { user: publicUser, token };
  }

  public getPublicUser(userId: string): Omit<UserAccount, 'passwordHash' | 'passwordSalt'> | null {
    const user = this.users.find((u) => u.userId === userId);
    if (!user) return null;
    const { passwordHash: _h, passwordSalt: _s, ...publicUser } = user;
    return publicUser;
  }

  // --- Isolated Workspace Roots ---
  public listWorkspaces(userId: string): WorkspaceRoot[] {
    return this.workspaceRoots.filter((w) => w.userId === userId);
  }

  public addWorkspace(
    userId: string,
    rawPath: string,
    options: { label?: string; isExternalDrive?: boolean } = {}
  ): WorkspaceRoot {
    const resolved = path.resolve(rawPath.trim());
    if (/[\r\n\0\x00-\x1f;&|><`$]/.test(resolved)) {
      throw new Error('Security violation: Workspace path contains illegal characters');
    }
    if (isUnsafeRootScanPath(resolved)) {
      throw new Error('Security boundary: Cannot authorize bare filesystem root; choose a specific workspace directory.');
    }
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`Workspace directory does not exist: ${resolved}`);
    }

    const existing = this.workspaceRoots.find(
      (w) => w.userId === userId && path.resolve(w.path).toLowerCase() === resolved.toLowerCase()
    );
    if (existing) return existing;

    const ws: WorkspaceRoot = {
      id: `ws_${crypto.randomBytes(6).toString('hex')}`,
      userId,
      path: resolved,
      label: options.label?.trim() || path.basename(resolved) || resolved,
      authorized: true,
      isExternalDrive: Boolean(options.isExternalDrive),
      platform: process.platform,
      addedAt: new Date().toISOString()
    };
    this.workspaceRoots.push(ws);
    this.persistence.saveWorkspaceRoots(this.workspaceRoots);
    return ws;
  }

  public removeWorkspace(userId: string, workspaceId: string): boolean {
    const idx = this.workspaceRoots.findIndex((w) => w.id === workspaceId && w.userId === userId);
    if (idx < 0) return false;
    this.workspaceRoots.splice(idx, 1);
    this.persistence.saveWorkspaceRoots(this.workspaceRoots);
    return true;
  }

  // --- Isolated User Project Registry ---
  public listProjects(userId: string): ProjectRecord[] {
    return this.projects
      .filter((p) => p.userId === userId)
      .sort((a, b) => {
        const aTime = a.lastOpenedAt ? new Date(a.lastOpenedAt).getTime() : 0;
        const bTime = b.lastOpenedAt ? new Date(b.lastOpenedAt).getTime() : 0;
        if (aTime !== bTime) return bTime - aTime;
        return a.name.localeCompare(b.name);
      });
  }

  public getProjectOwned(userId: string, projectId: string): ProjectRecord | null {
    return this.projects.find((p) => p.id === projectId && p.userId === userId) || null;
  }

  public replaceUserProjects(userId: string, userProjects: ProjectRecord[]): void {
    const others = this.projects.filter((p) => p.userId !== userId);
    this.projects = [...others, ...userProjects];
    this.persistence.saveProjects(this.projects);
  }

  public async registerManualProject(
    userId: string,
    rootPath: string,
    options: { preferredIdeId?: string; deviceId?: string } = {}
  ): Promise<ProjectRecord> {
    const resolved = path.resolve(rootPath.trim());
    if (/[\r\n\0\x00-\x1f;&|><`$]/.test(resolved)) {
      throw new Error('Security violation: Project path contains illegal characters');
    }
    if (isUnsafeRootScanPath(resolved)) {
      throw new Error('Security boundary: Bare filesystem root cannot be registered as a project.');
    }

    const existing = this.projects.find(
      (p) => p.userId === userId && path.resolve(p.rootPath).toLowerCase() === resolved.toLowerCase()
    );
    const record = await this.discoveryEngine.buildProjectRecord({
      userId,
      deviceId: options.deviceId,
      rootPath: resolved,
      source: 'manual',
      existing
    });
    if (options.preferredIdeId) {
      record.preferredIdeId = options.preferredIdeId;
    }

    const others = this.projects.filter(
      (p) => !(p.userId === userId && p.id === record.id)
    );
    this.projects = [record, ...others];
    this.persistence.saveProjects(this.projects);
    return record;
  }

  public async discoverProjectsForUser(
    userId: string,
    options: { maxDepth?: number; deviceId?: string } = {}
  ): Promise<ProjectRecord[]> {
    const userWorkspaces = this.listWorkspaces(userId);
    const currentUserProjects = this.listProjects(userId);
    const discovered = await this.discoveryEngine.discoverInAuthorizedWorkspaces(
      userId,
      userWorkspaces,
      currentUserProjects,
      options
    );
    this.replaceUserProjects(userId, discovered);
    return discovered;
  }

  public resolveProject(userId: string, query: string): ProjectResolutionResult {
    return this.discoveryEngine.resolveProject(this.listProjects(userId), query);
  }

  public markProjectOpened(userId: string, projectId: string, ideId?: string): ProjectRecord | null {
    const project = this.getProjectOwned(userId, projectId);
    if (!project) return null;
    project.lastOpenedAt = new Date().toISOString();
    project.updatedAt = project.lastOpenedAt;
    if (ideId) project.preferredIdeId = ideId;
    this.persistence.saveProjects(this.projects);
    return project;
  }

  // --- Isolated Reports & Fixing Prompts ---
  public saveReport(report: ProjectAnalysisReport): void {
    this.reports.unshift(report);
    if (this.reports.length > 200) this.reports.pop();
    this.persistence.saveAnalysisReports(this.reports);
  }

  public getLatestReport(userId: string, projectId: string): ProjectAnalysisReport | null {
    return this.reports.find((r) => r.userId === userId && r.projectId === projectId) || null;
  }

  public savePrompt(prompt: GeneratedFixingPrompt): void {
    this.prompts.unshift(prompt);
    if (this.prompts.length > 200) this.prompts.pop();
    this.persistence.saveFixingPrompts(this.prompts);
  }

  public getPromptOwned(userId: string, promptId: string): GeneratedFixingPrompt | null {
    return this.prompts.find((p) => p.userId === userId && p.promptId === promptId) || null;
  }

  public approvePrompt(userId: string, promptId: string): GeneratedFixingPrompt | null {
    const prompt = this.getPromptOwned(userId, promptId);
    if (!prompt) return null;
    prompt.approved = true;
    prompt.approvedBy = userId;
    prompt.approvedAt = new Date().toISOString();
    this.persistence.saveFixingPrompts(this.prompts);
    return prompt;
  }

  // --- Isolated Device Registry ---
  public registerDevice(
    userId: string,
    deviceName: string,
    platform: 'win32' | 'darwin' | 'linux',
    capabilities: string[] = []
  ): { device: RegisteredDevice; deviceToken: string } {
    const now = new Date().toISOString();
    const device: RegisteredDevice = {
      deviceId: `dev_${crypto.randomBytes(6).toString('hex')}`,
      userId,
      deviceName: deviceName.trim() || `${platform}-agent`,
      platform,
      status: 'online',
      capabilities,
      lastHeartbeatAt: now,
      registeredAt: now
    };
    this.devices.push(device);
    this.persistence.saveRegisteredDevices(this.devices);

    const deviceToken = issueSignedToken(
      { kind: 'device', userId, role: 'operator', deviceId: device.deviceId },
      86400 * 30
    );
    return { device, deviceToken };
  }

  public heartbeatDevice(userId: string, deviceId: string): RegisteredDevice | null {
    const dev = this.devices.find((d) => d.userId === userId && d.deviceId === deviceId);
    if (!dev) return null;
    dev.status = 'online';
    dev.lastHeartbeatAt = new Date().toISOString();
    this.persistence.saveRegisteredDevices(this.devices);
    return dev;
  }

  public listDevices(userId: string): RegisteredDevice[] {
    return this.devices.filter((d) => d.userId === userId);
  }
}

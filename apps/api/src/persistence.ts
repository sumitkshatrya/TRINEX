import fs from 'node:fs';
import path from 'node:path';
import {
  AuditLogEntry,
  GeneratedFixingPrompt,
  MemoryEntry,
  Mission,
  ProjectAnalysisReport,
  ProjectRecord,
  RegisteredDevice,
  SkillDefinition,
  UserAccount,
  VoiceConfig,
  WorkspaceRoot
} from '@deskpilot/shared-types';

export interface StorageData {
  missions: Mission[];
  memories: MemoryEntry[];
  auditLogs: AuditLogEntry[];
  skills: SkillDefinition[];
  preAuthorizedScopes: string[];
  installedMarketplaceSkillIds: string[];
  voicePreferences?: Record<string, VoiceConfig>;
  users?: UserAccount[];
  workspaceRoots?: WorkspaceRoot[];
  registeredDevices?: RegisteredDevice[];
  projects?: ProjectRecord[];
  analysisReports?: ProjectAnalysisReport[];
  fixingPrompts?: GeneratedFixingPrompt[];
}

const DEFAULT_SKILLS: SkillDefinition[] = [
  {
    id: 'skill_dev_bootstrap',
    name: 'Bootstrap Development Environment',
    description: 'Discovers VS Code, checks repository git status, and generates cryptographic JWT secret',
    version: '1.0.0',
    category: 'Developer',
    riskLevel: 'MEDIUM',
    requiredPermissions: ['apps:discover', 'apps:launch', 'secrets:generate', 'secrets:write'],
    inputSchema: {},
    outputSchema: {},
    steps: [
      {
        id: 's1',
        name: 'Discover Tools',
        toolId: 'windows.discover_apps',
        parameterTemplate: {},
        description: 'Scan installed apps'
      },
      {
        id: 's2',
        name: 'Launch VS Code',
        toolId: 'windows.launch_app',
        parameterTemplate: { appNameOrPath: 'Visual Studio Code' },
        description: 'Open workspace in editor'
      },
      {
        id: 's3',
        name: 'Create JWT Secret',
        toolId: 'security.generate_secret',
        parameterTemplate: { secretName: 'JWT_SECRET' },
        description: 'Write secure secret to .env'
      }
    ],
    status: 'active',
    author: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    id: 'skill_web_research',
    name: 'Universal Web Research & YouTube Navigation',
    description: 'Launches browser or Google Chrome and navigates to target documentation or media portal',
    version: '1.0.0',
    category: 'Research',
    riskLevel: 'LOW',
    requiredPermissions: ['apps:launch'],
    inputSchema: {},
    outputSchema: {},
    steps: [
      {
        id: 's1',
        name: 'Launch Web Browser',
        toolId: 'windows.launch_app',
        parameterTemplate: { appNameOrPath: 'https://www.youtube.com' },
        description: 'Open web browser and verify active window'
      }
    ],
    status: 'active',
    author: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    id: 'skill_system_diagnostics',
    name: 'Windows System Diagnostics & Process Audit',
    description: 'Discovers active processes, inspects window handles, and measures working set memory',
    version: '1.0.0',
    category: 'System',
    riskLevel: 'LOW',
    requiredPermissions: ['system:diagnostics', 'apps:discover'],
    inputSchema: {},
    outputSchema: {},
    steps: [
      {
        id: 's1',
        name: 'Scan Windows Applications',
        toolId: 'windows.discover_apps',
        parameterTemplate: { forceRefresh: false },
        description: 'Scan Start Menu, Registry, and PATH'
      },
      {
        id: 's2',
        name: 'List Active Processes',
        toolId: 'windows.list_processes',
        parameterTemplate: {},
        description: 'Query Windows diagnostic process table'
      }
    ],
    status: 'active',
    author: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
];

const DEFAULT_MEMORIES: MemoryEntry[] = [
  {
    id: 'mem_default_lang',
    category: 'preference',
    key: 'preferred_language',
    content: 'User communicates fluidly in English, Hindi, and Hinglish',
    source: 'system_default',
    isUserApproved: true,
    confidenceScore: 1.0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    id: 'mem_default_agent',
    category: 'preference',
    key: 'agent_name',
    content: 'Autonomous voice agent name is TRINEX',
    source: 'system_default',
    isUserApproved: true,
    confidenceScore: 1.0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
];

export class PersistenceManager {
  private dataDir: string;
  private filePath: string;
  private currentData: StorageData;

  constructor(customDir?: string) {
    this.dataDir = customDir || (process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data'));
    this.filePath = path.join(this.dataDir, 'deskpilot-store.json');
    this.ensureDirectory();
    this.cleanupStaleTempFiles();
    this.currentData = this.load();
  }

  private cleanupStaleTempFiles(): void {
    try {
      const entries = fs.readdirSync(this.dataDir);
      for (const name of entries) {
        if (name.startsWith('deskpilot-store.json.tmp.')) {
          fs.unlinkSync(path.join(this.dataDir, name));
        }
      }
    } catch {}
  }

  private ensureDirectory(): void {
    if (!fs.existsSync(this.dataDir)) {
      try {
        fs.mkdirSync(this.dataDir, { recursive: true });
      } catch (err: any) {
        console.warn('[PersistenceManager] Notice creating data dir:', err.message);
      }
    }
  }

  public load(): StorageData {
    this.ensureDirectory();

    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          missions: Array.isArray(parsed.missions) ? parsed.missions : [],
          memories: Array.isArray(parsed.memories) ? parsed.memories : DEFAULT_MEMORIES,
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          skills: Array.isArray(parsed.skills) ? parsed.skills : DEFAULT_SKILLS,
          preAuthorizedScopes: Array.isArray(parsed.preAuthorizedScopes)
            ? parsed.preAuthorizedScopes
            : ['apps:discover', 'apps:launch', 'system:diagnostics', 'files:read'],
          installedMarketplaceSkillIds: Array.isArray(parsed.installedMarketplaceSkillIds)
            ? parsed.installedMarketplaceSkillIds
            : ['market_git_auditor'],
          voicePreferences:
            parsed.voicePreferences && typeof parsed.voicePreferences === 'object'
              ? parsed.voicePreferences
              : {},
          users: Array.isArray(parsed.users) ? parsed.users : [],
          workspaceRoots: Array.isArray(parsed.workspaceRoots) ? parsed.workspaceRoots : [],
          registeredDevices: Array.isArray(parsed.registeredDevices) ? parsed.registeredDevices : [],
          projects: Array.isArray(parsed.projects) ? parsed.projects : [],
          analysisReports: Array.isArray(parsed.analysisReports) ? parsed.analysisReports : [],
          fixingPrompts: Array.isArray(parsed.fixingPrompts) ? parsed.fixingPrompts : []
        };
      } catch (err: any) {
        console.warn('[PersistenceManager] Corrupted store found, initializing defaults:', err.message);
      }
    }

    const initialData: StorageData = {
      missions: [],
      memories: DEFAULT_MEMORIES,
      auditLogs: [],
      skills: DEFAULT_SKILLS,
      preAuthorizedScopes: ['apps:discover', 'apps:launch', 'system:diagnostics', 'files:read'],
      installedMarketplaceSkillIds: ['market_git_auditor'],
      voicePreferences: {},
      users: [],
      workspaceRoots: [],
      registeredDevices: [],
      projects: [],
      analysisReports: [],
      fixingPrompts: []
    };

    this.currentData = initialData;
    this.flushSync();
    return initialData;
  }

  private saveTimeout: NodeJS.Timeout | null = null;
  private isSaving = false;
  private hasPendingWrite = false;
  private isClosed = false;
  private activeFlushPromise: Promise<void> | null = null;

  public getData(): StorageData {
    return this.currentData;
  }

  /**
   * High-throughput asynchronous atomic write with debounce.
   * Updates memory state immediately (sub-microsecond), coalescing rapid concurrent updates.
   */
  public scheduleSave(): void {
    if (this.isClosed) return;
    this.hasPendingWrite = true;
    if (this.saveTimeout) return;

    this.saveTimeout = setTimeout(() => {
      this.saveTimeout = null;
      if (!this.isClosed) {
        this.activeFlushPromise = this.flush().finally(() => {
          this.activeFlushPromise = null;
        });
      }
    }, 25);

    if (this.saveTimeout.unref) {
      this.saveTimeout.unref();
    }
  }

  public async flush(): Promise<void> {
    if (this.isClosed || !this.hasPendingWrite || this.isSaving) return;
    this.isSaving = true;
    this.hasPendingWrite = false;

    const tmpPath = `${this.filePath}.tmp.${Date.now()}.${Math.random().toString(36).substring(2, 6)}`;
    try {
      if (this.isClosed) return;
      this.ensureDirectory();
      const payload = process.env.NODE_ENV === 'production'
        ? JSON.stringify(this.currentData)
        : JSON.stringify(this.currentData, null, 2);
      await fs.promises.writeFile(tmpPath, payload, 'utf-8');
      if (this.isClosed) {
        await fs.promises.unlink(tmpPath).catch(() => {});
        return;
      }
      await fs.promises.rename(tmpPath, this.filePath);
    } catch (err: any) {
      await fs.promises.unlink(tmpPath).catch(() => {});
      if (!this.isClosed) {
        console.error('[PersistenceManager] Async atomic write error:', err.message);
      }
    } finally {
      this.isSaving = false;
      if (!this.isClosed && this.hasPendingWrite) {
        this.scheduleSave();
      }
    }
  }

  public flushSync(): void {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    try {
      this.ensureDirectory();
      const tmpPath = `${this.filePath}.tmp.sync.${Date.now()}`;
      const syncPayload = process.env.NODE_ENV === 'production'
        ? JSON.stringify(this.currentData)
        : JSON.stringify(this.currentData, null, 2);
      fs.writeFileSync(tmpPath, syncPayload, 'utf-8');
      fs.renameSync(tmpPath, this.filePath);
      this.hasPendingWrite = false;
    } catch (err: any) {
      console.error('[PersistenceManager] Sync flush error:', err.message);
    }
  }

  public async close(): Promise<void> {
    this.isClosed = true;
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    if (this.activeFlushPromise) {
      await this.activeFlushPromise.catch(() => {});
    }
    this.flushSync();
  }

  public saveMissions(missions: Mission[]): void {
    this.currentData.missions = missions.slice(0, 250);
    this.scheduleSave();
  }

  public saveMemories(memories: MemoryEntry[]): void {
    this.currentData.memories = memories;
    this.scheduleSave();
  }

  public saveAuditLogs(auditLogs: AuditLogEntry[]): void {
    this.currentData.auditLogs = auditLogs;
    this.scheduleSave();
  }

  public saveSkills(skills: SkillDefinition[]): void {
    this.currentData.skills = skills;
    this.scheduleSave();
  }

  public savePreAuthorizedScopes(scopes: string[]): void {
    this.currentData.preAuthorizedScopes = scopes;
    this.scheduleSave();
  }

  public saveInstalledMarketplaceSkillIds(ids: string[]): void {
    this.currentData.installedMarketplaceSkillIds = ids;
    this.scheduleSave();
  }

  public getVoicePreferences(): Record<string, VoiceConfig> {
    if (!this.currentData.voicePreferences) {
      this.currentData.voicePreferences = {};
    }
    return this.currentData.voicePreferences;
  }

  public saveVoicePreference(userId: string, config: VoiceConfig): void {
    if (
      userId === '__proto__' ||
      userId === 'constructor' ||
      userId === 'prototype'
    ) {
      return;
    }
    const prefs = this.getVoicePreferences();
    prefs[userId] = config;
    this.scheduleSave();
  }

  public saveUsers(users: UserAccount[]): void {
    this.currentData.users = users;
    this.scheduleSave();
  }

  public saveWorkspaceRoots(roots: WorkspaceRoot[]): void {
    this.currentData.workspaceRoots = roots;
    this.scheduleSave();
  }

  public saveRegisteredDevices(devices: RegisteredDevice[]): void {
    this.currentData.registeredDevices = devices;
    this.scheduleSave();
  }

  public saveProjects(projects: ProjectRecord[]): void {
    this.currentData.projects = projects;
    this.scheduleSave();
  }

  public saveAnalysisReports(reports: ProjectAnalysisReport[]): void {
    this.currentData.analysisReports = reports.slice(0, 200);
    this.scheduleSave();
  }

  public saveFixingPrompts(prompts: GeneratedFixingPrompt[]): void {
    this.currentData.fixingPrompts = prompts.slice(0, 200);
    this.scheduleSave();
  }
}

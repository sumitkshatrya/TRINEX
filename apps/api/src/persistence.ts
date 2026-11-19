import fs from 'node:fs';
import path from 'node:path';
import { Mission, MemoryEntry, AuditLogEntry, SkillDefinition } from '@deskpilot/shared-types';

export interface StorageData {
  missions: Mission[];
  memories: MemoryEntry[];
  auditLogs: AuditLogEntry[];
  skills: SkillDefinition[];
  preAuthorizedScopes: string[];
  installedMarketplaceSkillIds: string[];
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
    this.dataDir = customDir || path.resolve(process.cwd(), 'data');
    this.filePath = path.join(this.dataDir, 'deskpilot-store.json');
    this.ensureDirectory();
    this.currentData = this.load();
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
          memories: Array.isArray(parsed.memories) && parsed.memories.length > 0 ? parsed.memories : DEFAULT_MEMORIES,
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          skills: Array.isArray(parsed.skills) && parsed.skills.length > 0 ? parsed.skills : DEFAULT_SKILLS,
          preAuthorizedScopes: Array.isArray(parsed.preAuthorizedScopes)
            ? parsed.preAuthorizedScopes
            : ['apps:discover', 'apps:launch', 'system:diagnostics', 'files:read'],
          installedMarketplaceSkillIds: Array.isArray(parsed.installedMarketplaceSkillIds)
            ? parsed.installedMarketplaceSkillIds
            : ['market_git_auditor']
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
      installedMarketplaceSkillIds: ['market_git_auditor']
    };

    this.atomicSave(initialData);
    return initialData;
  }

  public getData(): StorageData {
    return this.currentData;
  }

  private atomicSave(data: StorageData): void {
    try {
      this.ensureDirectory();
      const tmpPath = `${this.filePath}.tmp.${Date.now()}`;
      fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.filePath);
      this.currentData = data;
    } catch (err: any) {
      console.error('[PersistenceManager] Failed atomic write:', err.message);
    }
  }

  public saveMissions(missions: Mission[]): void {
    this.currentData.missions = missions;
    this.atomicSave(this.currentData);
  }

  public saveMemories(memories: MemoryEntry[]): void {
    this.currentData.memories = memories;
    this.atomicSave(this.currentData);
  }

  public saveAuditLogs(auditLogs: AuditLogEntry[]): void {
    this.currentData.auditLogs = auditLogs;
    this.atomicSave(this.currentData);
  }

  public saveSkills(skills: SkillDefinition[]): void {
    this.currentData.skills = skills;
    this.atomicSave(this.currentData);
  }

  public savePreAuthorizedScopes(scopes: string[]): void {
    this.currentData.preAuthorizedScopes = scopes;
    this.atomicSave(this.currentData);
  }

  public saveInstalledMarketplaceSkillIds(ids: string[]): void {
    this.currentData.installedMarketplaceSkillIds = ids;
    this.atomicSave(this.currentData);
  }
}

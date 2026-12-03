import { ToolRegistry } from '@deskpilot/tool-registry';
import { PermissionEngine } from '@deskpilot/permission-engine';
import { MissionEngine } from '@deskpilot/mission-engine';
import { DigitalContextGraph } from '@deskpilot/context-graph';
import { SecretManager } from '@deskpilot/secret-manager';
import {
  WindowsAppScanner,
  WindowsProcessManager,
  WindowsLauncher,
  registerWindowsAgentTools
} from '@deskpilot/windows-agent';
import { registerDeveloperAgentTools } from '@deskpilot/developer-agent';
import { registerBrowserAgentTools } from '@deskpilot/browser-agent';
import { registerArchitectAgentTools } from '@deskpilot/architect-agent';
import { registerResearcherAgentTools } from '@deskpilot/researcher-agent';
import { AuditLogEntry, MemoryEntry, SkillDefinition } from '@deskpilot/shared-types';
import { PersistenceManager } from './persistence.js';
import { BackendVoiceSessionManager } from './services/voice-session-manager.js';
import { CommandOrchestrator } from './services/command-orchestrator.js';
import { TenantManager } from './services/tenant-manager.js';
import { DeviceRelayManager } from './services/device-relay.js';

export class AppState {
  public persistence: PersistenceManager;
  public voiceSessionManager: BackendVoiceSessionManager;
  public tenantManager: TenantManager;
  public deviceRelayManager: DeviceRelayManager;
  public commandOrchestrator!: CommandOrchestrator;
  public toolRegistry: ToolRegistry;
  public permissionEngine: PermissionEngine;
  public missionEngine: MissionEngine;
  public contextGraph: DigitalContextGraph;
  public secretManager: SecretManager;
  public appScanner: WindowsAppScanner;
  public processManager: WindowsProcessManager;
  public launcher: WindowsLauncher;

  public auditLogs: AuditLogEntry[] = [];
  public memoryEntries: MemoryEntry[] = [];
  public skills: SkillDefinition[] = [];

  constructor() {
    this.persistence = new PersistenceManager();
    this.voiceSessionManager = new BackendVoiceSessionManager(this.persistence);
    this.tenantManager = new TenantManager(this.persistence);
    this.deviceRelayManager = new DeviceRelayManager();
    const stored = this.persistence.getData();

    this.toolRegistry = new ToolRegistry();
    this.permissionEngine = new PermissionEngine();
    this.missionEngine = new MissionEngine(this.toolRegistry, this.permissionEngine);
    this.contextGraph = new DigitalContextGraph();
    this.secretManager = new SecretManager();
    this.appScanner = new WindowsAppScanner();
    this.processManager = new WindowsProcessManager();
    this.launcher = new WindowsLauncher();

    // Hydrate persisted state
    this.auditLogs = stored.auditLogs || [];
    this.memoryEntries = stored.memories || [];
    this.skills = stored.skills || [];

    // Pre-authorize persisted scopes in PermissionEngine
    if (stored.preAuthorizedScopes && Array.isArray(stored.preAuthorizedScopes)) {
      for (const scope of stored.preAuthorizedScopes) {
        this.permissionEngine.grantPreAuthorization(scope);
      }
    }

    // Hydrate persisted missions into MissionEngine
    if (stored.missions && Array.isArray(stored.missions)) {
      this.missionEngine.hydrateMissions(stored.missions);
    }

    // Register Tools from Windows Agent
    registerWindowsAgentTools(
      this.toolRegistry,
      this.appScanner,
      this.processManager,
      this.launcher
    );

    // Register Tools from Developer Agent with tenant-isolated Workspace & Project state
    registerDeveloperAgentTools(this.toolRegistry, this.secretManager, {
      getWorkspaceRoots: (userId) => this.tenantManager.listWorkspaces(userId),
      getProjects: (userId) => this.tenantManager.listProjects(userId),
      saveDiscoveredProjects: (userId, projects) =>
        this.tenantManager.replaceUserProjects(userId, projects),
      markProjectOpened: (userId, projectId, ideId) =>
        this.tenantManager.markProjectOpened(userId, projectId, ideId),
      saveReport: (report) => this.tenantManager.saveReport(report),
      savePrompt: (prompt) => this.tenantManager.savePrompt(prompt)
    });

    // Register Tools from Browser Agent (Web Automation, Job Search & Auto-Apply)
    registerBrowserAgentTools(this.toolRegistry);

    // Register Tools from Architect Agent (Market Analysis, Code Evolution)
    registerArchitectAgentTools(this.toolRegistry);

    // Register Tools from Researcher Agent (Market Intelligence, Competitor Analysis)
    registerResearcherAgentTools(this.toolRegistry);

    // Register Mission Management Tools
    this.toolRegistry.register(
      {
        id: 'missions.delete_mission',
        name: 'Delete Mission',
        description: 'Deletes a specific mission by ID or the most recent mission from Mission Control',
        category: 'system',
        riskLevel: 'LOW',
        requiredPermissions: ['system:admin'],
        parameters: {
          missionId: { type: 'string', description: 'ID of the mission to delete (or "recent")', required: false }
        },
        requiredParameterNames: [],
        timeoutMs: 5000,
        isIdempotent: true,
        requiresVerification: false
      },
      async (params: any, context) => {
        const id = params?.missionId;
        if (id && id !== 'recent') {
          const ok = this.missionEngine.deleteMission(id);
          return {
            output: { success: ok, message: ok ? `Mission ${id} deleted` : 'Mission not found' },
            verified: ok
          };
        } else {
          // Exclude the currently executing delete mission itself when deleting 'recent'
          const candidates = this.missionEngine
            .listMissions()
            .filter((m) => m.id !== context?.missionId);
          if (candidates.length > 0) {
            const targetId = candidates[0]!.id;
            const ok = this.missionEngine.deleteMission(targetId);
            return {
              output: { success: ok, message: `Recent mission ${targetId} deleted` },
              verified: ok
            };
          }
          return {
            output: { success: false, message: 'No other missions to delete' },
            verified: false
          };
        }
      }
    );

    this.toolRegistry.register(
      {
        id: 'missions.clear_all',
        name: 'Clear All Missions',
        description: 'Clears all missions from Mission Control history',
        category: 'system',
        riskLevel: 'LOW',
        requiredPermissions: ['system:admin'],
        parameters: {},
        requiredParameterNames: [],
        timeoutMs: 5000,
        isIdempotent: true,
        requiresVerification: false
      },
      async () => {
        const count = this.missionEngine.clearAllMissions();
        return {
          output: { success: true, message: `Cleared ${count} missions`, deletedCount: count },
          verified: true
        };
      }
    );

    // Register composite skills as callable tools in ToolRegistry
    for (const skill of this.skills) {
      this.registerSkillAsTool(skill);
    }

    // Automatically persist missions on any mission engine event
    this.missionEngine.onEvent(() => {
      this.persistence.saveMissions(this.missionEngine.listMissions());
    });

    // Warm up app discovery cache in background so first voice command executes instantaneously
    const isTestEnv =
      process.env.NODE_ENV === 'test' ||
      Boolean(process.env.NODE_TEST_CONTEXT) ||
      Boolean(process.env.npm_lifecycle_event?.includes('test'));
    if (!isTestEnv) {
      void this.appScanner.scan(false).catch(() => {});
      void this.voiceSessionManager.refreshCapabilities(false).catch(() => {});
    }

    this.commandOrchestrator = new CommandOrchestrator(this);
  }

  public registerSkillAsTool(skill: SkillDefinition): void {
    const toolId = `skill.${skill.id}`;
    this.toolRegistry.registerOrUpdate(
      {
        id: toolId,
        name: skill.name,
        category: 'developer',
        description: skill.description,
        riskLevel: skill.riskLevel,
        requiredPermissions: skill.requiredPermissions,
        parameters: skill.inputSchema || {},
        requiredParameterNames: [],
        timeoutMs: 60000,
        isIdempotent: false,
        requiresVerification: true
      },
      async (params) => {
        const stepsData = skill.steps.map((st, idx) => ({
          id: `step_${st.id || idx + 1}`,
          title: st.name,
          description: st.description,
          toolId: st.toolId,
          parameters: { ...(st.parameterTemplate || {}), ...(params || {}) },
          riskLevel: skill.riskLevel,
          dependencies: idx > 0 ? [`step_${skill.steps[idx - 1]!.id || idx}`] : []
        }));

        const mission = this.missionEngine.createMission(
          `Run Composite Skill: ${skill.name}`,
          `Execute orchestrated skill pipeline "${skill.name}"`,
          `Complete all ${skill.steps.length} skill actions`,
          stepsData,
          skill.riskLevel
        );

        const executed = await this.missionEngine.runMission(mission.id);
        return {
          output: {
            missionId: executed.id,
            status: executed.status,
            completedSteps: executed.steps.filter((s) => s.status === 'completed').length,
            totalSteps: executed.steps.length
          },
          verified: executed.status === 'completed'
        };
      }
    );
  }

  public logAudit(
    actor: string,
    action: string,
    targetResource: string,
    riskLevel: any,
    outcome: any,
    details: Record<string, any> = {}
  ): AuditLogEntry {
    const entry: AuditLogEntry = {
      id: `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      actor,
      action,
      targetResource,
      riskLevel,
      outcome,
      details: this.secretManager.redact(details)
    };
    this.auditLogs.unshift(entry);
    if (this.auditLogs.length > 500) {
      this.auditLogs.pop();
    }
    this.persistence.saveAuditLogs(this.auditLogs);
    return entry;
  }
}

export const globalState = new AppState();

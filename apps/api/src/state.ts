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
import { AuditLogEntry, MemoryEntry } from '@deskpilot/shared-types';

export class AppState {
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

  constructor() {
    this.toolRegistry = new ToolRegistry();
    this.permissionEngine = new PermissionEngine();
    this.missionEngine = new MissionEngine(this.toolRegistry, this.permissionEngine);
    this.contextGraph = new DigitalContextGraph();
    this.secretManager = new SecretManager();
    this.appScanner = new WindowsAppScanner();
    this.processManager = new WindowsProcessManager();
    this.launcher = new WindowsLauncher();

    // Register Tools from Windows Agent
    registerWindowsAgentTools(
      this.toolRegistry,
      this.appScanner,
      this.processManager,
      this.launcher
    );

    // Register Tools from Developer Agent
    registerDeveloperAgentTools(this.toolRegistry, this.secretManager);

    // Add initial default memories
    this.memoryEntries.push({
      id: 'mem_default_lang',
      category: 'preference',
      key: 'preferred_language',
      content: 'User communicates fluidly in English, Hindi, and Hinglish',
      source: 'system_default',
      isUserApproved: true,
      confidenceScore: 1.0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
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
    return entry;
  }
}

export const globalState = new AppState();

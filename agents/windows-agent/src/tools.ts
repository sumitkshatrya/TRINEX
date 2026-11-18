import { ToolRegistry } from '@deskpilot/tool-registry';
import { WindowsAppScanner } from './scanner.js';
import { WindowsProcessManager } from './process-manager.js';
import { WindowsLauncher } from './launcher.js';

export function registerWindowsAgentTools(
  registry: ToolRegistry,
  scanner = new WindowsAppScanner(),
  processManager = new WindowsProcessManager(),
  launcher = new WindowsLauncher()
): void {
  // 1. Discover Apps
  registry.register(
    {
      id: 'windows.discover_apps',
      name: 'Discover Windows Applications',
      category: 'desktop',
      description: 'Discovers installed applications from Windows Start Menu, Registry, and PATH entries',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:discover'],
      parameters: {
        forceRefresh: {
          type: 'boolean',
          description: 'Bypass cache and perform a full re-scan',
          required: false
        }
      },
      requiredParameterNames: [],
      timeoutMs: 15000,
      isIdempotent: true,
      requiresVerification: false
    },
    async (params) => {
      const apps = await scanner.scan(Boolean(params.forceRefresh));
      return {
        output: {
          totalCount: apps.length,
          apps: apps.slice(0, 100) // return up to 100 apps in output
        },
        evidence: {
          discoverySources: ['start_menu', 'registry', 'path'],
          count: apps.length,
          scannedAt: new Date().toISOString()
        },
        verified: true
      };
    }
  );

  // 2. Launch Application
  registry.register(
    {
      id: 'windows.launch_app',
      name: 'Launch Windows Application',
      category: 'desktop',
      description: 'Safely launches an authorized application by name or path and verifies the process started',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:launch'],
      parameters: {
        appNameOrPath: {
          type: 'string',
          description: 'Name of the application (e.g. "Visual Studio Code", "Notepad") or verified executable path',
          required: true
        },
        args: {
          type: 'array',
          description: 'Optional command-line arguments',
          required: false
        }
      },
      requiredParameterNames: ['appNameOrPath'],
      timeoutMs: 20000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => {
      const query = String(params.appNameOrPath).trim();
      const args = Array.isArray(params.args) ? params.args : [];

      // Find application from discovery if not a full path
      let targetPath = query;
      const isPath = query.includes('\\') || query.includes('/') || query.endsWith('.exe') || query.endsWith('.cmd');

      if (!isPath) {
        const apps = await scanner.scan(false);
        const lower = query.toLowerCase();

        // Exact name or alias match
        const found = apps.find(
          (a) =>
            a.name.toLowerCase() === lower ||
            a.aliases.some((alias) => alias.toLowerCase() === lower) ||
            a.name.toLowerCase().includes(lower)
        );

        if (!found || !found.executablePath) {
          throw new Error(`Could not find discovered application matching '${query}'. Try running discovery first.`);
        }
        targetPath = found.executablePath;
      }

      const launchResult = await launcher.launch(targetPath, args);
      if (!launchResult.success) {
        throw new Error(launchResult.error || `Launch failed verification for '${query}'`);
      }

      return {
        output: {
          message: `Successfully launched ${launchResult.processName}`,
          pid: launchResult.pid,
          executablePath: launchResult.executablePath
        },
        evidence: launchResult.evidence,
        verified: launchResult.verified
      };
    }
  );

  // 3. List Running Processes
  registry.register(
    {
      id: 'windows.list_processes',
      name: 'List Running Windows Processes',
      category: 'desktop',
      description: 'Lists currently active applications and window titles with memory consumption',
      riskLevel: 'LOW',
      requiredPermissions: ['system:diagnostics'],
      parameters: {},
      requiredParameterNames: [],
      timeoutMs: 10000,
      isIdempotent: true,
      requiresVerification: false
    },
    async () => {
      const processes = await processManager.listRunningProcesses();
      return {
        output: {
          total: processes.length,
          processes
        },
        evidence: {
          timestamp: new Date().toISOString()
        },
        verified: true
      };
    }
  );

  // 4. Close Process
  registry.register(
    {
      id: 'windows.close_app',
      name: 'Close Windows Application',
      category: 'desktop',
      description: 'Closes a running process by its PID',
      riskLevel: 'MEDIUM',
      requiredPermissions: ['apps:manage'],
      parameters: {
        pid: {
          type: 'number',
          description: 'Process ID to close',
          required: true
        }
      },
      requiredParameterNames: ['pid'],
      timeoutMs: 10000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => {
      const pid = Number(params.pid);
      const closed = await processManager.closeProcess(pid);
      return {
        output: {
          closed,
          pid
        },
        evidence: {
          pid,
          closedAt: new Date().toISOString()
        },
        verified: closed
      };
    }
  );
}

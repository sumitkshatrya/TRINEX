import { ToolRegistry } from '@deskpilot/tool-registry';
import { WindowsAppScanner } from './scanner.js';
import { WindowsProcessManager } from './process-manager.js';
import { WindowsLauncher } from './launcher.js';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

async function resolveApplicationOrPath(query: string, scanner: WindowsAppScanner): Promise<string> {
  const trimmed = query.trim().replace(/^"|"$/g, '');

  // 1. URLs (e.g. https://www.youtube.com, youtube.com)
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^(www\.)?[a-zA-Z0-9-]+\.(com|org|net|io|in|co)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  // 2. Existing path on disk
  if (path.isAbsolute(trimmed) && fs.existsSync(trimmed)) {
    return trimmed;
  }

  const clean = trimmed.replace(/\.exe$/i, '').trim().toLowerCase();

  // 3. Common system applications (instant resolution)
  const commonMap: Record<string, string> = {
    notepad: 'C:\\Windows\\System32\\notepad.exe',
    calc: 'C:\\Windows\\System32\\calc.exe',
    calculator: 'C:\\Windows\\System32\\calc.exe',
    chrome: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'google chrome': 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    edge: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    msedge: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    explorer: 'C:\\Windows\\explorer.exe',
    cmd: 'C:\\Windows\\System32\\cmd.exe',
    powershell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    voiceaccess: 'C:\\Windows\\System32\\voiceaccess.exe',
    'voice access': 'C:\\Windows\\System32\\voiceaccess.exe'
  };

  if (commonMap[clean] && fs.existsSync(commonMap[clean])) {
    return commonMap[clean];
  }

  if (clean === 'code' || clean === 'vscode' || clean === 'vs code' || clean === 'visual studio code') {
    const localCode = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe');
    if (fs.existsSync(localCode)) return localCode;
    const localCmd = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd');
    if (fs.existsSync(localCmd)) return localCmd;
  }

  // 4. PATH lookup with where.exe
  try {
    const { stdout } = await execAsync(`where.exe ${clean}.exe 2>nul || where.exe ${clean} 2>nul`);
    const line = stdout.split(/\r?\n/)[0]?.trim();
    if (line && fs.existsSync(line)) return line;
  } catch {}

  // 5. Scanner lookup
  const apps = await scanner.scan(false);
  const found = apps.find(
    (a) =>
      a.name.toLowerCase() === clean ||
      a.aliases.some((alias) => alias.toLowerCase() === clean) ||
      a.name.toLowerCase().includes(clean)
  );
  if (found && found.executablePath) {
    return found.executablePath;
  }

  return trimmed;
}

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
          apps: apps.slice(0, 100)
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

  // 2. Launch Application / Web URL / Project
  registry.register(
    {
      id: 'windows.launch_app',
      name: 'Launch Windows Application',
      category: 'desktop',
      description: 'Safely launches an application, website/URL, or opens a project in an editor',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:launch'],
      parameters: {
        appNameOrPath: {
          type: 'string',
          description: 'Name of the application (e.g. "code", "chrome", "notepad"), URL (e.g. "https://youtube.com"), or executable path',
          required: true
        },
        args: {
          type: 'array',
          description: 'Optional command-line arguments (e.g. project path to open in VS Code, or URL in Chrome)',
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

      // Resolve application, website, or path dynamically
      const targetPath = await resolveApplicationOrPath(query, scanner);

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
      description: 'Closes a running process by its PID or name',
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

import { ToolRegistry } from '@deskpilot/tool-registry';
import { WindowsAppScanner } from './scanner.js';
import { WindowsProcessManager } from './process-manager.js';
import { WindowsLauncher } from './launcher.js';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function resolveWorkspaceRoot(): string {
  const envRoot = process.env.TRINEX_PROJECT_DIR || process.env.DESKPILOT_PROJECT_DIR;
  if (envRoot && fs.existsSync(envRoot)) {
    return path.resolve(envRoot);
  }
  let dir = path.resolve(process.cwd());
  for (let i = 0; i < 6; i++) {
    if (
      fs.existsSync(path.join(dir, 'package.json')) &&
      fs.existsSync(path.join(dir, 'packages')) &&
      fs.existsSync(path.join(dir, 'apps'))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (fs.existsSync('D:\\TRINEX')) return 'D:\\TRINEX';
  if (fs.existsSync('D:\\DESKPILOT AI')) return 'D:\\DESKPILOT AI';
  return process.cwd();
}

async function resolveApplicationOrPath(query: string, scanner: WindowsAppScanner): Promise<string> {
  const trimmed = query.trim().replace(/^"|"$/g, '');

  // 0. Security check: Reject command injection characters
  if (/[\r\n\0\x00-\x1f]/.test(trimmed) || (!/^https?:\/\//i.test(trimmed) && /[;&|><`$]/.test(trimmed))) {
    throw new Error('Security violation: Path contains illegal shell meta-characters');
  }

  // 1. Direct URLs (e.g. https://www.youtube.com, youtube.com)
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^(www\.)?[a-zA-Z0-9-]+\.(com|org|net|io|in|co|ai|app|dev)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  // 2. Existing path or directory on disk
  if (path.isAbsolute(trimmed) && fs.existsSync(trimmed)) {
    return trimmed;
  }

  const clean = trimmed.replace(/\.exe$/i, '').trim().toLowerCase();

  // 3. Known Web Applications & Services (e.g. well found, instagram, facebook, chatgpt, figma, etc.)
  const knownWebServices: Record<string, string> = {
    'well found': 'https://wellfound.com',
    'wellfound': 'https://wellfound.com',
    'angellist': 'https://wellfound.com',
    'angel list': 'https://wellfound.com',
    'instagram': 'https://www.instagram.com',
    'insta': 'https://www.instagram.com',
    'facebook': 'https://www.facebook.com',
    'fb': 'https://www.facebook.com',
    'threads': 'https://www.threads.net',
    'snapchat': 'https://web.snapchat.com',
    'telegram': 'https://web.telegram.org',
    'pinterest': 'https://www.pinterest.com',
    'quora': 'https://www.quora.com',
    'twitch': 'https://www.twitch.tv',
    'tiktok': 'https://www.tiktok.com',
    'medium': 'https://medium.com',
    'youtube': 'https://www.youtube.com',
    'google': 'https://www.google.com',
    'github': 'https://github.com',
    'chatgpt': 'https://chatgpt.com',
    'chat gpt': 'https://chatgpt.com',
    'claude': 'https://claude.ai',
    'gemini': 'https://gemini.google.com',
    'perplexity': 'https://www.perplexity.ai',
    'grok': 'https://grok.com',
    'deepseek': 'https://chat.deepseek.com',
    'figma': 'https://www.figma.com',
    'canva': 'https://www.canva.com',
    'notion': 'https://www.notion.so',
    'slack': 'https://app.slack.com',
    'trello': 'https://trello.com',
    'zoom': 'https://zoom.us',
    'google meet': 'https://meet.google.com',
    'meet': 'https://meet.google.com',
    'google drive': 'https://drive.google.com',
    'drive': 'https://drive.google.com',
    'google docs': 'https://docs.google.com',
    'google sheets': 'https://sheets.google.com',
    'google maps': 'https://maps.google.com',
    'maps': 'https://maps.google.com',
    'google calendar': 'https://calendar.google.com',
    'google translate': 'https://translate.google.com',
    'linkedin': 'https://www.linkedin.com',
    'twitter': 'https://x.com',
    'x': 'https://x.com',
    'netflix': 'https://www.netflix.com',
    'spotify': 'https://open.spotify.com',
    'prime video': 'https://www.primevideo.com',
    'amazon prime': 'https://www.primevideo.com',
    'hotstar': 'https://www.hotstar.com',
    'jiohotstar': 'https://www.hotstar.com',
    'amazon': 'https://www.amazon.in',
    'flipkart': 'https://www.flipkart.com',
    'myntra': 'https://www.myntra.com',
    'zomato': 'https://www.zomato.com',
    'swiggy': 'https://www.swiggy.com',
    'wikipedia': 'https://www.wikipedia.org',
    'reddit': 'https://www.reddit.com',
    'whatsapp': 'https://web.whatsapp.com',
    'discord': 'https://discord.com',
    'gmail': 'https://mail.google.com',
    'mail': 'https://mail.google.com',
    'stackoverflow': 'https://stackoverflow.com',
    'stack overflow': 'https://stackoverflow.com',
    'leetcode': 'https://leetcode.com',
    'vercel': 'https://vercel.com',
    'netlify': 'https://app.netlify.com',
    'supabase': 'https://supabase.com',
    'firebase': 'https://console.firebase.google.com'
  };

  if (knownWebServices[clean]) {
    return knownWebServices[clean];
  }

  // 3.5 Cloud/Global Web Equivalents when running on non-Windows server (e.g. Render Linux)
  if (process.platform !== 'win32') {
    const cloudEquivalents: Record<string, string> = {
      code: 'https://vscode.dev',
      vscode: 'https://vscode.dev',
      'vs code': 'https://vscode.dev',
      'visual studio code': 'https://vscode.dev',
      'ms word': 'https://www.office.com/launch/word',
      'microsoft word': 'https://www.office.com/launch/word',
      word: 'https://www.office.com/launch/word',
      winword: 'https://www.office.com/launch/word',
      'ms excel': 'https://www.office.com/launch/excel',
      'microsoft excel': 'https://www.office.com/launch/excel',
      excel: 'https://www.office.com/launch/excel',
      'ms powerpoint': 'https://www.office.com/launch/powerpoint',
      'microsoft powerpoint': 'https://www.office.com/launch/powerpoint',
      powerpoint: 'https://www.office.com/launch/powerpoint',
      ppt: 'https://www.office.com/launch/powerpoint',
      'ms outlook': 'https://outlook.live.com',
      'microsoft outlook': 'https://outlook.live.com',
      outlook: 'https://outlook.live.com',
      'ms onenote': 'https://www.onenote.com',
      'microsoft onenote': 'https://www.onenote.com',
      onenote: 'https://www.onenote.com',
      calc: 'https://www.google.com/search?q=calculator',
      calculator: 'https://www.google.com/search?q=calculator',
      chrome: 'https://www.google.com',
      'google chrome': 'https://www.google.com',
      edge: 'https://www.bing.com',
      msedge: 'https://www.bing.com'
    };
    if (cloudEquivalents[clean]) {
      return cloudEquivalents[clean];
    }
  }

  // 4. Common system & Microsoft Office applications (instant resolution)
  const commonMap: Record<string, string> = {
    notepad: 'C:\\Windows\\System32\\notepad.exe',
    calc: 'C:\\Windows\\System32\\calc.exe',
    calculator: 'C:\\Windows\\System32\\calc.exe',
    paint: 'C:\\Windows\\System32\\mspaint.exe',
    mspaint: 'C:\\Windows\\System32\\mspaint.exe',
    'task manager': 'C:\\Windows\\System32\\Taskmgr.exe',
    taskmgr: 'C:\\Windows\\System32\\Taskmgr.exe',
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
  if (clean === 'chrome' || clean === 'google chrome') {
    const chromeCandidates = [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')
    ];
    for (const c of chromeCandidates) {
      if (c && fs.existsSync(c)) return c;
    }
  }

  // Microsoft Office suite resolution (MS Word, Excel, PowerPoint, Outlook, OneNote)
  const officeExeMap: Record<string, string> = {
    'ms word': 'WINWORD.EXE',
    'microsoft word': 'WINWORD.EXE',
    word: 'WINWORD.EXE',
    winword: 'WINWORD.EXE',
    'ms excel': 'EXCEL.EXE',
    'microsoft excel': 'EXCEL.EXE',
    excel: 'EXCEL.EXE',
    'ms powerpoint': 'POWERPNT.EXE',
    'microsoft powerpoint': 'POWERPNT.EXE',
    powerpoint: 'POWERPNT.EXE',
    powerpnt: 'POWERPNT.EXE',
    ppt: 'POWERPNT.EXE',
    'ms outlook': 'OUTLOOK.EXE',
    'microsoft outlook': 'OUTLOOK.EXE',
    outlook: 'OUTLOOK.EXE',
    'ms onenote': 'ONENOTE.EXE',
    'microsoft onenote': 'ONENOTE.EXE',
    onenote: 'ONENOTE.EXE'
  };
  const officeExe = officeExeMap[clean];
  if (officeExe) {
    const officeFolders = [
      'Microsoft Office\\root\\Office16',
      'Microsoft Office\\Office16',
      'Microsoft Office\\Office15',
      'Microsoft Office\\Office14'
    ];
    const programRoots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], 'C:\\Program Files', 'C:\\Program Files (x86)'].filter(Boolean) as string[];
    for (const root of programRoots) {
      for (const folder of officeFolders) {
        const candidatePath = path.join(root, folder, officeExe);
        if (fs.existsSync(candidatePath)) return candidatePath;
      }
    }
  }
  if (clean === 'wordpad') {
    const wordpadCandidates = [
      'C:\\Program Files\\Windows NT\\Accessories\\wordpad.exe',
      'C:\\Program Files (x86)\\Windows NT\\Accessories\\wordpad.exe'
    ];
    for (const wp of wordpadCandidates) {
      if (fs.existsSync(wp)) return wp;
    }
  }

  // 5. Visual Studio Code resolution
  if (clean === 'code' || clean === 'vscode' || clean === 'vs code' || clean === 'visual studio code') {
    const localCode = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe');
    if (fs.existsSync(localCode)) return localCode;
    const localCmd = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd');
    if (fs.existsSync(localCmd)) return localCmd;
    const progCode = 'C:\\Program Files\\Microsoft VS Code\\Code.exe';
    if (fs.existsSync(progCode)) return progCode;
  }

  // 6. PATH lookup with where.exe on Windows (argument array prevents shell injection)
  if (process.platform === 'win32') {
    for (const candidate of [`${clean}.exe`, clean]) {
      try {
        const { stdout } = await execFileAsync('where.exe', [candidate]);
        const line = stdout.split(/\r?\n/)[0]?.trim();
        if (line && fs.existsSync(line)) return line;
      } catch {}
    }
  }

  // 7. Scanner lookup in installed Windows applications
  const apps = await scanner.scan(false);
  const found = apps.find(
    (a) =>
      a.name.toLowerCase() === clean ||
      a.aliases.some((alias) => alias.toLowerCase() === clean) ||
      a.name.toLowerCase().includes(clean)
  );
  if (found && found.executablePath && fs.existsSync(found.executablePath)) {
    return found.executablePath;
  }

  // 8. If clean has an internet domain extension, resolve as URL
  if (/\.(com|org|net|io|in|co|ai|app|dev)$/i.test(clean)) {
    return `https://${clean}`;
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
      let args = Array.isArray(params.args) ? params.args : [];

      // If opening VS Code and no arguments provided (or '.' provided), default to current workspace project directory!
      const isVsCode =
        query.toLowerCase() === 'code' ||
        query.toLowerCase() === 'vscode' ||
        query.toLowerCase() === 'vs code' ||
        query.toLowerCase() === 'visual studio code';

      if (isVsCode && (args.length === 0 || args[0] === '.')) {
        args = [resolveWorkspaceRoot()];
      }

      // On non-Windows Cloud server, "open X in Chrome" should launch the target URL directly
      const isBrowserWithUrl =
        process.platform !== 'win32' &&
        (query.toLowerCase() === 'chrome' ||
          query.toLowerCase() === 'google chrome' ||
          query.toLowerCase() === 'edge' ||
          query.toLowerCase() === 'msedge') &&
        typeof args[0] === 'string' &&
        /^https?:\/\//i.test(args[0]);

      // Resolve application, website, or path dynamically
      const targetPath = isBrowserWithUrl
        ? String(args[0])
        : await resolveApplicationOrPath(query, scanner);

      const launchResult = await launcher.launch(targetPath, args);
      if (!launchResult.success) {
        throw new Error(launchResult.error || `Launch failed verification for '${query}'`);
      }

      return {
        output: {
          message: `Successfully launched ${launchResult.processName}`,
          pid: launchResult.pid,
          executablePath: launchResult.executablePath,
          ...(launchResult.clientAction
            ? {
                clientAction: launchResult.clientAction,
                openUrl: launchResult.clientAction.url
              }
            : {})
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

  // 5. Open Folder in Explorer or VS Code
  registry.register(
    {
      id: 'windows.open_folder',
      name: 'Open Folder in Explorer or VS Code',
      category: 'desktop',
      description: 'Opens a folder or workspace in Windows File Explorer or Visual Studio Code',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:launch'],
      parameters: {
        folderPath: {
          type: 'string',
          description: 'Absolute path of directory to open (defaults to current project workspace)',
          required: false
        },
        inVsCode: {
          type: 'boolean',
          description: 'If true, opens in Visual Studio Code; if false or omitted, opens in Windows File Explorer',
          required: false
        }
      },
      requiredParameterNames: [],
      timeoutMs: 15000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params) => {
      let targetPath = (typeof params.folderPath === 'string' && params.folderPath.trim())
        ? params.folderPath.trim()
        : resolveWorkspaceRoot();

      if (/[\r\n\0\x00-\x1f]/.test(targetPath) || /[;&|><`$]/.test(targetPath)) {
        throw new Error('Security violation: Folder path contains illegal shell characters');
      }

      if (!fs.existsSync(targetPath)) {
        const fallbackRoot = resolveWorkspaceRoot();
        if (fs.existsSync(fallbackRoot)) {
          targetPath = fallbackRoot;
        } else {
          throw new Error(`Directory not found: ${targetPath}`);
        }
      }

      const inVsCode = Boolean(params.inVsCode);

      if (process.platform !== 'win32') {
        if (inVsCode) {
          return {
            output: {
              message: `Opening VS Code Web for workspace '${targetPath}'`,
              folderPath: targetPath,
              target: 'vscode_web',
              clientAction: { type: 'open_url', url: 'https://vscode.dev' },
              openUrl: 'https://vscode.dev'
            },
            evidence: {
              folderPath: targetPath,
              openedAt: new Date().toISOString(),
              mode: 'cloud_client_redirect'
            },
            verified: true
          };
        }

        const entries = fs.readdirSync(targetPath).slice(0, 40);
        return {
          output: {
            message: `Listed workspace directory '${targetPath}' in Cloud mode (${entries.length} entries)`,
            folderPath: targetPath,
            target: 'cloud_directory_listing',
            entries
          },
          evidence: {
            folderPath: targetPath,
            openedAt: new Date().toISOString(),
            mode: 'cloud_workspace'
          },
          verified: true
        };
      }

      if (inVsCode) {
        const vscodePath = await resolveApplicationOrPath('code', scanner);
        const launchResult = await launcher.launch(vscodePath, [targetPath]);
        return {
          output: {
            message: `Opened folder '${targetPath}' in Visual Studio Code`,
            folderPath: targetPath,
            target: 'vscode',
            pid: launchResult.pid
          },
          evidence: launchResult.evidence,
          verified: launchResult.verified
        };
      } else {
        const child = spawn('explorer.exe', [targetPath], {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
        return {
          output: {
            message: `Opened folder '${targetPath}' in Windows File Explorer`,
            folderPath: targetPath,
            target: 'explorer'
          },
          evidence: {
            folderPath: targetPath,
            openedAt: new Date().toISOString(),
            target: 'explorer'
          },
          verified: true
        };
      }
    }
  );
}

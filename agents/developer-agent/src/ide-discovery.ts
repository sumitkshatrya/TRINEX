import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { DetectedIDE } from '@deskpilot/shared-types';

const execFileAsync = promisify(execFile);

interface IDEBlueprint {
  id: string;
  name: string;
  aliases: string[];
  commands: string[];
  winPaths: string[];
  macApps: string[];
  linuxPaths: string[];
  supportedProjectTypes: string[];
}

const IDE_BLUEPRINTS: IDEBlueprint[] = [
  {
    id: 'vscode',
    name: 'Visual Studio Code',
    aliases: ['vscode', 'vs code', 'code', 'visual studio code'],
    commands: ['code', 'code.cmd'],
    winPaths: [
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
      'C:\\Program Files\\Microsoft VS Code\\Code.exe'
    ],
    macApps: ['/Applications/Visual Studio Code.app'],
    linuxPaths: ['/usr/bin/code', '/snap/bin/code'],
    supportedProjectTypes: ['Node.js', 'React', 'Next.js', 'Python', 'Go', 'Rust', 'Java', 'Docker', 'CLI']
  },
  {
    id: 'cursor',
    name: 'Cursor',
    aliases: ['cursor', 'cursor ide'],
    commands: ['cursor', 'cursor.cmd'],
    winPaths: [
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'cursor', 'Cursor.exe')
    ],
    macApps: ['/Applications/Cursor.app'],
    linuxPaths: ['/usr/bin/cursor', '/usr/local/bin/cursor'],
    supportedProjectTypes: ['TypeScript', 'Python', 'React', 'Next.js', 'Rust', 'Go']
  },
  {
    id: 'visual_studio',
    name: 'Visual Studio',
    aliases: ['visual studio', 'vs', 'devenv'],
    commands: ['devenv'],
    winPaths: [
      'C:\\Program Files\\Microsoft Visual Studio\\2022\\Community\\Common7\\IDE\\devenv.exe',
      'C:\\Program Files\\Microsoft Visual Studio\\2022\\Professional\\Common7\\IDE\\devenv.exe',
      'C:\\Program Files\\Microsoft Visual Studio\\2022\\Enterprise\\Common7\\IDE\\devenv.exe'
    ],
    macApps: [],
    linuxPaths: [],
    supportedProjectTypes: ['.NET', 'C#', 'C++']
  },
  {
    id: 'intellij',
    name: 'IntelliJ IDEA',
    aliases: ['intellij', 'intellij idea', 'idea'],
    commands: ['idea', 'idea64'],
    winPaths: [
      'C:\\Program Files\\JetBrains\\IntelliJ IDEA Community Edition\\bin\\idea64.exe',
      'C:\\Program Files\\JetBrains\\IntelliJ IDEA\\bin\\idea64.exe'
    ],
    macApps: ['/Applications/IntelliJ IDEA.app', '/Applications/IntelliJ IDEA CE.app'],
    linuxPaths: ['/usr/local/bin/idea', '/snap/intellij-idea-community/current/bin/idea.sh'],
    supportedProjectTypes: ['Java', 'Kotlin', 'Spring Boot', 'Scala']
  },
  {
    id: 'pycharm',
    name: 'PyCharm',
    aliases: ['pycharm', 'py charm'],
    commands: ['pycharm', 'pycharm64'],
    winPaths: [
      'C:\\Program Files\\JetBrains\\PyCharm Community Edition\\bin\\pycharm64.exe',
      'C:\\Program Files\\JetBrains\\PyCharm\\bin\\pycharm64.exe'
    ],
    macApps: ['/Applications/PyCharm.app', '/Applications/PyCharm CE.app'],
    linuxPaths: ['/usr/local/bin/pycharm', '/snap/pycharm-community/current/bin/pycharm.sh'],
    supportedProjectTypes: ['Python', 'Django', 'Flask', 'FastAPI', 'AI/ML', 'Data Engineering']
  },
  {
    id: 'webstorm',
    name: 'WebStorm',
    aliases: ['webstorm', 'web storm'],
    commands: ['webstorm', 'webstorm64'],
    winPaths: ['C:\\Program Files\\JetBrains\\WebStorm\\bin\\webstorm64.exe'],
    macApps: ['/Applications/WebStorm.app'],
    linuxPaths: ['/usr/local/bin/webstorm'],
    supportedProjectTypes: ['JavaScript', 'TypeScript', 'React', 'Next.js', 'Vue', 'Angular', 'Node.js']
  },
  {
    id: 'android_studio',
    name: 'Android Studio',
    aliases: ['android studio', 'studio'],
    commands: ['studio', 'studio64'],
    winPaths: ['C:\\Program Files\\Android\\Android Studio\\bin\\studio64.exe'],
    macApps: ['/Applications/Android Studio.app'],
    linuxPaths: ['/usr/local/android-studio/bin/studio.sh'],
    supportedProjectTypes: ['Android', 'Flutter', 'Kotlin', 'Java']
  }
];

async function findCommandOnPath(cmd: string): Promise<string | null> {
  const locator = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const { stdout } = await execFileAsync(locator, [cmd], { timeout: 1500 });
    const first = stdout.split(/\r?\n/)[0]?.trim();
    return first && fs.existsSync(first) ? first : null;
  } catch {
    return null;
  }
}

export class UniversalIDEDiscovery {
  private customEditors: DetectedIDE[] = [];
  private cachedIdes: DetectedIDE[] | null = null;
  private lastScannedAt = 0;

  public registerCustomEditor(ide: DetectedIDE): void {
    this.customEditors = [
      ...this.customEditors.filter((e) => e.id !== ide.id),
      ide
    ];
    this.cachedIdes = null;
  }

  public async discoverInstalledIDEs(forceRefresh = false): Promise<DetectedIDE[]> {
    if (!forceRefresh && this.cachedIdes && Date.now() - this.lastScannedAt < 120_000) {
      return [...this.cachedIdes, ...this.customEditors];
    }

    const platform = (process.platform === 'win32' || process.platform === 'darwin'
      ? process.platform
      : 'linux') as 'win32' | 'darwin' | 'linux';

    const results: DetectedIDE[] = [];
    for (const bp of IDE_BLUEPRINTS) {
      let resolvedPath: string | null = null;

      for (const cmd of bp.commands) {
        resolvedPath = await findCommandOnPath(cmd);
        if (resolvedPath) break;
      }

      if (!resolvedPath) {
        const candidates =
          platform === 'win32'
            ? bp.winPaths
            : platform === 'darwin'
            ? bp.macApps
            : bp.linuxPaths;
        for (const candidate of candidates) {
          if (candidate && fs.existsSync(candidate)) {
            resolvedPath = candidate;
            break;
          }
        }
      }

      results.push({
        id: bp.id,
        name: bp.name,
        aliases: bp.aliases,
        executablePath: resolvedPath || '',
        launchCommand: resolvedPath || bp.commands[0] || '',
        platform,
        installed: Boolean(resolvedPath),
        supportedProjectTypes: bp.supportedProjectTypes
      });
    }

    this.cachedIdes = results;
    this.lastScannedAt = Date.now();
    return [...results, ...this.customEditors];
  }

  public async resolveIDE(query?: string, preferredIdeId?: string): Promise<DetectedIDE | null> {
    const ides = await this.discoverInstalledIDEs(false);
    const installed = ides.filter((i) => i.installed);

    const target = (query || '').toLowerCase().trim();
    if (target) {
      // Check all known IDEs first so an explicit request for an uninstalled IDE
      // does not silently fall back to a completely different editor.
      const exactKnown = ides.find(
        (i) =>
          i.id.toLowerCase() === target ||
          i.name.toLowerCase() === target ||
          i.aliases.some((a) => a === target)
      );
      if (exactKnown) return exactKnown;

      const partialKnown = ides.find(
        (i) =>
          i.name.toLowerCase().includes(target) ||
          target.includes(i.name.toLowerCase()) ||
          i.aliases.some((a) => target.includes(a) || a.includes(target))
      );
      if (partialKnown) return partialKnown;
    }

    if (installed.length === 0) return null;

    if (preferredIdeId) {
      const pref = installed.find((i) => i.id === preferredIdeId);
      if (pref) return pref;
    }

    return installed.find((i) => i.id === 'vscode') || installed[0] || null;
  }

  public async openProjectInIDE(
    projectPath: string,
    ideQuery?: string,
    preferredIdeId?: string
  ): Promise<{
    success: boolean;
    ide?: DetectedIDE;
    pid?: number;
    error?: string;
  }> {
    const cleanProjectPath = path.resolve(projectPath);
    if (/[\r\n\0\x00-\x1f;&|><`$]/.test(cleanProjectPath)) {
      return { success: false, error: 'Security violation: Project path contains illegal characters' };
    }
    if (!fs.existsSync(cleanProjectPath)) {
      return { success: false, error: `Project directory does not exist: ${cleanProjectPath}` };
    }

    const ide = await this.resolveIDE(ideQuery, preferredIdeId);
    if (!ide || !ide.installed || !ide.executablePath) {
      return {
        success: false,
        ide: ide || undefined,
        error: ide?.name
          ? `Requested IDE '${ide.name}' is not installed or could not be located on this host.`
          : ideQuery
          ? `Requested IDE '${ideQuery}' is not installed or could not be located on this host.`
          : 'No supported IDE was found installed on this host.'
      };
    }

    if (/[\r\n\0\x00-\x1f;&|><`$]/.test(ide.executablePath)) {
      return { success: false, error: 'Security violation: IDE executable path contains illegal characters' };
    }

    try {
      if (process.platform === 'darwin' && ide.executablePath.endsWith('.app')) {
        const child = spawn('open', ['-a', ide.executablePath, cleanProjectPath], {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
        return { success: true, ide, pid: child.pid };
      }

      if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(ide.executablePath)) {
        const child = spawn('cmd.exe', ['/d', '/c', ide.executablePath, cleanProjectPath], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        child.unref();
        return { success: true, ide, pid: child.pid };
      }

      const child = spawn(ide.executablePath, [cleanProjectPath], {
        detached: true,
        stdio: 'ignore'
      });
      child.unref();
      return { success: true, ide, pid: child.pid };
    } catch (err: any) {
      return {
        success: false,
        ide,
        error: `Failed to launch ${ide.name}: ${err?.message || err}`
      };
    }
  }
}

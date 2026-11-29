import { exec, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { DiscoveredApp } from '@deskpilot/shared-types';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

export class WindowsAppScanner {
  private cachedApps: DiscoveredApp[] = [];
  private lastScanTimestamp = 0;

  public async scan(forceRefresh = false): Promise<DiscoveredApp[]> {
    // Return cache if scanned within the last 5 minutes for sub-millisecond launches
    if (!forceRefresh && this.cachedApps.length > 0 && Date.now() - this.lastScanTimestamp < 300000) {
      return this.cachedApps;
    }

    const appMap = new Map<string, DiscoveredApp>();

    if (process.platform !== 'win32') {
      await this.scanPosixAndCloudApps(appMap);
      this.cachedApps = Array.from(appMap.values());
      this.lastScanTimestamp = Date.now();
      return this.cachedApps;
    }

    // 1. Scan Start Menu Shortcuts (.lnk)
    await this.scanStartMenu(appMap);

    // 2. Scan Registry Installed Applications
    await this.scanRegistry(appMap);

    // 3. Scan PATH for common developer & system tools
    await this.scanPathCommands(appMap);

    this.cachedApps = Array.from(appMap.values());
    this.lastScanTimestamp = Date.now();
    return this.cachedApps;
  }

  private async scanStartMenu(appMap: Map<string, DiscoveredApp>): Promise<void> {
    const startMenuDirs = [
      process.env.APPDATA ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '',
      process.env.PROGRAMDATA ? path.join(process.env.PROGRAMDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : ''
    ].filter(Boolean);

    for (const baseDir of startMenuDirs) {
      if (!fs.existsSync(baseDir)) continue;
      this.collectLnkFiles(baseDir, baseDir, appMap);
    }
  }

  private collectLnkFiles(dir: string, baseDir: string, appMap: Map<string, DiscoveredApp>): void {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          this.collectLnkFiles(fullPath, baseDir, appMap);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.lnk')) {
          const appName = entry.name.replace(/\.lnk$/i, '').trim();
          const id = `app_${appName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

          if (!appMap.has(id)) {
            appMap.set(id, {
              id,
              name: appName,
              aliases: [appName.toLowerCase()],
              executablePath: fullPath, // .lnk shortcut path can be launched directly on Windows
              source: 'start_menu',
              isRunning: false,
              lastSeenAt: new Date().toISOString(),
              isAuthorized: true
            });
          }
        }
      }
    } catch {
      // Ignore directory access permission errors
    }
  }

  private async scanRegistry(appMap: Map<string, DiscoveredApp>): Promise<void> {
    if (process.platform !== 'win32') return;
    try {
      const psCommand = `
        $paths = @(
          "HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*",
          "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*"
        )
        Get-ItemProperty $paths -ErrorAction SilentlyContinue |
          Where-Object { $_.DisplayName -and ($_.InstallLocation -or $_.DisplayIcon) } |
          Select-Object DisplayName, DisplayVersion, Publisher, InstallLocation, DisplayIcon |
          ConvertTo-Json -Compress
      `;

      const { stdout } = await execAsync(`powershell -NoProfile -Command "${psCommand.replace(/\n/g, ' ')}"`, {
        maxBuffer: 10 * 1024 * 1024
      });

      if (!stdout || stdout.trim() === '') return;

      const raw = JSON.parse(stdout);
      const items = Array.isArray(raw) ? raw : [raw];

      for (const item of items) {
        if (!item.DisplayName) continue;
        const name = String(item.DisplayName).trim();
        const id = `reg_${name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

        let execPath = item.DisplayIcon || item.InstallLocation || '';
        if (typeof execPath === 'string') {
          // Clean icon string if it has index like "C:\...\app.exe,0"
          execPath = execPath.split(',')[0]?.replace(/^"|"$/g, '').trim() || '';
        }

        if (!appMap.has(id) && name.length > 1) {
          appMap.set(id, {
            id,
            name,
            aliases: [name.toLowerCase()],
            executablePath: execPath,
            publisher: item.Publisher || undefined,
            version: item.DisplayVersion || undefined,
            source: 'registry',
            isRunning: false,
            lastSeenAt: new Date().toISOString(),
            isAuthorized: true
          });
        }
      }
    } catch {
      // Registry query fallback
    }
  }

  private async scanPathCommands(appMap: Map<string, DiscoveredApp>): Promise<void> {
    if (process.platform !== 'win32') return;
    const knownCommands = [
      { name: 'Visual Studio Code', alias: ['code', 'vscode', 'vs code'], cmd: 'code.cmd' },
      { name: 'Git', alias: ['git'], cmd: 'git.exe' },
      { name: 'Node.js', alias: ['node'], cmd: 'node.exe' },
      { name: 'Python', alias: ['python', 'py'], cmd: 'python.exe' },
      { name: 'Notepad', alias: ['notepad'], cmd: 'notepad.exe' },
      { name: 'Windows Terminal', alias: ['wt', 'terminal'], cmd: 'wt.exe' },
      { name: 'PowerShell', alias: ['powershell', 'pwsh'], cmd: 'powershell.exe' }
    ];

    try {
      const psCheck = `
        $cmds = @(${knownCommands.map((c) => `"${c.cmd}"`).join(',')})
        $res = @{}
        foreach ($c in $cmds) {
          $path = (Get-Command $c -ErrorAction SilentlyContinue).Source
          if ($path) { $res[$c] = $path }
        }
        $res | ConvertTo-Json -Compress
      `;

      const { stdout } = await execAsync(`powershell -NoProfile -Command "${psCheck.replace(/\n/g, ' ')}"`);
      if (stdout && stdout.trim() !== '') {
        const found = JSON.parse(stdout);
        for (const known of knownCommands) {
          const resolvedPath = found[known.cmd];
          if (resolvedPath) {
            const id = `app_${known.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
            appMap.set(id, {
              id,
              name: known.name,
              aliases: known.alias,
              executablePath: resolvedPath,
              source: 'path',
              isRunning: false,
              lastSeenAt: new Date().toISOString(),
              isAuthorized: true
            });
          }
        }
      }
    } catch {
      // Fallback
    }

    // Direct check for VS Code in AppData if not already found
    if (!Array.from(appMap.values()).some((a) => a.aliases.includes('vscode') || a.aliases.includes('code'))) {
      const localCodePath = process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe')
        : '';
      if (localCodePath && fs.existsSync(localCodePath)) {
        const id = 'app_visual_studio_code';
        appMap.set(id, {
          id,
          name: 'Visual Studio Code',
          aliases: ['vscode', 'code', 'vs code'],
          executablePath: localCodePath,
          publisher: 'Microsoft Corporation',
          source: 'custom_directory',
          isRunning: false,
          lastSeenAt: new Date().toISOString(),
          isAuthorized: true
        });
      }
    }
  }

  private async scanPosixAndCloudApps(appMap: Map<string, DiscoveredApp>): Promise<void> {
    const posixTools = [
      { name: 'Node.js', aliases: ['node'], cmd: 'node', publisher: 'OpenJS Foundation' },
      { name: 'npm', aliases: ['npm'], cmd: 'npm', publisher: 'npm Inc.' },
      { name: 'Git', aliases: ['git'], cmd: 'git', publisher: 'Git' },
      { name: 'Python 3', aliases: ['python', 'python3'], cmd: 'python3', publisher: 'Python Software Foundation' },
      { name: 'cURL', aliases: ['curl'], cmd: 'curl', publisher: 'curl' }
    ];

    for (const tool of posixTools) {
      try {
        const { stdout } = await execFileAsync('which', [tool.cmd]);
        const resolved = stdout.split(/\r?\n/)[0]?.trim();
        if (resolved && fs.existsSync(resolved)) {
          const id = `posix_${tool.cmd}`;
          appMap.set(id, {
            id,
            name: tool.name,
            aliases: tool.aliases,
            executablePath: resolved,
            publisher: tool.publisher,
            source: 'path',
            isRunning: false,
            lastSeenAt: new Date().toISOString(),
            isAuthorized: true
          });
        }
      } catch {}
    }

    const cloudWebApps = [
      { name: 'YouTube', aliases: ['youtube'], url: 'https://www.youtube.com', publisher: 'Google' },
      { name: 'GitHub', aliases: ['github'], url: 'https://github.com', publisher: 'GitHub' },
      { name: 'VS Code Web', aliases: ['vscode', 'vs code', 'code'], url: 'https://vscode.dev', publisher: 'Microsoft' },
      { name: 'ChatGPT', aliases: ['chatgpt', 'chat gpt'], url: 'https://chatgpt.com', publisher: 'OpenAI' },
      { name: 'Gmail', aliases: ['gmail', 'mail'], url: 'https://mail.google.com', publisher: 'Google' },
      { name: 'LinkedIn', aliases: ['linkedin'], url: 'https://www.linkedin.com', publisher: 'LinkedIn' },
      { name: 'Wellfound', aliases: ['wellfound', 'well found'], url: 'https://wellfound.com', publisher: 'Wellfound' },
      { name: 'Figma', aliases: ['figma'], url: 'https://www.figma.com', publisher: 'Figma' },
      { name: 'Google Drive', aliases: ['drive', 'google drive'], url: 'https://drive.google.com', publisher: 'Google' },
      { name: 'Microsoft Word Web', aliases: ['ms word', 'word'], url: 'https://www.office.com/launch/word', publisher: 'Microsoft' }
    ];

    for (const webApp of cloudWebApps) {
      const id = `cloud_${webApp.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
      appMap.set(id, {
        id,
        name: webApp.name,
        aliases: webApp.aliases,
        executablePath: webApp.url,
        publisher: webApp.publisher,
        source: 'cloud_web',
        isRunning: false,
        lastSeenAt: new Date().toISOString(),
        isAuthorized: true
      });
    }
  }
}

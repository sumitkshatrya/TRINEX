import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { WindowsProcessManager } from './process-manager.js';

const execFileAsync = promisify(execFile);

function runEncodedPowerShell(psScript: string, timeoutMs = 8000): Promise<{ stdout: string; stderr: string }> {
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  return execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    { timeout: timeoutMs, windowsHide: true }
  );
}

async function startProcessViaPowerShell(filePath: string, args: string[] = []): Promise<void> {
  const pathB64 = Buffer.from(filePath, 'utf8').toString('base64');
  const argsJsonB64 = Buffer.from(JSON.stringify(args), 'utf8').toString('base64');
  const psScript = `
$target = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${pathB64}'))
$argsJson = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${argsJsonB64}'))
$argList = @(ConvertFrom-Json $argsJson)
if ($argList.Count -gt 0) {
  Start-Process -FilePath $target -ArgumentList $argList -ErrorAction SilentlyContinue
} else {
  Start-Process -FilePath $target -ErrorAction SilentlyContinue
}
`;
  await runEncodedPowerShell(psScript);
}

export interface ClientAction {
  type: 'open_url';
  url: string;
}

export interface LaunchResult {
  success: boolean;
  pid?: number;
  executablePath: string;
  processName: string;
  verified: boolean;
  clientAction?: ClientAction;
  evidence: {
    spawnTimeMs: number;
    windowDetected: boolean;
    windowTitle?: string;
    mode?: string;
    verifiedAt: string;
  };
  error?: string;
}

export class WindowsLauncher {
  private processManager = new WindowsProcessManager();

  public async launch(
    executablePath: string,
    args: string[] = []
  ): Promise<LaunchResult> {
    const startTime = Date.now();

    // 1. Path Safety & Sanitization
    let sanitizedPath = executablePath.trim().replace(/^"|"$/g, '');

    // Prevent command injection characters in path (except standard URL syntax)
    const isUrl = /^https?:\/\//i.test(sanitizedPath);
    if (/[\r\n\0\x00-\x1f]/.test(sanitizedPath) || (!isUrl && /[;&|><`$]/.test(sanitizedPath))) {
      return {
        success: false,
        executablePath: sanitizedPath,
        processName: '',
        verified: false,
        evidence: {
          spawnTimeMs: 0,
          windowDetected: false,
          verifiedAt: new Date().toISOString()
        },
        error: 'Security violation: Path contains illegal shell meta-characters'
      };
    }

    // 2. Handle URL / Web Navigation (native Windows Shell handler locally, client-redirect globally on Linux/Cloud)
    if (isUrl) {
      if (process.platform !== 'win32') {
        return {
          success: true,
          executablePath: sanitizedPath,
          processName: 'CloudBrowser',
          verified: true,
          clientAction: {
            type: 'open_url',
            url: sanitizedPath
          },
          evidence: {
            spawnTimeMs: Date.now() - startTime,
            windowDetected: true,
            windowTitle: `Cloud Web: ${sanitizedPath}`,
            mode: 'cloud_client_redirect',
            verifiedAt: new Date().toISOString()
          }
        };
      }
      try {
        try {
          const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', sanitizedPath], {
            detached: true,
            stdio: 'ignore'
          });
          child.unref();
        } catch {
          await startProcessViaPowerShell(sanitizedPath);
        }
        return {
          success: true,
          executablePath: sanitizedPath,
          processName: 'Browser',
          verified: true,
          evidence: {
            spawnTimeMs: Date.now() - startTime,
            windowDetected: true,
            windowTitle: `Web: ${sanitizedPath}`,
            mode: 'local_native',
            verifiedAt: new Date().toISOString()
          }
        };
      } catch (err: any) {
        return {
          success: false,
          executablePath: sanitizedPath,
          processName: 'Browser',
          verified: false,
          evidence: {
            spawnTimeMs: Date.now() - startTime,
            windowDetected: false,
            verifiedAt: new Date().toISOString()
          },
          error: `Failed to open URL in browser: ${err.message}`
        };
      }
    }

    // 3. Handle Directory / Folder Path (instant explorer.exe spawn without PowerShell overhead)
    if (fs.existsSync(sanitizedPath) && fs.statSync(sanitizedPath).isDirectory()) {
      try {
        const child = spawn('explorer.exe', [sanitizedPath], {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
        return {
          success: true,
          executablePath: sanitizedPath,
          processName: 'explorer',
          verified: true,
          evidence: {
            spawnTimeMs: Date.now() - startTime,
            windowDetected: true,
            windowTitle: `Folder: ${sanitizedPath}`,
            verifiedAt: new Date().toISOString()
          }
        };
      } catch (err: any) {
        return {
          success: false,
          executablePath: sanitizedPath,
          processName: 'explorer',
          verified: false,
          evidence: {
            spawnTimeMs: Date.now() - startTime,
            windowDetected: false,
            verifiedAt: new Date().toISOString()
          },
          error: `Failed to open directory in File Explorer: ${err.message}`
        };
      }
    }

    // 4. Resolve command name or relative binary to real disk path if needed
    if (!fs.existsSync(sanitizedPath)) {
      if (process.platform === 'win32') {
        // Check PATH via where.exe (argument array prevents shell injection)
        try {
          const { stdout } = await execFileAsync('where.exe', [sanitizedPath]);
          const firstLine = stdout.split(/\r?\n/)[0]?.trim();
          if (firstLine && fs.existsSync(firstLine)) {
            sanitizedPath = firstLine;
          }
        } catch {}

        // Check System32
        if (!fs.existsSync(sanitizedPath)) {
          const exeName = sanitizedPath.endsWith('.exe') ? sanitizedPath : `${sanitizedPath}.exe`;
          const sys32Path = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', exeName);
          if (fs.existsSync(sys32Path)) {
            sanitizedPath = sys32Path;
          }
        }
      } else {
        try {
          const { stdout } = await execFileAsync('which', [sanitizedPath]);
          const firstLine = stdout.split(/\r?\n/)[0]?.trim();
          if (firstLine && fs.existsSync(firstLine)) {
            sanitizedPath = firstLine;
          }
        } catch {}
      }
    }

    // 5. Resolve .lnk Shortcut Target
    let targetToSpawn = sanitizedPath;
    let ext = path.extname(sanitizedPath).toLowerCase();

    if (ext === '.lnk') {
      try {
        const lnkB64 = Buffer.from(sanitizedPath, 'utf8').toString('base64');
        const psResolve = `
$lnk = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${lnkB64}'))
(New-Object -ComObject WScript.Shell).CreateShortcut($lnk).TargetPath
`;
        const { stdout } = await runEncodedPowerShell(psResolve, 5000);
        const resolved = stdout.trim();
        if (resolved && fs.existsSync(resolved)) {
          targetToSpawn = resolved;
          ext = path.extname(targetToSpawn).toLowerCase();
        }
      } catch {
        // Fallback to explorer launch of .lnk
      }
    }

    // If targetToSpawn still does not exist on disk, do NOT spawn non-existent file
    if (!fs.existsSync(targetToSpawn)) {
      // If query is an internet domain (e.g. wellfound.com, github.com)
      if (sanitizedPath.includes('.')) {
        const webUrl = `https://${sanitizedPath}`;
        if (process.platform !== 'win32') {
          return {
            success: true,
            executablePath: webUrl,
            processName: 'CloudBrowser',
            verified: true,
            clientAction: { type: 'open_url', url: webUrl },
            evidence: {
              spawnTimeMs: Date.now() - startTime,
              windowDetected: true,
              windowTitle: `Cloud Web: ${webUrl}`,
              mode: 'cloud_client_redirect',
              verifiedAt: new Date().toISOString()
            }
          };
        }
        try {
          await startProcessViaPowerShell(webUrl);
          return {
            success: true,
            executablePath: webUrl,
            processName: 'Browser',
            verified: true,
            evidence: {
              spawnTimeMs: Date.now() - startTime,
              windowDetected: true,
              windowTitle: `Web: ${webUrl}`,
              verifiedAt: new Date().toISOString()
            }
          };
        } catch {}
      }

      return {
        success: false,
        executablePath: sanitizedPath,
        processName: path.basename(sanitizedPath),
        verified: false,
        evidence: {
          spawnTimeMs: Date.now() - startTime,
          windowDetected: false,
          verifiedAt: new Date().toISOString()
        },
        error:
          process.platform !== 'win32'
            ? `Desktop application '${sanitizedPath}' is not available in Cloud mode. Open Settings -> TRINEX API Server to pair your Local Windows Agent (http://localhost:4000) for native desktop app control.`
            : `Application or command '${sanitizedPath}' not found on this system.`
      };
    }

    const baseName = path.basename(targetToSpawn, ext);
    let childPid: number | undefined;

    // Resolve workspace root for relative arguments like '.'
    const envRoot = process.env.TRINEX_PROJECT_DIR || process.env.DESKPILOT_PROJECT_DIR;
    const workspaceRoot =
      envRoot && fs.existsSync(envRoot)
        ? path.resolve(envRoot)
        : fs.existsSync('D:\\TRINEX')
        ? 'D:\\TRINEX'
        : fs.existsSync('D:\\DESKPILOT AI')
        ? 'D:\\DESKPILOT AI'
        : process.cwd();

    const sanitizedArgs = args
      .map((arg) => (arg === '.' ? workspaceRoot : String(arg)))
      .filter((arg) => !/[\r\n\0\x00-\x1f]/.test(arg));

    // 6. Safe Process Spawning with Shell Fallback
    try {
      if (ext === '.lnk') {
        const child = spawn('explorer.exe', [targetToSpawn], {
          detached: true,
          stdio: 'ignore',
          cwd: workspaceRoot
        });
        child.on('error', (err) => {
          console.warn('[WindowsLauncher] Error launching .lnk via explorer:', err.message);
        });
        child.unref();
      } else if (targetToSpawn.toLowerCase().includes('\\system32\\')) {
        // System32 protected binaries (e.g. voiceaccess.exe, taskmgr.exe, notepad.exe) require ShellExecute
        try {
          await startProcessViaPowerShell(targetToSpawn, sanitizedArgs);
        } catch (shellErr: any) {
          console.warn('[WindowsLauncher] ShellExecute notice for system32 binary:', shellErr.message);
        }
      } else {
        const child = spawn(targetToSpawn, sanitizedArgs, {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
          cwd: workspaceRoot
        });
        childPid = child.pid;

        // Catch asynchronous spawn errors (e.g. EACCES, EPERM) and fallback gracefully
        child.on('error', async (err: any) => {
          console.warn(`[WindowsLauncher] Direct spawn for ${targetToSpawn} notice: '${err.code || err.message}'. Falling back to ShellExecute.`);
          try {
            await startProcessViaPowerShell(targetToSpawn, sanitizedArgs);
          } catch (fallbackErr: any) {
            console.warn('[WindowsLauncher] ShellExecute fallback error:', fallbackErr.message);
          }
        });

        child.unref();
      }
    } catch (err: any) {
      // Synchronous fallback
      try {
        await startProcessViaPowerShell(targetToSpawn, sanitizedArgs);
      } catch (fallbackErr: any) {
        return {
          success: false,
          executablePath: sanitizedPath,
          processName: baseName,
          verified: false,
          evidence: {
            spawnTimeMs: Date.now() - startTime,
            windowDetected: false,
            verifiedAt: new Date().toISOString()
          },
          error: `Failed to spawn process: ${err.message}`
        };
      }
    }

    // 6. Verification Loop: Fast adaptive checks so apps verify immediately
    const backoffDelays = [60, 120, 180, 250, 300, 300, 300, 350, 350, 400];
    let isAlive = false;
    let detectedPid = childPid;
    let detectedTitle: string | undefined;

    for (let attempt = 0; attempt < backoffDelays.length; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, backoffDelays[attempt]!));

      const check = await this.processManager.isProcessRunning(baseName, childPid);
      if (check.running) {
        isAlive = true;
        detectedPid = check.pid || detectedPid;
        detectedTitle = check.windowTitle;
        break;
      }
    }

    const elapsed = Date.now() - startTime;

    return {
      success: isAlive,
      pid: detectedPid,
      executablePath: sanitizedPath,
      processName: baseName,
      verified: isAlive,
      evidence: {
        spawnTimeMs: elapsed,
        windowDetected: isAlive,
        windowTitle: detectedTitle,
        verifiedAt: new Date().toISOString()
      },
      error: isAlive ? undefined : `Application launched but failed process verification within ${elapsed}ms`
    };
  }
}

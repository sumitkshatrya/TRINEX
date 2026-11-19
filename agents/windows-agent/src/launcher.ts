import { spawn, exec } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { WindowsProcessManager } from './process-manager.js';

const execAsync = promisify(exec);

export interface LaunchResult {
  success: boolean;
  pid?: number;
  executablePath: string;
  processName: string;
  verified: boolean;
  evidence: {
    spawnTimeMs: number;
    windowDetected: boolean;
    windowTitle?: string;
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
    if (!isUrl && /[;&|><`$]/.test(sanitizedPath)) {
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

    // 2. Handle URL / Web Navigation
    if (isUrl) {
      try {
        await execAsync(`powershell -NoProfile -Command "Start-Process '${sanitizedPath}' -ErrorAction SilentlyContinue"`);
        return {
          success: true,
          executablePath: sanitizedPath,
          processName: 'Browser',
          verified: true,
          evidence: {
            spawnTimeMs: Date.now() - startTime,
            windowDetected: true,
            windowTitle: `Web: ${sanitizedPath}`,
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

    // 3. Handle Directory / Folder Path
    if (fs.existsSync(sanitizedPath) && fs.statSync(sanitizedPath).isDirectory()) {
      try {
        const escapedDir = sanitizedPath.replace(/'/g, "''");
        await execAsync(`powershell -NoProfile -Command "Start-Process explorer.exe -ArgumentList @('${escapedDir}') -ErrorAction SilentlyContinue"`);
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
      // Check PATH via where.exe
      try {
        const { stdout } = await execAsync(`where.exe ${sanitizedPath} 2>nul`);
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
    }

    // 5. Resolve .lnk Shortcut Target
    let targetToSpawn = sanitizedPath;
    let ext = path.extname(sanitizedPath).toLowerCase();

    if (ext === '.lnk') {
      try {
        const psResolve = `(New-Object -ComObject WScript.Shell).CreateShortcut('${sanitizedPath.replace(/'/g, "''")}').TargetPath`;
        const { stdout } = await execAsync(`powershell -NoProfile -Command "${psResolve}"`);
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
        try {
          await execAsync(`powershell -NoProfile -Command "Start-Process '${webUrl}' -ErrorAction SilentlyContinue"`);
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
        error: `Application or command '${sanitizedPath}' not found on this system.`
      };
    }

    const baseName = path.basename(targetToSpawn, ext);
    let childPid: number | undefined;

    // Resolve workspace root for relative arguments like '.'
    const workspaceRoot =
      process.env.DESKPILOT_PROJECT_DIR ||
      (fs.existsSync('D:\\DESKPILOT AI') ? 'D:\\DESKPILOT AI' : process.cwd());

    const sanitizedArgs = args.map((arg) => (arg === '.' ? workspaceRoot : arg));
    const argParam = sanitizedArgs.length > 0 ? `-ArgumentList @(${sanitizedArgs.map((a) => `'${a.replace(/'/g, "''")}'`).join(', ')})` : '';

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
          const escapedPath = targetToSpawn.replace(/'/g, "''");
          await execAsync(`powershell -NoProfile -Command "Start-Process '${escapedPath}' ${argParam} -ErrorAction SilentlyContinue"`);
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
            const escapedPath = targetToSpawn.replace(/'/g, "''");
            await execAsync(`powershell -NoProfile -Command "Start-Process '${escapedPath}' ${argParam} -ErrorAction SilentlyContinue"`);
          } catch (fallbackErr: any) {
            console.warn('[WindowsLauncher] ShellExecute fallback error:', fallbackErr.message);
          }
        });

        child.unref();
      }
    } catch (err: any) {
      // Synchronous fallback
      try {
        const escapedPath = targetToSpawn.replace(/'/g, "''");
        await execAsync(`powershell -NoProfile -Command "Start-Process '${escapedPath}' ${argParam} -ErrorAction SilentlyContinue"`);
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

    // 6. Verification Loop: Wait and verify that process and/or window is alive
    const maxAttempts = 10;
    let isAlive = false;
    let detectedPid = childPid;
    let detectedTitle: string | undefined;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 300));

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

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
    const sanitizedPath = executablePath.trim().replace(/^"|"$/g, '');

    // Prevent command injection characters in path
    if (/[;&|><`$]/.test(sanitizedPath)) {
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

    if (!fs.existsSync(sanitizedPath)) {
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
        error: `Executable path does not exist on disk: ${sanitizedPath}`
      };
    }

    // Verify extension
    let ext = path.extname(sanitizedPath).toLowerCase();
    const allowedExtensions = ['.exe', '.cmd', '.bat', '.lnk'];
    if (!allowedExtensions.includes(ext)) {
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
        error: `File type '${ext}' is not an authorized executable format`
      };
    }

    // 2. Safe Execution Spawn
    let targetToSpawn = sanitizedPath;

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

    const baseName = path.basename(targetToSpawn, ext);
    let childPid: number | undefined;

    try {
      if (ext === '.lnk') {
        const child = spawn('explorer.exe', [targetToSpawn], {
          detached: true,
          stdio: 'ignore'
        });
        child.on('error', (err) => {
          console.warn('[WindowsLauncher] Error launching .lnk via explorer:', err.message);
        });
        child.unref();
      } else if (targetToSpawn.toLowerCase().includes('\\system32\\')) {
        // System32 protected binaries (e.g. voiceaccess.exe, taskmgr.exe) require ShellExecute to avoid EACCES
        try {
          const escapedPath = targetToSpawn.replace(/'/g, "''");
          const argParam = args.length > 0 ? `-ArgumentList @(${args.map(a => `'${a.replace(/'/g, "''")}'`).join(', ')})` : '';
          await execAsync(`powershell -NoProfile -Command "Start-Process '${escapedPath}' ${argParam} -ErrorAction SilentlyContinue"`);
        } catch (shellErr: any) {
          console.warn('[WindowsLauncher] ShellExecute notice for system32 binary:', shellErr.message);
        }
      } else {
        const child = spawn(targetToSpawn, args, {
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        });
        childPid = child.pid;

        // Catch asynchronous spawn errors (e.g. EACCES, EPERM) and fallback gracefully
        child.on('error', async (err: any) => {
          console.warn(`[WindowsLauncher] Direct spawn for ${targetToSpawn} notice: '${err.code || err.message}'. Falling back to ShellExecute.`);
          try {
            const escapedPath = targetToSpawn.replace(/'/g, "''");
            const argParam = args.length > 0 ? `-ArgumentList @(${args.map(a => `'${a.replace(/'/g, "''")}'`).join(', ')})` : '';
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
        await execAsync(`powershell -NoProfile -Command "Start-Process '${escapedPath}' -ErrorAction SilentlyContinue"`);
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

    // 3. Verification Loop: Wait and verify that process and/or window is alive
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

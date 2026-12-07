import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ProcessInfo } from '@deskpilot/shared-types';

const execFileAsync = promisify(execFile);

function runEncodedPowerShell(psScript: string, timeoutMs = 8000): Promise<{ stdout: string; stderr: string }> {
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  return execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    { timeout: timeoutMs, windowsHide: true }
  );
}

export class WindowsProcessManager {
  public async listRunningProcesses(): Promise<ProcessInfo[]> {
    if (process.platform !== 'win32') {
      try {
        const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,comm=,rss=']);
        return stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(0, 50)
          .map((line) => {
            const parts = line.split(/\s+/);
            const pid = parseInt(parts[0] || '0', 10);
            const name = parts[1] || 'process';
            const rssKb = parseInt(parts[2] || '0', 10);
            return {
              pid,
              name,
              windowTitle: `Cloud Runtime (${process.platform})`,
              memoryMb: Number.isFinite(rssKb) ? Math.round(rssKb / 1024) : undefined,
              startedAt: new Date().toISOString()
            };
          })
          .filter((p) => p.pid > 0);
      } catch {
        return [];
      }
    }

    try {
      const psScript = `
        Get-Process | Where-Object { $_.MainWindowTitle } |
          Select-Object Id, ProcessName, MainWindowTitle, Path, WorkingSet64 |
          ConvertTo-Json -Compress
      `;

      const { stdout } = await runEncodedPowerShell(psScript, 8000);
      if (!stdout || stdout.trim() === '') return [];

      const raw = JSON.parse(stdout);
      const items = Array.isArray(raw) ? raw : [raw];

      return items.map((item) => ({
        pid: item.Id,
        name: item.ProcessName,
        executablePath: item.Path || undefined,
        windowTitle: item.MainWindowTitle || undefined,
        memoryMb: item.WorkingSet64 ? Math.round(item.WorkingSet64 / (1024 * 1024)) : undefined,
        startedAt: new Date().toISOString()
      }));
    } catch {
      return [];
    }
  }

  public async isProcessRunning(
    processNameOrPath: string,
    targetPid?: number
  ): Promise<{ running: boolean; pid?: number; windowTitle?: string }> {
    // 1. If PID is known, check Node signal 0 first (fastest and most reliable)
    if (targetPid && targetPid > 0) {
      try {
        process.kill(targetPid, 0);
        return {
          running: true,
          pid: targetPid,
          windowTitle: `${processNameOrPath} (PID: ${targetPid})`
        };
      } catch {
        // Not running under this PID, fallback to name search
      }
    }

    const rawClean = processNameOrPath
      .replace(/\.exe$/i, '')
      .replace(/\.cmd$/i, '')
      .replace(/\.lnk$/i, '')
      .split(/[\\/]/)
      .pop() || processNameOrPath;

    const candidates: string[] = [rawClean];
    const lower = rawClean.toLowerCase();
    if (lower.includes('code') || lower.includes('visual studio')) {
      candidates.unshift('Code');
    } else if (lower.includes('notepad')) {
      candidates.unshift('notepad');
    } else if (lower.includes('terminal') || lower.includes('wt')) {
      candidates.unshift('WindowsTerminal', 'wt');
    } else if (lower.includes('voiceaccess') || lower.includes('voice access')) {
      candidates.unshift('voiceaccess');
    } else if (lower.includes('chrome')) {
      candidates.unshift('chrome');
    } else if (lower.includes('calc')) {
      candidates.unshift('CalculatorApp', 'calc');
    } else if (lower.includes('edge')) {
      candidates.unshift('msedge');
    } else if (lower.includes('spotify')) {
      candidates.unshift('Spotify');
    }

    // Pass 1: Fast native tasklist check across all candidates (avoids PowerShell cold-start delay)
    for (const name of candidates) {
      const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeName) continue;

      try {
        const { stdout } = await execFileAsync(
          'tasklist.exe',
          ['/FI', `IMAGENAME eq ${safeName}.exe`, '/FO', 'CSV', '/NH'],
          { timeout: 3000, windowsHide: true }
        );
        if (stdout && stdout.toLowerCase().includes(safeName.toLowerCase())) {
          // Parse CSV: "Code.exe","27364","Console","1","24,596 K"
          const match = stdout.match(/"([^"]+)","(\d+)"/);
          const foundPid = match && match[2] ? parseInt(match[2], 10) : undefined;
          return {
            running: true,
            pid: foundPid || targetPid,
            windowTitle: `${safeName} Active Window`
          };
        }
      } catch {
        // continue
      }
    }

    // Pass 2: Single batched PowerShell fallback only if tasklist didn't match
    const safeCandidates = candidates
      .map((name) => name.replace(/[^a-zA-Z0-9_-]/g, ''))
      .filter(Boolean);
    if (safeCandidates.length > 0) {
      try {
        const namesArg = safeCandidates.map((n) => `'${n}'`).join(',');
        const { stdout: psOut } = await runEncodedPowerShell(
          `Get-Process -Name ${namesArg} -ErrorAction SilentlyContinue | Select-Object -First 1 -Property Id,ProcessName | ConvertTo-Json -Compress`,
          5000
        );
        if (psOut && psOut.trim()) {
          const parsed = JSON.parse(psOut);
          const parsedPid = Number(parsed?.Id);
          if (parsedPid > 0) {
            return {
              running: true,
              pid: parsedPid,
              windowTitle: `${parsed.ProcessName || safeCandidates[0]} Active Window`
            };
          }
        }
      } catch {
        // continue
      }
    }

    return { running: false };
  }

  public async focusWindow(pid: number): Promise<boolean> {
    if (!Number.isInteger(pid) || pid <= 0) {
      return false;
    }
    try {
      const psScript = `
        $sig = @'
          [DllImport("user32.dll")]
          public static extern bool SetForegroundWindow(IntPtr hWnd);
          [DllImport("user32.dll")]
          public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
'@
        Add-Type -MemberDefinition $sig -Name Win32Utils -Namespace DeskPilot
        $p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue
        if ($p -and $p.MainWindowHandle -ne 0) {
          [DeskPilot.Win32Utils]::ShowWindowAsync($p.MainWindowHandle, 9)
          [DeskPilot.Win32Utils]::SetForegroundWindow($p.MainWindowHandle)
        }
      `;
      await runEncodedPowerShell(psScript, 5000);
      return true;
    } catch {
      return false;
    }
  }

  public async closeProcess(pid: number): Promise<boolean> {
    // Reject invalid, critical OS kernel (<= 4), or self API server PIDs
    if (!Number.isInteger(pid) || pid <= 4 || pid === process.pid) {
      return false;
    }
    try {
      await runEncodedPowerShell(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`, 5000);
      return true;
    } catch {
      return false;
    }
  }
}

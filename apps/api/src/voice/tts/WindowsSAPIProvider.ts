import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChildProcess, execFile, spawn } from 'node:child_process';
import { InstalledVoiceInfo, VoiceProfileId } from '@deskpilot/shared-types';
import {
  TTSProvider,
  TTSRequest,
  TTSResult,
  TTSVoiceInfo,
  isValidWavBytes,
  sanitizeVoiceErrorMessage
} from '@deskpilot/voice-engine';

export interface PowerShellExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
  spawnError?: string;
}

export interface WindowsSAPIExecutor {
  findPowerShell(): Promise<string | null>;
  runEncodedScript(
    psExe: string,
    encodedCommand: string,
    options: { signal?: AbortSignal; timeoutMs: number }
  ): Promise<PowerShellExecResult>;
}

const KNOWN_FEMALE_HINTS = ['zira', 'aria', 'jenny', 'heera', 'kalpana', 'swara', 'neerja', 'hazel', 'susan', 'female'];
const KNOWN_MALE_HINTS = ['david', 'mark', 'guy', 'ravi', 'hemant', 'madhur', 'prabhat', 'george', 'daniel', 'male'];

function inferGender(name: string, rawGender?: string): 'female' | 'male' | 'unknown' {
  const g = (rawGender || '').toLowerCase();
  if (g === 'female') return 'female';
  if (g === 'male') return 'male';
  const lower = name.toLowerCase();
  if (KNOWN_FEMALE_HINTS.some((h) => lower.includes(h))) return 'female';
  if (KNOWN_MALE_HINTS.some((h) => lower.includes(h))) return 'male';
  return 'unknown';
}

function killChildTree(proc: ChildProcess): void {
  const pid = proc.pid;
  try {
    if (!proc.killed) {
      proc.kill('SIGTERM');
    }
  } catch {}
  if (process.platform === 'win32' && pid) {
    try {
      execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => {});
    } catch {}
  } else {
    try {
      if (!proc.killed) proc.kill('SIGKILL');
    } catch {}
  }
}

export const defaultWindowsSAPIExecutor: WindowsSAPIExecutor = {
  async findPowerShell(): Promise<string | null> {
    if (process.platform !== 'win32') return null;

    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    const directCandidates = [
      path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      'C:\\Program Files\\PowerShell\\7\\pwsh.exe'
    ];
    for (const candidate of directCandidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }

    for (const exe of ['powershell.exe', 'pwsh.exe']) {
      const resolved = await new Promise<string | null>((resolve) => {
        execFile('where.exe', [exe], { timeout: 2000 }, (err, stdout) => {
          if (err || !stdout) return resolve(null);
          const first = stdout.split(/\r?\n/)[0]?.trim();
          resolve(first && fs.existsSync(first) ? first : null);
        });
      });
      if (resolved) return resolved;
    }

    return null;
  },

  runEncodedScript(
    psExe: string,
    encodedCommand: string,
    options: { signal?: AbortSignal; timeoutMs: number }
  ): Promise<PowerShellExecResult> {
    return new Promise((resolve) => {
      if (options.signal?.aborted) {
        resolve({
          exitCode: null,
          stdout: '',
          stderr: '',
          timedOut: false,
          cancelled: true
        });
        return;
      }

      let settled = false;
      let timedOut = false;
      let cancelled = false;
      let stdout = '';
      let stderr = '';
      let timer: NodeJS.Timeout | null = null;

      const proc = spawn(
        psExe,
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedCommand],
        {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        }
      );

      const finish = (result: PowerShellExecResult) => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        options.signal?.removeEventListener('abort', onAbort);
        resolve(result);
      };

      const onAbort = () => {
        cancelled = true;
        killChildTree(proc);
        finish({
          exitCode: null,
          stdout: stdout.slice(0, 2000),
          stderr: stderr.slice(0, 2000),
          timedOut: false,
          cancelled: true
        });
      };

      options.signal?.addEventListener('abort', onAbort, { once: true });

      timer = setTimeout(() => {
        timedOut = true;
        killChildTree(proc);
        finish({
          exitCode: null,
          stdout: stdout.slice(0, 2000),
          stderr: stderr.slice(0, 2000) || `PowerShell SAPI timed out after ${options.timeoutMs}ms`,
          timedOut: true,
          cancelled: false
        });
      }, Math.max(500, options.timeoutMs));

      if (typeof timer.unref === 'function') {
        timer.unref();
      }

      proc.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < 16384) {
          stdout += chunk.toString('utf8');
        }
      });

      proc.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < 16384) {
          stderr += chunk.toString('utf8');
        }
      });

      proc.once('error', (err) => {
        finish({
          exitCode: null,
          stdout: stdout.slice(0, 2000),
          stderr: stderr.slice(0, 2000),
          timedOut: false,
          cancelled: false,
          spawnError: err.message
        });
      });

      proc.once('exit', (code) => {
        finish({
          exitCode: code,
          stdout: stdout.slice(0, 8192),
          stderr: stderr.slice(0, 2000),
          timedOut,
          cancelled
        });
      });
    });
  }
};

export interface SapiProbeResult {
  available: boolean;
  powershellPath: string | null;
  voices: InstalledVoiceInfo[];
  error?: string;
  checkedAt: string;
}

export class WindowsSAPIProvider implements TTSProvider {
  public readonly id = 'windows_sapi' as const;
  private cachedProbe: SapiProbeResult | null = null;
  private probeTimestampMs = 0;
  private readonly cacheTtlMs = 5 * 60 * 1000;

  constructor(private executor: WindowsSAPIExecutor = defaultWindowsSAPIExecutor) {}

  public isAvailable(): Promise<boolean> {
    if (process.platform !== 'win32') return Promise.resolve(false);
    return this.probe().then((p) => p.available);
  }

  public getCachedProbe(): SapiProbeResult | null {
    return this.cachedProbe;
  }

  public async probe(forceRefresh = false): Promise<SapiProbeResult> {
    if (process.platform !== 'win32') {
      const res: SapiProbeResult = {
        available: false,
        powershellPath: null,
        voices: [],
        error: 'Windows SAPI is only available on Windows hosts',
        checkedAt: new Date().toISOString()
      };
      this.cachedProbe = res;
      return res;
    }

    if (!forceRefresh && this.cachedProbe && Date.now() - this.probeTimestampMs < this.cacheTtlMs) {
      return this.cachedProbe;
    }

    const psExe = await this.executor.findPowerShell();
    if (!psExe) {
      const res: SapiProbeResult = {
        available: false,
        powershellPath: null,
        voices: [],
        error: 'PowerShell executable not found on system',
        checkedAt: new Date().toISOString()
      };
      this.cachedProbe = res;
      this.probeTimestampMs = Date.now();
      return res;
    }

    const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $list = @($synth.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object {
    [PSCustomObject]@{
      id = $_.VoiceInfo.Name
      name = $_.VoiceInfo.Name
      gender = $_.VoiceInfo.Gender.ToString()
      culture = $_.VoiceInfo.Culture.Name
    }
  })
  if ($list.Count -eq 0) {
    Write-Output '[]'
  } else {
    $list | ConvertTo-Json -Compress
  }
} finally {
  $synth.Dispose()
}
`;
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const execRes = await this.executor.runEncodedScript(psExe, encoded, { timeoutMs: 4500 });

    if (execRes.spawnError || execRes.timedOut || execRes.exitCode !== 0) {
      const errReason =
        execRes.spawnError ||
        (execRes.timedOut ? 'SAPI voice discovery timed out' : '') ||
        sanitizeVoiceErrorMessage(execRes.stderr) ||
        `PowerShell exited with code ${execRes.exitCode}`;
      const res: SapiProbeResult = {
        available: false,
        powershellPath: psExe,
        voices: [],
        error: errReason,
        checkedAt: new Date().toISOString()
      };
      this.cachedProbe = res;
      this.probeTimestampMs = Date.now();
      return res;
    }

    let parsedRaw: any[] = [];
    try {
      const trimmed = execRes.stdout.trim();
      if (trimmed) {
        const parsed = JSON.parse(trimmed);
        parsedRaw = Array.isArray(parsed) ? parsed : [parsed];
      }
    } catch (err: any) {
      const res: SapiProbeResult = {
        available: false,
        powershellPath: psExe,
        voices: [],
        error: `Failed to parse SAPI voice list: ${err?.message || 'invalid JSON'}`,
        checkedAt: new Date().toISOString()
      };
      this.cachedProbe = res;
      this.probeTimestampMs = Date.now();
      return res;
    }

    const voices: InstalledVoiceInfo[] = parsedRaw
      .filter((v) => v && typeof v.name === 'string' && v.name.trim())
      .map((v, idx) => ({
        id: v.name.trim(),
        name: v.name.trim(),
        gender: inferGender(v.name, v.gender),
        language: typeof v.culture === 'string' && v.culture.trim() ? v.culture.trim() : 'en-US',
        provider: 'windows_sapi' as const,
        isDefault: idx === 0
      }));

    const res: SapiProbeResult = {
      available: voices.length > 0,
      powershellPath: psExe,
      voices,
      error: voices.length > 0 ? undefined : 'No enabled Windows SAPI voices found',
      checkedAt: new Date().toISOString()
    };
    this.cachedProbe = res;
    this.probeTimestampMs = Date.now();
    return res;
  }

  public async listVoices(): Promise<TTSVoiceInfo[]> {
    const probe = await this.probe();
    return probe.voices;
  }

  public selectBestInstalledVoice(
    voices: InstalledVoiceInfo[],
    profile: VoiceProfileId,
    preferredIdsRaw?: string
  ): InstalledVoiceInfo | null {
    if (!voices || voices.length === 0) return null;

    const candidates = (preferredIdsRaw || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    // 1. Exact or partial match from caller preference that matches gender when known
    for (const candidate of candidates) {
      const match = voices.find(
        (v) =>
          (v.gender === profile || (profile === 'trinex' ? v.gender !== 'female' : v.gender !== 'male')) &&
          (v.id.toLowerCase() === candidate || v.name.toLowerCase().includes(candidate))
      );
      if (match) return match;
    }

    // 2. Match any installed voice of matching gender
    const desiredGender = profile === 'female' ? 'female' : 'male';
    const genderMatch = voices.find((v) => v.gender === desiredGender);
    if (genderMatch) return genderMatch;

    // 3. Fallback to first installed enabled SAPI voice
    return voices[0] || null;
  }

  public async synthesize(
    request: TTSRequest,
    options: { signal: AbortSignal; timeoutMs: number }
  ): Promise<TTSResult> {
    const start = Date.now();
    const probe = await this.probe();

    if (!probe.available || !probe.powershellPath || probe.voices.length === 0) {
      return {
        success: false,
        provider: this.id,
        voiceId: '',
        audioFormat: 'wav',
        error: probe.error || 'Windows SAPI is unavailable',
        latencyMs: Date.now() - start
      };
    }

    const chosenVoice = this.selectBestInstalledVoice(
      probe.voices,
      request.selectedVoice,
      request.voiceId
    );
    if (!chosenVoice) {
      return {
        success: false,
        provider: this.id,
        voiceId: '',
        audioFormat: 'wav',
        error: 'No compatible SAPI voice installed',
        latencyMs: Date.now() - start
      };
    }

    const tempWavPath = path.join(
      os.tmpdir(),
      `trinex-sapi-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.wav`
    );

    const speechRate = typeof request.speechRate === 'number' ? request.speechRate : 1.0;
    const sapiRate = Math.max(-5, Math.min(5, Math.round((speechRate - 1.0) * 5)));
    const speechVol = typeof request.speechVolume === 'number' ? request.speechVolume : 1.0;
    const sapiVol = Math.max(0, Math.min(100, Math.round(speechVol * 100)));

    // Pass text and file paths as base64 UTF-8 / literal to avoid any PowerShell injection issues
    const textB64 = Buffer.from(request.text.slice(0, 800), 'utf8').toString('base64');
    const voiceB64 = Buffer.from(chosenVoice.id, 'utf8').toString('base64');
    const wavPathB64 = Buffer.from(tempWavPath, 'utf8').toString('base64');

    const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${textB64}'))
$voiceName = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${voiceB64}'))
$wavPath = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${wavPathB64}'))
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $synth.SelectVoice($voiceName)
  $synth.Rate = ${sapiRate}
  $synth.Volume = ${sapiVol}
  $synth.SetOutputToWaveFile($wavPath)
  $synth.Speak($text)
  $synth.SetOutputToNull()
} finally {
  $synth.Dispose()
}
`;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');

    try {
      const execRes = await this.executor.runEncodedScript(probe.powershellPath, encoded, {
        signal: options.signal,
        timeoutMs: options.timeoutMs
      });

      if (execRes.cancelled || options.signal.aborted) {
        return {
          success: false,
          provider: this.id,
          voiceId: chosenVoice.id,
          audioFormat: 'wav',
          cancelled: true,
          error: 'Windows SAPI synthesis cancelled',
          latencyMs: Date.now() - start
        };
      }

      if (execRes.spawnError || execRes.timedOut || execRes.exitCode !== 0) {
        return {
          success: false,
          provider: this.id,
          voiceId: chosenVoice.id,
          audioFormat: 'wav',
          error:
            execRes.spawnError ||
            (execRes.timedOut ? `SAPI synthesis timed out after ${options.timeoutMs}ms` : '') ||
            sanitizeVoiceErrorMessage(execRes.stderr) ||
            `PowerShell exited with code ${execRes.exitCode}`,
          latencyMs: Date.now() - start
        };
      }

      if (!fs.existsSync(tempWavPath)) {
        return {
          success: false,
          provider: this.id,
          voiceId: chosenVoice.id,
          audioFormat: 'wav',
          error: 'Windows SAPI exited 0 but did not produce an output WAV file',
          latencyMs: Date.now() - start
        };
      }

      const wavBytes = await fs.promises.readFile(tempWavPath);
      if (!isValidWavBytes(wavBytes)) {
        return {
          success: false,
          provider: this.id,
          voiceId: chosenVoice.id,
          audioFormat: 'wav',
          error: 'Windows SAPI produced an empty or invalid WAV audio file',
          latencyMs: Date.now() - start
        };
      }

      return {
        success: true,
        provider: this.id,
        voiceId: chosenVoice.id,
        audioBase64: wavBytes.toString('base64'),
        mimeType: 'audio/wav',
        audioFormat: 'wav',
        latencyMs: Date.now() - start
      };
    } catch (err: any) {
      return {
        success: false,
        provider: this.id,
        voiceId: chosenVoice.id,
        audioFormat: 'wav',
        error: sanitizeVoiceErrorMessage(err),
        latencyMs: Date.now() - start
      };
    } finally {
      await fs.promises.unlink(tempWavPath).catch(() => {});
    }
  }
}

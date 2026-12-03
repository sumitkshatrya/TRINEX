import { execFile } from 'node:child_process';
import { TTSProvider, TTSRequest, TTSResult } from '@deskpilot/voice-engine';

function commandExists(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    const locator = process.platform === 'win32' ? 'where.exe' : 'which';
    execFile(locator, [cmd], { timeout: 1500 }, (err) => {
      resolve(!err);
    });
  });
}

export class MacOSSpeechProvider implements TTSProvider {
  public readonly id = 'web_speech' as const;

  public async isAvailable(): Promise<boolean> {
    if (process.platform !== 'darwin') return false;
    return commandExists('say');
  }

  public async synthesize(request: TTSRequest): Promise<TTSResult> {
    return {
      success: false,
      provider: this.id,
      voiceId: request.voiceId || 'macOS-say',
      audioFormat: 'wav',
      error: 'macOS uses Web Speech synthesis in renderer as primary provider',
      latencyMs: 0
    };
  }
}

export class LinuxTTSProvider implements TTSProvider {
  public readonly id = 'web_speech' as const;

  public async isAvailable(): Promise<boolean> {
    if (process.platform !== 'linux') return false;
    return (await commandExists('espeak-ng')) || (await commandExists('spd-say'));
  }

  public async synthesize(request: TTSRequest): Promise<TTSResult> {
    return {
      success: false,
      provider: this.id,
      voiceId: request.voiceId || 'linux-espeak',
      audioFormat: 'wav',
      error: 'Linux server delegates TTS to Cloud TTS or Browser Web Speech',
      latencyMs: 0
    };
  }
}

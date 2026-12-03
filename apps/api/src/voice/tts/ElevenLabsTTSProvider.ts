import {
  TTSProvider,
  TTSRequest,
  TTSResult,
  sanitizeVoiceErrorMessage
} from '@deskpilot/voice-engine';
import { createLinkedAbortController } from '../stt/OpenRouterSTTProvider.js';

export class ElevenLabsTTSProvider implements TTSProvider {
  public readonly id = 'elevenlabs' as const;

  constructor(private fetchFn: typeof fetch = fetch) {}

  public isAvailable(): boolean {
    return Boolean(process.env.ELEVENLABS_API_KEY?.trim());
  }

  public resolveVoiceId(selectedVoice: 'female' | 'trinex', overrideId?: string): string {
    if (overrideId && overrideId.trim()) return overrideId.trim();
    if (selectedVoice === 'trinex') {
      return (
        process.env.ELEVENLABS_TRINEX_VOICE_ID?.trim() ||
        process.env.TRINEX_VOICE_ID?.trim() ||
        ''
      );
    }
    return (
      process.env.ELEVENLABS_FEMALE_VOICE_ID?.trim() ||
      process.env.FEMALE_VOICE_ID?.trim() ||
      ''
    );
  }

  public async synthesize(
    request: TTSRequest,
    options: { signal: AbortSignal; timeoutMs: number }
  ): Promise<TTSResult> {
    const start = Date.now();
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
    const elVoiceId = this.resolveVoiceId(request.selectedVoice, request.voiceId);

    if (!apiKey || !elVoiceId) {
      return {
        success: false,
        provider: this.id,
        voiceId: elVoiceId,
        audioFormat: 'mp3',
        error: !apiKey
          ? 'ELEVENLABS_API_KEY not configured'
          : `No ElevenLabs voice ID configured for '${request.selectedVoice}'`,
        latencyMs: 0
      };
    }

    const linked = createLinkedAbortController(options.signal, options.timeoutMs);
    try {
      const res = await this.fetchFn(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(elVoiceId)}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg'
          },
          body: JSON.stringify({
            text: request.text.slice(0, 800),
            model_id: 'eleven_multilingual_v2'
          }),
          signal: linked.controller.signal
        }
      );

      if (options.signal.aborted) {
        return {
          success: false,
          provider: this.id,
          voiceId: elVoiceId,
          audioFormat: 'mp3',
          cancelled: true,
          error: 'ElevenLabs request aborted',
          latencyMs: Date.now() - start
        };
      }

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as any;
        return {
          success: false,
          provider: this.id,
          voiceId: elVoiceId,
          audioFormat: 'mp3',
          error: sanitizeVoiceErrorMessage(errData?.detail?.message || `HTTP ${res.status}`),
          latencyMs: Date.now() - start
        };
      }

      const arrayBuf = await res.arrayBuffer();
      if (options.signal.aborted) {
        return {
          success: false,
          provider: this.id,
          voiceId: elVoiceId,
          audioFormat: 'mp3',
          cancelled: true,
          error: 'Stale ElevenLabs buffer discarded',
          latencyMs: Date.now() - start
        };
      }

      return {
        success: true,
        provider: this.id,
        voiceId: elVoiceId,
        audioBase64: Buffer.from(arrayBuf).toString('base64'),
        mimeType: 'audio/mpeg',
        audioFormat: 'mp3',
        latencyMs: Date.now() - start
      };
    } catch (err: any) {
      if (options.signal.aborted) {
        return {
          success: false,
          provider: this.id,
          voiceId: elVoiceId,
          audioFormat: 'mp3',
          cancelled: true,
          error: 'ElevenLabs request aborted',
          latencyMs: Date.now() - start
        };
      }
      return {
        success: false,
        provider: this.id,
        voiceId: elVoiceId,
        audioFormat: 'mp3',
        error: linked.didTimeout()
          ? `ElevenLabs timed out after ${options.timeoutMs}ms`
          : sanitizeVoiceErrorMessage(err),
        latencyMs: Date.now() - start
      };
    } finally {
      linked.cleanup();
    }
  }
}

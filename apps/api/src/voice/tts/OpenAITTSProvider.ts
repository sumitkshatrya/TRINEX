import {
  TTSProvider,
  TTSRequest,
  TTSResult,
  sanitizeVoiceErrorMessage
} from '@deskpilot/voice-engine';
import { createLinkedAbortController } from '../stt/OpenRouterSTTProvider.js';

export class OpenAITTSProvider implements TTSProvider {
  public readonly id = 'openai_tts' as const;

  constructor(private fetchFn: typeof fetch = fetch) {}

  public isAvailable(): boolean {
    return Boolean(process.env.OPENAI_API_KEY?.trim());
  }

  public resolveVoiceId(selectedVoice: 'female' | 'trinex', overrideId?: string): string {
    if (overrideId && overrideId.trim()) return overrideId.trim();
    return selectedVoice === 'trinex'
      ? process.env.OPENAI_TTS_TRINEX_VOICE?.trim() || 'onyx'
      : process.env.OPENAI_TTS_FEMALE_VOICE?.trim() || 'nova';
  }

  public async synthesize(
    request: TTSRequest,
    options: { signal: AbortSignal; timeoutMs: number }
  ): Promise<TTSResult> {
    const start = Date.now();
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    const openAiVoice = this.resolveVoiceId(request.selectedVoice, request.voiceId);

    if (!apiKey) {
      return {
        success: false,
        provider: this.id,
        voiceId: openAiVoice,
        audioFormat: 'mp3',
        error: 'OPENAI_API_KEY not configured',
        latencyMs: 0
      };
    }

    const linked = createLinkedAbortController(options.signal, options.timeoutMs);
    try {
      const res = await this.fetchFn('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini-tts',
          voice: openAiVoice,
          input: request.text.slice(0, 800),
          response_format: 'mp3',
          speed: Math.min(2.0, Math.max(0.5, request.speechRate ?? 1.0))
        }),
        signal: linked.controller.signal
      });

      if (options.signal.aborted) {
        return {
          success: false,
          provider: this.id,
          voiceId: openAiVoice,
          audioFormat: 'mp3',
          cancelled: true,
          error: 'OpenAI TTS request aborted',
          latencyMs: Date.now() - start
        };
      }

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as any;
        return {
          success: false,
          provider: this.id,
          voiceId: openAiVoice,
          audioFormat: 'mp3',
          error: sanitizeVoiceErrorMessage(errData?.error?.message || `HTTP ${res.status}`),
          latencyMs: Date.now() - start
        };
      }

      const arrayBuf = await res.arrayBuffer();
      if (options.signal.aborted) {
        return {
          success: false,
          provider: this.id,
          voiceId: openAiVoice,
          audioFormat: 'mp3',
          cancelled: true,
          error: 'Stale OpenAI audio buffer discarded',
          latencyMs: Date.now() - start
        };
      }

      return {
        success: true,
        provider: this.id,
        voiceId: openAiVoice,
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
          voiceId: openAiVoice,
          audioFormat: 'mp3',
          cancelled: true,
          error: 'OpenAI TTS request aborted',
          latencyMs: Date.now() - start
        };
      }
      return {
        success: false,
        provider: this.id,
        voiceId: openAiVoice,
        audioFormat: 'mp3',
        error: linked.didTimeout()
          ? `OpenAI TTS timed out after ${options.timeoutMs}ms`
          : sanitizeVoiceErrorMessage(err),
        latencyMs: Date.now() - start
      };
    } finally {
      linked.cleanup();
    }
  }
}

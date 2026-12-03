import {
  STTProvider,
  STTProviderResult,
  STTRequest,
  sanitizeVoiceErrorMessage
} from '@deskpilot/voice-engine';
import { createLinkedAbortController } from './OpenRouterSTTProvider.js';

export class OpenAIWhisperProvider implements STTProvider {
  public readonly id = 'openai_whisper';

  constructor(private fetchFn: typeof fetch = fetch) {}

  public isConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY?.trim());
  }

  public async transcribe(
    request: STTRequest,
    options: { signal: AbortSignal; timeoutMs: number }
  ): Promise<STTProviderResult> {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    const start = Date.now();
    if (!apiKey) {
      return {
        success: false,
        provider: this.id,
        transcript: '',
        retryable: false,
        error: 'OPENAI_API_KEY not configured',
        latencyMs: 0
      };
    }

    if (options.signal.aborted) {
      return {
        success: false,
        provider: this.id,
        transcript: '',
        retryable: false,
        error: 'Cancelled before OpenAI Whisper request',
        latencyMs: 0
      };
    }

    const linked = createLinkedAbortController(options.signal, options.timeoutMs);
    try {
      const audioBuffer = Buffer.from(request.audioBase64, 'base64');
      const formData = new FormData();
      const blob = new Blob([audioBuffer], { type: request.normalizedMime });
      formData.append('file', blob, `recording.${request.ext}`);
      formData.append('model', process.env.OPENAI_STT_MODEL?.trim() || 'whisper-1');
      formData.append(
        'prompt',
        request.promptHint || 'TRINEX automation: VS Code open karo, Notepad chalao, Inspect project'
      );

      const res = await this.fetchFn('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`
        },
        body: formData,
        signal: linked.controller.signal
      });

      if (res.ok) {
        const data = (await res.json()) as { text?: string };
        const transcript = (data.text || '').trim();
        if (!transcript) {
          return {
            success: false,
            provider: this.id,
            transcript: '',
            emptyAudio: true,
            retryable: false,
            latencyMs: Date.now() - start
          };
        }
        return {
          success: true,
          provider: this.id,
          transcript,
          latencyMs: Date.now() - start
        };
      }

      const errData = (await res.json().catch(() => ({}))) as any;
      const errMsg = sanitizeVoiceErrorMessage(errData?.error?.message || `HTTP ${res.status}`);
      return {
        success: false,
        provider: this.id,
        transcript: '',
        statusCode: res.status,
        retryable: res.status === 429 || res.status >= 500,
        error: errMsg,
        latencyMs: Date.now() - start
      };
    } catch (err: any) {
      if (options.signal.aborted) {
        return {
          success: false,
          provider: this.id,
          transcript: '',
          retryable: false,
          error: 'Request cancelled',
          latencyMs: Date.now() - start
        };
      }
      const timedOut = linked.didTimeout() || err?.name === 'AbortError';
      return {
        success: false,
        provider: this.id,
        transcript: '',
        timedOut,
        retryable: true,
        error: timedOut
          ? `OpenAI Whisper timed out after ${options.timeoutMs}ms`
          : sanitizeVoiceErrorMessage(err),
        latencyMs: Date.now() - start
      };
    } finally {
      linked.cleanup();
    }
  }
}

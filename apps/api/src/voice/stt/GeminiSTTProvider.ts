import {
  STTProvider,
  STTProviderResult,
  STTRequest,
  sanitizeVoiceErrorMessage
} from '@deskpilot/voice-engine';
import { createLinkedAbortController } from './OpenRouterSTTProvider.js';

export class GeminiSTTProvider implements STTProvider {
  public readonly id = 'gemini_audio';

  constructor(private fetchFn: typeof fetch = fetch) {}

  public isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY?.trim());
  }

  public async transcribe(
    request: STTRequest,
    options: { signal: AbortSignal; timeoutMs: number }
  ): Promise<STTProviderResult> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const start = Date.now();
    if (!apiKey) {
      return {
        success: false,
        provider: this.id,
        transcript: '',
        retryable: false,
        error: 'GEMINI_API_KEY not configured',
        latencyMs: 0
      };
    }

    const candidateModels = [
      process.env.GEMINI_STT_MODEL?.trim(),
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-1.5-flash'
    ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

    let lastError = 'Gemini Audio transcription failed';
    let lastStatus: number | undefined;
    let anyTimedOut = false;
    let lastRetryable = true;

    for (const modelId of candidateModels) {
      if (options.signal.aborted) {
        return {
          success: false,
          provider: this.id,
          transcript: '',
          retryable: false,
          error: 'Cancelled before Gemini request',
          latencyMs: Date.now() - start
        };
      }

      const linked = createLinkedAbortController(options.signal, options.timeoutMs);
      try {
        // Pass key via x-goog-api-key header instead of URL query string so secrets never appear in logs
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
        const res = await this.fetchFn(geminiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    inlineData: {
                      mimeType: request.normalizedMime,
                      data: request.audioBase64
                    }
                  },
                  {
                    text: 'Transcribe this voice audio accurately. It may be in Hindi, Hinglish, or English. Return only the exact spoken words, or EMPTY if silent.'
                  }
                ]
              }
            ]
          }),
          signal: linked.controller.signal
        });

        if (res.ok) {
          const data = (await res.json()) as any;
          let transcript = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
          transcript = transcript.replace(/^["'`]|["'`]$/g, '').trim();
          if (!transcript || transcript.toUpperCase() === 'EMPTY') {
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
        lastStatus = res.status;
        lastError = sanitizeVoiceErrorMessage(errData?.error?.message || `HTTP ${res.status}`);

        // Auth/permission failures shouldn't retry across models
        if (res.status === 401 || res.status === 403) {
          lastRetryable = false;
          break;
        }
        // 404 model not found -> try next model; 429/5xx -> retryable
        lastRetryable = res.status === 429 || res.status >= 500;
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
        if (linked.didTimeout() || err?.name === 'AbortError') {
          anyTimedOut = true;
          lastError = `Gemini (${modelId}) timed out after ${options.timeoutMs}ms`;
          lastRetryable = true;
        } else {
          lastError = sanitizeVoiceErrorMessage(err);
          lastRetryable = true;
        }
      } finally {
        linked.cleanup();
      }
    }

    return {
      success: false,
      provider: this.id,
      transcript: '',
      statusCode: lastStatus,
      timedOut: anyTimedOut,
      retryable: lastRetryable,
      error: lastError,
      latencyMs: Date.now() - start
    };
  }
}

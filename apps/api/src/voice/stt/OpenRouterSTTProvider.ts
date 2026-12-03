import {
  STTProvider,
  STTProviderResult,
  STTRequest,
  sanitizeVoiceErrorMessage
} from '@deskpilot/voice-engine';

export function createLinkedAbortController(
  parentSignal: AbortSignal,
  timeoutMs: number
): {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;

  const onParentAbort = () => {
    if (!controller.signal.aborted) {
      controller.abort(parentSignal.reason || 'parent_aborted');
    }
  };

  if (parentSignal.aborted) {
    onParentAbort();
  } else {
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    if (!controller.signal.aborted) {
      controller.abort('provider_timeout');
    }
  }, Math.max(200, timeoutMs));

  if (typeof (timer as any).unref === 'function') {
    (timer as any).unref();
  }

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  };
}

export class OpenRouterSTTProvider implements STTProvider {
  public readonly id = 'openrouter';

  constructor(private fetchFn: typeof fetch = fetch) {}

  public isConfigured(): boolean {
    return Boolean(process.env.OPENROUTER_API_KEY?.trim());
  }

  public async transcribe(
    request: STTRequest,
    options: { signal: AbortSignal; timeoutMs: number }
  ): Promise<STTProviderResult> {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    const start = Date.now();
    if (!apiKey) {
      return {
        success: false,
        provider: this.id,
        transcript: '',
        retryable: false,
        error: 'OPENROUTER_API_KEY not configured',
        latencyMs: 0
      };
    }

    const candidateModels = [
      process.env.OPENROUTER_AUDIO_MODEL?.trim(),
      'google/gemini-3.8-flash',
      'google/gemini-4-neon'
    ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

    let lastError = 'OpenRouter transcription failed';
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
          error: 'Cancelled before OpenRouter request',
          latencyMs: Date.now() - start
        };
      }

      const linked = createLinkedAbortController(options.signal, options.timeoutMs);
      try {
        const res = await this.fetchFn('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://trinex.ai',
            'X-Title': 'TRINEX AI Voice Engine'
          },
          body: JSON.stringify({
            model: modelId,
            max_tokens: 80,
            temperature: 0.1,
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'Transcribe this voice audio recording accurately. The speaker is talking to their AI assistant TRINEX in Hindi, Hinglish, or English (for example: "Trinex, VS Code open karo", "Hey Trinex, Notepad chalao", "Trinex, YouTube open karo", "Trinex, mission delete karo"). Return ONLY the exact spoken command or sentence, without markdown, quotes, formatting or introductory commentary. If the audio is silent or no speech is audible, return EMPTY.'
                  },
                  {
                    type: 'input_audio',
                    input_audio: {
                      data: request.audioBase64,
                      format: request.format
                    }
                  }
                ]
              }
            ]
          }),
          signal: linked.controller.signal
        });

        if (res.ok) {
          const data = (await res.json()) as any;
          let transcript = data.choices?.[0]?.message?.content?.trim() || '';
          transcript = transcript.replace(/^["'`]|["'`]$/g, '').trim();

          if (!transcript || transcript.toUpperCase() === 'EMPTY' || transcript.length <= 1) {
            return {
              success: false,
              provider: `openrouter:${modelId}`,
              transcript: '',
              emptyAudio: true,
              retryable: false,
              latencyMs: Date.now() - start
            };
          }

          return {
            success: true,
            provider: `openrouter:${modelId}`,
            transcript,
            latencyMs: Date.now() - start
          };
        }

        const errData = (await res.json().catch(() => ({}))) as any;
        lastStatus = res.status;
        lastError = sanitizeVoiceErrorMessage(errData?.error?.message || `HTTP ${res.status}`);

        // Do not retry other models on auth/billing failures (401/402/403)
        if (res.status === 401 || res.status === 402 || res.status === 403) {
          lastRetryable = false;
          break;
        }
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
          lastError = `OpenRouter (${modelId}) timed out after ${options.timeoutMs}ms`;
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

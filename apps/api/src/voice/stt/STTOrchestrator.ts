import { VoiceProviderHealth } from '@deskpilot/shared-types';
import {
  STTAttemptRecord,
  STTProvider,
  STTRequest,
  sanitizeVoiceErrorMessage
} from '@deskpilot/voice-engine';
import { OpenRouterSTTProvider } from './OpenRouterSTTProvider.js';
import { OpenAIWhisperProvider } from './OpenAIWhisperProvider.js';
import { GeminiSTTProvider } from './GeminiSTTProvider.js';

export interface STTOrchestratorOptions {
  providers?: STTProvider[];
  fetchFn?: typeof fetch;
  providerTimeoutMs?: number;
  overallDeadlineMs?: number;
  maxRetriesPerProvider?: number;
}

export interface STTOrchestratorResponse {
  success: boolean;
  cancelled?: boolean;
  deadlineExceeded?: boolean;
  transcript: string;
  provider?: string;
  emptyAudio?: boolean;
  configuredProviderCount: number;
  attempts: STTAttemptRecord[];
  errors: string[];
  totalLatencyMs: number;
}

export class STTOrchestrator {
  private providers: STTProvider[];
  private providerTimeoutMs: number;
  private overallDeadlineMs: number;
  private maxRetriesPerProvider: number;
  private healthMap = new Map<string, VoiceProviderHealth>();

  constructor(options: STTOrchestratorOptions = {}) {
    const fetchFn = options.fetchFn || fetch;
    this.providers = options.providers || [
      new OpenRouterSTTProvider(fetchFn),
      new OpenAIWhisperProvider(fetchFn),
      new GeminiSTTProvider(fetchFn)
    ];
    this.providerTimeoutMs = options.providerTimeoutMs ?? 9000;
    this.overallDeadlineMs = options.overallDeadlineMs ?? 25000;
    this.maxRetriesPerProvider = options.maxRetriesPerProvider ?? 1;
  }

  public getHealthSnapshots(): VoiceProviderHealth[] {
    const nowIso = new Date().toISOString();
    return this.providers.map((p) => {
      const configured = p.isConfigured();
      const recorded = this.healthMap.get(p.id);
      if (recorded) {
        return { ...recorded, available: configured };
      }
      return {
        provider: p.id as any,
        available: configured,
        healthy: configured,
        reason: configured ? undefined : `${p.id} API key not configured`,
        checkedAt: nowIso
      };
    });
  }

  private recordHealth(
    providerId: string,
    available: boolean,
    healthy: boolean,
    latencyMs: number,
    reason?: string
  ): void {
    this.healthMap.set(providerId, {
      provider: providerId as any,
      available,
      healthy,
      latencyMs,
      reason: reason ? sanitizeVoiceErrorMessage(reason) : undefined,
      checkedAt: new Date().toISOString()
    });
  }

  public async transcribeWithFallback(
    request: STTRequest,
    clientSignal: AbortSignal
  ): Promise<STTOrchestratorResponse> {
    const startedAt = Date.now();
    const deadlineAt = startedAt + this.overallDeadlineMs;
    const attempts: STTAttemptRecord[] = [];
    const errors: string[] = [];

    const configuredProviders = this.providers.filter((p) => p.isConfigured());
    if (configuredProviders.length === 0) {
      return {
        success: false,
        transcript: '',
        configuredProviderCount: 0,
        attempts,
        errors,
        totalLatencyMs: Date.now() - startedAt
      };
    }

    for (const provider of configuredProviders) {
      if (clientSignal.aborted) {
        return {
          success: false,
          cancelled: true,
          transcript: '',
          configuredProviderCount: configuredProviders.length,
          attempts,
          errors,
          totalLatencyMs: Date.now() - startedAt
        };
      }

      const maxAttempts = 1 + this.maxRetriesPerProvider;
      let providerExhaustedOnEmpty = false;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (clientSignal.aborted) {
          return {
            success: false,
            cancelled: true,
            transcript: '',
            configuredProviderCount: configuredProviders.length,
            attempts,
            errors,
            totalLatencyMs: Date.now() - startedAt
          };
        }

        const remainingMs = deadlineAt - Date.now();
        if (remainingMs <= 250) {
          return {
            success: false,
            deadlineExceeded: true,
            transcript: '',
            configuredProviderCount: configuredProviders.length,
            attempts,
            errors: [
              ...errors,
              `Overall STT deadline (${this.overallDeadlineMs}ms) exceeded`
            ],
            totalLatencyMs: Date.now() - startedAt
          };
        }

        const callTimeoutMs = Math.min(this.providerTimeoutMs, remainingMs);
        const res = await provider.transcribe(request, {
          signal: clientSignal,
          timeoutMs: callTimeoutMs
        });

        if (clientSignal.aborted) {
          return {
            success: false,
            cancelled: true,
            transcript: '',
            configuredProviderCount: configuredProviders.length,
            attempts,
            errors,
            totalLatencyMs: Date.now() - startedAt
          };
        }

        if (res.success && res.transcript) {
          attempts.push({
            provider: res.provider,
            ok: true,
            latencyMs: res.latencyMs
          });
          this.recordHealth(provider.id, true, true, res.latencyMs);
          return {
            success: true,
            transcript: res.transcript,
            provider: res.provider,
            configuredProviderCount: configuredProviders.length,
            attempts,
            errors,
            totalLatencyMs: Date.now() - startedAt
          };
        }

        if (res.emptyAudio) {
          attempts.push({
            provider: res.provider,
            ok: false,
            latencyMs: res.latencyMs,
            error: 'Silent/empty audio frame'
          });
          this.recordHealth(provider.id, true, true, res.latencyMs);
          providerExhaustedOnEmpty = true;
          break;
        }

        const errLabel = `${provider.id}: ${res.error || 'Unknown failure'}`;
        attempts.push({
          provider: res.provider,
          ok: false,
          latencyMs: res.latencyMs,
          statusCode: res.statusCode,
          timedOut: res.timedOut,
          error: res.error
        });
        errors.push(errLabel);
        this.recordHealth(provider.id, true, false, res.latencyMs, res.error);

        // Retry only on transient retryable errors and if remaining budget is sufficient
        if (!res.retryable || attempt >= maxAttempts || deadlineAt - Date.now() < 800) {
          break;
        }
      }

      if (providerExhaustedOnEmpty) {
        return {
          success: false,
          emptyAudio: true,
          transcript: '',
          configuredProviderCount: configuredProviders.length,
          attempts,
          errors,
          totalLatencyMs: Date.now() - startedAt
        };
      }
    }

    return {
      success: false,
      transcript: '',
      configuredProviderCount: configuredProviders.length,
      attempts,
      errors,
      totalLatencyMs: Date.now() - startedAt
    };
  }
}

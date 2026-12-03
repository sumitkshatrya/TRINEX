export interface STTRequest {
  audioBase64: string;
  mimeType: string;
  normalizedMime: string;
  ext: string;
  format: string;
  promptHint?: string;
  language?: string;
}

export interface STTAttemptRecord {
  provider: string;
  ok: boolean;
  latencyMs: number;
  statusCode?: number;
  timedOut?: boolean;
  error?: string;
}

export interface STTProviderResult {
  success: boolean;
  provider: string;
  transcript: string;
  emptyAudio?: boolean;
  retryable?: boolean;
  statusCode?: number;
  timedOut?: boolean;
  error?: string;
  latencyMs: number;
}

export interface STTProvider {
  readonly id: string;
  isConfigured(): boolean;
  transcribe(
    request: STTRequest,
    options: { signal: AbortSignal; timeoutMs: number }
  ): Promise<STTProviderResult>;
}

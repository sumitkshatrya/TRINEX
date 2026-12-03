export type VoiceErrorCode =
  | 'MIC_PERMISSION_DENIED'
  | 'MIC_NOT_FOUND'
  | 'MIC_BUSY'
  | 'MIC_OVERCONSTRAINED'
  | 'MIC_DISCONNECTED'
  | 'MIC_INSECURE_CONTEXT'
  | 'AUDIO_CONTEXT_FAILED'
  | 'RECORDER_UNSUPPORTED'
  | 'INVALID_AUDIO_FORMAT'
  | 'STT_TIMEOUT'
  | 'STT_PROVIDER_ERROR'
  | 'STT_ALL_FAILED'
  | 'TTS_PROVIDER_ERROR'
  | 'TTS_AUTOPLAY_BLOCKED'
  | 'SAPI_UNAVAILABLE'
  | 'CLIENT_DISCONNECTED'
  | 'UNKNOWN';

export interface NormalizedVoiceError {
  code: VoiceErrorCode;
  message: string;
  recoverable: boolean;
  provider?: string;
  originalName?: string;
}

/**
 * Scrubs API keys, bearer tokens, and key query parameters from provider error strings.
 */
export function sanitizeVoiceErrorMessage(raw: unknown): string {
  const text =
    typeof raw === 'string'
      ? raw
      : raw instanceof Error
      ? raw.message
      : String(raw || 'Unknown voice error');

  return text
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9_.-]{10,}/gi, '$1[REDACTED]')
    .replace(/(sk-|xi-|gsk_|AIza)[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
    .slice(0, 400);
}

export function normalizeMediaError(err: unknown): NormalizedVoiceError {
  const errObj = err as { name?: string; message?: string } | null;
  const name = errObj?.name || '';
  const rawMsg = sanitizeVoiceErrorMessage(errObj?.message || err);

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      code: 'MIC_PERMISSION_DENIED',
      message:
        'Microphone permission denied. On Windows 11, check Settings > Privacy & security > Microphone and allow browser/app microphone access, then click Restart Voice.',
      recoverable: true,
      originalName: name
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'MIC_NOT_FOUND',
      message:
        'No microphone input device detected. Connect a microphone or headset, verify Windows Sound Input settings, and retry.',
      recoverable: true,
      originalName: name
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'MIC_BUSY',
      message:
        'Microphone is currently busy or locked by another application (or Windows Audio Exclusive Mode). Close conflicting audio apps and retry.',
      recoverable: true,
      originalName: name
    };
  }

  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      code: 'MIC_OVERCONSTRAINED',
      message:
        'Selected microphone constraints are unsupported by the active Windows audio device. Falling back to default microphone configuration.',
      recoverable: true,
      originalName: name
    };
  }

  if (name === 'SecurityError') {
    return {
      code: 'MIC_INSECURE_CONTEXT',
      message: 'Microphone access requires HTTPS or localhost.',
      recoverable: false,
      originalName: name
    };
  }

  return {
    code: 'UNKNOWN',
    message: `Microphone initialization error: ${rawMsg}`,
    recoverable: true,
    originalName: name || undefined
  };
}

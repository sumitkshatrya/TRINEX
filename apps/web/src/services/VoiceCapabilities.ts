import { NormalizedVoiceError, normalizeMediaError } from '@deskpilot/voice-engine';

export interface VoiceDeviceOption {
  deviceId: string;
  label: string;
  isBluetoothLikely: boolean;
}

export interface AdaptiveVadState {
  noiseFloor: number;
  consecutiveSpeechFrames: number;
  lastSpeechAt: number;
}

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/wav'
];

export function detectSpeechRecognitionClass(): any | null {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

/**
 * Mobile / tablet browsers (Android Chrome, iOS Safari, WebViews) enforce single-pipeline
 * exclusive microphone hardware ownership: holding an active getUserMedia + MediaRecorder stream
 * simultaneously starves Web Speech API (causing "audio-capture" errors).
 */
export function isMobileOrExclusiveMicEnvironment(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0,
  coarsePointer: boolean = typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    Boolean(window.matchMedia('(pointer: coarse)')?.matches)
): boolean {
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent)) {
    return true;
  }
  if (maxTouchPoints > 1 && /Macintosh/i.test(userAgent)) {
    return true;
  }
  return Boolean(coarsePointer);
}

export function selectBestMediaRecorderMimeType(
  mediaRecorderClass: typeof MediaRecorder | undefined = typeof MediaRecorder !== 'undefined'
    ? MediaRecorder
    : undefined
): string | null {
  if (!mediaRecorderClass) return null;
  if (typeof mediaRecorderClass.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  for (const mime of PREFERRED_MIME_TYPES) {
    try {
      if (mediaRecorderClass.isTypeSupported(mime)) {
        return mime;
      }
    } catch {}
  }
  return null;
}

export function createAdaptiveVadState(initialNoiseFloor = 3): AdaptiveVadState {
  return {
    noiseFloor: initialNoiseFloor,
    consecutiveSpeechFrames: 0,
    lastSpeechAt: 0
  };
}

/**
 * Computes an adaptive speech threshold from the rolling ambient noise floor and user sensitivity.
 * Higher sensitivity (up to 2.5) lowers the threshold; lower sensitivity (down to 0.2) raises it.
 */
export function computeAdaptiveVadThreshold(noiseFloor: number, sensitivity = 1.0): number {
  const clampedSens = Math.min(2.5, Math.max(0.2, sensitivity));
  const baseMargin = 6.5 / clampedSens;
  const adaptive = noiseFloor * (1.25 / clampedSens) + baseMargin;
  return Math.max(4, Math.min(45, Math.round(adaptive * 10) / 10));
}

/**
 * Evaluates a single audio frame against adaptive VAD state with hysteresis and noise-floor EMA tracking.
 */
export function evaluateAdaptiveVadFrame(
  state: AdaptiveVadState,
  level: number,
  now: number,
  options: { sensitivity?: number; isRecording: boolean; hangoverMs?: number }
): {
  threshold: number;
  shouldStartRecording: boolean;
  shouldStopRecording: boolean;
} {
  const sensitivity = options.sensitivity ?? 1.0;
  const hangoverMs = options.hangoverMs ?? 650;
  const threshold = computeAdaptiveVadThreshold(state.noiseFloor, sensitivity);

  if (level >= threshold) {
    state.consecutiveSpeechFrames += 1;
    state.lastSpeechAt = now;
    const shouldStartRecording = !options.isRecording && state.consecutiveSpeechFrames >= 2;
    return { threshold, shouldStartRecording, shouldStopRecording: false };
  }

  state.consecutiveSpeechFrames = 0;

  // Update ambient noise floor slowly when not actively speaking
  if (!options.isRecording) {
    const clampedSample = Math.min(level, threshold);
    state.noiseFloor = Math.max(1, state.noiseFloor * 0.94 + clampedSample * 0.06);
  }

  const shouldStopRecording = options.isRecording && now - state.lastSpeechAt > hangoverMs;
  return { threshold, shouldStartRecording: false, shouldStopRecording };
}

export async function listAudioInputDevices(): Promise<VoiceDeviceOption[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => {
        const label = d.label || `Microphone ${idx + 1}`;
        const isBluetoothLikely = /bluetooth|airpods|buds|headset|hands-free|wh-|wf-|jabra|bose|sony/i.test(
          label
        );
        return {
          deviceId: d.deviceId,
          label,
          isBluetoothLikely
        };
      });
  } catch {
    return [];
  }
}

export async function queryMicrophonePermission(): Promise<
  'granted' | 'denied' | 'prompt' | 'unknown'
> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({
      name: 'microphone' as PermissionName
    });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export function normalizeAudioCaptureError(err: unknown): NormalizedVoiceError {
  return normalizeMediaError(err);
}

/**
 * Acquires a microphone MediaStream with automatic constraint relaxation on OverconstrainedError
 * or missing preferred deviceId (common with Windows 11 Bluetooth / USB audio drivers).
 */
export async function getMediaStreamWithFallback(
  mediaDevices: Pick<MediaDevices, 'getUserMedia'>,
  options: {
    echoCancellation?: boolean;
    noiseSuppression?: boolean;
    preferredDeviceId?: string;
  } = {}
): Promise<{ stream: MediaStream; usedFallbackConstraints: boolean }> {
  const primaryConstraints: MediaTrackConstraints = {
    echoCancellation: options.echoCancellation ?? true,
    noiseSuppression: options.noiseSuppression ?? true,
    autoGainControl: true
  };
  if (options.preferredDeviceId && options.preferredDeviceId !== 'default') {
    primaryConstraints.deviceId = { ideal: options.preferredDeviceId };
  }

  try {
    const stream = await mediaDevices.getUserMedia({ audio: primaryConstraints });
    return { stream, usedFallbackConstraints: false };
  } catch (err: any) {
    const name = err?.name || '';
    const isConstraintError =
      name === 'OverconstrainedError' ||
      name === 'ConstraintNotSatisfiedError' ||
      (name === 'NotFoundError' && Boolean(options.preferredDeviceId && options.preferredDeviceId !== 'default'));

    if (!isConstraintError) {
      throw err;
    }

    // Retry without preferredDeviceId / strict DSP flags
    try {
      const relaxed = await mediaDevices.getUserMedia({
        audio: {
          echoCancellation: options.echoCancellation ?? true,
          noiseSuppression: options.noiseSuppression ?? true
        }
      });
      return { stream: relaxed, usedFallbackConstraints: true };
    } catch (secondErr: any) {
      const secondName = secondErr?.name || '';
      if (secondName === 'OverconstrainedError' || secondName === 'ConstraintNotSatisfiedError') {
        const bare = await mediaDevices.getUserMedia({ audio: true });
        return { stream: bare, usedFallbackConstraints: true };
      }
      throw secondErr;
    }
  }
}

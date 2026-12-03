import { VoiceProviderHealth } from '@deskpilot/shared-types';

export interface MicrophoneDiagnosticsSnapshot {
  permissionState: 'unknown' | 'granted' | 'denied' | 'unavailable';
  audioContextState: string;
  sampleRate?: number;
  channelCount?: number;
  activeMicLabel?: string;
  selectedMimeType: string | null;
  noiseFloor: number;
  adaptiveThreshold: number;
  lastErrorCode?: string;
}

export interface VoiceProviderDiagnosticsSummary {
  sttProviders: VoiceProviderHealth[];
  ttsProviders: VoiceProviderHealth[];
  checkedAt: string;
}

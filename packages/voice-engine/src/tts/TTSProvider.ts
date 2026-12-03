import { AudioFormat, VoiceProfileId, VoiceProviderId } from '@deskpilot/shared-types';

export interface TTSVoiceInfo {
  id: string;
  name: string;
  gender: 'female' | 'male' | 'unknown';
  language: string;
  provider: VoiceProviderId;
  isDefault?: boolean;
}

export interface TTSRequest {
  text: string;
  selectedVoice: VoiceProfileId;
  language?: string;
  speechRate?: number;
  speechVolume?: number;
  voiceId?: string;
}

export interface TTSResult {
  success: boolean;
  provider: VoiceProviderId;
  voiceId: string;
  audioBase64?: string;
  mimeType?: string;
  audioFormat: AudioFormat;
  cancelled?: boolean;
  error?: string;
  latencyMs: number;
}

export interface TTSProvider {
  readonly id: VoiceProviderId;
  isAvailable(): Promise<boolean> | boolean;
  listVoices?(): Promise<TTSVoiceInfo[]>;
  synthesize(
    request: TTSRequest,
    options: { signal: AbortSignal; timeoutMs: number }
  ): Promise<TTSResult>;
}

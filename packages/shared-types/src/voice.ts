import { z } from 'zod';

export const VoiceProfileIdSchema = z.enum(['female', 'trinex']);
export type VoiceProfileId = z.infer<typeof VoiceProfileIdSchema>;

export const VoiceProviderIdSchema = z.enum([
  'web_speech',
  'windows_sapi',
  'openai_tts',
  'elevenlabs'
]);
export type VoiceProviderId = z.infer<typeof VoiceProviderIdSchema>;

export const PlaybackStatusSchema = z.enum([
  'idle',
  'listening',
  'loading',
  'speaking',
  'switching',
  'stopped',
  'muted',
  'error'
]);
export type PlaybackStatus = z.infer<typeof PlaybackStatusSchema>;

export const AudioFormatSchema = z.enum([
  'speech_synthesis',
  'wav',
  'mp3',
  'pcm'
]);
export type AudioFormat = z.infer<typeof AudioFormatSchema>;

export const TimezoneModeSchema = z.enum(['auto', 'manual']);
export type TimezoneMode = z.infer<typeof TimezoneModeSchema>;

export const VoiceConfigSchema = z.object({
  userId: z.string().min(1).default('default'),
  selectedVoice: VoiceProfileIdSchema.nullable().default(null),
  hasCompletedVoiceSetup: z.boolean().default(false),
  voiceProvider: VoiceProviderIdSchema.default('web_speech'),
  voiceId: z.string().default(''),
  femaleVoiceId: z.string().default('Microsoft Zira Desktop'),
  trinexVoiceId: z.string().default('Microsoft David Desktop'),
  trinexCustomVoiceConfigured: z.boolean().default(false),
  language: z.string().default('en-IN'),
  audioFormat: AudioFormatSchema.default('speech_synthesis'),
  playbackStatus: PlaybackStatusSchema.default('idle'),
  isMuted: z.boolean().default(false),
  voiceEnabled: z.boolean().default(true),
  greetingEnabled: z.boolean().default(true),
  autoGreetingEnabled: z.boolean().default(true),
  speechRate: z.number().min(0.5).max(2.0).default(1.0),
  speechVolume: z.number().min(0).max(1).default(1.0),
  micSensitivity: z.number().min(0.2).max(2.5).default(1.0),
  noiseSuppression: z.boolean().default(true),
  echoCancellation: z.boolean().default(true),
  preferredMicDeviceId: z.string().optional(),
  timezoneMode: TimezoneModeSchema.default('auto'),
  manualTimezone: z.string().optional(),
  detectedTimezone: z.string().optional(),
  updatedAt: z.string().default(() => new Date().toISOString())
});
export type VoiceConfig = z.infer<typeof VoiceConfigSchema>;

export interface VoiceProviderHealth {
  provider: VoiceProviderId;
  available: boolean;
  healthy: boolean;
  latencyMs?: number;
  reason?: string;
  checkedAt: string;
}

export interface InstalledVoiceInfo {
  id: string;
  name: string;
  gender: 'female' | 'male' | 'unknown';
  language: string;
  provider: VoiceProviderId;
  isDefault?: boolean;
}

export interface VoiceCatalogStatus {
  activeProvider: VoiceProviderId;
  availableProviders: VoiceProviderId[];
  providerHealth?: VoiceProviderHealth[];
  installedSapiVoices: InstalledVoiceInfo[];
  femaleVoice: {
    id: string;
    label: string;
    provider: VoiceProviderId;
    configured: boolean;
  };
  trinexVoice: {
    id: string;
    label: string;
    provider: VoiceProviderId;
    customVoiceConfigured: boolean;
    fallbackReason?: string;
    requiredEnvVars: string[];
  };
}

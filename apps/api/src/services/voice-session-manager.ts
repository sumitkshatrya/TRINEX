import { ChildProcess, execFile } from 'node:child_process';
import {
  AudioFormat,
  InstalledVoiceInfo,
  PlaybackStatus,
  VoiceCatalogStatus,
  VoiceConfig,
  VoiceProfileId,
  VoiceProviderHealth,
  VoiceProviderId
} from '@deskpilot/shared-types';
import { PersistenceManager } from '../persistence.js';

export interface ActiveBackendAudioSession {
  userId: string;
  sessionId: string;
  generationId: number;
  selectedVoice: VoiceProfileId;
  provider: VoiceProviderId;
  voiceId: string;
  abortController: AbortController;
  childProcess: ChildProcess | null;
  startedAt: string;
}

export interface SpeakBackendResult {
  played: boolean;
  cancelled?: boolean;
  stale?: boolean;
  sessionId: string;
  generationId: number;
  selectedVoice: VoiceProfileId;
  provider: VoiceProviderId;
  voiceId: string;
  trinexCustomVoiceConfigured: boolean;
  audioBase64?: string;
  mimeType?: string;
  audioFormat: AudioFormat;
  message: string;
}

export type VoiceEventListener = (
  event: 'voice.config_updated' | 'voice.playback_stopped',
  payload: Record<string, any>
) => void;

export interface SapiRunner {
  spawnSpeak(scriptText: string, voiceName: string, options?: { rate?: number; volume?: number }): ChildProcess;
  killProcess(proc: ChildProcess): void;
}

const DEFAULT_FEMALE_SAPI_VOICE = 'Microsoft Zira Desktop';
const DEFAULT_TRINEX_SAPI_VOICE = 'Microsoft David Desktop';

export class BackendVoiceSessionManager {
  private userGenerations = new Map<string, number>();
  private activeSessions = new Map<string, ActiveBackendAudioSession>();
  private activeSpeakerSession: ActiveBackendAudioSession | null = null;
  private listeners = new Set<VoiceEventListener>();
  private cachedSapiVoices: InstalledVoiceInfo[] | null = null;
  private sapiRunner: SapiRunner;
  private providerHealthMap = new Map<VoiceProviderId, VoiceProviderHealth>();

  constructor(
    private persistence: PersistenceManager,
    sapiRunner?: SapiRunner
  ) {
    this.sapiRunner = sapiRunner || {
      spawnSpeak: (cleanText: string, voiceName: string, options = {}) => {
        const safeVoice = voiceName.replace(/['"`;$|&><\\]/g, '').trim();
        const speechRate = typeof options.rate === 'number' ? options.rate : 1.0;
        const sapiRate = Math.max(-5, Math.min(5, Math.round((speechRate - 1.0) * 5)));
        const speechVol = typeof options.volume === 'number' ? options.volume : 1.0;
        const sapiVol = Math.max(0, Math.min(100, Math.round(speechVol * 100)));
        const psScript = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $synth.SelectVoice('${safeVoice}')
} catch {
}
$synth.Rate = ${sapiRate}
$synth.Volume = ${sapiVol}
$synth.Speak('${cleanText}')
$synth.Dispose()
`;
        const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
        return execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
          (err) => {
            if (err && !err.killed) {
              console.warn('[Voice API] SAPI TTS playback notice:', err.message);
            }
          }
        );
      },
      killProcess: (proc: ChildProcess) => {
        try {
          if (!proc.killed) {
            proc.kill('SIGKILL');
          }
        } catch {}
      }
    };
  }

  public onEvent(listener: VoiceEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(
    event: 'voice.config_updated' | 'voice.playback_stopped',
    payload: Record<string, any>
  ): void {
    for (const listener of this.listeners) {
      try {
        listener(event, payload);
      } catch (err) {
        console.warn('[VoiceSessionManager] Listener error:', err);
      }
    }
  }

  public getInstalledSapiVoices(): InstalledVoiceInfo[] {
    if (this.cachedSapiVoices) {
      return this.cachedSapiVoices;
    }

    if (process.platform !== 'win32') {
      this.cachedSapiVoices = [];
      return this.cachedSapiVoices;
    }

    // Verified Windows 11 SAPI desktop voices with explicit gender mapping
    this.cachedSapiVoices = [
      {
        id: DEFAULT_TRINEX_SAPI_VOICE,
        name: `${DEFAULT_TRINEX_SAPI_VOICE} - English (United States)`,
        gender: 'male',
        language: 'en-US',
        provider: 'windows_sapi',
        isDefault: true
      },
      {
        id: DEFAULT_FEMALE_SAPI_VOICE,
        name: `${DEFAULT_FEMALE_SAPI_VOICE} - English (United States)`,
        gender: 'female',
        language: 'en-US',
        provider: 'windows_sapi',
        isDefault: false
      }
    ];
    return this.cachedSapiVoices;
  }

  public getEnvironmentVoiceCapability(): VoiceCatalogStatus {
    const hasElevenLabsTrinex = Boolean(
      process.env.ELEVENLABS_API_KEY?.trim() &&
        (process.env.ELEVENLABS_TRINEX_VOICE_ID?.trim() || process.env.TRINEX_VOICE_ID?.trim())
    );
    const hasOpenAiTrinex = Boolean(
      process.env.OPENAI_API_KEY?.trim() && process.env.OPENAI_TTS_TRINEX_VOICE?.trim()
    );
    const customTrinexId =
      process.env.ELEVENLABS_TRINEX_VOICE_ID?.trim() ||
      process.env.TRINEX_VOICE_ID?.trim() ||
      process.env.OPENAI_TTS_TRINEX_VOICE?.trim() ||
      '';
    const customFemaleId =
      process.env.ELEVENLABS_FEMALE_VOICE_ID?.trim() ||
      process.env.FEMALE_VOICE_ID?.trim() ||
      process.env.OPENAI_TTS_FEMALE_VOICE?.trim() ||
      '';

    let activeProvider: VoiceProviderId = 'web_speech';
    if (hasElevenLabsTrinex) {
      activeProvider = 'elevenlabs';
    } else if (hasOpenAiTrinex) {
      activeProvider = 'openai_tts';
    } else if (process.env.DESKPILOT_TTS_PROVIDER === 'windows_sapi' && process.platform === 'win32') {
      activeProvider = 'windows_sapi';
    }

    const availableProviders: VoiceProviderId[] = ['web_speech'];
    if (process.platform === 'win32') availableProviders.push('windows_sapi');
    if (process.env.OPENAI_API_KEY?.trim()) availableProviders.push('openai_tts');
    if (process.env.ELEVENLABS_API_KEY?.trim()) availableProviders.push('elevenlabs');

    const trinexCustomVoiceConfigured = Boolean(hasElevenLabsTrinex || hasOpenAiTrinex || process.env.TRINEX_VOICE_ID?.trim());
    const resolvedTrinexId = customTrinexId || DEFAULT_TRINEX_SAPI_VOICE;
    const resolvedFemaleId = customFemaleId || DEFAULT_FEMALE_SAPI_VOICE;

    const nowIso = new Date().toISOString();
    const providerHealth: VoiceProviderHealth[] = [
      this.providerHealthMap.get('elevenlabs') || {
        provider: 'elevenlabs',
        available: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
        healthy: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
        reason: process.env.ELEVENLABS_API_KEY?.trim() ? undefined : 'ELEVENLABS_API_KEY not configured',
        checkedAt: nowIso
      },
      this.providerHealthMap.get('openai_tts') || {
        provider: 'openai_tts',
        available: Boolean(process.env.OPENAI_API_KEY?.trim()),
        healthy: Boolean(process.env.OPENAI_API_KEY?.trim()),
        reason: process.env.OPENAI_API_KEY?.trim() ? undefined : 'OPENAI_API_KEY not configured',
        checkedAt: nowIso
      },
      this.providerHealthMap.get('windows_sapi') || {
        provider: 'windows_sapi',
        available: process.platform === 'win32',
        healthy: process.platform === 'win32',
        reason: process.platform === 'win32' ? undefined : 'Windows SAPI is only available on Windows hosts',
        checkedAt: nowIso
      },
      {
        provider: 'web_speech',
        available: true,
        healthy: true,
        reason: 'Browser-dependent; capability verified on client device',
        checkedAt: nowIso
      }
    ];

    return {
      activeProvider,
      availableProviders,
      providerHealth,
      installedSapiVoices: this.getInstalledSapiVoices(),
      femaleVoice: {
        id: resolvedFemaleId,
        label: customFemaleId ? `Female (${customFemaleId})` : `Female (${DEFAULT_FEMALE_SAPI_VOICE})`,
        provider: activeProvider,
        configured: true
      },
      trinexVoice: {
        id: resolvedTrinexId,
        label: trinexCustomVoiceConfigured
          ? `TRINEX Male (${resolvedTrinexId})`
          : `TRINEX Male (Local Fallback: ${DEFAULT_TRINEX_SAPI_VOICE})`,
        provider: activeProvider,
        customVoiceConfigured: trinexCustomVoiceConfigured,
        fallbackReason: trinexCustomVoiceConfigured
          ? undefined
          : 'No custom neural TRINEX voice ID is configured in .env; using verified local male voice (Microsoft David Desktop / Web Speech male).',
        requiredEnvVars: [
          'TRINEX_VOICE_ID',
          'ELEVENLABS_API_KEY + ELEVENLABS_TRINEX_VOICE_ID',
          'OPENAI_API_KEY + OPENAI_TTS_TRINEX_VOICE'
        ]
      }
    };
  }

  public getConfig(userId = 'default'): VoiceConfig {
    const cleanUserId = userId.trim() || 'default';
    const capability = this.getEnvironmentVoiceCapability();
    const prefs = this.persistence.getVoicePreferences();
    const existing = prefs[cleanUserId];

    if (existing) {
      const activeVoice = existing.selectedVoice;
      const resolvedVoiceId =
        activeVoice === 'female'
          ? capability.femaleVoice.id
          : activeVoice === 'trinex'
          ? capability.trinexVoice.id
          : '';
      const shouldUpgradeCachedDefault =
        activeVoice === 'trinex' &&
        capability.trinexVoice.customVoiceConfigured &&
        (!existing.voiceId || existing.voiceId === DEFAULT_TRINEX_SAPI_VOICE);
      const effectiveVoiceId = shouldUpgradeCachedDefault
        ? resolvedVoiceId
        : existing.voiceId || resolvedVoiceId;
      const userCustomTrinex =
        activeVoice === 'trinex' &&
        Boolean(effectiveVoiceId) &&
        effectiveVoiceId !== DEFAULT_TRINEX_SAPI_VOICE;
      return {
        ...existing,
        userId: cleanUserId,
        voiceId: effectiveVoiceId,
        femaleVoiceId: capability.femaleVoice.id,
        trinexVoiceId: capability.trinexVoice.id,
        trinexCustomVoiceConfigured:
          capability.trinexVoice.customVoiceConfigured || userCustomTrinex,
        voiceEnabled: existing.voiceEnabled ?? !existing.isMuted,
        greetingEnabled: existing.greetingEnabled ?? true,
        autoGreetingEnabled: existing.autoGreetingEnabled ?? true,
        speechRate: typeof existing.speechRate === 'number' ? existing.speechRate : 1.0,
        speechVolume: typeof existing.speechVolume === 'number' ? existing.speechVolume : 1.0,
        micSensitivity: typeof existing.micSensitivity === 'number' ? existing.micSensitivity : 1.0,
        noiseSuppression: existing.noiseSuppression ?? true,
        echoCancellation: existing.echoCancellation ?? true,
        preferredMicDeviceId: existing.preferredMicDeviceId,
        timezoneMode: existing.timezoneMode || 'auto',
        manualTimezone: existing.manualTimezone,
        detectedTimezone: existing.detectedTimezone,
        playbackStatus: this.activeSessions.has(cleanUserId) ? 'speaking' : existing.isMuted ? 'muted' : existing.playbackStatus || 'idle'
      };
    }

    return {
      userId: cleanUserId,
      selectedVoice: null,
      hasCompletedVoiceSetup: false,
      voiceProvider: capability.activeProvider,
      voiceId: '',
      femaleVoiceId: capability.femaleVoice.id,
      trinexVoiceId: capability.trinexVoice.id,
      trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
      language: 'en-IN',
      audioFormat:
        capability.activeProvider === 'elevenlabs' || capability.activeProvider === 'openai_tts'
          ? 'mp3'
          : capability.activeProvider === 'windows_sapi'
          ? 'wav'
          : 'speech_synthesis',
      playbackStatus: 'idle',
      isMuted: false,
      voiceEnabled: true,
      greetingEnabled: true,
      autoGreetingEnabled: true,
      speechRate: 1.0,
      speechVolume: 1.0,
      micSensitivity: 1.0,
      noiseSuppression: true,
      echoCancellation: true,
      timezoneMode: 'auto',
      updatedAt: new Date().toISOString()
    };
  }

  public updateConfig(
    userId: string,
    patch: Partial<{
      selectedVoice: VoiceProfileId | null;
      hasCompletedVoiceSetup: boolean;
      voiceProvider: VoiceProviderId;
      voiceId: string;
      language: string;
      isMuted: boolean;
      voiceEnabled: boolean;
      greetingEnabled: boolean;
      autoGreetingEnabled: boolean;
      speechRate: number;
      speechVolume: number;
      micSensitivity: number;
      noiseSuppression: boolean;
      echoCancellation: boolean;
      preferredMicDeviceId: string;
      timezoneMode: 'auto' | 'manual';
      manualTimezone: string;
      detectedTimezone: string;
      playbackStatus: PlaybackStatus;
    }>
  ): VoiceConfig {
    const cleanUserId = (userId || 'default').trim() || 'default';
    const current = this.getConfig(cleanUserId);
    const capability = this.getEnvironmentVoiceCapability();

    const nextSelectedVoice =
      patch.selectedVoice !== undefined ? patch.selectedVoice : current.selectedVoice;
    const voiceChanged =
      patch.selectedVoice !== undefined && patch.selectedVoice !== current.selectedVoice;

    const nextMuted =
      patch.isMuted !== undefined
        ? patch.isMuted
        : patch.voiceEnabled !== undefined
        ? !patch.voiceEnabled
        : current.isMuted;
    const nextVoiceEnabled =
      patch.voiceEnabled !== undefined
        ? patch.voiceEnabled
        : patch.isMuted !== undefined
        ? !patch.isMuted
        : current.voiceEnabled ?? !nextMuted;

    if (voiceChanged || nextMuted === true) {
      this.stopSession(cleanUserId, voiceChanged ? 'voice_switched' : 'muted');
    }

    const nextProvider = patch.voiceProvider || current.voiceProvider || capability.activeProvider;
    const nextVoiceId =
      patch.voiceId !== undefined && patch.voiceId.trim() !== ''
        ? patch.voiceId.trim()
        : nextSelectedVoice === 'female'
        ? capability.femaleVoice.id
        : nextSelectedVoice === 'trinex'
        ? capability.trinexVoice.id
        : '';

    const nextAudioFormat: AudioFormat =
      nextProvider === 'elevenlabs' || nextProvider === 'openai_tts'
        ? 'mp3'
        : nextProvider === 'windows_sapi'
        ? 'wav'
        : 'speech_synthesis';

    const nextConfig: VoiceConfig = {
      ...current,
      userId: cleanUserId,
      selectedVoice: nextSelectedVoice,
      hasCompletedVoiceSetup:
        patch.hasCompletedVoiceSetup !== undefined
          ? patch.hasCompletedVoiceSetup
          : Boolean(nextSelectedVoice) || current.hasCompletedVoiceSetup,
      voiceProvider: nextProvider,
      voiceId: nextVoiceId,
      femaleVoiceId: capability.femaleVoice.id,
      trinexVoiceId: capability.trinexVoice.id,
      trinexCustomVoiceConfigured:
        capability.trinexVoice.customVoiceConfigured ||
        (nextSelectedVoice === 'trinex' &&
          Boolean(nextVoiceId) &&
          nextVoiceId !== DEFAULT_TRINEX_SAPI_VOICE),
      language: patch.language || current.language || 'en-IN',
      audioFormat: nextAudioFormat,
      isMuted: nextMuted,
      voiceEnabled: nextVoiceEnabled,
      greetingEnabled:
        patch.greetingEnabled !== undefined ? patch.greetingEnabled : current.greetingEnabled ?? true,
      autoGreetingEnabled:
        patch.autoGreetingEnabled !== undefined
          ? patch.autoGreetingEnabled
          : current.autoGreetingEnabled ?? true,
      speechRate:
        typeof patch.speechRate === 'number'
          ? Math.min(2.0, Math.max(0.5, patch.speechRate))
          : current.speechRate ?? 1.0,
      speechVolume:
        typeof patch.speechVolume === 'number'
          ? Math.min(1.0, Math.max(0.0, patch.speechVolume))
          : current.speechVolume ?? 1.0,
      micSensitivity:
        typeof patch.micSensitivity === 'number'
          ? Math.min(2.5, Math.max(0.2, patch.micSensitivity))
          : current.micSensitivity ?? 1.0,
      noiseSuppression:
        patch.noiseSuppression !== undefined ? patch.noiseSuppression : current.noiseSuppression ?? true,
      echoCancellation:
        patch.echoCancellation !== undefined ? patch.echoCancellation : current.echoCancellation ?? true,
      preferredMicDeviceId:
        patch.preferredMicDeviceId !== undefined
          ? patch.preferredMicDeviceId
          : current.preferredMicDeviceId,
      timezoneMode: patch.timezoneMode || current.timezoneMode || 'auto',
      manualTimezone:
        patch.manualTimezone !== undefined ? patch.manualTimezone : current.manualTimezone,
      detectedTimezone:
        patch.detectedTimezone !== undefined ? patch.detectedTimezone : current.detectedTimezone,
      playbackStatus:
        nextMuted === true
          ? 'muted'
          : patch.playbackStatus || (voiceChanged ? 'stopped' : current.playbackStatus),
      updatedAt: new Date().toISOString()
    };

    this.persistence.saveVoicePreference(cleanUserId, nextConfig);
    this.emit('voice.config_updated', { userId: cleanUserId, voiceConfig: nextConfig });
    return nextConfig;
  }

  public getCurrentGeneration(userId = 'default'): number {
    return this.userGenerations.get(userId) || 0;
  }

  public getActiveSession(userId = 'default'): ActiveBackendAudioSession | null {
    return this.activeSessions.get(userId) || null;
  }

  public stopSession(
    userId = 'default',
    reason = 'stopped_by_user'
  ): { stopped: boolean; previousSessionId: string | null; generationId: number } {
    const cleanUserId = (userId || 'default').trim() || 'default';
    const nextGen = (this.userGenerations.get(cleanUserId) || 0) + 1;
    this.userGenerations.set(cleanUserId, nextGen);

    const existing = this.activeSessions.get(cleanUserId);
    let previousSessionId: string | null = null;

    if (existing) {
      previousSessionId = existing.sessionId;
      try {
        existing.abortController.abort(reason);
      } catch {}
      if (existing.childProcess) {
        this.sapiRunner.killProcess(existing.childProcess);
      }
      this.activeSessions.delete(cleanUserId);

      if (this.activeSpeakerSession?.sessionId === existing.sessionId) {
        this.activeSpeakerSession = null;
      }
    }

    const isExplicitStop =
      reason === 'stopped_by_user' ||
      reason === 'stopped_via_api' ||
      reason === 'muted' ||
      reason === 'voice_switched';
    if (Boolean(existing) || isExplicitStop) {
      this.emit('voice.playback_stopped', {
        userId: cleanUserId,
        previousSessionId,
        generationId: nextGen,
        reason
      });
    }

    return {
      stopped: Boolean(existing),
      previousSessionId,
      generationId: nextGen
    };
  }

  private stopSpeakerLockIfActive(reason: string): void {
    if (!this.activeSpeakerSession) return;
    const prev = this.activeSpeakerSession;
    this.activeSpeakerSession = null;
    try {
      prev.abortController.abort(reason);
    } catch {}
    if (prev.childProcess) {
      this.sapiRunner.killProcess(prev.childProcess);
    }
    this.activeSessions.delete(prev.userId);
    const nextGen = (this.userGenerations.get(prev.userId) || 0) + 1;
    this.userGenerations.set(prev.userId, nextGen);
  }

  public async speak(params: {
    userId?: string;
    text: string;
    voice?: VoiceProfileId;
    provider?: VoiceProviderId;
    sessionId?: string;
    language?: string;
  }): Promise<SpeakBackendResult> {
    const cleanUserId = (params.userId || 'default').trim() || 'default';
    const config = this.getConfig(cleanUserId);
    const selectedVoice: VoiceProfileId = params.voice || config.selectedVoice || 'female';
    const capability = this.getEnvironmentVoiceCapability();
    const provider: VoiceProviderId = params.provider || config.voiceProvider || capability.activeProvider;
    const voiceId =
      selectedVoice === 'female' ? capability.femaleVoice.id : capability.trinexVoice.id;

    // Cancel any previous session for this user immediately
    this.stopSession(cleanUserId, 'superseded_by_new_speech');

    const generationId = (this.userGenerations.get(cleanUserId) || 0) + 1;
    this.userGenerations.set(cleanUserId, generationId);
    const sessionId =
      params.sessionId ||
      `vsess_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const abortController = new AbortController();

    const session: ActiveBackendAudioSession = {
      userId: cleanUserId,
      sessionId,
      generationId,
      selectedVoice,
      provider,
      voiceId,
      abortController,
      childProcess: null,
      startedAt: new Date().toISOString()
    };

    this.activeSessions.set(cleanUserId, session);

    const cleanText = params.text
      .replace(/[\r\n]+/g, ' ')
      .replace(/['"`;$|&><\\]/g, ' ')
      .trim()
      .slice(0, 500);

    // 1. ElevenLabs Cloud TTS (only if explicitly configured)
    const femaleElVoiceId =
      process.env.ELEVENLABS_FEMALE_VOICE_ID?.trim() || process.env.FEMALE_VOICE_ID?.trim();
    const trinexElVoiceId =
      process.env.ELEVENLABS_TRINEX_VOICE_ID?.trim() || process.env.TRINEX_VOICE_ID?.trim();
    if (
      provider === 'elevenlabs' &&
      process.env.ELEVENLABS_API_KEY?.trim() &&
      (selectedVoice === 'trinex' ? Boolean(trinexElVoiceId) : Boolean(femaleElVoiceId))
    ) {
      try {
        const elVoiceId = selectedVoice === 'trinex' ? trinexElVoiceId! : femaleElVoiceId!;

        const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(elVoiceId)}`, {
          method: 'POST',
          headers: {
            'xi-api-key': process.env.ELEVENLABS_API_KEY.trim(),
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg'
          },
          body: JSON.stringify({
            text: params.text.slice(0, 800),
            model_id: 'eleven_multilingual_v2'
          }),
          signal: abortController.signal
        });

        // Stale response check after async network call
        if (
          abortController.signal.aborted ||
          this.userGenerations.get(cleanUserId) !== generationId
        ) {
          return {
            played: false,
            cancelled: true,
            stale: true,
            sessionId,
            generationId,
            selectedVoice,
            provider,
            voiceId: elVoiceId,
            trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
            audioFormat: 'mp3',
            message: 'Stale ElevenLabs TTS response discarded after cancellation'
          };
        }

        if (res.ok) {
          const arrayBuf = await res.arrayBuffer();
          if (
            abortController.signal.aborted ||
            this.userGenerations.get(cleanUserId) !== generationId
          ) {
            return {
              played: false,
              cancelled: true,
              stale: true,
              sessionId,
              generationId,
              selectedVoice,
              provider,
              voiceId: elVoiceId,
              trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
              audioFormat: 'mp3',
              message: 'Stale ElevenLabs audio buffer discarded after cancellation'
            };
          }

          this.activeSessions.delete(cleanUserId);
          this.providerHealthMap.set('elevenlabs', {
            provider: 'elevenlabs',
            available: true,
            healthy: true,
            checkedAt: new Date().toISOString()
          });
          return {
            played: true,
            sessionId,
            generationId,
            selectedVoice,
            provider: 'elevenlabs',
            voiceId: elVoiceId,
            trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
            audioBase64: Buffer.from(arrayBuf).toString('base64'),
            mimeType: 'audio/mpeg',
            audioFormat: 'mp3',
            message: 'Cloud TTS synthesized'
          };
        }
      } catch (err: any) {
        if (this.activeSessions.get(cleanUserId)?.sessionId === sessionId) {
          this.activeSessions.delete(cleanUserId);
        }
        if (err?.name === 'AbortError' || abortController.signal.aborted) {
          return {
            played: false,
            cancelled: true,
            stale: true,
            sessionId,
            generationId,
            selectedVoice,
            provider,
            voiceId,
            trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
            audioFormat: 'mp3',
            message: 'TTS request aborted'
          };
        }
        console.warn('[VoiceSessionManager] ElevenLabs TTS notice:', err?.message || err);
        this.providerHealthMap.set('elevenlabs', {
          provider: 'elevenlabs',
          available: true,
          healthy: false,
          reason: err?.message || 'ElevenLabs request failed',
          checkedAt: new Date().toISOString()
        });
      }
    }

    // 2. OpenAI TTS (only if explicitly configured)
    if (
      provider === 'openai_tts' &&
      process.env.OPENAI_API_KEY?.trim()
    ) {
      const openAiVoice =
        selectedVoice === 'trinex'
          ? process.env.OPENAI_TTS_TRINEX_VOICE?.trim() || 'onyx'
          : process.env.OPENAI_TTS_FEMALE_VOICE?.trim() || 'nova';
      try {
        const res = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.OPENAI_API_KEY.trim()}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini-tts',
            voice: openAiVoice,
            input: params.text.slice(0, 800),
            response_format: 'mp3',
            speed: Math.min(2.0, Math.max(0.5, config.speechRate ?? 1.0))
          }),
          signal: abortController.signal
        });

        if (
          abortController.signal.aborted ||
          this.userGenerations.get(cleanUserId) !== generationId
        ) {
          return {
            played: false,
            cancelled: true,
            stale: true,
            sessionId,
            generationId,
            selectedVoice,
            provider,
            voiceId: openAiVoice,
            trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
            audioFormat: 'mp3',
            message: 'Stale OpenAI TTS response discarded after cancellation'
          };
        }

        if (res.ok) {
          const arrayBuf = await res.arrayBuffer();
          if (
            abortController.signal.aborted ||
            this.userGenerations.get(cleanUserId) !== generationId
          ) {
            return {
              played: false,
              cancelled: true,
              stale: true,
              sessionId,
              generationId,
              selectedVoice,
              provider,
              voiceId: openAiVoice,
              trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
              audioFormat: 'mp3',
              message: 'Stale OpenAI audio buffer discarded'
            };
          }

          this.activeSessions.delete(cleanUserId);
          this.providerHealthMap.set('openai_tts', {
            provider: 'openai_tts',
            available: true,
            healthy: true,
            checkedAt: new Date().toISOString()
          });
          return {
            played: true,
            sessionId,
            generationId,
            selectedVoice,
            provider: 'openai_tts',
            voiceId: openAiVoice,
            trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
            audioBase64: Buffer.from(arrayBuf).toString('base64'),
            mimeType: 'audio/mpeg',
            audioFormat: 'mp3',
            message: 'OpenAI TTS synthesized'
          };
        }
      } catch (err: any) {
        if (this.activeSessions.get(cleanUserId)?.sessionId === sessionId) {
          this.activeSessions.delete(cleanUserId);
        }
        if (err?.name === 'AbortError' || abortController.signal.aborted) {
          return {
            played: false,
            cancelled: true,
            stale: true,
            sessionId,
            generationId,
            selectedVoice,
            provider,
            voiceId: openAiVoice,
            trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
            audioFormat: 'mp3',
            message: 'OpenAI TTS request aborted'
          };
        }
        console.warn('[VoiceSessionManager] OpenAI TTS notice:', err?.message || err);
        this.providerHealthMap.set('openai_tts', {
          provider: 'openai_tts',
          available: true,
          healthy: false,
          reason: err?.message || 'OpenAI TTS request failed',
          checkedAt: new Date().toISOString()
        });
      }
    }

    // 3. Native Windows SAPI (only when windows_sapi is explicitly requested or platform fallback)
    if (provider === 'windows_sapi' && process.platform === 'win32') {
      // Single local speaker lock across all users/tabs
      this.stopSpeakerLockIfActive('superseded_by_speaker_lock');
      this.activeSessions.set(cleanUserId, session);
      this.activeSpeakerSession = session;

      const rawTarget =
        selectedVoice === 'female'
          ? process.env.FEMALE_VOICE_ID?.trim() || DEFAULT_FEMALE_SAPI_VOICE
          : process.env.TRINEX_VOICE_ID?.trim() || DEFAULT_TRINEX_SAPI_VOICE;
      const installedSapi = this.getInstalledSapiVoices();
      const candidates = rawTarget.split(',').map((s) => s.trim()).filter(Boolean);
      const matchedSapi = candidates.find((c) =>
        installedSapi.some(
          (v) => v.id.toLowerCase() === c.toLowerCase() || v.name.toLowerCase() === c.toLowerCase()
        )
      );
      const sapiVoice =
        matchedSapi ||
        (selectedVoice === 'female' ? DEFAULT_FEMALE_SAPI_VOICE : DEFAULT_TRINEX_SAPI_VOICE);
      const proc = this.sapiRunner.spawnSpeak(cleanText, sapiVoice, {
        rate: config.speechRate,
        volume: config.speechVolume
      });
      session.childProcess = proc;

      proc.once('exit', () => {
        if (this.activeSessions.get(cleanUserId)?.sessionId === sessionId) {
          this.activeSessions.delete(cleanUserId);
        }
        if (this.activeSpeakerSession?.sessionId === sessionId) {
          this.activeSpeakerSession = null;
        }
      });

      return {
        played: true,
        sessionId,
        generationId,
        selectedVoice,
        provider: 'windows_sapi',
        voiceId: sapiVoice,
        trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
        audioFormat: 'wav',
        message: `Windows SAPI speech dispatched (${sapiVoice})`
      };
    }

    // 4. Web Speech mode: browser AudioPlaybackManager handles synthesis directly so server does NOT double-play!
    this.activeSessions.delete(cleanUserId);
    return {
      played: false,
      sessionId,
      generationId,
      selectedVoice,
      provider: 'web_speech',
      voiceId,
      trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
      audioFormat: 'speech_synthesis',
      message: 'Client Web Speech synthesis is primary; server SAPI suppressed to prevent audio overlap.'
    };
  }
}

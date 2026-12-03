import { ChildProcess } from 'node:child_process';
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
import { sanitizeVoiceErrorMessage } from '@deskpilot/voice-engine';
import { PersistenceManager } from '../persistence.js';
import { STTOrchestrator } from '../voice/stt/STTOrchestrator.js';
import { ElevenLabsTTSProvider } from '../voice/tts/ElevenLabsTTSProvider.js';
import { OpenAITTSProvider } from '../voice/tts/OpenAITTSProvider.js';
import { WindowsSAPIProvider } from '../voice/tts/WindowsSAPIProvider.js';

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
  error?: string;
  fallbackFrom?: VoiceProviderId;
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

export interface VoiceSessionManagerDeps {
  fetchFn?: typeof fetch;
  windowsSapiProvider?: WindowsSAPIProvider;
  elevenLabsProvider?: ElevenLabsTTSProvider;
  openAiTtsProvider?: OpenAITTSProvider;
  sttOrchestrator?: STTOrchestrator;
}

const DEFAULT_FEMALE_SAPI_VOICE = 'Microsoft Zira Desktop';
const DEFAULT_TRINEX_SAPI_VOICE = 'Microsoft David Desktop';

export class BackendVoiceSessionManager {
  private userGenerations = new Map<string, number>();
  private activeSessions = new Map<string, ActiveBackendAudioSession>();
  private activeSpeakerSession: ActiveBackendAudioSession | null = null;
  private listeners = new Set<VoiceEventListener>();
  private hasCustomSapiRunner: boolean;
  private sapiRunner: SapiRunner | null;
  private providerHealthMap = new Map<VoiceProviderId, VoiceProviderHealth>();

  public readonly windowsSapiProvider: WindowsSAPIProvider;
  public readonly elevenLabsProvider: ElevenLabsTTSProvider;
  public readonly openAiTtsProvider: OpenAITTSProvider;
  public readonly sttOrchestrator: STTOrchestrator;

  constructor(
    private persistence: PersistenceManager,
    sapiRunner?: SapiRunner,
    deps: VoiceSessionManagerDeps = {}
  ) {
    const fetchFn = deps.fetchFn || fetch;
    this.hasCustomSapiRunner = Boolean(sapiRunner);
    this.sapiRunner = sapiRunner || null;
    this.windowsSapiProvider = deps.windowsSapiProvider || new WindowsSAPIProvider();
    this.elevenLabsProvider = deps.elevenLabsProvider || new ElevenLabsTTSProvider(fetchFn);
    this.openAiTtsProvider = deps.openAiTtsProvider || new OpenAITTSProvider(fetchFn);
    this.sttOrchestrator = deps.sttOrchestrator || new STTOrchestrator({ fetchFn });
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

  /**
   * Refreshes SAPI & provider diagnostics asynchronously.
   */
  public async refreshCapabilities(force = false): Promise<VoiceCatalogStatus> {
    if (process.platform === 'win32' && !this.hasCustomSapiRunner) {
      const probe = await this.windowsSapiProvider.probe(force);
      this.providerHealthMap.set('windows_sapi', {
        provider: 'windows_sapi',
        available: probe.available,
        healthy: probe.available,
        reason: probe.error,
        checkedAt: probe.checkedAt
      });
    }
    return this.getEnvironmentVoiceCapability();
  }

  public getInstalledSapiVoices(): InstalledVoiceInfo[] {
    if (process.platform !== 'win32') {
      return [];
    }

    const cached = this.windowsSapiProvider.getCachedProbe();
    if (cached) {
      return cached.voices;
    }

    // Legacy mock fallback only when a test injects custom sapiRunner without probing Windows
    if (this.hasCustomSapiRunner) {
      return [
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
    }

    return [];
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

    const cachedSapi = this.windowsSapiProvider.getCachedProbe();
    const sapiAvailable =
      process.platform === 'win32' &&
      (this.hasCustomSapiRunner || (cachedSapi ? cachedSapi.available : true));

    let activeProvider: VoiceProviderId = 'web_speech';
    if (hasElevenLabsTrinex) {
      activeProvider = 'elevenlabs';
    } else if (hasOpenAiTrinex) {
      activeProvider = 'openai_tts';
    } else if (process.env.DESKPILOT_TTS_PROVIDER === 'windows_sapi' && sapiAvailable) {
      activeProvider = 'windows_sapi';
    }

    const availableProviders: VoiceProviderId[] = ['web_speech'];
    if (sapiAvailable) availableProviders.push('windows_sapi');
    if (process.env.OPENAI_API_KEY?.trim()) availableProviders.push('openai_tts');
    if (process.env.ELEVENLABS_API_KEY?.trim()) availableProviders.push('elevenlabs');

    const installedSapiVoices = this.getInstalledSapiVoices();
    const detectedMaleSapi = installedSapiVoices.find((v) => v.gender === 'male')?.id;
    const detectedFemaleSapi = installedSapiVoices.find((v) => v.gender === 'female')?.id;

    const trinexCustomVoiceConfigured = Boolean(
      hasElevenLabsTrinex || hasOpenAiTrinex || process.env.TRINEX_VOICE_ID?.trim()
    );
    const resolvedTrinexId = customTrinexId || detectedMaleSapi || DEFAULT_TRINEX_SAPI_VOICE;
    const resolvedFemaleId = customFemaleId || detectedFemaleSapi || DEFAULT_FEMALE_SAPI_VOICE;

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
        available: sapiAvailable,
        healthy: sapiAvailable,
        reason:
          process.platform !== 'win32'
            ? 'Windows SAPI is only available on Windows hosts'
            : cachedSapi?.error,
        checkedAt: cachedSapi?.checkedAt || nowIso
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
      installedSapiVoices,
      femaleVoice: {
        id: resolvedFemaleId,
        label: customFemaleId
          ? `Female (${customFemaleId})`
          : `Female (${detectedFemaleSapi || DEFAULT_FEMALE_SAPI_VOICE})`,
        provider: activeProvider,
        configured: true
      },
      trinexVoice: {
        id: resolvedTrinexId,
        label: trinexCustomVoiceConfigured
          ? `TRINEX Male (${resolvedTrinexId})`
          : `TRINEX Male (Local Fallback: ${detectedMaleSapi || DEFAULT_TRINEX_SAPI_VOICE})`,
        provider: activeProvider,
        customVoiceConfigured: trinexCustomVoiceConfigured,
        fallbackReason: trinexCustomVoiceConfigured
          ? undefined
          : 'No custom neural TRINEX voice ID is configured in .env; using verified local male voice.',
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
        playbackStatus: this.activeSessions.has(cleanUserId)
          ? 'speaking'
          : existing.isMuted
          ? 'muted'
          : existing.playbackStatus || 'idle'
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
      if (existing.childProcess && this.sapiRunner) {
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
    if (prev.childProcess && this.sapiRunner) {
      this.sapiRunner.killProcess(prev.childProcess);
    }
    this.activeSessions.delete(prev.userId);
    const nextGen = (this.userGenerations.get(prev.userId) || 0) + 1;
    this.userGenerations.set(prev.userId, nextGen);
  }

  private async tryCloudTtsProviders(params: {
    cleanUserId: string;
    sessionId: string;
    generationId: number;
    selectedVoice: VoiceProfileId;
    text: string;
    config: VoiceConfig;
    abortController: AbortController;
    preferredOrder: Array<'elevenlabs' | 'openai_tts'>;
    fallbackFrom?: VoiceProviderId;
  }): Promise<SpeakBackendResult | null> {
    const capability = this.getEnvironmentVoiceCapability();
    const isStale = () =>
      params.abortController.signal.aborted ||
      this.userGenerations.get(params.cleanUserId) !== params.generationId;

    for (const providerId of params.preferredOrder) {
      if (isStale()) {
        return {
          played: false,
          cancelled: true,
          stale: true,
          sessionId: params.sessionId,
          generationId: params.generationId,
          selectedVoice: params.selectedVoice,
          provider: providerId,
          voiceId: '',
          trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
          audioFormat: 'mp3',
          message: 'TTS request aborted'
        };
      }

      const provider =
        providerId === 'elevenlabs' ? this.elevenLabsProvider : this.openAiTtsProvider;
      if (!provider.isAvailable()) continue;

      const res = await provider.synthesize(
        {
          text: params.text,
          selectedVoice: params.selectedVoice,
          language: params.config.language,
          speechRate: params.config.speechRate,
          speechVolume: params.config.speechVolume
        },
        { signal: params.abortController.signal, timeoutMs: 12000 }
      );

      if (res.cancelled || isStale()) {
        return {
          played: false,
          cancelled: true,
          stale: true,
          sessionId: params.sessionId,
          generationId: params.generationId,
          selectedVoice: params.selectedVoice,
          provider: providerId,
          voiceId: res.voiceId,
          trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
          audioFormat: 'mp3',
          message: `Stale ${providerId} response discarded after cancellation`
        };
      }

      if (res.success && res.audioBase64) {
        if (this.activeSessions.get(params.cleanUserId)?.sessionId === params.sessionId) {
          this.activeSessions.delete(params.cleanUserId);
        }
        this.providerHealthMap.set(providerId, {
          provider: providerId,
          available: true,
          healthy: true,
          latencyMs: res.latencyMs,
          checkedAt: new Date().toISOString()
        });
        return {
          played: true,
          sessionId: params.sessionId,
          generationId: params.generationId,
          selectedVoice: params.selectedVoice,
          provider: providerId,
          voiceId: res.voiceId,
          trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
          audioBase64: res.audioBase64,
          mimeType: res.mimeType || 'audio/mpeg',
          audioFormat: 'mp3',
          fallbackFrom: params.fallbackFrom,
          message: params.fallbackFrom
            ? `${providerId} synthesized (fallback from ${params.fallbackFrom})`
            : `${providerId} synthesized`
        };
      }

      this.providerHealthMap.set(providerId, {
        provider: providerId,
        available: true,
        healthy: false,
        latencyMs: res.latencyMs,
        reason: res.error,
        checkedAt: new Date().toISOString()
      });
    }

    return null;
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

    // 1. ElevenLabs Cloud TTS (with automatic OpenAI fallback if configured)
    if (provider === 'elevenlabs') {
      const cloudRes = await this.tryCloudTtsProviders({
        cleanUserId,
        sessionId,
        generationId,
        selectedVoice,
        text: params.text,
        config,
        abortController,
        preferredOrder: ['elevenlabs', 'openai_tts']
      });
      if (cloudRes) return cloudRes;
    }

    // 2. OpenAI TTS
    if (provider === 'openai_tts') {
      const cloudRes = await this.tryCloudTtsProviders({
        cleanUserId,
        sessionId,
        generationId,
        selectedVoice,
        text: params.text,
        config,
        abortController,
        preferredOrder: ['openai_tts']
      });
      if (cloudRes) return cloudRes;
    }

    // 3. Windows SAPI (verified WAV synthesis in production, or legacy mock runner when injected in unit tests)
    if (provider === 'windows_sapi' && process.platform === 'win32') {
      this.stopSpeakerLockIfActive('superseded_by_speaker_lock');
      this.activeSessions.set(cleanUserId, session);
      this.activeSpeakerSession = session;

      const rawTarget =
        selectedVoice === 'female'
          ? process.env.FEMALE_VOICE_ID?.trim() || DEFAULT_FEMALE_SAPI_VOICE
          : process.env.TRINEX_VOICE_ID?.trim() || DEFAULT_TRINEX_SAPI_VOICE;

      if (this.hasCustomSapiRunner && this.sapiRunner) {
        const installedSapi = this.getInstalledSapiVoices();
        const candidates = rawTarget.split(',').map((s) => s.trim()).filter(Boolean);
        const matchedSapi = candidates.find((c) =>
          installedSapi.some(
            (v) => v.id.toLowerCase() === c.toLowerCase() || v.name.toLowerCase().includes(c.toLowerCase())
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

        proc.once('exit', (code) => {
          if (this.activeSessions.get(cleanUserId)?.sessionId === sessionId) {
            this.activeSessions.delete(cleanUserId);
          }
          if (this.activeSpeakerSession?.sessionId === sessionId) {
            this.activeSpeakerSession = null;
          }
          if (typeof code === 'number' && code !== 0) {
            this.providerHealthMap.set('windows_sapi', {
              provider: 'windows_sapi',
              available: true,
              healthy: false,
              reason: `SAPI runner exited with code ${code}`,
              checkedAt: new Date().toISOString()
            });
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

      // Production verified WAV synthesis via WindowsSAPIProvider
      const sapiTimeoutMs = Math.min(30000, Math.max(8000, cleanText.length * 140));
      const sapiResult = await this.windowsSapiProvider.synthesize(
        {
          text: params.text.slice(0, 800),
          selectedVoice,
          language: config.language,
          speechRate: config.speechRate,
          speechVolume: config.speechVolume,
          voiceId: rawTarget
        },
        { signal: abortController.signal, timeoutMs: sapiTimeoutMs }
      );

      if (this.activeSessions.get(cleanUserId)?.sessionId === sessionId) {
        this.activeSessions.delete(cleanUserId);
      }
      if (this.activeSpeakerSession?.sessionId === sessionId) {
        this.activeSpeakerSession = null;
      }

      if (sapiResult.cancelled || abortController.signal.aborted || this.userGenerations.get(cleanUserId) !== generationId) {
        return {
          played: false,
          cancelled: true,
          stale: true,
          sessionId,
          generationId,
          selectedVoice,
          provider: 'windows_sapi',
          voiceId: sapiResult.voiceId,
          trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
          audioFormat: 'wav',
          message: 'Windows SAPI speech cancelled'
        };
      }

      if (sapiResult.success && sapiResult.audioBase64) {
        this.providerHealthMap.set('windows_sapi', {
          provider: 'windows_sapi',
          available: true,
          healthy: true,
          latencyMs: sapiResult.latencyMs,
          checkedAt: new Date().toISOString()
        });
        return {
          played: true,
          sessionId,
          generationId,
          selectedVoice,
          provider: 'windows_sapi',
          voiceId: sapiResult.voiceId,
          trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
          audioBase64: sapiResult.audioBase64,
          mimeType: sapiResult.mimeType || 'audio/wav',
          audioFormat: 'wav',
          message: `Windows SAPI synthesized WAV (${sapiResult.voiceId})`
        };
      }

      // SAPI failed -> update health & try Cloud TTS fallback before reporting failure
      const sapiError = sanitizeVoiceErrorMessage(sapiResult.error || 'Windows SAPI failed');
      this.providerHealthMap.set('windows_sapi', {
        provider: 'windows_sapi',
        available: Boolean(this.windowsSapiProvider.getCachedProbe()?.available),
        healthy: false,
        latencyMs: sapiResult.latencyMs,
        reason: sapiError,
        checkedAt: new Date().toISOString()
      });

      const cloudFallback = await this.tryCloudTtsProviders({
        cleanUserId,
        sessionId,
        generationId,
        selectedVoice,
        text: params.text,
        config,
        abortController,
        preferredOrder: ['elevenlabs', 'openai_tts'],
        fallbackFrom: 'windows_sapi'
      });
      if (cloudFallback) return cloudFallback;

      return {
        played: false,
        sessionId,
        generationId,
        selectedVoice,
        provider: 'windows_sapi',
        voiceId: sapiResult.voiceId,
        trinexCustomVoiceConfigured: capability.trinexVoice.customVoiceConfigured,
        audioFormat: 'wav',
        error: sapiError,
        message: `Windows SAPI failed: ${sapiError}`
      };
    }

    // 4. Web Speech mode: browser AudioPlaybackManager handles synthesis directly so server does NOT double-play!
    if (this.activeSessions.get(cleanUserId)?.sessionId === sessionId) {
      this.activeSessions.delete(cleanUserId);
    }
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

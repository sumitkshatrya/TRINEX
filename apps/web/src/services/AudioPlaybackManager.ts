import {
  PlaybackStatus,
  VoiceCatalogStatus,
  VoiceConfig,
  VoiceProfileId,
  VoiceProviderId
} from '@deskpilot/shared-types';
import {
  SessionGreetingTracker,
  VoiceMachineState,
  VoiceStateMachine,
  selectBestWebSpeechVoice,
  VOICE_ONBOARDING_PROMPT,
  WebSpeechVoiceLike
} from '@deskpilot/voice-engine';

export type VoiceAgentPhase = VoiceMachineState;

export interface AudioPlaybackSnapshot {
  config: VoiceConfig;
  catalog: VoiceCatalogStatus | null;
  playbackStatus: PlaybackStatus;
  voiceAgentState: VoiceAgentPhase;
  activeSpeakingVoice: VoiceProfileId | null;
  switchingToVoice: VoiceProfileId | null;
  activeSessionId: string | null;
  generationId: number;
  lastError: string | null;
  isListening: boolean;
}

export interface SpeakOptions {
  voice?: VoiceProfileId;
  provider?: VoiceProviderId;
  ignoreMute?: boolean;
  reason?: string;
}

export interface SpeakOutcome {
  played: boolean;
  reason?: string;
  sessionId: string;
  generationId: number;
  voice: VoiceProfileId;
  provider: VoiceProviderId;
  voiceId: string;
}

export interface AudioElementLike {
  play: () => Promise<void>;
  pause: () => void;
  currentTime: number;
  src: string;
  onended: ((ev?: any) => any) | null;
  onerror: ((ev?: any) => any) | null;
}

export interface BroadcastChannelLike {
  postMessage: (msg: any) => void;
  close: () => void;
  onmessage: ((ev: any) => any) | null;
}

export interface AudioEnvironmentAdapter {
  getApiBase?: () => string;
  fetchFn?: typeof fetch;
  speechSynthesis?: {
    speaking?: boolean;
    pending?: boolean;
    getVoices: () => WebSpeechVoiceLike[];
    speak: (utterance: any) => void;
    cancel: () => void;
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
  } | null;
  createUtterance?: (text: string) => any;
  createAudioElement?: (src: string) => AudioElementLike;
  createAudioContext?: () => AudioContext | null;
  createBroadcastChannel?: ((name: string) => BroadcastChannelLike | null) | null;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

const STORAGE_KEY_PREFIX = 'deskpilot_voice_config_';

function createTabId(): string {
  return `tab_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
}

function defaultApiBase(): string {
  try {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const queryApi = params.get('api')?.trim();
      if (queryApi && /^https?:\/\/.+/i.test(queryApi)) {
        return queryApi.replace(/\/+$/, '');
      }
    }
  } catch {}
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const custom = window.localStorage.getItem('trinex_api_base')?.trim();
      if (custom) return custom.replace(/\/+$/, '');
    }
  } catch {}
  try {
    const rawEnvBase =
      import.meta.env && import.meta.env.VITE_API_BASE ? import.meta.env.VITE_API_BASE : '';
    const envBase = String(rawEnvBase).trim();
    if (envBase && /^https?:\/\/.+/i.test(envBase)) {
      return envBase.replace(/\/+$/, '');
    }
  } catch {}
  if (
    typeof window !== 'undefined' &&
    (window.location.protocol === 'file:' ||
      window.location.port === '5173' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1')
  ) {
    return 'http://localhost:4000';
  }
  return '';
}

function isRemoteStaticHostWithoutApi(apiBase: string): boolean {
  if (apiBase) return false;
  if (typeof window === 'undefined') return false;
  return /\.(netlify\.app|netlify\.live)$/i.test(window.location.hostname);
}

function createDefaultConfig(userId = 'default'): VoiceConfig {
  return {
    userId,
    selectedVoice: null,
    hasCompletedVoiceSetup: false,
    voiceProvider: 'web_speech',
    voiceId: '',
    femaleVoiceId: 'Microsoft Zira Desktop',
    trinexVoiceId: 'Microsoft David Desktop',
    trinexCustomVoiceConfigured: false,
    language: 'en-IN',
    audioFormat: 'speech_synthesis',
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

export class AudioPlaybackManager {
  private config: VoiceConfig;
  private catalog: VoiceCatalogStatus | null = null;
  private playbackStatus: PlaybackStatus = 'idle';
  private activeSpeakingVoice: VoiceProfileId | null = null;
  private switchingToVoice: VoiceProfileId | null = null;
  private activeSessionId: string | null = null;
  private generationId = 0;
  private lastError: string | null = null;
  private isListening = false;
  private isProcessing = false;
  private isDisposed = false;

  private readonly tabId = createTabId();
  private activeAbortController: AbortController | null = null;
  private activeUtterance: any = null;
  private activeAudioElement: any = null;
  private activeAudioUrl: string | null = null;
  private sharedChimeContext: AudioContext | null = null;
  private activeChimeTimeout: ReturnType<typeof setTimeout> | null = null;
  private activeSapiTimeout: ReturnType<typeof setTimeout> | null = null;
  private activeBackendSession = false;
  private activeCancelSettlement: ((reason: string) => void) | null = null;
  private activeSpokenText: string | null = null;
  private lastSpokenText = '';
  private lastSpokenAt = 0;
  private greetingTracker = new SessionGreetingTracker();
  private stateMachine = new VoiceStateMachine();

  private subscribers = new Set<(snapshot: AudioPlaybackSnapshot) => void>();
  private broadcastChannel: ReturnType<NonNullable<AudioEnvironmentAdapter['createBroadcastChannel']>> | null = null;
  private adapter: Required<
    Pick<AudioEnvironmentAdapter, 'getApiBase' | 'fetchFn'>
  > &
    AudioEnvironmentAdapter;

  constructor(userId = 'default', adapter: AudioEnvironmentAdapter = {}) {
    this.adapter = {
      getApiBase: adapter.getApiBase || defaultApiBase,
      fetchFn:
        adapter.fetchFn ||
        (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : (async () => {
          throw new Error('fetch is not available');
        }) as unknown as typeof fetch),
      speechSynthesis:
        adapter.speechSynthesis !== undefined
          ? adapter.speechSynthesis
          : typeof window !== 'undefined' && 'speechSynthesis' in window
          ? (window.speechSynthesis as any)
          : null,
      createUtterance:
        adapter.createUtterance ||
        ((text: string) => new SpeechSynthesisUtterance(text)),
      createAudioElement:
        adapter.createAudioElement ||
        ((src: string) => new Audio(src) as unknown as AudioElementLike),
      createAudioContext:
        adapter.createAudioContext ||
        (() => {
          if (typeof window === 'undefined') return null;
          const Ctx = window.AudioContext || (window as any).webkitAudioContext;
          return Ctx ? new Ctx() : null;
        }),
      createBroadcastChannel:
        adapter.createBroadcastChannel !== undefined
          ? adapter.createBroadcastChannel
          : (name: string) =>
              typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
                ? (new BroadcastChannel(name) as unknown as BroadcastChannelLike)
                : null,
      storage:
        adapter.storage !== undefined
          ? adapter.storage
          : typeof window !== 'undefined' && window.localStorage
          ? window.localStorage
          : null
    };

    this.config = this.readLocalFallback(userId) || createDefaultConfig(userId);
    if (this.config.isMuted) {
      this.playbackStatus = 'muted';
    }

    this.initCrossTabSync();
  }

  private initCrossTabSync(): void {
    if (!this.adapter.createBroadcastChannel) return;
    try {
      this.broadcastChannel = this.adapter.createBroadcastChannel('deskpilot_voice_sync');
      if (this.broadcastChannel) {
        this.broadcastChannel.onmessage = (event) => {
          const data = event?.data;
          if (!data || data.tabId === this.tabId) return;
          if (data.userId && data.userId !== this.config.userId) return;

          if (data.type === 'playback_started') {
            // Another tab started speaking for this user: stop local audio immediately
            void this.stopAll('other_tab_started', { notifyBackend: false });
          } else if (data.type === 'playback_stopped') {
            void this.stopAll('other_tab_stopped', { notifyBackend: false });
          } else if (data.type === 'config_updated' && data.voiceConfig) {
            const voiceChanged =
              data.voiceConfig.selectedVoice !== this.config.selectedVoice;
            if (voiceChanged || data.voiceConfig.isMuted) {
              void this.stopAll('other_tab_config_updated', { notifyBackend: false });
            }
            this.config = data.voiceConfig;
            this.writeLocalFallback(this.config);
            if (this.config.isMuted || this.config.voiceEnabled === false) {
              this.playbackStatus = 'muted';
            } else if (this.playbackStatus === 'muted') {
              this.playbackStatus = this.isListening ? 'listening' : 'idle';
            }
            this.notify();
          }
        };
      }
    } catch {}
  }

  private postCrossTab(type: string, extra: Record<string, any> = {}): void {
    try {
      this.broadcastChannel?.postMessage({
        type,
        tabId: this.tabId,
        userId: this.config.userId,
        ...extra
      });
    } catch {}
  }

  private readLocalFallback(userId: string): VoiceConfig | null {
    try {
      const raw = this.adapter.storage?.getItem(`${STORAGE_KEY_PREFIX}${userId}`);
      if (!raw) return null;
      return JSON.parse(raw) as VoiceConfig;
    } catch {
      return null;
    }
  }

  private writeLocalFallback(config: VoiceConfig): void {
    try {
      this.adapter.storage?.setItem(
        `${STORAGE_KEY_PREFIX}${config.userId}`,
        JSON.stringify(config)
      );
    } catch {}
  }

  private computeVoiceAgentState(): VoiceAgentPhase {
    let target: VoiceAgentPhase = 'IDLE';
    if (this.playbackStatus === 'error') target = 'ERROR';
    else if (this.playbackStatus === 'speaking') target = 'SPEAKING';
    else if (this.playbackStatus === 'stopped') target = 'INTERRUPTED';
    else if (
      this.isProcessing ||
      this.playbackStatus === 'loading' ||
      this.playbackStatus === 'switching'
    ) {
      target = 'PROCESSING';
    } else if (this.isListening || this.playbackStatus === 'listening') {
      target = 'LISTENING';
    }

    if (this.stateMachine.getState() !== target) {
      this.stateMachine.transition(target, this.playbackStatus, this.generationId);
    }
    return target;
  }

  public getSnapshot(): AudioPlaybackSnapshot {
    return {
      config: { ...this.config },
      catalog: this.catalog,
      playbackStatus: this.playbackStatus,
      voiceAgentState: this.computeVoiceAgentState(),
      activeSpeakingVoice: this.activeSpeakingVoice,
      switchingToVoice: this.switchingToVoice,
      activeSessionId: this.activeSessionId,
      generationId: this.generationId,
      lastError: this.lastError,
      isListening: this.isListening
    };
  }

  public reactivate(): void {
    if (!this.isDisposed) return;
    this.isDisposed = false;
    this.initCrossTabSync();
    this.notify();
  }

  public setProcessingState(processing: boolean): void {
    if (this.isProcessing === processing) return;
    this.isProcessing = processing;
    this.notify();
  }

  public setErrorState(message: string | null): void {
    this.lastError = message;
    if (message) {
      this.playbackStatus = 'error';
    } else if (this.playbackStatus === 'error') {
      this.playbackStatus = this.config.isMuted
        ? 'muted'
        : this.isListening
        ? 'listening'
        : 'idle';
    }
    this.notify();
  }

  public getActiveSpokenText(): string | null {
    return this.activeSpokenText;
  }

  public isWithinEchoCooldown(cooldownMs = 420): boolean {
    if (this.isCurrentlySpeaking()) return true;
    return this.lastSpokenAt > 0 && Date.now() - this.lastSpokenAt < cooldownMs;
  }

  public async unlockAudioOutput(): Promise<boolean> {
    try {
      if (!this.sharedChimeContext || this.sharedChimeContext.state === 'closed') {
        const created = this.adapter.createAudioContext?.() || null;
        if (created) this.sharedChimeContext = created;
      }
      if (this.sharedChimeContext && this.sharedChimeContext.state === 'suspended') {
        await this.sharedChimeContext.resume();
      }
      const synth = this.adapter.speechSynthesis as any;
      if (synth && synth.paused && typeof synth.resume === 'function') {
        synth.resume();
      }
      return !this.sharedChimeContext || this.sharedChimeContext.state === 'running';
    } catch {
      return false;
    }
  }

  public getDeviceVoiceAvailability(): {
    speechSynthesisSupported: boolean;
    femaleAvailable: boolean;
    trinexMaleAvailable: boolean;
    femaleVoiceName: string | null;
    trinexVoiceName: string | null;
    totalDeviceVoices: number;
  } {
    const synth = this.adapter.speechSynthesis;
    const voices = synth ? synth.getVoices() || [] : [];
    const cloudAvailable = Boolean(
      this.catalog?.availableProviders?.includes('elevenlabs') ||
        this.catalog?.availableProviders?.includes('openai_tts')
    );
    const sapiAvailable = Boolean(this.catalog?.availableProviders?.includes('windows_sapi'));
    const femaleChoice = selectBestWebSpeechVoice(voices, 'female', this.config.femaleVoiceId);
    const maleChoice = selectBestWebSpeechVoice(voices, 'trinex', this.config.trinexVoiceId);

    return {
      speechSynthesisSupported: Boolean(synth),
      femaleAvailable: Boolean(femaleChoice || cloudAvailable || sapiAvailable),
      trinexMaleAvailable: Boolean(maleChoice || cloudAvailable || sapiAvailable),
      femaleVoiceName: femaleChoice?.name || (cloudAvailable ? 'Cloud Neural Female' : null),
      trinexVoiceName: maleChoice?.name || (cloudAvailable ? 'Cloud Neural TRINEX' : null),
      totalDeviceVoices: voices.length
    };
  }

  private getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    try {
      const token =
        this.adapter.storage?.getItem('trinex_api_token')?.trim() ||
        (typeof window !== 'undefined' ? window.localStorage?.getItem('trinex_api_token')?.trim() : '');
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {}
    return headers;
  }

  public isLikelySelfEcho(transcript: string): boolean {
    const cleanTranscript = transcript
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanTranscript || cleanTranscript.length < 3) return false;

    const withinEchoWindow =
      this.isCurrentlySpeaking() || Date.now() - this.lastSpokenAt < 1800;
    if (!withinEchoWindow) return false;

    const refText = (this.activeSpokenText || this.lastSpokenText || '')
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!refText) return false;

    if (refText.includes(cleanTranscript)) {
      return true;
    }

    // Token-overlap check catches phonetic STT drift (e.g. "TRINEX" misheard as "China x")
    const spokenWords = cleanTranscript.split(' ').filter((w) => w.length >= 3);
    const refWords = new Set(refText.split(' ').filter((w) => w.length >= 3));
    if (spokenWords.length >= 3 && refWords.size >= 3) {
      let overlap = 0;
      for (const word of spokenWords) {
        if (refWords.has(word)) overlap += 1;
      }
      if (overlap / spokenWords.length >= 0.6) {
        return true;
      }
    }

    return false;
  }

  public subscribe(listener: (snapshot: AudioPlaybackSnapshot) => void): () => void {
    this.subscribers.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.subscribers) {
      try {
        listener(snap);
      } catch {}
    }
  }

  public setListeningState(listening: boolean): void {
    if (this.isListening === listening) return;
    this.isListening = listening;
    const isMuted = this.config.isMuted || this.config.voiceEnabled === false;
    if (listening && this.playbackStatus === 'idle' && !isMuted) {
      this.playbackStatus = 'listening';
    } else if (!listening && this.playbackStatus === 'listening') {
      this.playbackStatus = isMuted ? 'muted' : 'idle';
    }
    this.notify();
  }

  public isCurrentlySpeaking(): boolean {
    return this.playbackStatus === 'speaking' || this.playbackStatus === 'loading';
  }

  public async loadConfig(userId = this.config.userId): Promise<VoiceConfig> {
    if (userId !== this.config.userId) {
      this.config = this.readLocalFallback(userId) || createDefaultConfig(userId);
    }

    const apiBase = this.adapter.getApiBase();
    if (!isRemoteStaticHostWithoutApi(apiBase)) {
      try {
        const res = await this.adapter.fetchFn(
          `${apiBase}/api/v1/voice/config?userId=${encodeURIComponent(userId)}`,
          { headers: this.getAuthHeaders() }
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.success && data.voiceConfig) {
            this.config = data.voiceConfig;
            if (data.catalog) this.catalog = data.catalog;
            this.writeLocalFallback(this.config);
            if (this.config.isMuted || this.config.voiceEnabled === false) {
              this.playbackStatus = 'muted';
            } else if (this.playbackStatus === 'muted') {
              this.playbackStatus = this.isListening ? 'listening' : 'idle';
            }
            this.notify();
            return this.config;
          }
        }
      } catch (err: any) {
        this.lastError = err?.message || 'Failed to load remote voice config';
      }
    }

    const fallback = this.readLocalFallback(userId);
    if (fallback) {
      this.config = fallback;
    }
    this.notify();
    return this.config;
  }

  public async selectVoice(
    voice: VoiceProfileId,
    options: { speakConfirmation?: boolean; confirmationText?: string } = {}
  ): Promise<VoiceConfig> {
    const previousVoice = this.config.selectedVoice;
    this.switchingToVoice = voice;
    this.playbackStatus = 'switching';
    this.notify();

    // 1. Immediately cancel any active playback (including opposite voice)
    await this.stopAll(`switch_voice_${previousVoice || 'none'}_to_${voice}`);

    const updatedLocal: VoiceConfig = {
      ...this.config,
      selectedVoice: voice,
      hasCompletedVoiceSetup: true,
      voiceId:
        voice === 'female' ? this.config.femaleVoiceId : this.config.trinexVoiceId,
      playbackStatus: this.config.isMuted ? 'muted' : 'idle',
      updatedAt: new Date().toISOString()
    };

    this.config = updatedLocal;
    this.writeLocalFallback(updatedLocal);
    this.switchingToVoice = null;
    this.notify();

    // 2. Persist to backend account/profile storage
    try {
      const res = await this.adapter.fetchFn(
        `${this.adapter.getApiBase()}/api/v1/voice/select`,
        {
          method: 'POST',
          headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            userId: this.config.userId,
            voice,
            provider: this.config.voiceProvider
          })
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.voiceConfig) {
          this.config = data.voiceConfig;
          if (data.catalog) this.catalog = data.catalog;
          this.writeLocalFallback(this.config);
        }
      }
    } catch {}

    this.postCrossTab('config_updated', { voiceConfig: this.config });
    this.notify();

    // 3. Acknowledge in the NEWLY selected voice (never the old voice)
    if (options.speakConfirmation !== false && !this.config.isMuted && this.config.voiceEnabled !== false) {
      const ackText =
        options.confirmationText ||
        (voice === 'female'
          ? 'Female voice selected. TRINEX AI is ready.'
          : 'TRINEX male voice selected. All voice responses will now use TRINEX.');
      await this.speak(ackText, { voice, reason: 'voice_selection_confirmation' });
    }

    return this.config;
  }

  public async setMuted(
    muted: boolean,
    options: { speakAck?: boolean } = {}
  ): Promise<VoiceConfig> {
    if (muted) {
      await this.stopAll('muted');
    }

    this.config = {
      ...this.config,
      isMuted: muted,
      voiceEnabled: !muted,
      playbackStatus: muted ? 'muted' : 'idle',
      updatedAt: new Date().toISOString()
    };
    this.playbackStatus = muted ? 'muted' : 'idle';
    this.writeLocalFallback(this.config);
    this.notify();

    try {
      const res = await this.adapter.fetchFn(
        `${this.adapter.getApiBase()}/api/v1/voice/config`,
        {
          method: 'PUT',
          headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            userId: this.config.userId,
            isMuted: muted,
            voiceEnabled: !muted,
            playbackStatus: muted ? 'muted' : 'idle'
          })
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.voiceConfig) {
          this.config = { ...createDefaultConfig(this.config.userId), ...data.voiceConfig };
          this.writeLocalFallback(this.config);
        }
      }
    } catch {}

    this.postCrossTab('config_updated', { voiceConfig: this.config });
    this.notify();

    if (!muted && options.speakAck) {
      const activeVoice = this.config.selectedVoice || 'female';
      await this.speak('Voice output resumed.', {
        voice: activeVoice,
        reason: 'voice_resumed'
      });
    }

    return this.config;
  }

  public async updatePreferences(patch: {
    voiceProvider?: VoiceProviderId;
    voiceId?: string;
    language?: string;
    voiceEnabled?: boolean;
    isMuted?: boolean;
    greetingEnabled?: boolean;
    autoGreetingEnabled?: boolean;
    speechRate?: number;
    speechVolume?: number;
    micSensitivity?: number;
    noiseSuppression?: boolean;
    echoCancellation?: boolean;
    preferredMicDeviceId?: string;
    timezoneMode?: 'auto' | 'manual';
    manualTimezone?: string;
    detectedTimezone?: string;
  }): Promise<VoiceConfig> {
    const shouldStopPlayback =
      patch.voiceProvider !== undefined ||
      patch.language !== undefined ||
      patch.isMuted === true ||
      patch.voiceEnabled === false;

    if (shouldStopPlayback) {
      await this.stopAll('preferences_updated');
    }

    const nextMuted =
      patch.isMuted !== undefined
        ? patch.isMuted
        : patch.voiceEnabled !== undefined
        ? !patch.voiceEnabled
        : this.config.isMuted;
    const nextVoiceEnabled =
      patch.voiceEnabled !== undefined
        ? patch.voiceEnabled
        : patch.isMuted !== undefined
        ? !patch.isMuted
        : this.config.voiceEnabled;

    this.config = {
      ...this.config,
      ...patch,
      isMuted: nextMuted,
      voiceEnabled: nextVoiceEnabled,
      playbackStatus: nextMuted ? 'muted' : this.config.playbackStatus === 'muted' ? 'idle' : this.config.playbackStatus,
      updatedAt: new Date().toISOString()
    };
    if (nextMuted) {
      this.playbackStatus = 'muted';
    } else if (this.playbackStatus === 'muted') {
      this.playbackStatus = 'idle';
    }
    this.writeLocalFallback(this.config);
    this.notify();

    try {
      const res = await this.adapter.fetchFn(
        `${this.adapter.getApiBase()}/api/v1/voice/config`,
        {
          method: 'PUT',
          headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            userId: this.config.userId,
            ...patch,
            isMuted: nextMuted,
            voiceEnabled: nextVoiceEnabled
          })
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.voiceConfig) {
          this.config = { ...createDefaultConfig(this.config.userId), ...data.voiceConfig };
          if (data.catalog) this.catalog = data.catalog;
          this.writeLocalFallback(this.config);
        }
      }
    } catch {}

    this.postCrossTab('config_updated', { voiceConfig: this.config });
    this.notify();
    return this.config;
  }

  public async speakGreeting(text: string, sessionId: string): Promise<SpeakOutcome> {
    if (!sessionId || this.greetingTracker.hasSpoken(sessionId)) {
      return {
        played: false,
        reason: 'already_greeted_session',
        sessionId: sessionId || 'none',
        generationId: this.generationId,
        voice: this.config.selectedVoice || 'female',
        provider: this.config.voiceProvider,
        voiceId: ''
      };
    }

    if (
      this.config.isMuted ||
      this.config.voiceEnabled === false ||
      this.config.greetingEnabled === false ||
      this.config.autoGreetingEnabled === false ||
      !this.config.hasCompletedVoiceSetup ||
      !this.config.selectedVoice
    ) {
      return {
        played: false,
        reason: 'greeting_suppressed_by_config',
        sessionId,
        generationId: this.generationId,
        voice: this.config.selectedVoice || 'female',
        provider: this.config.voiceProvider,
        voiceId: ''
      };
    }

    const outcome = await this.speak(text, {
      voice: this.config.selectedVoice,
      reason: 'session_greeting'
    });

    if (outcome.played) {
      this.greetingTracker.markSpoken(sessionId);
    }
    return outcome;
  }

  public handleRemoteConfigUpdate(voiceConfig: VoiceConfig): void {
    if (voiceConfig.userId !== this.config.userId) return;
    const voiceChanged = voiceConfig.selectedVoice !== this.config.selectedVoice;
    if (voiceChanged || voiceConfig.isMuted || voiceConfig.voiceEnabled === false) {
      void this.stopAll('remote_config_update', { notifyBackend: false });
    }
    this.config = voiceConfig;
    this.writeLocalFallback(voiceConfig);
    if (voiceConfig.isMuted || voiceConfig.voiceEnabled === false) {
      this.playbackStatus = 'muted';
    } else if (this.playbackStatus === 'muted') {
      this.playbackStatus = this.isListening ? 'listening' : 'idle';
    }
    this.notify();
  }

  public async speakOnboardingPrompt(): Promise<SpeakOutcome> {
    return this.speak(VOICE_ONBOARDING_PROMPT, {
      voice: 'female',
      reason: 'first_time_onboarding'
    });
  }

  private clearChime(closeContext = false): void {
    if (this.activeChimeTimeout) {
      clearTimeout(this.activeChimeTimeout);
      this.activeChimeTimeout = null;
    }
    if (closeContext && this.sharedChimeContext) {
      try {
        void this.sharedChimeContext.close();
      } catch {}
      this.sharedChimeContext = null;
    }
  }

  public playChime(kind: 'wake' | 'execute'): void {
    if (this.isDisposed || this.config.isMuted || this.config.voiceEnabled === false) return;
    this.clearChime(false);

    try {
      if (!this.sharedChimeContext || this.sharedChimeContext.state === 'closed') {
        const created = this.adapter.createAudioContext?.() || null;
        if (!created) return;
        this.sharedChimeContext = created;
      }
      const ctx = this.sharedChimeContext;
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        void ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;

      if (kind === 'wake') {
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(740, now);
        gain1.gain.setValueAtTime(0.12, now);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.start(now);
        osc1.stop(now + 0.12);

        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(987, now + 0.08);
        gain2.gain.setValueAtTime(0.15, now + 0.08);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.start(now + 0.08);
        osc2.stop(now + 0.28);
      } else {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.15);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
      }
    } catch {}
  }

  private async cancelResourcesOnly(
    reason: string,
    options: { notifyBackend?: boolean; closeChimeContext?: boolean } = {}
  ): Promise<boolean> {
    let hadActiveSpeech = false;

    if (this.activeAbortController) {
      try {
        this.activeAbortController.abort(reason);
      } catch {}
      this.activeAbortController = null;
    }

    if (this.activeCancelSettlement) {
      const settlePrev = this.activeCancelSettlement;
      this.activeCancelSettlement = null;
      try {
        settlePrev(reason);
      } catch {}
    }

    const synth = this.adapter.speechSynthesis;
    if (synth) {
      if (synth.speaking || synth.pending || this.activeUtterance) {
        hadActiveSpeech = true;
      }
      if (this.activeUtterance) {
        this.activeUtterance.onstart = null;
        this.activeUtterance.onend = null;
        this.activeUtterance.onerror = null;
        this.activeUtterance = null;
      }
      try {
        synth.cancel();
      } catch {}
    }

    if (this.activeAudioElement) {
      hadActiveSpeech = true;
      try {
        this.activeAudioElement.onended = null;
        this.activeAudioElement.onerror = null;
        this.activeAudioElement.pause();
        this.activeAudioElement.currentTime = 0;
        this.activeAudioElement.src = '';
      } catch {}
      this.activeAudioElement = null;
    }

    if (this.activeSapiTimeout) {
      clearTimeout(this.activeSapiTimeout);
      this.activeSapiTimeout = null;
    }

    if (this.activeAudioUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      try {
        URL.revokeObjectURL(this.activeAudioUrl);
      } catch {}
      this.activeAudioUrl = null;
    }

    if (this.activeSpokenText) {
      this.lastSpokenText = this.activeSpokenText;
      this.lastSpokenAt = Date.now();
      this.activeSpokenText = null;
    }

    this.clearChime(Boolean(options.closeChimeContext));

    if (this.activeBackendSession && options.notifyBackend !== false) {
      this.activeBackendSession = false;
      try {
        await this.adapter.fetchFn(
          `${this.adapter.getApiBase()}/api/v1/voice/stop`,
          {
            method: 'POST',
            headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ userId: this.config.userId, reason }),
            keepalive: true
          }
        );
      } catch {}
    } else {
      this.activeBackendSession = false;
    }

    return hadActiveSpeech;
  }

  public async stopAll(
    reason = 'stopped_by_user',
    options: { notifyBackend?: boolean; closeChimeContext?: boolean } = {}
  ): Promise<void> {
    this.generationId += 1;
    this.activeSessionId = null;
    this.activeSpeakingVoice = null;

    await this.cancelResourcesOnly(reason, options);

    this.playbackStatus =
      this.config.isMuted || this.config.voiceEnabled === false
        ? 'muted'
        : reason === 'stopped_by_user' || reason.startsWith('voice_command_stop') || reason === 'mic_interruption'
        ? 'stopped'
        : 'idle';

    if (options.notifyBackend !== false) {
      this.postCrossTab('playback_stopped', { reason });
    }
    this.notify();
  }

  private async waitForVoices(
    synth: NonNullable<AudioEnvironmentAdapter['speechSynthesis']>,
    requestGen: number
  ): Promise<WebSpeechVoiceLike[]> {
    const initial = synth.getVoices();
    if (initial && initial.length > 0) return initial;

    if (!synth.addEventListener || !synth.removeEventListener) {
      return initial || [];
    }

    return new Promise<WebSpeechVoiceLike[]>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          synth.removeEventListener?.('voiceschanged', onChanged);
        } catch {}
        resolve(synth.getVoices() || []);
      };
      const onChanged = () => {
        if (requestGen !== this.generationId) {
          finish();
          return;
        }
        const loaded = synth.getVoices();
        if (loaded && loaded.length > 0) finish();
      };
      const timer = setTimeout(finish, 1500);
      try {
        synth.addEventListener?.('voiceschanged', onChanged);
      } catch {
        finish();
      }
    });
  }

  public async speak(text: string, options: SpeakOptions = {}): Promise<SpeakOutcome> {
    const cleanText = (text || '').trim();
    const targetVoice: VoiceProfileId =
      options.voice || this.config.selectedVoice || 'female';
    const provider: VoiceProviderId = options.provider || this.config.voiceProvider || 'web_speech';
    const myGen = ++this.generationId;
    const sessionId = `vs_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    if (this.isDisposed || !cleanText) {
      return {
        played: false,
        reason: this.isDisposed ? 'disposed' : 'empty_text',
        sessionId,
        generationId: myGen,
        voice: targetVoice,
        provider,
        voiceId: ''
      };
    }

    if ((this.config.isMuted || this.config.voiceEnabled === false) && !options.ignoreMute) {
      this.playbackStatus = 'muted';
      this.activeSpeakingVoice = null;
      this.notify();
      return {
        played: false,
        reason: 'muted',
        sessionId,
        generationId: myGen,
        voice: targetVoice,
        provider,
        voiceId: ''
      };
    }

    // Cancel any existing playback immediately while preserving myGen
    const hadPreviousSpeech = await this.cancelResourcesOnly(
      options.reason || 'superseded_by_new_speech'
    );

    if (myGen !== this.generationId || this.isDisposed) {
      return {
        played: false,
        reason: 'stale_generation',
        sessionId,
        generationId: myGen,
        voice: targetVoice,
        provider,
        voiceId: ''
      };
    }

    // Brief settle delay after speechSynthesis.cancel() so Chromium stops old audio cleanly before starting new speech
    if (hadPreviousSpeech) {
      await new Promise((r) => setTimeout(r, 35));
      if (myGen !== this.generationId || this.isDisposed) {
        return {
          played: false,
          reason: 'stale_generation',
          sessionId,
          generationId: myGen,
          voice: targetVoice,
          provider,
          voiceId: ''
        };
      }
    }

    this.activeSessionId = sessionId;
    this.activeSpeakingVoice = targetVoice;
    this.activeSpokenText = cleanText;
    this.playbackStatus = 'loading';
    this.lastError = null;
    this.postCrossTab('playback_started', { sessionId, voice: targetVoice });
    this.notify();

    // Path A: Cloud TTS (ElevenLabs / OpenAI TTS) via single backend call
    if (provider === 'elevenlabs' || provider === 'openai_tts') {
      const controller = new AbortController();
      this.activeAbortController = controller;
      this.activeBackendSession = true;

      try {
        const res = await this.adapter.fetchFn(
          `${this.adapter.getApiBase()}/api/v1/voice/speak`,
          {
            method: 'POST',
            headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              userId: this.config.userId,
              text: cleanText,
              voice: targetVoice,
              provider,
              sessionId,
              language: this.config.language
            }),
            signal: controller.signal
          }
        );

        if (myGen !== this.generationId || controller.signal.aborted || this.isDisposed) {
          return {
            played: false,
            reason: 'stale_response',
            sessionId,
            generationId: myGen,
            voice: targetVoice,
            provider,
            voiceId: ''
          };
        }

        if (res.ok) {
          const data = await res.json();
          if (myGen !== this.generationId || controller.signal.aborted) {
            return {
              played: false,
              reason: 'stale_response',
              sessionId,
              generationId: myGen,
              voice: targetVoice,
              provider,
              voiceId: data?.voiceId || ''
            };
          }

          if (data?.played && data.audioBase64 && this.adapter.createAudioElement) {
            this.activeBackendSession = false;
            const playResult = await this.playAudioBase64(
              data.audioBase64,
              data.mimeType || 'audio/mpeg',
              targetVoice,
              provider,
              data.voiceId || '',
              sessionId,
              myGen
            );
            if (playResult.played || playResult.reason !== 'audio_error') {
              return playResult;
            }
          }
        } else {
          this.lastError = `Cloud TTS returned HTTP ${res.status}; falling back to local speech.`;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || controller.signal.aborted || myGen !== this.generationId) {
          return {
            played: false,
            reason: 'aborted',
            sessionId,
            generationId: myGen,
            voice: targetVoice,
            provider,
            voiceId: ''
          };
        }
        this.lastError = err?.message || 'Cloud TTS request failed';
      } finally {
        if (this.activeAbortController === controller) {
          this.activeAbortController = null;
        }
        this.activeBackendSession = false;
      }

      // If cloud TTS failed and we are still the latest generation, fall back to Web Speech (never both!)
      if (myGen !== this.generationId || this.isDisposed) {
        return {
          played: false,
          reason: 'stale_generation',
          sessionId,
          generationId: myGen,
          voice: targetVoice,
          provider,
          voiceId: ''
        };
      }
    }

    // Path B: Explicit Windows SAPI backend playback (ONLY if selected or Web Speech unavailable)
    const synth = this.adapter.speechSynthesis;
    if (provider === 'windows_sapi' || !synth) {
      const controller = new AbortController();
      this.activeAbortController = controller;
      this.activeBackendSession = true;

      try {
        const res = await this.adapter.fetchFn(
          `${this.adapter.getApiBase()}/api/v1/voice/speak`,
          {
            method: 'POST',
            headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              userId: this.config.userId,
              text: cleanText,
              voice: targetVoice,
              provider: 'windows_sapi',
              sessionId,
              language: this.config.language
            }),
            signal: controller.signal
          }
        );

        if (myGen !== this.generationId || controller.signal.aborted) {
          return {
            played: false,
            reason: 'stale_response',
            sessionId,
            generationId: myGen,
            voice: targetVoice,
            provider: 'windows_sapi',
            voiceId: ''
          };
        }

        if (res.ok) {
          const data = await res.json();
          if (data?.played) {
            if (data.audioBase64 && this.adapter.createAudioElement) {
              this.activeBackendSession = false;
              const playResult = await this.playAudioBase64(
                data.audioBase64,
                data.mimeType || 'audio/wav',
                targetVoice,
                data.provider || 'windows_sapi',
                data.voiceId || '',
                sessionId,
                myGen
              );
              if (playResult.played || playResult.reason !== 'audio_error') {
                return playResult;
              }
            } else {
              this.playbackStatus = 'speaking';
              this.activeSpeakingVoice = targetVoice;
              this.notify();

              // Legacy mock SAPI fallback window when audioBase64 is not returned
              const estMs = Math.min(8000, Math.max(900, cleanText.length * 65));
              this.activeSapiTimeout = setTimeout(() => {
                this.activeSapiTimeout = null;
                if (myGen === this.generationId && this.activeSessionId === sessionId) {
                  this.lastSpokenText = cleanText;
                  this.lastSpokenAt = Date.now();
                  this.activeSpokenText = null;
                  this.playbackStatus = this.config.isMuted
                    ? 'muted'
                    : this.isListening
                    ? 'listening'
                    : 'idle';
                  this.activeSpeakingVoice = null;
                  this.activeSessionId = null;
                  this.activeBackendSession = false;
                  this.notify();
                }
              }, estMs);

              return {
                played: true,
                sessionId,
                generationId: myGen,
                voice: targetVoice,
                provider: data?.provider || 'windows_sapi',
                voiceId: data?.voiceId || ''
              };
            }
          }

          // If Windows SAPI failed/unavailable and browser Web Speech exists, fall back cleanly to Path C
          if (!synth) {
            this.lastError = data?.error || data?.message || 'Backend SAPI TTS unavailable on this platform';
            this.playbackStatus = 'error';
            this.activeSpeakingVoice = null;
            this.activeSessionId = null;
            this.activeBackendSession = false;
            this.notify();
            return {
              played: false,
              reason: 'tts_unavailable',
              sessionId,
              generationId: myGen,
              voice: targetVoice,
              provider: 'windows_sapi',
              voiceId: data?.voiceId || ''
            };
          }
          this.lastError = data?.error || data?.message || 'Windows SAPI unavailable; using Web Speech fallback.';
          this.activeBackendSession = false;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || myGen !== this.generationId) {
          return {
            played: false,
            reason: 'aborted',
            sessionId,
            generationId: myGen,
            voice: targetVoice,
            provider: 'windows_sapi',
            voiceId: ''
          };
        }
        this.lastError = err?.message || 'Backend TTS error';
        this.playbackStatus = 'error';
        this.activeSpeakingVoice = null;
        this.activeSessionId = null;
        this.notify();
      } finally {
        if (this.activeAbortController === controller) {
          this.activeAbortController = null;
        }
      }

      return {
        played: false,
        reason: 'tts_failed',
        sessionId,
        generationId: myGen,
        voice: targetVoice,
        provider: 'windows_sapi',
        voiceId: ''
      };
    }

    // Path C: Primary Browser Web SpeechSynthesis (single utterance, explicit voice, zero backend SAPI overlap)
    const voices = await this.waitForVoices(synth, myGen);
    if (myGen !== this.generationId || this.isDisposed) {
      return {
        played: false,
        reason: 'stale_generation',
        sessionId,
        generationId: myGen,
        voice: targetVoice,
        provider: 'web_speech',
        voiceId: ''
      };
    }

    const isLegacyLocalDefault =
      !this.config.voiceId ||
      this.config.voiceId === 'Microsoft David Desktop' ||
      this.config.voiceId === 'Microsoft Zira Desktop';
    const customTargetId =
      this.config.selectedVoice === targetVoice && !isLegacyLocalDefault
        ? this.config.voiceId
        : targetVoice === 'female'
        ? this.config.femaleVoiceId
        : this.config.trinexVoiceId;
    const chosenVoice = selectBestWebSpeechVoice(voices, targetVoice, customTargetId);
    const resolvedVoiceId = chosenVoice?.name || customTargetId || `web_speech:${targetVoice}`;
    const hasEnInVoice = voices.some((v) => (v.lang || '').toLowerCase().startsWith('en-in'));

    return new Promise<SpeakOutcome>((resolve) => {
      let settled = false;
      let hasStarted = false;
      let startWatchdog: ReturnType<typeof setTimeout> | null = null;
      let maxWatchdog: ReturnType<typeof setTimeout> | null = null;

      const clearWatchdogs = () => {
        if (startWatchdog) {
          clearTimeout(startWatchdog);
          startWatchdog = null;
        }
        if (maxWatchdog) {
          clearTimeout(maxWatchdog);
          maxWatchdog = null;
        }
      };

      const finish = (played: boolean, reason?: string) => {
        if (settled) return;
        settled = true;
        clearWatchdogs();
        if (this.activeCancelSettlement === cancelFinish) {
          this.activeCancelSettlement = null;
        }
        if (this.activeUtterance === utterance) {
          this.activeUtterance = null;
        }
        if (this.activeSpokenText === cleanText) {
          this.lastSpokenText = cleanText;
          this.lastSpokenAt = Date.now();
          this.activeSpokenText = null;
        }
        if (myGen === this.generationId) {
          this.activeSpeakingVoice = null;
          this.activeSessionId = null;
          this.playbackStatus = this.config.isMuted
            ? 'muted'
            : reason === 'error' || reason === 'autoplay_blocked'
            ? 'error'
            : this.isListening
            ? 'listening'
            : 'idle';
          this.notify();
        }
        resolve({
          played,
          reason,
          sessionId,
          generationId: myGen,
          voice: targetVoice,
          provider: 'web_speech',
          voiceId: resolvedVoiceId
        });
      };
      const cancelFinish = (reason: string) => finish(false, reason);
      this.activeCancelSettlement = cancelFinish;

      const utterance = this.adapter.createUtterance
        ? this.adapter.createUtterance(cleanText)
        : new SpeechSynthesisUtterance(cleanText);
      utterance.rate = Math.min(2.0, Math.max(0.5, this.config.speechRate ?? 1.0));
      utterance.pitch = 1.0;
      utterance.volume = Math.min(1.0, Math.max(0.0, this.config.speechVolume ?? 1.0));
      utterance.lang = chosenVoice?.lang || (hasEnInVoice ? this.config.language : 'en-US');
      if (chosenVoice) {
        utterance.voice = chosenVoice;
      }

      utterance.onstart = () => {
        hasStarted = true;
        if (startWatchdog) {
          clearTimeout(startWatchdog);
          startWatchdog = null;
        }
        if (myGen !== this.generationId || this.isDisposed) {
          try {
            synth.cancel();
          } catch {}
          finish(false, 'stale_generation');
          return;
        }
        this.playbackStatus = 'speaking';
        this.activeSpeakingVoice = targetVoice;
        this.notify();
      };

      utterance.onend = () => {
        finish(myGen === this.generationId, 'completed');
      };

      utterance.onerror = (ev: any) => {
        const errCode = ev?.error || '';
        const isCancelled = errCode === 'canceled' || errCode === 'interrupted';
        const isAutoplayBlocked = errCode === 'not-allowed';
        if (!isCancelled && myGen === this.generationId) {
          this.lastError = isAutoplayBlocked
            ? 'Browser blocked voice autoplay. Click anywhere or press Test Active Voice to enable audio.'
            : errCode || 'Speech synthesis error';
        }
        finish(false, isCancelled ? 'cancelled' : isAutoplayBlocked ? 'autoplay_blocked' : 'error');
      };

      this.activeUtterance = utterance;
      try {
        this.playbackStatus = 'speaking';
        this.activeSpeakingVoice = targetVoice;
        this.notify();
        if ((synth as any).paused && typeof (synth as any).resume === 'function') {
          try {
            (synth as any).resume();
          } catch {}
        }
        synth.speak(utterance);

        // Guard against browsers silently dropping SpeechSynthesis without firing onstart/onerror
        startWatchdog = setTimeout(() => {
          if (!settled && !hasStarted && !synth.speaking && !synth.pending) {
            try {
              synth.cancel();
            } catch {}
            this.lastError =
              'Voice synthesis did not start (autoplay restricted or speech engine idle). Click anywhere or press Test Active Voice.';
            finish(false, 'autoplay_blocked');
          }
        }, 2000);

        // Guard against Chromium missing onend events
        const maxDurationMs = Math.max(15000, cleanText.length * 160);
        maxWatchdog = setTimeout(() => {
          if (!settled) {
            try {
              synth.cancel();
            } catch {}
            finish(hasStarted && myGen === this.generationId, 'watchdog_completed');
          }
        }, maxDurationMs);
      } catch (err: any) {
        this.lastError = err?.message || 'SpeechSynthesis failed';
        finish(false, 'error');
      }
    });
  }

  private playAudioBase64(
    base64: string,
    mimeType: string,
    targetVoice: VoiceProfileId,
    provider: VoiceProviderId,
    voiceId: string,
    sessionId: string,
    myGen: number
  ): Promise<SpeakOutcome> {
    return new Promise((resolve) => {
      if (myGen !== this.generationId || this.isDisposed) {
        resolve({
          played: false,
          reason: 'stale_generation',
          sessionId,
          generationId: myGen,
          voice: targetVoice,
          provider,
          voiceId
        });
        return;
      }

      let audioSrc = `data:${mimeType};base64,${base64}`;
      if (typeof atob === 'function' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
        try {
          const bin = atob(base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const blob = new Blob([bytes], { type: mimeType });
          audioSrc = URL.createObjectURL(blob);
          this.activeAudioUrl = audioSrc;
        } catch {}
      }

      const audio = this.adapter.createAudioElement!(audioSrc);
      try {
        (audio as any).volume = Math.min(1.0, Math.max(0.0, this.config.speechVolume ?? 1.0));
        (audio as any).playbackRate = Math.min(2.0, Math.max(0.5, this.config.speechRate ?? 1.0));
      } catch {}
      this.activeAudioElement = audio;
      let settled = false;

      const cleanupAndResolve = (played: boolean, reason?: string) => {
        if (settled) return;
        settled = true;
        if (this.activeCancelSettlement === cancelAudioFinish) {
          this.activeCancelSettlement = null;
        }
        if (this.activeAudioElement === audio) {
          this.activeAudioElement = null;
        }
        if (this.activeAudioUrl === audioSrc && typeof URL !== 'undefined' && URL.revokeObjectURL) {
          try {
            URL.revokeObjectURL(audioSrc);
          } catch {}
          this.activeAudioUrl = null;
        }
        if (this.activeSpokenText) {
          this.lastSpokenText = this.activeSpokenText;
          this.lastSpokenAt = Date.now();
          this.activeSpokenText = null;
        }
        if (myGen === this.generationId) {
          this.activeSpeakingVoice = null;
          this.activeSessionId = null;
          this.playbackStatus = this.config.isMuted
            ? 'muted'
            : reason === 'play_rejected' || reason === 'audio_error'
            ? 'error'
            : this.isListening
            ? 'listening'
            : 'idle';
          this.notify();
        }
        resolve({
          played,
          reason,
          sessionId,
          generationId: myGen,
          voice: targetVoice,
          provider,
          voiceId
        });
      };
      const cancelAudioFinish = (reason: string) => cleanupAndResolve(false, reason);
      this.activeCancelSettlement = cancelAudioFinish;

      audio.onended = () => cleanupAndResolve(true, 'completed');
      audio.onerror = () => {
        this.lastError = `Audio element playback error (${mimeType})`;
        cleanupAndResolve(false, 'audio_error');
      };

      this.playbackStatus = 'speaking';
      this.activeSpeakingVoice = targetVoice;
      this.notify();

      Promise.resolve(audio.play()).catch((err: any) => {
        this.lastError = err?.message || 'Browser blocked audio playback (play() rejected).';
        cleanupAndResolve(false, 'play_rejected');
      });
    });
  }

  public dispose(): void {
    this.isDisposed = true;
    void this.stopAll('component_unmounted', { closeChimeContext: true });
    try {
      this.broadcastChannel?.close();
    } catch {}
    this.broadcastChannel = null;
    this.subscribers.clear();
  }
}

export const audioPlaybackManager = new AudioPlaybackManager('default');

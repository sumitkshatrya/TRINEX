import { useState, useEffect, useRef, useCallback } from 'react';
import {
  CommandExecutionResult,
  CommandSource,
  VoiceProfileId
} from '@deskpilot/shared-types';
import {
  AppNavSection,
  TimeGreetingResult,
  VoiceCommandParser,
  detectBrowserTimezone,
  generateTimeBasedGreeting,
  resolveEffectiveTimezone
} from '@deskpilot/voice-engine';
import {
  audioPlaybackManager,
  AudioPlaybackSnapshot
} from '../services/AudioPlaybackManager';
import {
  VoiceDeviceOption,
  createAdaptiveVadState,
  detectSpeechRecognitionClass,
  evaluateAdaptiveVadFrame,
  getMediaStreamWithFallback,
  isMobileOrExclusiveMicEnvironment,
  listAudioInputDevices,
  normalizeAudioCaptureError,
  queryMicrophonePermission,
  selectBestMediaRecorderMimeType
} from '../services/VoiceCapabilities';

function getOrCreateGreetingSessionId(): string {
  const key = 'trinex_greeting_session_id';
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const existing = window.sessionStorage.getItem(key);
      if (existing) return existing;
      const created = `gsess_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      window.sessionStorage.setItem(key, created);
      return created;
    }
  } catch {}
  return `gsess_mem_${Date.now()}`;
}

const sessionGreetingId = getOrCreateGreetingSessionId();
const attemptedGreetingSessions = new Set<string>();

export interface VoiceActionHandlers {
  onNavigateSection: (section: AppNavSection) => void;
  onSubmitPrompt: (
    prompt: string,
    options?: { fromVoice?: boolean; source?: CommandSource }
  ) => Promise<CommandExecutionResult | null | void>;
  onEmergencyStop: (activate: boolean) => Promise<void>;
  onRefreshApps: () => Promise<void>;
  onClearAllMissions: () => Promise<void>;
  onDeleteLatestMission: () => Promise<void>;
  onApprovePendingStep: () => Promise<boolean>;
  onRejectPendingStep: () => Promise<boolean>;
  onRunLatestMission: () => Promise<boolean>;
  onCancelActiveMission?: () => Promise<boolean>;
  onToggleVoiceStudio?: (open: boolean) => void;
  onOpenPendingUrl?: () => boolean;
  onDismissPendingUrl?: () => void;
  onSetZeroClickRedirect?: (enabled: boolean) => void;
  hasPendingApproval?: () => boolean;
  hasPendingPopup?: () => boolean;
  onAddMemory: (content: string) => Promise<void>;
}

export interface VoiceDiagnosticsState {
  speechRecognitionSupported: boolean;
  mediaRecorderSupported: boolean;
  selectedMimeType: string | null;
  audioContextState: string;
  sampleRate?: number;
  channelCount?: number;
  activeMicLabel?: string;
  noiseFloor: number;
  adaptiveThreshold: number;
  micPermissionState: 'unknown' | 'granted' | 'denied' | 'unavailable';
  lastErrorCode?: string;
  deviceVoiceAvailability: ReturnType<typeof audioPlaybackManager.getDeviceVoiceAvailability>;
}

export interface GlobalVoiceAgentState {
  voiceSnapshot: AudioPlaybackSnapshot;
  isListening: boolean;
  isHandsFree: boolean;
  isPushToTalkActive: boolean;
  audioLevel: number;
  livePromptText: string;
  setLivePromptText: (text: string) => void;
  voiceFeedbackText: string | null;
  setVoiceFeedbackText: (text: string | null) => void;
  micError: string | null;
  sessionGreeting: TimeGreetingResult | null;
  greetingAudioBlocked: boolean;
  isSubmitting: boolean;
  audioInputDevices: VoiceDeviceOption[];
  voiceDiagnostics: VoiceDiagnosticsState;
  lastCommandResult: CommandExecutionResult | null;
  toggleHandsFree: () => void;
  selectVoiceProfile: (voice: VoiceProfileId) => Promise<void>;
  selectMicDevice: (deviceId: string) => Promise<void>;
  stopSpeaking: () => Promise<void>;
  toggleMute: () => Promise<void>;
  triggerMicListen: () => void;
  startPushToTalk: () => Promise<void>;
  stopPushToTalk: () => void;
  playSessionGreeting: () => Promise<void>;
  restartVoiceSession: () => Promise<void>;
  submitCommand: (
    rawInput: string,
    options?: { fromVoice?: boolean; source?: CommandSource }
  ) => Promise<boolean>;
}

export function useGlobalVoiceAgent(
  handlers: VoiceActionHandlers,
  apiBase: string
): GlobalVoiceAgentState {
  const [livePromptText, setLivePromptText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isPushToTalkActive, setIsPushToTalkActive] = useState(false);
  const [voiceFeedbackText, setVoiceFeedbackText] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [sessionGreeting, setSessionGreeting] = useState<TimeGreetingResult | null>(null);
  const [greetingAudioBlocked, setGreetingAudioBlocked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isHandsFree, setIsHandsFree] = useState(true);
  const [audioInputDevices, setAudioInputDevices] = useState<VoiceDeviceOption[]>([]);
  const [lastCommandResult, setLastCommandResult] = useState<CommandExecutionResult | null>(null);
  const [voiceSnapshot, setVoiceSnapshot] = useState<AudioPlaybackSnapshot>(() =>
    audioPlaybackManager.getSnapshot()
  );
  const [voiceDiagnostics, setVoiceDiagnostics] = useState<VoiceDiagnosticsState>(() => ({
    speechRecognitionSupported: Boolean(detectSpeechRecognitionClass()),
    mediaRecorderSupported: typeof MediaRecorder !== 'undefined',
    selectedMimeType: selectBestMediaRecorderMimeType(),
    audioContextState: 'uninitialized',
    noiseFloor: 3,
    adaptiveThreshold: 9.5,
    micPermissionState: 'unknown',
    deviceVoiceAvailability: audioPlaybackManager.getDeviceVoiceAvailability()
  }));

  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const isMountedRef = useRef<boolean>(true);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const pttRecorderRef = useRef<MediaRecorder | null>(null);
  const pttChunksRef = useRef<Blob[]>([]);
  const audioChunksRef = useRef<Blob[]>([]);
  const animFrameRef = useRef<number | null>(null);
  const isRecordingSliceRef = useRef<boolean>(false);
  const vadStateRef = useRef(createAdaptiveVadState(3));
  const isProcessingRef = useRef<boolean>(false);
  const isSubmittingRef = useRef<boolean>(false);
  const handsFreeRef = useRef<boolean>(true);
  const pushToTalkRef = useRef<boolean>(false);
  const speechRecognitionRef = useRef<any>(null);
  const pttRecognitionRef = useRef<any>(null);
  const pttCapturedTextRef = useRef<string>('');
  const pendingInterimRef = useRef<string>('');
  const speechRecNetworkFailuresRef = useRef<number>(0);
  const speechRecDisabledRef = useRef<boolean>(false);
  const micInitGenRef = useRef<number>(0);
  const interimCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const transcribeGenRef = useRef<number>(0);
  const lastSpeechRecAtRef = useRef<number>(0);
  const lastAudioLevelReportRef = useRef<{ level: number; at: number }>({ level: 0, at: 0 });
  const transientFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastHandledTranscriptRef = useRef<{ text: string; at: number }>({
    text: '',
    at: 0
  });
  const hasAttemptedOnboardingRef = useRef<boolean>(false);
  const pendingOnboardingOnGestureRef = useRef<boolean>(false);
  const pendingGreetingOnGestureRef = useRef<string | null>(null);
  const restartVoiceSessionRef = useRef<(() => Promise<void>) | null>(null);
  const hasUserGestureRef = useRef<boolean>(false);
  const pttSubmittedRef = useRef<boolean>(false);

  const updateDiagnostics = useCallback((patch: Partial<VoiceDiagnosticsState>) => {
    if (!isMountedRef.current) return;
    setVoiceDiagnostics((prev) => ({
      ...prev,
      ...patch,
      deviceVoiceAvailability: audioPlaybackManager.getDeviceVoiceAvailability()
    }));
  }, []);

  const showTransientFeedback = useCallback((msg: string, durationMs = 2500) => {
    if (!isMountedRef.current) return;
    if (transientFeedbackTimerRef.current) {
      clearTimeout(transientFeedbackTimerRef.current);
      transientFeedbackTimerRef.current = null;
    }
    setVoiceFeedbackText(msg);
    transientFeedbackTimerRef.current = setTimeout(() => {
      transientFeedbackTimerRef.current = null;
      if (isMountedRef.current) setVoiceFeedbackText(null);
    }, durationMs);
  }, []);

  const selectVoiceProfile = useCallback(
    async (voice: VoiceProfileId) => {
      pendingOnboardingOnGestureRef.current = false;
      setGreetingAudioBlocked(false);
      await audioPlaybackManager.unlockAudioOutput();
      setVoiceFeedbackText(
        voice === 'female'
          ? 'Switching to Female voice...'
          : 'Switching to TRINEX male voice...'
      );
      await audioPlaybackManager.selectVoice(voice, { speakConfirmation: true });
      showTransientFeedback(
        voice === 'female' ? 'Female voice active.' : 'TRINEX male voice active.'
      );
    },
    [showTransientFeedback]
  );

  const stopSpeaking = useCallback(async () => {
    await audioPlaybackManager.stopAll('stopped_by_user');
    showTransientFeedback('Voice playback stopped.', 2000);
  }, [showTransientFeedback]);

  const toggleMute = useCallback(async () => {
    await audioPlaybackManager.unlockAudioOutput();
    const nextMuted = !audioPlaybackManager.getSnapshot().config.isMuted;
    await audioPlaybackManager.setMuted(nextMuted, { speakAck: !nextMuted });
    showTransientFeedback(
      nextMuted ? 'Voice output muted.' : 'Voice output resumed.',
      2000
    );
  }, [showTransientFeedback]);

  const isDuplicateTranscript = (text: string): boolean => {
    const normalized = text
      .toLowerCase()
      .replace(/[^\w\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const now = Date.now();
    if (
      normalized &&
      lastHandledTranscriptRef.current.text === normalized &&
      now - lastHandledTranscriptRef.current.at < 2500
    ) {
      return true;
    }
    lastHandledTranscriptRef.current = { text: normalized, at: now };
    return false;
  };

  const submitCommand = useCallback(
    async (
      rawInput: string,
      options: { fromVoice?: boolean; source?: CommandSource } = {}
    ): Promise<boolean> => {
      const trimmed = rawInput.trim();
      if (!trimmed) return false;

      const source: CommandSource =
        options.source || (options.fromVoice ? 'voice' : 'execute_button');

      if (options.fromVoice) {
        pendingOnboardingOnGestureRef.current = false;
        pendingGreetingOnGestureRef.current = null;
        if (isMountedRef.current) setGreetingAudioBlocked(false);
      }

      const currentSnap = audioPlaybackManager.getSnapshot();
      const awaitingSelection = !currentSnap.config.hasCompletedVoiceSetup;
      const voiceCmd = VoiceCommandParser.parse(trimmed, {
        awaitingSelection,
        hasPendingApproval: handlersRef.current.hasPendingApproval?.() ?? false,
        hasPendingPopup: handlersRef.current.hasPendingPopup?.() ?? false
      });

      if (voiceCmd) {
        if (voiceCmd.type === 'switch_voice') {
          setLivePromptText('');
          await selectVoiceProfile(voiceCmd.voice);
          return true;
        }
        if (voiceCmd.type === 'stop_speaking') {
          setLivePromptText('');
          await stopSpeaking();
          return true;
        }
        if (voiceCmd.type === 'mute_voice') {
          setLivePromptText('');
          if (!currentSnap.config.isMuted) {
            await audioPlaybackManager.setMuted(true);
          } else {
            await audioPlaybackManager.stopAll('mute_voice');
          }
          showTransientFeedback('Voice output muted.', 2000);
          return true;
        }
        if (voiceCmd.type === 'resume_voice') {
          setLivePromptText('');
          await audioPlaybackManager.setMuted(false, { speakAck: true });
          showTransientFeedback('Voice output resumed.', 2000);
          return true;
        }
        if (voiceCmd.type === 'navigate_section') {
          setLivePromptText('');
          if (options.fromVoice) audioPlaybackManager.playChime('execute');
          handlersRef.current.onNavigateSection(voiceCmd.section);
          showTransientFeedback(`Opened ${voiceCmd.label}`, 2500);
          void audioPlaybackManager.speak(`Opening ${voiceCmd.label}`);
          return true;
        }
        if (voiceCmd.type === 'add_memory') {
          setLivePromptText('');
          if (options.fromVoice) audioPlaybackManager.playChime('execute');
          await handlersRef.current.onAddMemory(voiceCmd.content);
          handlersRef.current.onNavigateSection('personal_brain');
          showTransientFeedback(`Saved to Personal Brain: "${voiceCmd.content}"`, 3000);
          void audioPlaybackManager.speak('Saved to Personal Brain.');
          return true;
        }
        if (voiceCmd.type === 'app_action') {
          setLivePromptText('');
          if (options.fromVoice) audioPlaybackManager.playChime('execute');
          switch (voiceCmd.action) {
            case 'emergency_stop':
              await handlersRef.current.onEmergencyStop(true);
              showTransientFeedback('Emergency STOP activated.', 3000);
              return true;
            case 'emergency_reset':
              await handlersRef.current.onEmergencyStop(false);
              showTransientFeedback('Emergency STOP reset.', 2500);
              void audioPlaybackManager.speak('Emergency stop reset. Operations resumed.');
              return true;
            case 'refresh_apps':
              await handlersRef.current.onRefreshApps();
              handlersRef.current.onNavigateSection('digital_explorer');
              showTransientFeedback('Refreshing Digital World apps...', 2500);
              void audioPlaybackManager.speak('Scanning installed applications.');
              return true;
            case 'clear_missions':
              await handlersRef.current.onClearAllMissions();
              showTransientFeedback('Cleared all missions.', 2500);
              void audioPlaybackManager.speak('All missions cleared.');
              return true;
            case 'delete_latest_mission':
              await handlersRef.current.onDeleteLatestMission();
              showTransientFeedback('Deleted latest mission.', 2500);
              void audioPlaybackManager.speak('Latest mission deleted.');
              return true;
            case 'approve_pending': {
              const ok = await handlersRef.current.onApprovePendingStep();
              showTransientFeedback(
                ok ? 'Approved pending mission step.' : 'No pending approvals found.',
                2500
              );
              void audioPlaybackManager.speak(
                ok ? 'Pending step approved.' : 'No pending approval steps found.'
              );
              return true;
            }
            case 'reject_pending': {
              const ok = await handlersRef.current.onRejectPendingStep();
              showTransientFeedback(
                ok ? 'Rejected pending mission step.' : 'No pending approvals found.',
                2500
              );
              void audioPlaybackManager.speak(
                ok ? 'Pending step rejected.' : 'No pending approval steps found.'
              );
              return true;
            }
            case 'run_latest_mission': {
              const ok = await handlersRef.current.onRunLatestMission();
              showTransientFeedback(
                ok ? 'Running latest mission.' : 'No mission available to run.',
                2500
              );
              void audioPlaybackManager.speak(
                ok ? 'Running latest mission.' : 'No mission available to run.'
              );
              return true;
            }
            case 'cancel_mission': {
              const ok = (await handlersRef.current.onCancelActiveMission?.()) ?? false;
              showTransientFeedback(
                ok ? 'Mission cancelled.' : 'No active mission to cancel.',
                2500
              );
              void audioPlaybackManager.speak(
                ok ? 'Mission cancelled.' : 'No active mission to cancel.'
              );
              return true;
            }
            case 'restart_voice': {
              await restartVoiceSessionRef.current?.();
              return true;
            }
            case 'open_voice_studio': {
              handlersRef.current.onNavigateSection('command_center');
              handlersRef.current.onToggleVoiceStudio?.(true);
              showTransientFeedback('Opened Voice Studio.', 2500);
              void audioPlaybackManager.speak('Opening Voice Studio.');
              return true;
            }
            case 'close_voice_studio': {
              handlersRef.current.onToggleVoiceStudio?.(false);
              showTransientFeedback('Closed Voice Studio.', 2000);
              void audioPlaybackManager.speak('Closed Voice Studio.');
              return true;
            }
            case 'open_pending_url': {
              const ok = handlersRef.current.onOpenPendingUrl?.() ?? false;
              showTransientFeedback(
                ok ? 'Opening site now...' : 'No blocked site waiting to open.',
                2500
              );
              if (!ok) {
                void audioPlaybackManager.speak('No pending link to open.');
              }
              return true;
            }
            case 'dismiss_pending_url': {
              handlersRef.current.onDismissPendingUrl?.();
              showTransientFeedback('Redirect cancelled. Staying in TRINEX.', 2500);
              void audioPlaybackManager.speak('Cancelled. Staying in TRINEX.');
              return true;
            }
            case 'enable_zero_click_nav': {
              handlersRef.current.onSetZeroClickRedirect?.(true);
              showTransientFeedback('Zero-Click Auto-Redirect enabled.', 2500);
              void audioPlaybackManager.speak('Zero-click auto-redirect enabled.');
              return true;
            }
            case 'disable_zero_click_nav': {
              handlersRef.current.onSetZeroClickRedirect?.(false);
              showTransientFeedback('Zero-Click Auto-Redirect paused.', 2500);
              void audioPlaybackManager.speak('Zero-click auto-redirect paused.');
              return true;
            }
          }
        }
      }

      if (isSubmittingRef.current) return false;

      isSubmittingRef.current = true;
      setIsSubmitting(true);
      const activeLabel =
        currentSnap.config.selectedVoice === 'female' ? 'TRINEX AI' : 'TRINEX';
      setVoiceFeedbackText(`${activeLabel} executing: "${trimmed}"...`);
      if (options.fromVoice) {
        audioPlaybackManager.playChime('execute');
      } else {
        await audioPlaybackManager.unlockAudioOutput();
        void audioPlaybackManager.speak(`${activeLabel} executing: ${trimmed}`);
      }

      try {
        const result = await handlersRef.current.onSubmitPrompt(trimmed, {
          fromVoice: Boolean(options.fromVoice),
          source
        });
        if (result && typeof result === 'object' && 'commandId' in result) {
          setLastCommandResult(result);
          if (result.status === 'blocked_popup') {
            showTransientFeedback(
              'Redirecting in browser... (or say "open here")',
              3000
            );
          } else if (result.status === 'failed' || result.status === 'denied') {
            showTransientFeedback(result.error || `Command ${result.status}`, 3500);
          } else {
            if (result.spokenResponse && options.fromVoice) {
              void audioPlaybackManager.speak(result.spokenResponse);
            }
            showTransientFeedback(`Verified: "${trimmed}"`, 2200);
          }
        } else if (isMountedRef.current) {
          showTransientFeedback(`Executed: "${trimmed}"`, 2000);
        }
        if (isMountedRef.current) {
          setLivePromptText('');
        }
        return true;
      } finally {
        isSubmittingRef.current = false;
        isProcessingRef.current = false;
        if (isMountedRef.current) {
          setIsSubmitting(false);
        }
      }
    },
    [selectVoiceProfile, showTransientFeedback, stopSpeaking]
  );

  const handleAudioSlice = useCallback(
    async (blob: Blob, options: { fromPushToTalk?: boolean } = {}) => {
      if (!options.fromPushToTalk && speechRecognitionRef.current) {
        await new Promise((r) => setTimeout(r, 150));
      }

      if (
        isProcessingRef.current ||
        blob.size < 650 ||
        (!options.fromPushToTalk && audioPlaybackManager.isWithinEchoCooldown(420)) ||
        (!options.fromPushToTalk && Date.now() - lastSpeechRecAtRef.current < 2200)
      ) {
        isProcessingRef.current = false;
        return;
      }

      isProcessingRef.current = true;
      audioPlaybackManager.setProcessingState(true);
      const myTranscribeGen = ++transcribeGenRef.current;

      if (transcribeAbortRef.current) {
        try {
          transcribeAbortRef.current.abort('superseded');
        } catch {}
      }
      const controller = new AbortController();
      transcribeAbortRef.current = controller;

      setVoiceFeedbackText('Transcribing speech...');

      try {
        const base64Data = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const result = (reader.result as string)?.split(',')[1] || null;
            resolve(result);
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });

        if (
          !base64Data ||
          !isMountedRef.current ||
          controller.signal.aborted ||
          myTranscribeGen !== transcribeGenRef.current ||
          (!options.fromPushToTalk && Date.now() - lastSpeechRecAtRef.current < 3000)
        ) {
          isProcessingRef.current = false;
          audioPlaybackManager.setProcessingState(false);
          if (isMountedRef.current) setVoiceFeedbackText(null);
          return;
        }

        const targetBase = (() => {
          try {
            const custom = window.localStorage?.getItem('trinex_api_base')?.trim();
            if (custom) return custom.replace(/\/+$/, '');
          } catch {}
          return apiBase;
        })();

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        try {
          const token = window.localStorage?.getItem('trinex_api_token')?.trim();
          if (token) headers.Authorization = `Bearer ${token}`;
        } catch {}

        const res = await fetch(`${targetBase}/api/v1/voice/transcribe-audio`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            audioBase64: base64Data,
            mimeType: blob.type || selectBestMediaRecorderMimeType() || 'audio/webm'
          }),
          signal: controller.signal
        });

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          myTranscribeGen !== transcribeGenRef.current
        ) {
          isProcessingRef.current = false;
          audioPlaybackManager.setProcessingState(false);
          return;
        }

        if (!res.ok) {
          const errPayload = await res.json().catch(() => null);
          if (errPayload && typeof errPayload === 'object') {
            const msg =
              errPayload.message ||
              errPayload.cloudProviderError ||
              errPayload.error ||
              `Transcription service returned HTTP ${res.status}`;
            showTransientFeedback(msg, 4000);
            updateDiagnostics({ lastErrorCode: 'STT_PROVIDER_ERROR' });
            isProcessingRef.current = false;
            audioPlaybackManager.setProcessingState(false);
            return;
          }
          throw new Error(`Transcription service returned HTTP ${res.status}`);
        }

        const data = await res.json();
        const heard = data.rawTranscript?.trim();

        if (heard) {
          if (
            isDuplicateTranscript(heard) ||
            audioPlaybackManager.isLikelySelfEcho(heard)
          ) {
            isProcessingRef.current = false;
            audioPlaybackManager.setProcessingState(false);
            setVoiceFeedbackText(null);
            return;
          }

          const clean = heard.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
          const isWakeWordOnly =
            /^(?:(?:hey|hay|hi|high|hair|hear|hello|suno|ok|okay)\s+)?(?:trinex|trinax|trainex|trimex|trynex|trinx|trenex|trinox)$/i.test(
              clean
            );

          if (
            isWakeWordOnly &&
            audioPlaybackManager.getSnapshot().config.hasCompletedVoiceSetup
          ) {
            audioPlaybackManager.playChime('wake');
            setVoiceFeedbackText('TRINEX: Haan boliye! (I am listening, what should I do?)');
            audioPlaybackManager.setProcessingState(false);
            void audioPlaybackManager.speak('Yes, I am listening');
            isProcessingRef.current = false;
          } else {
            setLivePromptText(heard);
            audioPlaybackManager.setProcessingState(false);
            await submitCommand(heard, { fromVoice: true, source: 'voice' });
            isProcessingRef.current = false;
          }
        } else {
          if (data?.cloudProviderError) {
            showTransientFeedback(
              data.message || `Cloud transcription error: ${data.cloudProviderError}`,
              4000
            );
          } else {
            setVoiceFeedbackText(null);
          }
          isProcessingRef.current = false;
          audioPlaybackManager.setProcessingState(false);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.warn('Transcription request error:', err);
          showTransientFeedback('Cloud transcription failed; try speaking again or typing.', 3000);
        }
        if (isMountedRef.current && err?.name === 'AbortError') setVoiceFeedbackText(null);
        isProcessingRef.current = false;
        audioPlaybackManager.setProcessingState(false);
      } finally {
        if (transcribeAbortRef.current === controller) {
          transcribeAbortRef.current = null;
        }
      }
    },
    [apiBase, showTransientFeedback, submitCommand]
  );

  const startContinuousVadLoop = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }

    const analyser = analyserRef.current;
    if (!analyser) return;

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const timeData = new Uint8Array(analyser.fftSize);
    const chosenMime = selectBestMediaRecorderMimeType();

    const tick = () => {
      if (!handsFreeRef.current || !isMountedRef.current) {
        if (lastAudioLevelReportRef.current.level !== 0) {
          lastAudioLevelReportRef.current = { level: 0, at: Date.now() };
          setAudioLevel(0);
        }
        return;
      }

      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
        void audioContextRef.current.resume().catch(() => {});
      }

      analyser.getByteFrequencyData(dataArray);
      analyser.getByteTimeDomainData(timeData);

      // Focus FFT energy on human speech band (first 18 bins) + time-domain RMS
      const speechBins = Math.min(18, dataArray.length);
      let freqSum = 0;
      for (let i = 0; i < speechBins; i++) {
        freqSum += dataArray[i];
      }
      const freqAvg = speechBins > 0 ? freqSum / speechBins : 0;

      let sqSum = 0;
      for (let i = 0; i < timeData.length; i++) {
        const norm = (timeData[i] - 128) / 128;
        sqSum += norm * norm;
      }
      const rms = Math.sqrt(sqSum / Math.max(1, timeData.length));
      const rmsLevel = Math.min(100, Math.round(rms * 350));
      const freqLevel = Math.min(100, Math.round((freqAvg / 110) * 100));
      const level = Math.max(rmsLevel, freqLevel);
      const now = Date.now();
      const prevReport = lastAudioLevelReportRef.current;
      const sensitivity = audioPlaybackManager.getSnapshot().config.micSensitivity ?? 1.0;

      const ttsOrCooldownActive =
        audioPlaybackManager.isWithinEchoCooldown(420) || pushToTalkRef.current;

      const vadDecision = evaluateAdaptiveVadFrame(vadStateRef.current, level, now, {
        sensitivity,
        isRecording: isRecordingSliceRef.current,
        hangoverMs: 650
      });

      if (
        now - prevReport.at >= 80 &&
        (Math.abs(level - prevReport.level) >= 3 || (level === 0 && prevReport.level !== 0))
      ) {
        lastAudioLevelReportRef.current = { level, at: now };
        setAudioLevel(level);
        updateDiagnostics({
          noiseFloor: Math.round(vadStateRef.current.noiseFloor * 10) / 10,
          adaptiveThreshold: vadDecision.threshold,
          audioContextState: audioContextRef.current?.state || 'closed',
          selectedMimeType: chosenMime
        });
      }

      if (
        vadDecision.shouldStartRecording &&
        !isProcessingRef.current &&
        !ttsOrCooldownActive &&
        streamRef.current &&
        streamRef.current.active &&
        typeof MediaRecorder !== 'undefined'
      ) {
        isRecordingSliceRef.current = true;
        setIsListening(true);
        audioPlaybackManager.setListeningState(true);
        setVoiceFeedbackText('Hearing speech...');
        audioChunksRef.current = [];

        try {
          let mr: MediaRecorder;
          try {
            mr = chosenMime
              ? new MediaRecorder(streamRef.current, { mimeType: chosenMime })
              : new MediaRecorder(streamRef.current);
          } catch {
            mr = new MediaRecorder(streamRef.current);
          }
          mediaRecorderRef.current = mr;

          mr.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) {
              audioChunksRef.current.push(e.data);
            }
          };

          mr.onerror = (ev: any) => {
            const recErr = ev?.error?.message || ev?.message || 'MediaRecorder encoding error';
            console.warn('[Hands-Free] MediaRecorder slice error:', recErr);
            isRecordingSliceRef.current = false;
            if (mediaRecorderRef.current === mr) {
              mediaRecorderRef.current = null;
            }
            if (isMountedRef.current) {
              setIsListening(false);
              audioPlaybackManager.setListeningState(false);
              updateDiagnostics({ lastErrorCode: 'RECORDER_UNSUPPORTED' });
            }
          };

          mr.onstop = () => {
            isRecordingSliceRef.current = false;
            if (mediaRecorderRef.current === mr) {
              mediaRecorderRef.current = null;
            }
            if (isMountedRef.current) {
              setIsListening(false);
              audioPlaybackManager.setListeningState(false);
            }
            if (audioChunksRef.current.length > 0 && handsFreeRef.current && !pushToTalkRef.current) {
              const chunkMime =
                mr.mimeType || audioChunksRef.current[0]?.type || chosenMime || 'audio/webm';
              void handleAudioSlice(
                new Blob(audioChunksRef.current, { type: chunkMime })
              );
            }
          };

          mr.start(150);
        } catch (err) {
          console.warn('MediaRecorder slice error:', err);
          isRecordingSliceRef.current = false;
          setIsListening(false);
          audioPlaybackManager.setListeningState(false);
          updateDiagnostics({ lastErrorCode: 'RECORDER_UNSUPPORTED' });
        }
      } else if (
        isRecordingSliceRef.current &&
        (vadDecision.shouldStopRecording || ttsOrCooldownActive)
      ) {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          try {
            mediaRecorderRef.current.stop();
          } catch {}
        }
      }

      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);
  }, [handleAudioSlice, updateDiagnostics]);

  const releaseMediaStreamForExclusiveSpeech = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
    isRecordingSliceRef.current = false;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        void audioContextRef.current.close();
      } catch {}
      audioContextRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  const initSpeechRecognition = useCallback(() => {
    if (speechRecDisabledRef.current) {
      updateDiagnostics({ speechRecognitionSupported: false });
      return;
    }
    const SpeechRecognitionClass = detectSpeechRecognitionClass();
    updateDiagnostics({ speechRecognitionSupported: Boolean(SpeechRecognitionClass) });
    if (!SpeechRecognitionClass) return;

    const mobileExclusive = isMobileOrExclusiveMicEnvironment();
    if (mobileExclusive) {
      // Mobile browsers cannot share hardware mic between getUserMedia/MediaRecorder and SpeechRecognition
      releaseMediaStreamForExclusiveSpeech();
    }

    try {
      if (speechRecognitionRef.current) {
        try {
          speechRecognitionRef.current.onstart = null;
          speechRecognitionRef.current.onresult = null;
          speechRecognitionRef.current.onerror = null;
          speechRecognitionRef.current.onend = null;
          speechRecognitionRef.current.abort();
        } catch {}
        speechRecognitionRef.current = null;
      }

      const recognition = new SpeechRecognitionClass();
      recognition.continuous = !mobileExclusive;
      recognition.interimResults = true;
      recognition.lang = audioPlaybackManager.getSnapshot().config.language || 'en-IN';

      recognition.onstart = () => {
        if (mobileExclusive && isMountedRef.current && handsFreeRef.current) {
          setIsListening(true);
          audioPlaybackManager.setListeningState(true);
        }
      };

      const dispatchRecognizedSpeech = (spokenRaw: string) => {
        pendingInterimRef.current = '';
        const spoken = spokenRaw.trim();
        if (spoken.length <= 1) return;
        lastSpeechRecAtRef.current = Date.now();
        if (isDuplicateTranscript(spoken)) {
          return;
        }

        const clean = spoken.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
        const isWakeWordOnly =
          /^(?:(?:hey|hay|hi|high|hair|hear|hello|suno|ok|okay)\s+)?(?:trinex|trinax|trainex|trimex|trynex|trinx|trenex|trinox)$/i.test(
            clean
          );

        if (
          isWakeWordOnly &&
          audioPlaybackManager.getSnapshot().config.hasCompletedVoiceSetup
        ) {
          audioPlaybackManager.playChime('wake');
          setVoiceFeedbackText('TRINEX: Haan boliye! (I am listening, what should I do?)');
          void audioPlaybackManager.speak('Yes?');
          setLivePromptText('');
        } else {
          void submitCommand(spoken, { fromVoice: true, source: 'voice' });
        }
      };

      const isCompleteInterimCommand = (text: string): boolean => {
        const awaitingSelection = !audioPlaybackManager.getSnapshot().config.hasCompletedVoiceSetup;
        if (VoiceCommandParser.parse(text, { awaitingSelection })) {
          return true;
        }

        const withoutWake = text
          .toLowerCase()
          .replace(/^(?:hey|hay|hi|high|hair|hear|hello|suno|ok|okay)?\s*(?:trinex|trinax|trainex|trimex|trynex|trinx|trenex|trinox)[,:\s]*/i, '')
          .replace(/[^\w\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        if (!withoutWake || withoutWake.length < 4) return false;

        if (
          /\b(and|aur|then|phir|or|in|on|to|at|for|with|me|mein|par|pe|ka|ki|ke|the|a|an|my|this|that|open|launch|start|run|visit|close)$/i.test(
            withoutWake
          )
        ) {
          return false;
        }

        const engPrefix = withoutWake.match(/^(?:please\s+)?(?:open|launch|start|run|visit|close)\s+(.+)$/i);
        if (engPrefix) {
          const rest = (engPrefix[1] || '').trim();
          return rest.length >= 2 && !/^(my|mera|meri|the|a|an|this|that|karo|do)$/i.test(rest);
        }

        const hingSuffix = withoutWake.match(/^(.+?)\s+(?:open|kholo|khol|chalao|band|on)\s*(?:karo|do)?$/i);
        if (hingSuffix) {
          const target = (hingSuffix[1] || '').trim();
          return target.length >= 2 && !/^(open|launch|start|run|karo|do|please)$/i.test(target);
        }

        return false;
      };

      recognition.onresult = (event: any) => {
        speechRecNetworkFailuresRef.current = 0;

        let interimText = '';
        let finalText = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal) {
            finalText += item[0].transcript;
          } else {
            interimText += item[0].transcript;
          }
        }

        const currentSpeech = (finalText || interimText).trim();
        if (!currentSpeech) return;

        if (audioPlaybackManager.isLikelySelfEcho(currentSpeech)) {
          return;
        }

        if (audioPlaybackManager.isCurrentlySpeaking()) {
          if (currentSpeech.length < 3 && !/^(no|ok|hi)$/i.test(currentSpeech)) {
            return;
          }
          void audioPlaybackManager.stopAll('mic_interruption');
        }

        setLivePromptText(currentSpeech);
        setVoiceFeedbackText(`Listening: "${currentSpeech}"`);

        if (interimCommitTimerRef.current) {
          clearTimeout(interimCommitTimerRef.current);
          interimCommitTimerRef.current = null;
        }

        if (finalText && finalText.trim().length > 1) {
          pendingInterimRef.current = '';
          dispatchRecognizedSpeech(finalText);
          return;
        }

        const trimmedInterim = interimText.trim();
        pendingInterimRef.current = trimmedInterim;

        if (isCompleteInterimCommand(trimmedInterim)) {
          const hasCompound = /\b(and|aur|then|phir)\b/i.test(trimmedInterim);
          const delayMs = hasCompound ? 850 : 650;
          interimCommitTimerRef.current = setTimeout(() => {
            interimCommitTimerRef.current = null;
            if (handsFreeRef.current && isMountedRef.current && pendingInterimRef.current === trimmedInterim) {
              pendingInterimRef.current = '';
              dispatchRecognizedSpeech(trimmedInterim);
            }
          }, delayMs);
        } else if (trimmedInterim.length >= 3) {
          interimCommitTimerRef.current = setTimeout(() => {
            interimCommitTimerRef.current = null;
            if (handsFreeRef.current && isMountedRef.current && pendingInterimRef.current === trimmedInterim) {
              pendingInterimRef.current = '';
              dispatchRecognizedSpeech(trimmedInterim);
            }
          }, 1200);
        }
      };

      recognition.onerror = (e: any) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          if (mobileExclusive && !hasUserGestureRef.current) {
            speechRecognitionRef.current = null;
            setIsListening(false);
            audioPlaybackManager.setListeningState(false);
            setVoiceFeedbackText('Tap the Orb, Mic, or PTT button to enable voice commands.');
            return;
          }
          const msg =
            'Microphone / Speech Recognition permission denied. Allow microphone access in browser settings and click Restart Voice.';
          setMicError(msg);
          updateDiagnostics({ micPermissionState: 'denied' });
          audioPlaybackManager.setErrorState(msg);
          setVoiceFeedbackText(msg);
          speechRecognitionRef.current = null;
          setIsListening(false);
          audioPlaybackManager.setListeningState(false);
          return;
        }
        if (e.error === 'language-not-supported' && recognition.lang !== 'en-US') {
          console.warn(`[WebSpeech] Language ${recognition.lang} unsupported, falling back to en-US`);
          recognition.lang = 'en-US';
          if (speechRecognitionRef.current === recognition) {
            speechRecognitionRef.current = null;
          }
          setTimeout(() => {
            if (handsFreeRef.current && isMountedRef.current && !speechRecognitionRef.current) {
              try {
                recognition.start();
                speechRecognitionRef.current = recognition;
              } catch {
                initSpeechRecognition();
              }
            }
          }, 300);
          return;
        }
        if (e.error === 'network' || e.error === 'audio-capture') {
          speechRecNetworkFailuresRef.current += 1;
          if (speechRecNetworkFailuresRef.current >= 2) {
            speechRecDisabledRef.current = true;
            if (speechRecognitionRef.current === recognition) {
              speechRecognitionRef.current = null;
            }
            setIsListening(false);
            audioPlaybackManager.setListeningState(false);
            updateDiagnostics({ speechRecognitionSupported: false });
            setVoiceFeedbackText('Browser Speech API unavailable — using mic VAD / Push-to-Talk fallback.');
            if (mobileExclusive && hasUserGestureRef.current && handsFreeRef.current) {
              void initHandsFreeMicRef.current();
            }
            return;
          }
        }
        if (e.error !== 'no-speech' && e.error !== 'aborted') {
          console.warn('[WebSpeech] Recognition notice:', e.error);
        }
        if (handsFreeRef.current && isMountedRef.current && !speechRecDisabledRef.current) {
          if (speechRecognitionRef.current === recognition) {
            speechRecognitionRef.current = null;
          }
          setTimeout(() => {
            if (
              handsFreeRef.current &&
              isMountedRef.current &&
              !speechRecognitionRef.current &&
              !speechRecDisabledRef.current
            ) {
              try {
                initSpeechRecognition();
              } catch {}
            }
          }, 800);
        }
      };

      recognition.onend = () => {
        if (mobileExclusive && !isRecordingSliceRef.current && !pushToTalkRef.current) {
          setIsListening(false);
          audioPlaybackManager.setListeningState(false);
        }
        if (interimCommitTimerRef.current) {
          clearTimeout(interimCommitTimerRef.current);
          interimCommitTimerRef.current = null;
        }
        const pending = pendingInterimRef.current.trim();
        if (pending.length > 1 && handsFreeRef.current && isMountedRef.current) {
          pendingInterimRef.current = '';
          dispatchRecognizedSpeech(pending);
        }
        if (handsFreeRef.current && isMountedRef.current && !speechRecDisabledRef.current && !pushToTalkRef.current) {
          setTimeout(() => {
            if (
              handsFreeRef.current &&
              isMountedRef.current &&
              speechRecognitionRef.current === recognition &&
              !speechRecDisabledRef.current &&
              !pushToTalkRef.current
            ) {
              try {
                recognition.start();
              } catch {
                speechRecognitionRef.current = null;
                try {
                  initSpeechRecognition();
                } catch {}
              }
            }
          }, mobileExclusive ? 450 : 300);
        }
      };

      recognition.start();
      speechRecognitionRef.current = recognition;
    } catch (err: any) {
      console.warn('[WebSpeech] Speech recognition notice:', err.message);
    }
  }, [releaseMediaStreamForExclusiveSpeech, submitCommand, updateDiagnostics]);

  const initHandsFreeMic = useCallback(
    async (overrideDeviceId?: string) => {
      const initGen = ++micInitGenRef.current;
      const mobileExclusive = isMobileOrExclusiveMicEnvironment();

      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        const msg =
          'Microphone access requires HTTPS or localhost. Open TRINEX over HTTPS to enable mobile/browser microphone.';
        setMicError(msg);
        updateDiagnostics({ micPermissionState: 'unavailable' });
        audioPlaybackManager.setErrorState(msg);
        setVoiceFeedbackText(msg);
        return;
      }

      // On mobile/touch devices, give SpeechRecognition exclusive mic ownership whenever supported
      if (mobileExclusive && !speechRecDisabledRef.current && detectSpeechRecognitionClass()) {
        releaseMediaStreamForExclusiveSpeech();
        const permState = await queryMicrophonePermission();
        if (!isMountedRef.current || initGen !== micInitGenRef.current) return;
        if (permState === 'denied') {
          const msg =
            'Microphone permission denied. Allow microphone access in browser settings and click Restart Voice.';
          setMicError(msg);
          updateDiagnostics({ micPermissionState: 'denied' });
          audioPlaybackManager.setErrorState(msg);
          setVoiceFeedbackText(msg);
          return;
        }
        if (!hasUserGestureRef.current && permState !== 'granted') {
          updateDiagnostics({
            micPermissionState: 'unknown',
            speechRecognitionSupported: true
          });
          setVoiceFeedbackText('Tap the Orb, Mic, or PTT button to enable voice commands.');
          return;
        }
        setMicError(null);
        updateDiagnostics({
          micPermissionState: permState === 'granted' ? 'granted' : 'unknown',
          speechRecognitionSupported: true
        });
        initSpeechRecognition();
        return;
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        updateDiagnostics({ micPermissionState: 'unavailable' });
        if (!speechRecDisabledRef.current) {
          initSpeechRecognition();
        }
        return;
      }

      if (mobileExclusive && !hasUserGestureRef.current) {
        const prePerm = await queryMicrophonePermission();
        if (!isMountedRef.current || initGen !== micInitGenRef.current) return;
        if (prePerm !== 'granted') {
          updateDiagnostics({
            micPermissionState: prePerm === 'denied' ? 'denied' : 'unknown'
          });
          setVoiceFeedbackText('Tap the Orb, Mic, or PTT button to enable voice commands.');
          return;
        }
      }

      try {
        setMicError(null);
        if (audioPlaybackManager.getSnapshot().playbackStatus === 'error') {
          audioPlaybackManager.setErrorState(null);
        }

        const permState = await queryMicrophonePermission();
        if (permState === 'denied') {
          const deniedErr = new DOMException('Microphone permission denied', 'NotAllowedError');
          throw deniedErr;
        }

        const cfg = audioPlaybackManager.getSnapshot().config;
        const targetDeviceId = overrideDeviceId ?? cfg.preferredMicDeviceId;

        if (overrideDeviceId && streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }

        if (!streamRef.current || !streamRef.current.active) {
          const { stream, usedFallbackConstraints } = await getMediaStreamWithFallback(
            navigator.mediaDevices,
            {
              echoCancellation: cfg.echoCancellation ?? true,
              noiseSuppression: cfg.noiseSuppression ?? true,
              preferredDeviceId: targetDeviceId
            }
          );
          if (!isMountedRef.current || initGen !== micInitGenRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;

          const audioTrack = stream.getAudioTracks()[0];
          if (audioTrack) {
            const settings = typeof audioTrack.getSettings === 'function' ? audioTrack.getSettings() : {};
            updateDiagnostics({
              micPermissionState: 'granted',
              sampleRate: settings.sampleRate,
              channelCount: settings.channelCount,
              activeMicLabel: audioTrack.label || 'Active Microphone',
              lastErrorCode: usedFallbackConstraints ? 'MIC_OVERCONSTRAINED' : undefined
            });

            audioTrack.onended = () => {
              if (!isMountedRef.current || initGen !== micInitGenRef.current) return;
              if (handsFreeRef.current) {
                const msg =
                  'Microphone stream disconnected. Reconnect microphone or click Restart Voice.';
                setMicError(msg);
                setVoiceFeedbackText(msg);
                updateDiagnostics({
                  micPermissionState: 'unavailable',
                  lastErrorCode: 'MIC_DISCONNECTED'
                });
                if (streamRef.current === stream) {
                  streamRef.current = null;
                }
              }
            };
            audioTrack.onmute = () => {
              if (isMountedRef.current && handsFreeRef.current) {
                setVoiceFeedbackText('Microphone muted by OS/headset.');
              }
            };
            audioTrack.onunmute = () => {
              if (isMountedRef.current && handsFreeRef.current) {
                setVoiceFeedbackText('Microphone active again.');
              }
            };
          } else {
            updateDiagnostics({ micPermissionState: 'granted', lastErrorCode: undefined });
          }

          const devices = await listAudioInputDevices();
          if (!isMountedRef.current || initGen !== micInitGenRef.current) return;
          setAudioInputDevices(devices);
        }

        if (!isMountedRef.current || initGen !== micInitGenRef.current || !streamRef.current) {
          return;
        }

        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx && (!audioContextRef.current || audioContextRef.current.state === 'closed')) {
          try {
            const ctx = new AudioCtx();
            audioContextRef.current = ctx;
            ctx.onstatechange = () => {
              if (isMountedRef.current) {
                updateDiagnostics({
                  audioContextState: ctx.state,
                  sampleRate: ctx.sampleRate || undefined
                });
              }
            };
            if (ctx.state === 'suspended') {
              void ctx
                .resume()
                .then(() => {
                  if (isMountedRef.current) {
                    updateDiagnostics({
                      audioContextState: ctx.state,
                      sampleRate: ctx.sampleRate || undefined
                    });
                  }
                })
                .catch(() => {});
            }
            const source = ctx.createMediaStreamSource(streamRef.current);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 128;
            source.connect(analyser);
            analyserRef.current = analyser;
            updateDiagnostics({
              audioContextState: ctx.state,
              sampleRate: ctx.sampleRate || undefined
            });
          } catch (ctxErr: any) {
            console.warn('[Hands-Free] AudioContext initialization error:', ctxErr?.message || ctxErr);
            updateDiagnostics({
              audioContextState: 'failed',
              lastErrorCode: 'AUDIO_CONTEXT_FAILED'
            });
          }
        }

        startContinuousVadLoop();
        if (!speechRecDisabledRef.current) {
          initSpeechRecognition();
        }
      } catch (err: any) {
        const normalized = normalizeAudioCaptureError(err);
        console.warn('[Hands-Free] Mic access notice:', normalized.message);
        if (isMountedRef.current) {
          setMicError(normalized.message);
          setIsHandsFree(false);
          handsFreeRef.current = false;
          updateDiagnostics({
            micPermissionState:
              normalized.code === 'MIC_PERMISSION_DENIED' ? 'denied' : 'unavailable',
            lastErrorCode: normalized.code
          });
          audioPlaybackManager.setErrorState(normalized.message);
          setVoiceFeedbackText(normalized.message);
        }
      }
    },
    [initSpeechRecognition, releaseMediaStreamForExclusiveSpeech, startContinuousVadLoop, updateDiagnostics]
  );

  const stopHandsFree = useCallback(() => {
    micInitGenRef.current += 1;
    transcribeGenRef.current += 1;
    pendingInterimRef.current = '';
    pttCapturedTextRef.current = '';
    if (interimCommitTimerRef.current) {
      clearTimeout(interimCommitTimerRef.current);
      interimCommitTimerRef.current = null;
    }
    if (transcribeAbortRef.current) {
      try {
        transcribeAbortRef.current.abort('hands_free_stopped');
      } catch {}
      transcribeAbortRef.current = null;
    }
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.onresult = null;
        speechRecognitionRef.current.onerror = null;
        speechRecognitionRef.current.onend = null;
        speechRecognitionRef.current.abort();
      } catch {}
      speechRecognitionRef.current = null;
    }
    if (pttRecognitionRef.current) {
      try {
        pttRecognitionRef.current.onresult = null;
        pttRecognitionRef.current.onerror = null;
        pttRecognitionRef.current.onend = null;
        pttRecognitionRef.current.abort();
      } catch {}
      pttRecognitionRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
    if (pttRecorderRef.current && pttRecorderRef.current.state === 'recording') {
      try {
        pttRecorderRef.current.ondataavailable = null;
        pttRecorderRef.current.onstop = null;
        pttRecorderRef.current.stop();
      } catch {}
    }
    pttRecorderRef.current = null;
    pushToTalkRef.current = false;
    setIsPushToTalkActive(false);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        void audioContextRef.current.close();
      } catch {}
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    setIsListening(false);
    audioPlaybackManager.setListeningState(false);
    audioPlaybackManager.setProcessingState(false);
    isRecordingSliceRef.current = false;
    isProcessingRef.current = false;
    lastAudioLevelReportRef.current = { level: 0, at: Date.now() };
    setAudioLevel(0);
    updateDiagnostics({ audioContextState: 'closed' });
  }, [updateDiagnostics]);

  const toggleHandsFree = useCallback(() => {
    hasUserGestureRef.current = true;
    const next = !isHandsFree;
    setIsHandsFree(next);
    handsFreeRef.current = next;

    if (next) {
      void initHandsFreeMic();
    } else {
      stopHandsFree();
      showTransientFeedback('Hands-free listening paused. Use Push-to-Talk or text anytime.');
    }
  }, [initHandsFreeMic, isHandsFree, showTransientFeedback, stopHandsFree]);

  const finalizeSpeechOnlyPtt = useCallback(
    (resumeHandsFree: boolean) => {
      if (pttSubmittedRef.current) return;
      pttSubmittedRef.current = true;
      pushToTalkRef.current = false;
      setIsPushToTalkActive(false);
      setIsListening(false);
      audioPlaybackManager.setListeningState(false);

      if (pttRecognitionRef.current) {
        try {
          pttRecognitionRef.current.onresult = null;
          pttRecognitionRef.current.onerror = null;
          pttRecognitionRef.current.onend = null;
          pttRecognitionRef.current.abort();
        } catch {}
        pttRecognitionRef.current = null;
      }

      const localTranscript = pttCapturedTextRef.current.trim();
      pttCapturedTextRef.current = '';

      if (localTranscript.length > 1) {
        lastSpeechRecAtRef.current = Date.now();
        if (!isDuplicateTranscript(localTranscript)) {
          void submitCommand(localTranscript, { fromVoice: true, source: 'voice' });
        }
      } else {
        showTransientFeedback('No speech detected. Tap PTT and speak clearly.', 2500);
      }

      if (
        resumeHandsFree &&
        handsFreeRef.current &&
        isMountedRef.current &&
        !speechRecDisabledRef.current &&
        !speechRecognitionRef.current
      ) {
        setTimeout(() => {
          if (handsFreeRef.current && isMountedRef.current && !speechRecognitionRef.current) {
            initSpeechRecognition();
          }
        }, 200);
      }
    },
    [initSpeechRecognition, showTransientFeedback, submitCommand]
  );

  const startPushToTalk = useCallback(async () => {
    hasUserGestureRef.current = true;
    await audioPlaybackManager.unlockAudioOutput();
    if (audioPlaybackManager.isCurrentlySpeaking()) {
      await audioPlaybackManager.stopAll('ptt_interruption');
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setMicError('Microphone requires HTTPS or localhost.');
      return;
    }

    const mobileExclusive = isMobileOrExclusiveMicEnvironment();
    const SpeechRecognitionClass = !speechRecDisabledRef.current ? detectSpeechRecognitionClass() : null;

    // On mobile browsers with Web Speech API, run exclusive SpeechRecognition PTT without competing MediaRecorder
    if (mobileExclusive && SpeechRecognitionClass) {
      try {
        setMicError(null);
        releaseMediaStreamForExclusiveSpeech();
        if (speechRecognitionRef.current) {
          try {
            speechRecognitionRef.current.onstart = null;
            speechRecognitionRef.current.onresult = null;
            speechRecognitionRef.current.onerror = null;
            speechRecognitionRef.current.onend = null;
            speechRecognitionRef.current.abort();
          } catch {}
          speechRecognitionRef.current = null;
        }
        if (pttRecognitionRef.current) {
          try {
            pttRecognitionRef.current.onresult = null;
            pttRecognitionRef.current.onerror = null;
            pttRecognitionRef.current.onend = null;
            pttRecognitionRef.current.abort();
          } catch {}
          pttRecognitionRef.current = null;
        }

        pttChunksRef.current = [];
        pttCapturedTextRef.current = '';
        pttSubmittedRef.current = false;

        const pttRec = new SpeechRecognitionClass();
        pttRec.continuous = false;
        pttRec.interimResults = true;
        pttRec.lang = audioPlaybackManager.getSnapshot().config.language || 'en-IN';
        pttRec.onresult = (event: any) => {
          let combined = '';
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0].transcript;
          }
          const trimmed = combined.trim();
          if (trimmed) {
            pttCapturedTextRef.current = trimmed;
            setLivePromptText(trimmed);
            setVoiceFeedbackText(`Push-to-Talk: "${trimmed}"`);
          }
        };
        pttRec.onerror = (ev: any) => {
          if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
            setMicError('Microphone permission denied. Allow microphone access in browser settings.');
          }
          finalizeSpeechOnlyPtt(true);
        };
        pttRec.onend = () => {
          finalizeSpeechOnlyPtt(true);
        };

        pushToTalkRef.current = true;
        setIsPushToTalkActive(true);
        setIsListening(true);
        audioPlaybackManager.setListeningState(true);
        setVoiceFeedbackText('Push-to-Talk active — speak now...');
        pttRec.start();
        pttRecognitionRef.current = pttRec;
        return;
      } catch (err: any) {
        pushToTalkRef.current = false;
        setIsPushToTalkActive(false);
        setIsListening(false);
        audioPlaybackManager.setListeningState(false);
        console.warn('[PTT] Mobile SpeechRecognition notice, falling back to MediaRecorder:', err?.message || err);
      }
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicError('Push-to-Talk recording is not supported in this browser.');
      return;
    }

    try {
      setMicError(null);
      if (!streamRef.current || !streamRef.current.active) {
        const cfg = audioPlaybackManager.getSnapshot().config;
        const { stream } = await getMediaStreamWithFallback(navigator.mediaDevices, {
          echoCancellation: cfg.echoCancellation ?? true,
          noiseSuppression: cfg.noiseSuppression ?? true,
          preferredDeviceId: cfg.preferredMicDeviceId
        });
        streamRef.current = stream;
        updateDiagnostics({ micPermissionState: 'granted', lastErrorCode: undefined });
      }

      const mime = selectBestMediaRecorderMimeType();
      pttChunksRef.current = [];
      pttCapturedTextRef.current = '';

      if (pttRecognitionRef.current) {
        try {
          pttRecognitionRef.current.onresult = null;
          pttRecognitionRef.current.onerror = null;
          pttRecognitionRef.current.onend = null;
          pttRecognitionRef.current.abort();
        } catch {}
        pttRecognitionRef.current = null;
      }

      // Pause continuous SpeechRecognition during PTT so Chrome does not reject a second instance.
      if (SpeechRecognitionClass && speechRecognitionRef.current) {
        try {
          speechRecognitionRef.current.onresult = null;
          speechRecognitionRef.current.onerror = null;
          speechRecognitionRef.current.onend = null;
          speechRecognitionRef.current.abort();
        } catch {}
        speechRecognitionRef.current = null;
      }

      if (SpeechRecognitionClass) {
        try {
          const pttRec = new SpeechRecognitionClass();
          pttRec.continuous = true;
          pttRec.interimResults = true;
          pttRec.lang = audioPlaybackManager.getSnapshot().config.language || 'en-IN';
          pttRec.onresult = (event: any) => {
            let combined = '';
            for (let i = 0; i < event.results.length; i++) {
              combined += event.results[i][0].transcript;
            }
            const trimmed = combined.trim();
            if (trimmed) {
              pttCapturedTextRef.current = trimmed;
              setLivePromptText(trimmed);
              setVoiceFeedbackText(`Push-to-Talk: "${trimmed}"`);
            }
          };
          pttRec.onerror = () => {};
          pttRec.onend = () => {};
          pttRec.start();
          pttRecognitionRef.current = pttRec;
        } catch {
          pttRecognitionRef.current = null;
        }
      }

      let mr: MediaRecorder;
      try {
        mr = mime
          ? new MediaRecorder(streamRef.current, { mimeType: mime })
          : new MediaRecorder(streamRef.current);
      } catch {
        mr = new MediaRecorder(streamRef.current);
      }
      pttRecorderRef.current = mr;
      pushToTalkRef.current = true;
      setIsPushToTalkActive(true);
      setIsListening(true);
      audioPlaybackManager.setListeningState(true);
      setVoiceFeedbackText('Push-to-Talk active — speak now...');

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          pttChunksRef.current.push(ev.data);
        }
      };

      mr.onerror = () => {
        pushToTalkRef.current = false;
        setIsPushToTalkActive(false);
        setIsListening(false);
        audioPlaybackManager.setListeningState(false);
        updateDiagnostics({ lastErrorCode: 'RECORDER_UNSUPPORTED' });
        setMicError('Push-to-Talk audio recorder encountered a codec error.');
      };

      mr.onstop = () => {
        pushToTalkRef.current = false;
        setIsPushToTalkActive(false);
        setIsListening(false);
        audioPlaybackManager.setListeningState(false);

        const hadPttSpeechRec = Boolean(pttRecognitionRef.current);
        const finalizePtt = () => {
          if (pttRecognitionRef.current) {
            try {
              pttRecognitionRef.current.onresult = null;
              pttRecognitionRef.current.onerror = null;
              pttRecognitionRef.current.onend = null;
              pttRecognitionRef.current.abort();
            } catch {}
            pttRecognitionRef.current = null;
          }

          const localTranscript = pttCapturedTextRef.current.trim();
          pttCapturedTextRef.current = '';

          if (localTranscript.length > 1) {
            lastSpeechRecAtRef.current = Date.now();
            if (!isDuplicateTranscript(localTranscript)) {
              void submitCommand(localTranscript, { fromVoice: true, source: 'voice' });
            }
          } else if (pttChunksRef.current.length > 0) {
            const chunkMime = mr.mimeType || pttChunksRef.current[0]?.type || mime || 'audio/webm';
            void handleAudioSlice(new Blob(pttChunksRef.current, { type: chunkMime }), {
              fromPushToTalk: true
            });
          }

          if (handsFreeRef.current && isMountedRef.current && !speechRecDisabledRef.current && !speechRecognitionRef.current) {
            initSpeechRecognition();
          }
        };

        if (hadPttSpeechRec) {
          setTimeout(finalizePtt, 140);
        } else {
          finalizePtt();
        }
      };

      mr.start(150);
    } catch (err: any) {
      pushToTalkRef.current = false;
      setIsPushToTalkActive(false);
      const normalized = normalizeAudioCaptureError(err);
      updateDiagnostics({ lastErrorCode: normalized.code });
      setMicError(normalized.message);
    }
  }, [
    finalizeSpeechOnlyPtt,
    handleAudioSlice,
    initSpeechRecognition,
    isDuplicateTranscript,
    releaseMediaStreamForExclusiveSpeech,
    submitCommand,
    updateDiagnostics
  ]);

  const stopPushToTalk = useCallback(() => {
    if (pttRecorderRef.current && pttRecorderRef.current.state === 'recording') {
      if (pttRecognitionRef.current) {
        try {
          pttRecognitionRef.current.stop();
        } catch {}
      }
      try {
        pttRecorderRef.current.stop();
      } catch {}
      return;
    }

    if (pttRecognitionRef.current) {
      try {
        pttRecognitionRef.current.stop();
      } catch {}
      setTimeout(() => {
        finalizeSpeechOnlyPtt(true);
      }, 180);
      return;
    }

    pushToTalkRef.current = false;
    setIsPushToTalkActive(false);
    setIsListening(false);
    audioPlaybackManager.setListeningState(false);
  }, [finalizeSpeechOnlyPtt]);

  const selectMicDevice = useCallback(
    async (deviceId: string) => {
      await audioPlaybackManager.updatePreferences({ preferredMicDeviceId: deviceId });
      if (handsFreeRef.current) {
        await initHandsFreeMic(deviceId);
      }
      showTransientFeedback('Microphone audio route updated.', 2000);
    },
    [initHandsFreeMic, showTransientFeedback]
  );

  const triggerMicListen = useCallback(() => {
    hasUserGestureRef.current = true;
    void audioPlaybackManager.unlockAudioOutput();
    if (audioPlaybackManager.isCurrentlySpeaking()) {
      void audioPlaybackManager.stopAll('mic_interruption');
    }
    if (!isHandsFree) {
      toggleHandsFree();
      return;
    }

    if (speechRecognitionRef.current) {
      setVoiceFeedbackText('Listening now... Speak your command!');
      return;
    }

    if (!speechRecDisabledRef.current && detectSpeechRecognitionClass()) {
      setVoiceFeedbackText('Listening now... Speak your command!');
      initSpeechRecognition();
      return;
    }

    if (!pushToTalkRef.current) {
      void startPushToTalk();
    } else {
      stopPushToTalk();
    }
  }, [initSpeechRecognition, isHandsFree, startPushToTalk, stopPushToTalk, toggleHandsFree]);

  const restartVoiceSession = useCallback(async () => {
    hasUserGestureRef.current = true;
    stopHandsFree();
    speechRecDisabledRef.current = false;
    speechRecNetworkFailuresRef.current = 0;
    await audioPlaybackManager.stopAll('conversation_restarted', { notifyBackend: false });
    await audioPlaybackManager.unlockAudioOutput();
    audioPlaybackManager.setErrorState(null);
    setMicError(null);
    isSubmittingRef.current = false;
    isProcessingRef.current = false;
    setIsSubmitting(false);
    setLivePromptText('');
    setIsHandsFree(true);
    handsFreeRef.current = true;
    await initHandsFreeMic();
    if (audioPlaybackManager.getSnapshot().config.hasCompletedVoiceSetup) {
      void audioPlaybackManager.speak('Voice assistant restarted and ready.');
    }
    showTransientFeedback('Voice conversation restarted.', 2500);
  }, [initHandsFreeMic, showTransientFeedback, stopHandsFree]);

  const playSessionGreeting = useCallback(async () => {
    await audioPlaybackManager.unlockAudioOutput();
    const cfg = audioPlaybackManager.getSnapshot().config;
    const { timezone } = resolveEffectiveTimezone({
      timezoneMode: cfg.timezoneMode,
      manualTimezone: cfg.manualTimezone,
      detectedTimezone: cfg.detectedTimezone,
      browserTimezone: detectBrowserTimezone()
    });
    const greeting = generateTimeBasedGreeting({ timeZone: timezone });
    setSessionGreeting(greeting);
    pendingGreetingOnGestureRef.current = null;
    setGreetingAudioBlocked(false);

    if (cfg.isMuted || cfg.voiceEnabled === false) {
      await audioPlaybackManager.setMuted(false, { speakAck: false });
    }
    const outcome = await audioPlaybackManager.speak(greeting.message, {
      voice: cfg.selectedVoice || 'female',
      reason: 'manual_greeting_playback'
    });
    if (!outcome.played && (outcome.reason === 'autoplay_blocked' || outcome.reason === 'play_rejected')) {
      setGreetingAudioBlocked(true);
    }
  }, []);

  const initHandsFreeMicRef = useRef(initHandsFreeMic);
  initHandsFreeMicRef.current = initHandsFreeMic;
  const initSpeechRecognitionRef = useRef(initSpeechRecognition);
  initSpeechRecognitionRef.current = initSpeechRecognition;
  const stopHandsFreeRef = useRef(stopHandsFree);
  stopHandsFreeRef.current = stopHandsFree;
  restartVoiceSessionRef.current = restartVoiceSession;

  useEffect(() => {
    const unsub = audioPlaybackManager.subscribe((snap) => {
      if (isMountedRef.current) {
        setVoiceSnapshot(snap);
        updateDiagnostics({});
        if (snap.config.greetingEnabled === false) {
          setSessionGreeting(null);
        } else {
          const { timezone } = resolveEffectiveTimezone({
            timezoneMode: snap.config.timezoneMode,
            manualTimezone: snap.config.manualTimezone,
            detectedTimezone: snap.config.detectedTimezone,
            browserTimezone: detectBrowserTimezone()
          });
          setSessionGreeting((prev) => {
            if (prev && prev.timeZone === timezone) return prev;
            return generateTimeBasedGreeting({ timeZone: timezone });
          });
        }
      }
    });
    return unsub;
  }, [updateDiagnostics]);

  useEffect(() => {
    let effectCancelled = false;
    isMountedRef.current = true;
    handsFreeRef.current = true;
    audioPlaybackManager.reactivate();

    const refreshDevices = () => {
      void listAudioInputDevices().then((devs) => {
        if (!effectCancelled && isMountedRef.current) {
          setAudioInputDevices(devs);
        }
      });
    };
    refreshDevices();
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
    }

    const bootstrapVoice = async () => {
      const loadedConfig = await audioPlaybackManager.loadConfig();
      if (effectCancelled || !isMountedRef.current) return;

      const browserTz = detectBrowserTimezone();
      const { timezone } = resolveEffectiveTimezone({
        timezoneMode: loadedConfig.timezoneMode,
        manualTimezone: loadedConfig.manualTimezone,
        detectedTimezone: loadedConfig.detectedTimezone,
        browserTimezone: browserTz
      });

      if (loadedConfig.detectedTimezone !== browserTz) {
        void audioPlaybackManager.updatePreferences({ detectedTimezone: browserTz });
      }

      const greeting = generateTimeBasedGreeting({ timeZone: timezone });
      if (loadedConfig.greetingEnabled !== false && !effectCancelled && isMountedRef.current) {
        setSessionGreeting(greeting);
      }

      void initHandsFreeMicRef.current();

      if (
        (!loadedConfig.hasCompletedVoiceSetup || !loadedConfig.selectedVoice) &&
        !hasAttemptedOnboardingRef.current
      ) {
        hasAttemptedOnboardingRef.current = true;
        const result = await audioPlaybackManager.speakOnboardingPrompt();
        if (!result.played && !effectCancelled && isMountedRef.current) {
          pendingOnboardingOnGestureRef.current = true;
          setGreetingAudioBlocked(true);
        }
        return;
      }

      if (
        loadedConfig.greetingEnabled !== false &&
        loadedConfig.autoGreetingEnabled !== false &&
        loadedConfig.voiceEnabled !== false &&
        !loadedConfig.isMuted &&
        !attemptedGreetingSessions.has(sessionGreetingId)
      ) {
        attemptedGreetingSessions.add(sessionGreetingId);
        const result = await audioPlaybackManager.speakGreeting(
          greeting.message,
          sessionGreetingId
        );
        if (!result.played && effectCancelled) {
          attemptedGreetingSessions.delete(sessionGreetingId);
          return;
        }
        if (
          !result.played &&
          !effectCancelled &&
          isMountedRef.current &&
          (result.reason === 'autoplay_blocked' || result.reason === 'play_rejected')
        ) {
          pendingGreetingOnGestureRef.current = greeting.message;
          setGreetingAudioBlocked(true);
        }
      }
    };

    void bootstrapVoice();

    const handleUnlock = () => {
      hasUserGestureRef.current = true;
      void audioPlaybackManager.unlockAudioOutput();
      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
        void audioContextRef.current.resume().then(() => {
          updateDiagnostics({ audioContextState: audioContextRef.current?.state || 'running' });
        }).catch(() => {});
      }
      if (handsFreeRef.current) {
        if (isMobileOrExclusiveMicEnvironment()) {
          if (!speechRecognitionRef.current && !streamRef.current) {
            void initHandsFreeMicRef.current();
          }
        } else if (!speechRecognitionRef.current && !speechRecDisabledRef.current) {
          initSpeechRecognitionRef.current();
        }
      }
      if (
        pendingOnboardingOnGestureRef.current &&
        !audioPlaybackManager.getSnapshot().config.hasCompletedVoiceSetup
      ) {
        pendingOnboardingOnGestureRef.current = false;
        setGreetingAudioBlocked(false);
        void audioPlaybackManager.speakOnboardingPrompt();
        return;
      }
      if (pendingGreetingOnGestureRef.current) {
        const msg = pendingGreetingOnGestureRef.current;
        pendingGreetingOnGestureRef.current = null;
        setGreetingAudioBlocked(false);
        void audioPlaybackManager.speakGreeting(msg, sessionGreetingId);
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || !isMountedRef.current) return;
      if (document.visibilityState === 'hidden') {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          try {
            mediaRecorderRef.current.stop();
          } catch {}
        }
        if (isMobileOrExclusiveMicEnvironment() && speechRecognitionRef.current) {
          try {
            speechRecognitionRef.current.onstart = null;
            speechRecognitionRef.current.onresult = null;
            speechRecognitionRef.current.onerror = null;
            speechRecognitionRef.current.onend = null;
            speechRecognitionRef.current.abort();
          } catch {}
          speechRecognitionRef.current = null;
          setIsListening(false);
          audioPlaybackManager.setListeningState(false);
        }
      } else if (document.visibilityState === 'visible' && handsFreeRef.current) {
        if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
          void audioContextRef.current.resume().catch(() => {});
        }
        if (!streamRef.current || !streamRef.current.active) {
          void initHandsFreeMicRef.current();
        } else if (!speechRecognitionRef.current && !speechRecDisabledRef.current) {
          initSpeechRecognitionRef.current();
        }
      }
    };

    window.addEventListener('pointerdown', handleUnlock);
    window.addEventListener('click', handleUnlock);
    window.addEventListener('keydown', handleUnlock);
    window.addEventListener('mousemove', handleUnlock, { once: true });
    window.addEventListener('touchstart', handleUnlock, { once: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      effectCancelled = true;
      isMountedRef.current = false;
      if (transientFeedbackTimerRef.current) {
        clearTimeout(transientFeedbackTimerRef.current);
        transientFeedbackTimerRef.current = null;
      }
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
        navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
      }
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('click', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
      window.removeEventListener('mousemove', handleUnlock);
      window.removeEventListener('touchstart', handleUnlock);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopHandsFreeRef.current();
      void audioPlaybackManager.stopAll('hook_unmounted', { notifyBackend: false });
    };
  }, [updateDiagnostics]);

  return {
    voiceSnapshot,
    isListening,
    isHandsFree,
    isPushToTalkActive,
    audioLevel,
    livePromptText,
    setLivePromptText,
    voiceFeedbackText,
    setVoiceFeedbackText,
    micError,
    sessionGreeting,
    greetingAudioBlocked,
    isSubmitting,
    audioInputDevices,
    voiceDiagnostics,
    lastCommandResult,
    toggleHandsFree,
    selectVoiceProfile,
    selectMicDevice,
    stopSpeaking,
    toggleMute,
    triggerMicListen,
    startPushToTalk,
    stopPushToTalk,
    playSessionGreeting,
    restartVoiceSession,
    submitCommand
  };
}

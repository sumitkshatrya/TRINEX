import React, { useState } from 'react';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Clock,
  Radio,
  Sparkles,
  Trash2,
  Square,
  UserCheck,
  AlertTriangle,
  RotateCcw,
  Sliders,
  Activity,
  Layers,
  Zap,
  CheckCircle2,
  Hand
} from 'lucide-react';
import { AiOrb } from '../components/AiOrb';
import { VoiceStudioPanel } from '../components/VoiceStudioPanel';
import { OrbState, Mission } from '@deskpilot/shared-types';
import { VOICE_ONBOARDING_PROMPT } from '@deskpilot/voice-engine';
import { GlobalVoiceAgentState } from '../hooks/useGlobalVoiceAgent';
import { NavSection } from '../components/Sidebar';

interface CommandCenterProps {
  orbState: OrbState;
  recentMissions: Mission[];
  voiceAgent: GlobalVoiceAgentState;
  onDirectLaunchApp: (appName: string) => Promise<void>;
  onSelectMission: (mission: Mission) => void;
  onDeleteMission?: (id: string) => Promise<void>;
  onNavigateSection?: (section: NavSection) => void;
  isVoiceStudioOpen?: boolean;
  onVoiceStudioOpenChange?: (open: boolean) => void;
  backendStatus?: 'connecting' | 'online' | 'offline';
  executionMode?: 'local_desktop' | 'cloud_global';
  registeredToolsCount?: number;
  discoveredAppsCount?: number;
  isEmergencyStopActive?: boolean;
}

export const CommandCenter: React.FC<CommandCenterProps> = ({
  orbState,
  recentMissions,
  voiceAgent,
  onSelectMission,
  onDeleteMission,
  onNavigateSection,
  isVoiceStudioOpen,
  onVoiceStudioOpenChange,
  backendStatus = 'online',
  executionMode = 'local_desktop',
  registeredToolsCount = 0,
  discoveredAppsCount = 0,
  isEmergencyStopActive = false
}) => {
  const {
    voiceSnapshot,
    isListening,
    isHandsFree,
    isPushToTalkActive,
    audioLevel,
    livePromptText,
    setLivePromptText,
    voiceFeedbackText,
    micError,
    sessionGreeting,
    greetingAudioBlocked,
    isSubmitting,
    voiceDiagnostics,
    lastCommandResult,
    toggleHandsFree,
    selectVoiceProfile,
    stopSpeaking,
    toggleMute,
    triggerMicListen,
    startPushToTalk,
    stopPushToTalk,
    playSessionGreeting,
    restartVoiceSession,
    submitCommand
  } = voiceAgent;

  const [internalShowVoiceStudio, setInternalShowVoiceStudio] = useState(false);
  const showVoiceStudio =
    typeof isVoiceStudioOpen === 'boolean' ? isVoiceStudioOpen : internalShowVoiceStudio;
  const setShowVoiceStudio = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(showVoiceStudio) : next;
    setInternalShowVoiceStudio(resolved);
    onVoiceStudioOpenChange?.(resolved);
  };

  const isVoiceFeedbackEnabled =
    !voiceSnapshot.config.isMuted && voiceSnapshot.config.voiceEnabled !== false;

  const handleSubmit = async (e?: React.FormEvent, directText?: string) => {
    if (e) e.preventDefault();
    const textToSubmit = (directText || livePromptText).trim();
    if (!textToSubmit) return;
    await submitCommand(textToSubmit, {
      fromVoice: Boolean(directText),
      source: directText ? 'voice' : 'execute_button'
    });
  };

  const {
    config,
    playbackStatus,
    voiceAgentState,
    activeSpeakingVoice,
    switchingToVoice,
    lastError
  } = voiceSnapshot;
  const selectedVoiceLabel =
    config.selectedVoice === 'female'
      ? 'Female Voice'
      : config.selectedVoice === 'trinex'
      ? 'TRINEX Male Voice'
      : 'Select Voice';

  const quickActions = [
    { label: 'Open YouTube', command: 'Open YouTube' },
    { label: 'Open GitHub', command: 'Open GitHub' },
    { label: 'Inspect Project', command: 'Inspect project' },
    { label: 'System Diagnostics', command: 'List running processes' }
  ];

  // Mutually exclusive playback state indicator (never female & male simultaneously)
  const renderStatusPill = () => {
    if (switchingToVoice || playbackStatus === 'switching') {
      const targetLabel = switchingToVoice === 'female' ? 'Female Voice' : 'TRINEX Male';
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
          Switching to {targetLabel}...
        </span>
      );
    }

    if (
      (playbackStatus === 'speaking' || playbackStatus === 'loading') &&
      activeSpeakingVoice === 'female'
    ) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-pink-500/15 text-pink-300 border border-pink-500/30">
          <span className="w-2 h-2 rounded-full bg-pink-400 animate-ping" />
          Female Speaking
        </span>
      );
    }

    if (
      (playbackStatus === 'speaking' || playbackStatus === 'loading') &&
      activeSpeakingVoice === 'trinex'
    ) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
          TRINEX Speaking
        </span>
      );
    }

    if (isListening || playbackStatus === 'listening') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          Listening
        </span>
      );
    }

    if (playbackStatus === 'muted' || config.isMuted || config.voiceEnabled === false) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-slate-500/15 text-slate-400 border border-slate-600/40">
          <span className="w-2 h-2 rounded-full bg-slate-500" />
          Muted
        </span>
      );
    }

    if (playbackStatus === 'error' || voiceAgentState === 'ERROR' || micError) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-rose-500/15 text-rose-300 border border-rose-500/40">
          <span className="w-2 h-2 rounded-full bg-rose-400" />
          Error
        </span>
      );
    }

    if (playbackStatus === 'stopped' || voiceAgentState === 'INTERRUPTED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-rose-500/15 text-rose-300 border border-rose-500/30">
          <span className="w-2 h-2 rounded-full bg-rose-400" />
          Interrupted
        </span>
      );
    }

    if (voiceAgentState === 'PROCESSING' || playbackStatus === 'loading') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
          Processing
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-surface-elevated text-slate-300 border border-border">
        <span className="w-2 h-2 rounded-full bg-emerald-500" />
        Ready
      </span>
    );
  };

  return (
    <div className="page-scroll-container">
      <div className="page-inner-container space-y-5 sm:space-y-7">
        {/* Greeting & AI Orb Section */}
        <div className="text-center space-y-2.5 pt-1 sm:pt-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] sm:text-xs font-mono text-emerald-300 max-w-full">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-pulse shrink-0" />
            <span className="truncate">TRINEX OS • Voice-First Automation Platform</span>
          </div>

          <h1 className="responsive-hero-heading font-bold tracking-tight text-white px-2">
            Meet{' '}
            <span className="bg-gradient-to-r from-emerald-400 via-cyan-300 to-teal-300 bg-clip-text text-transparent">
              TRINEX
            </span>
            . One Voice Across Every Device.
          </h1>

          <div className="py-2 sm:py-4 flex flex-col items-center justify-center overflow-hidden gap-3">
            <div className="sm:hidden">
              <AiOrb
                state={
                  playbackStatus === 'speaking'
                    ? 'executing'
                    : isListening
                    ? 'listening'
                    : orbState
                }
                size="md"
                onClick={triggerMicListen}
              />
            </div>
            <div className="hidden sm:block">
              <AiOrb
                state={
                  playbackStatus === 'speaking'
                    ? 'executing'
                    : isListening
                    ? 'listening'
                    : orbState
                }
                size="lg"
                onClick={triggerMicListen}
              />
            </div>

            {/* Live Audio Waveform Spectrum */}
            <div
              className="flex items-center justify-center gap-1 h-7 px-4 py-1.5 rounded-full bg-surface/80 border border-border/80"
              aria-label="Live audio waveform"
            >
              {Array.from({ length: 20 }, (_, idx) => {
                const centerWeight = 1 - Math.abs(idx - 9.5) / 11;
                const speakingPulse = playbackStatus === 'speaking' ? 48 + ((idx * 17) % 35) : 0;
                const effective = Math.max(audioLevel, speakingPulse);
                const active = effective > idx * 4;
                const heightPx = active
                  ? Math.max(4, Math.min(20, Math.round((effective / 100) * 20 * centerWeight + 4)))
                  : 3;
                return (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all duration-75 ${
                      playbackStatus === 'speaking'
                        ? 'bg-cyan-400'
                        : active
                        ? 'bg-emerald-400'
                        : 'bg-slate-700/70'
                    }`}
                    style={{ height: `${heightPx}px` }}
                  />
                );
              })}
            </div>
          </div>
        </div>

        {/* Prominent Command Input Form & Live Hands-Free Status */}
        <div className="w-full max-w-3xl mx-auto space-y-3">
          {/* Intelligent Time-Based Greeting Card */}
          {sessionGreeting && (
            <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-surface-elevated via-surface to-emerald-950/30 border border-cyan-500/30 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-cyan-300 uppercase tracking-wider">
                  <span>TRINEX AI &bull; {sessionGreeting.period}</span>
                  <span className="text-slate-600">|</span>
                  <span className="text-slate-400">
                    {sessionGreeting.timeZone} &middot; {sessionGreeting.formattedTime}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-white font-medium break-words">
                  {sessionGreeting.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void playSessionGreeting()}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 shrink-0 transition"
                title={
                  greetingAudioBlocked
                    ? 'Browser paused autoplay — click to enable and hear greeting'
                    : 'Play TRINEX greeting'
                }
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{greetingAudioBlocked ? 'Start Voice' : 'Replay Greeting'}</span>
              </button>
            </div>
          )}

          {/* First-Time Voice Selection Prompt */}
          {!config.hasCompletedVoiceSetup && (
            <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-950/60 via-surface-elevated to-cyan-950/60 border border-emerald-500/40 shadow-xl space-y-3">
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-mono uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Voice Preference Setup</span>
                </div>
                <p className="text-sm text-white font-medium break-words">
                  {VOICE_ONBOARDING_PROMPT}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void selectVoiceProfile('female')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-semibold transition flex items-center justify-center gap-2"
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Female Voice</span>
                </button>
                <button
                  type="button"
                  onClick={() => void selectVoiceProfile('trinex')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-xs font-semibold transition flex items-center justify-center gap-2"
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>TRINEX Male Voice</span>
                </button>
              </div>
            </div>
          )}

          {/* Voice Selection, Studio Trigger & Single-Playback Status Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 sm:px-4 py-2.5 rounded-xl bg-surface border border-border/80">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-[11px] text-slate-400 font-mono">Voice:</span>
              <span className="text-xs font-semibold text-white">{selectedVoiceLabel}</span>
              {renderStatusPill()}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void selectVoiceProfile('female')}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-[11px] font-medium border transition ${
                  config.selectedVoice === 'female'
                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/50'
                    : 'bg-surface-elevated text-slate-400 border-border hover:text-white'
                }`}
              >
                Female
              </button>
              <button
                type="button"
                onClick={() => void selectVoiceProfile('trinex')}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-[11px] font-medium border transition ${
                  config.selectedVoice === 'trinex'
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                    : 'bg-surface-elevated text-slate-400 border-border hover:text-white'
                }`}
              >
                TRINEX Male
              </button>

              <button
                type="button"
                onClick={() => setShowVoiceStudio((prev) => !prev)}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-[11px] font-medium border transition inline-flex items-center gap-1.5 ${
                  showVoiceStudio
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                    : 'bg-surface-elevated text-slate-300 border-border hover:text-white'
                }`}
              >
                <Sliders className="w-3 h-3" />
                <span>Voice Studio</span>
              </button>

              {(playbackStatus === 'speaking' || playbackStatus === 'loading') && (
                <button
                  type="button"
                  onClick={() => void stopSpeaking()}
                  className="min-h-[36px] px-3 py-1 rounded-lg text-[11px] font-medium bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30 transition flex items-center gap-1"
                  title="Stop current speech immediately"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              )}
            </div>
          </div>

          {showVoiceStudio && <VoiceStudioPanel voiceAgent={voiceAgent} compact />}

          {(micError || lastError) && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-[11px] text-rose-200">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="break-words">{micError || lastError}</span>
              </div>
              <button
                type="button"
                onClick={() => void restartVoiceSession()}
                className="min-h-[36px] px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 font-mono text-[11px] inline-flex items-center justify-center gap-1.5 shrink-0 transition"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restart Voice</span>
              </button>
            </div>
          )}

          {/* Hands-Free Adaptive VAD Live Status Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl bg-surface border border-border/80 shadow-inner">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                {isHandsFree ? (
                  <>
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full ${
                        isListening ? 'bg-cyan-400' : 'bg-emerald-400'
                      } opacity-75`}
                    />
                    <span
                      className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                        isListening ? 'bg-cyan-400' : 'bg-emerald-500'
                      }`}
                    />
                  </>
                ) : (
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-slate-500" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-mono font-medium text-slate-200 break-words">
                  {isPushToTalkActive ? (
                    <span className="text-cyan-300 font-semibold">
                      Push-to-Talk Recording... Release or tap Stop to send
                    </span>
                  ) : isHandsFree ? (
                    isListening ? (
                      <span className="text-cyan-300 font-semibold flex items-center gap-1.5">
                        <Radio className="w-3.5 h-3.5 animate-pulse text-cyan-400 shrink-0" />
                        <span>Hearing You ({audioLevel}% / VAD {voiceDiagnostics.adaptiveThreshold})</span>
                      </span>
                    ) : (
                      <span>
                        Adaptive VAD Live &bull; Say <strong className="text-emerald-300">"Hey Trinex"</strong> ({voiceDiagnostics.speechRecognitionSupported ? 'Hybrid STT' : 'Cloud STT'})
                      </span>
                    )
                  ) : (
                    <span className="text-slate-400">Hands-Free Paused — Tap Hold-to-Talk or type below</span>
                  )}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleHandsFree}
              className={`text-[10px] font-mono px-2.5 py-1.5 rounded-lg border transition self-start sm:self-auto shrink-0 ${
                isHandsFree
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-surface-elevated text-slate-400 border-border hover:text-white'
              }`}
            >
              {isHandsFree ? 'HANDS-FREE ON' : 'PAUSED'}
            </button>
          </div>

          {/* Command Input Form */}
          <form onSubmit={handleSubmit} className="relative group">
            <div className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-emerald-500/25 to-cyan-500/25 blur-lg transition duration-300 group-hover:opacity-100 opacity-60 pointer-events-none" />

            <div
              className={`relative flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-0 bg-surface-elevated border rounded-2xl p-2 shadow-2xl transition-all ${
                isListening
                  ? 'border-cyan-400 shadow-cyan-500/20'
                  : 'border-border-light focus-within:border-emerald-400'
              }`}
            >
              <input
                type="text"
                value={livePromptText}
                onChange={(e) => setLivePromptText(e.target.value)}
                placeholder="Say 'Hey Trinex, open YouTube' or 'VS Code open karo'..."
                className="w-full sm:flex-1 min-w-0 bg-transparent px-3 sm:px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none"
                disabled={isSubmitting}
              />

              <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0 border-t border-border/40 sm:border-t-0 pt-1.5 sm:pt-0">
                <button
                  type="button"
                  onClick={() => void toggleMute()}
                  className="min-w-[40px] min-h-[40px] p-2 rounded-xl text-slate-400 hover:text-slate-100 transition flex items-center justify-center"
                  title={isVoiceFeedbackEnabled ? 'Mute AI voice output' : 'Unmute AI voice output'}
                  aria-label={isVoiceFeedbackEnabled ? 'Mute voice output' : 'Unmute voice output'}
                >
                  {isVoiceFeedbackEnabled ? (
                    <Volume2 className="w-4 h-4 text-cyan-400" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-500" />
                  )}
                </button>

                {/* Manual Push-to-Talk Fallback Button (mobile + desktop reliable) */}
                <button
                  type="button"
                  onClick={() => {
                    if (isPushToTalkActive) {
                      stopPushToTalk();
                    } else {
                      void startPushToTalk();
                    }
                  }}
                  className={`min-h-[40px] px-2.5 py-2 rounded-xl text-[11px] font-mono flex items-center gap-1.5 border transition ${
                    isPushToTalkActive
                      ? 'bg-rose-500/25 text-rose-200 border-rose-400/60 animate-pulse'
                      : 'bg-surface text-slate-300 border-border hover:border-cyan-400/50 hover:text-white'
                  }`}
                  title="Manual Push-to-Talk (Tap to record, tap again to send)"
                >
                  <Hand className="w-3.5 h-3.5" />
                  <span>{isPushToTalkActive ? 'Send PTT' : 'PTT'}</span>
                </button>

                {/* Microphone Listen / Interrupt Button */}
                <button
                  type="button"
                  onClick={triggerMicListen}
                  className={`min-w-[40px] min-h-[40px] p-2.5 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
                    isListening
                      ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 animate-pulse'
                      : isHandsFree
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-surface'
                  }`}
                  title={isHandsFree ? 'Mic live (Click to interrupt TTS & listen)' : 'Enable voice listening'}
                  aria-label="Toggle microphone listening"
                >
                  {isListening ? (
                    <Radio className="w-4 h-4 text-cyan-400 animate-ping" />
                  ) : isHandsFree ? (
                    <Mic className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <MicOff className="w-4 h-4 text-slate-500" />
                  )}
                </button>

                <button
                  type="submit"
                  disabled={!livePromptText.trim() || isSubmitting}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 disabled:opacity-40 text-white font-medium text-xs flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all"
                >
                  <span>Execute</span>
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </form>

          {/* Live Voice Status & Execution Verification Bar */}
          {(voiceFeedbackText || lastCommandResult) && (
            <div className="space-y-2">
              {voiceFeedbackText && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-surface border border-border text-[11px] text-slate-200">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isListening ? 'bg-cyan-400 animate-ping' : 'bg-emerald-400'
                    }`}
                  />
                  <span className="flex-1 min-w-0 font-mono truncate">{voiceFeedbackText}</span>
                </div>
              )}

              {lastCommandResult && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface/80 border border-border/80 text-[11px] font-mono">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <CheckCircle2
                      className={`w-3.5 h-3.5 shrink-0 ${
                        lastCommandResult.verificationEvidence.verified
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }`}
                    />
                    <span className="text-slate-300">
                      Intent: <strong className="text-cyan-300">{lastCommandResult.intent}</strong>
                    </span>
                    <span className="text-slate-500">|</span>
                    <span className="text-slate-300">
                      Status: <strong className="text-white">{lastCommandResult.status}</strong>
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400 truncate">
                    {lastCommandResult.verificationEvidence.method}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* System Health, Connected Integrations & Quick Actions */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="glass-panel rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-white">
              <span className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                <span>System Health</span>
              </span>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  backendStatus === 'online'
                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                }`}
              >
                {backendStatus.toUpperCase()}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 space-y-1 font-mono">
              <div>Mode: {executionMode === 'local_desktop' ? 'Windows Desktop' : 'Cloud Global'}</div>
              <div>
                Circuit Breaker:{' '}
                <span className={isEmergencyStopActive ? 'text-rose-400' : 'text-emerald-400'}>
                  {isEmergencyStopActive ? 'STOPPED' : 'ARMED'}
                </span>
              </div>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-white">
              <span className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <span>Connected Integrations</span>
              </span>
              {onNavigateSection && (
                <button
                  type="button"
                  onClick={() => onNavigateSection('integrations')}
                  className="text-[10px] font-mono text-cyan-300 hover:underline"
                >
                  Open Hub
                </button>
              )}
            </div>
            <div className="text-[11px] text-slate-400 space-y-1 font-mono">
              <div>Verified Tools: {registeredToolsCount}</div>
              <div>Discovered Apps: {discoveredAppsCount}</div>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-white">
              <span className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-emerald-400" />
                <span>Quick Actions</span>
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickActions.map((qa) => (
                <button
                  key={qa.label}
                  type="button"
                  onClick={() => void submitCommand(qa.command, { source: 'ui_action' })}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-surface-elevated hover:bg-emerald-500/15 border border-border hover:border-emerald-500/40 text-[11px] text-slate-200 transition"
                >
                  {qa.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Recent Missions Feed */}
        <div className="glass-panel rounded-2xl p-4 sm:p-6 border border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Recent Missions</span>
            </h3>
            <span className="text-xs text-slate-400">{recentMissions.length} active or recorded</span>
          </div>

          {recentMissions.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs">
              No missions yet. Say <strong className="text-cyan-300">"Hey Trinex, open YouTube"</strong> or use Quick Actions above.
            </div>
          ) : (
            <div className="space-y-3">
              {recentMissions.slice(0, 5).map((mission) => (
                <div
                  key={mission.id}
                  onClick={() => onSelectMission(mission)}
                  className="p-3.5 rounded-xl bg-surface hover:bg-surface-elevated border border-border/60 hover:border-border-light cursor-pointer transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-white break-words">
                        {mission.userPrompt}
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded font-mono font-medium shrink-0 ${
                          mission.status === 'completed'
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : mission.status === 'executing'
                            ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20'
                            : mission.status === 'awaiting_approval'
                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                        }`}
                      >
                        {mission.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 break-words">
                      {mission.interpretedIntent}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right text-[11px] text-slate-500 font-mono">
                      {mission.steps.filter((s) => s.status === 'completed').length}/
                      {mission.steps.length} steps
                    </div>
                    {onDeleteMission && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteMission(mission.id);
                        }}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500 hover:text-rose-400 p-1.5 rounded-lg hover:bg-rose-500/10 transition"
                        title="Delete Mission"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

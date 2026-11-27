import React from 'react';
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
  RotateCcw
} from 'lucide-react';
import { AiOrb } from '../components/AiOrb';
import { OrbState, Mission } from '@deskpilot/shared-types';
import { VOICE_ONBOARDING_PROMPT } from '@deskpilot/voice-engine';
import { GlobalVoiceAgentState } from '../hooks/useGlobalVoiceAgent';

interface CommandCenterProps {
  orbState: OrbState;
  recentMissions: Mission[];
  voiceAgent: GlobalVoiceAgentState;
  onDirectLaunchApp: (appName: string) => Promise<void>;
  onSelectMission: (mission: Mission) => void;
  onDeleteMission?: (id: string) => Promise<void>;
}

export const CommandCenter: React.FC<CommandCenterProps> = ({
  orbState,
  recentMissions,
  voiceAgent,
  onSelectMission,
  onDeleteMission
}) => {
  const {
    voiceSnapshot,
    isListening,
    isHandsFree,
    audioLevel,
    livePromptText,
    setLivePromptText,
    voiceFeedbackText,
    micError,
    sessionGreeting,
    greetingAudioBlocked,
    isSubmitting,
    toggleHandsFree,
    selectVoiceProfile,
    stopSpeaking,
    toggleMute,
    triggerMicListen,
    playSessionGreeting,
    restartVoiceSession,
    submitCommand
  } = voiceAgent;

  const isVoiceFeedbackEnabled =
    !voiceSnapshot.config.isMuted && voiceSnapshot.config.voiceEnabled !== false;

  const handleSubmit = async (e?: React.FormEvent, directText?: string) => {
    if (e) e.preventDefault();
    const textToSubmit = (directText || livePromptText).trim();
    if (!textToSubmit) return;
    await submitCommand(textToSubmit, { fromVoice: Boolean(directText) });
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
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-gray-500/15 text-gray-400 border border-gray-600/40">
          <span className="w-2 h-2 rounded-full bg-gray-500" />
          Stopped / Muted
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
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-violet-500/15 text-violet-300 border border-violet-500/30">
          <span className="w-2 h-2 rounded-full bg-violet-400 animate-ping" />
          Processing
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-surface-elevated text-gray-300 border border-border">
        <span className="w-2 h-2 rounded-full bg-emerald-500" />
        Idle
      </span>
    );
  };

  return (
    <div className="page-scroll-container">
      <div className="page-inner-container space-y-6 sm:space-y-8">
        {/* Greeting & AI Orb Section */}
        <div className="text-center space-y-3 pt-1 sm:pt-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-[11px] sm:text-xs font-mono text-cyan-300 max-w-full">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-pulse shrink-0" />
            <span className="truncate">TRINEX • Always-Listening Desktop Voice Agent</span>
          </div>

          <h1 className="responsive-hero-heading font-bold tracking-tight text-white px-2">
            Meet{' '}
            <span className="bg-gradient-to-r from-violet-400 via-cyan-300 to-indigo-400 bg-clip-text text-transparent">
              TRINEX
            </span>
            . Your Digital World, In One Voice.
          </h1>

          <div className="py-3 sm:py-6 flex justify-center overflow-hidden">
            <AiOrb
              state={
                playbackStatus === 'speaking'
                  ? 'executing'
                  : isListening
                  ? 'listening'
                  : orbState
              }
              size="lg"
            />
          </div>
        </div>

        {/* Prominent Command Input Form & Live Hands-Free Status */}
        <div className="w-full max-w-2xl mx-auto space-y-3">
          {/* Intelligent Time-Based Greeting Card */}
          {sessionGreeting && (
            <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-surface-elevated via-surface to-cyan-950/30 border border-cyan-500/30 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-cyan-300 uppercase tracking-wider">
                  <span>TRINEX AI &bull; {sessionGreeting.period}</span>
                  <span className="text-gray-600">|</span>
                  <span className="text-gray-400">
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
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 shrink-0 transition"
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
            <div className="p-4 rounded-2xl bg-gradient-to-r from-violet-950/70 via-surface-elevated to-cyan-950/60 border border-cyan-500/40 shadow-xl space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-mono uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Voice Preference Setup</span>
                  </div>
                  <p className="text-sm text-white font-medium break-words">
                    {VOICE_ONBOARDING_PROMPT}
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void selectVoiceProfile('female')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-pink-500/20 hover:bg-pink-500/30 border border-pink-400/50 text-pink-200 text-xs font-semibold transition flex items-center justify-center gap-2"
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Female Voice</span>
                </button>
                <button
                  type="button"
                  onClick={() => void selectVoiceProfile('trinex')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-semibold transition flex items-center justify-center gap-2"
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>TRINEX Male Voice</span>
                </button>
              </div>
            </div>
          )}

          {/* Voice Selection & Single-Playback Status Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 sm:px-4 py-2.5 rounded-xl bg-surface border border-border/80">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-[11px] text-gray-400 font-mono">Active Voice:</span>
              <span className="text-xs font-semibold text-white">{selectedVoiceLabel}</span>
              {renderStatusPill()}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void selectVoiceProfile('female')}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-[11px] font-medium border transition ${
                  config.selectedVoice === 'female'
                    ? 'bg-pink-500/20 text-pink-200 border-pink-500/50'
                    : 'bg-surface-elevated text-gray-400 border-border hover:text-white'
                }`}
                title={`Select Female Voice (${config.femaleVoiceId})`}
              >
                Female
              </button>
              <button
                type="button"
                onClick={() => void selectVoiceProfile('trinex')}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-[11px] font-medium border transition ${
                  config.selectedVoice === 'trinex'
                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/50'
                    : 'bg-surface-elevated text-gray-400 border-border hover:text-white'
                }`}
                title={`Select TRINEX Male Voice (${config.trinexVoiceId})`}
              >
                TRINEX Male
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

          {(micError || lastError) && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-[11px] text-rose-200">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="break-words">{micError || lastError}</span>
              </div>
              <button
                type="button"
                onClick={() => void restartVoiceSession()}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 font-mono text-[11px] inline-flex items-center justify-center gap-1.5 shrink-0 transition"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restart Voice</span>
              </button>
            </div>
          )}

          {config.selectedVoice === 'trinex' && !config.trinexCustomVoiceConfigured && (
            <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span className="break-words">
                TRINEX Male is active via local TTS voice ({config.trinexVoiceId}). Configure{' '}
                <code className="font-mono text-amber-300">TRINEX_VOICE_ID</code> or cloud TTS keys in{' '}
                <code>.env</code> for a custom neural TRINEX voice.
              </span>
            </div>
          )}

          {/* Hands-Free Wake Word Live Status Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl bg-surface border border-border/80 shadow-inner">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                {isHandsFree ? (
                  <>
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full ${
                        audioLevel > 10 ? 'bg-cyan-400' : 'bg-emerald-400'
                      } opacity-75`}
                    />
                    <span
                      className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                        audioLevel > 10 ? 'bg-cyan-400' : 'bg-emerald-500'
                      }`}
                    />
                  </>
                ) : (
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-gray-500" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-mono font-medium text-gray-200 break-words">
                  {isHandsFree ? (
                    audioLevel > 10 ? (
                      <span className="text-cyan-300 font-semibold flex items-center gap-1.5">
                        <Radio className="w-3.5 h-3.5 animate-pulse text-cyan-400 shrink-0" />
                        <span>TRINEX Hearing You... ({audioLevel}%)</span>
                      </span>
                    ) : (
                      <span>
                        TRINEX Live • Say <strong className="text-cyan-300">"Hey Trinex"</strong> anytime
                      </span>
                    )
                  ) : (
                    <span className="text-gray-400">Hands-Free Paused (Click to enable)</span>
                  )}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
              {isHandsFree && (
                <div className="flex items-center gap-0.5 h-3 w-16 px-1">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((bar) => {
                    const threshold = bar * 11;
                    const isActive = audioLevel >= threshold;
                    return (
                      <span
                        key={bar}
                        className={`flex-1 rounded-full transition-all duration-75 ${
                          isActive ? 'bg-cyan-400 shadow-sm shadow-cyan-400' : 'bg-gray-700/60'
                        }`}
                        style={{
                          height: isActive
                            ? `${Math.max(4, Math.min(12, (audioLevel / 100) * 12))}px`
                            : '3px'
                        }}
                      />
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={toggleHandsFree}
                className={`text-[10px] font-mono px-2.5 py-1 rounded border transition ${
                  isHandsFree
                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                    : 'bg-surface-elevated text-gray-400 border-border hover:text-white'
                }`}
              >
                {isHandsFree ? 'HANDS-FREE ON' : 'PAUSED'}
              </button>
            </div>
          </div>

          {/* Command Form */}
          <form onSubmit={handleSubmit} className="relative group">
            <div className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-violet-600/30 to-cyan-500/30 blur-lg transition duration-300 group-hover:opacity-100 opacity-60 pointer-events-none" />

            <div
              className={`relative flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-0 bg-surface-elevated border rounded-2xl p-2 shadow-2xl transition-all ${
                isListening
                  ? 'border-accent-cyan shadow-cyan-500/20'
                  : 'border-border-light focus-within:border-accent-violet'
              }`}
            >
              <input
                type="text"
                value={livePromptText}
                onChange={(e) => setLivePromptText(e.target.value)}
                placeholder="Say 'Hey Trinex, open VS Code' or 'Mission Control kholo'..."
                className="w-full sm:flex-1 min-w-0 bg-transparent px-3 sm:px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none"
                disabled={isSubmitting}
              />

              <div className="flex items-center justify-end gap-1.5 shrink-0 border-t border-border/40 sm:border-t-0 pt-1.5 sm:pt-0">
                {/* Voice Feedback Audio Mute Toggle */}
                <button
                  type="button"
                  onClick={() => void toggleMute()}
                  className="min-w-[40px] min-h-[40px] p-2 rounded-xl text-gray-400 hover:text-gray-200 transition flex items-center justify-center"
                  title={
                    isVoiceFeedbackEnabled
                      ? 'Mute AI voice output & chimes'
                      : 'Enable AI voice output & chimes'
                  }
                >
                  {isVoiceFeedbackEnabled ? (
                    <Volume2 className="w-4 h-4 text-accent-cyan" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-gray-500" />
                  )}
                </button>

                {/* Hands-Free Voice Agent Auto-Listen Toggle */}
                <button
                  type="button"
                  onClick={toggleHandsFree}
                  className={`min-h-[40px] px-2.5 py-2 rounded-xl text-xs flex items-center gap-1.5 transition ${
                    isHandsFree
                      ? 'bg-violet-500/25 text-violet-300 border border-violet-500/50 shadow-sm shadow-violet-500/20'
                      : 'text-gray-400 hover:text-gray-200 hover:bg-surface'
                  }`}
                  title={
                    isHandsFree
                      ? 'Hands-Free Wake Word is ACTIVE: Say "Hey Trinex" anytime (Click to pause)'
                      : 'Hands-Free is PAUSED: Click to enable always-on wake word'
                  }
                >
                  <Sparkles className={`w-3.5 h-3.5 ${isHandsFree ? 'text-cyan-400 animate-pulse' : ''}`} />
                  <span className="hidden sm:inline text-[11px] font-mono">
                    {isHandsFree ? 'Hands-Free' : 'Paused'}
                  </span>
                </button>

                {/* Microphone Push-to-Talk / Interruption Button */}
                <button
                  type="button"
                  onClick={triggerMicListen}
                  className={`min-w-[40px] min-h-[40px] p-2.5 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
                    isListening
                      ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 animate-pulse'
                      : isHandsFree
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20'
                      : 'text-gray-400 hover:text-gray-200 hover:bg-surface'
                  }`}
                  title={
                    isListening
                      ? 'Hearing Speech... (Auto-executes on pause)'
                      : isHandsFree
                      ? 'Microphone is Live & Always Listening (Click to interrupt TTS & listen)'
                      : 'Click to start voice listening'
                  }
                >
                  {isListening ? (
                    <>
                      <Radio className="w-4 h-4 text-cyan-400 animate-ping" />
                      <span className="text-[10px] font-mono text-cyan-300">
                        {audioLevel > 5 ? `${audioLevel}%` : 'Hearing...'}
                      </span>
                    </>
                  ) : isHandsFree ? (
                    <Mic className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <MicOff className="w-4 h-4 text-gray-500" />
                  )}
                </button>

                <button
                  type="submit"
                  disabled={!livePromptText.trim() || isSubmitting}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-40 text-white font-medium text-xs flex items-center gap-1.5 shadow-md shadow-violet-600/20 transition-all"
                >
                  <span>Execute</span>
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </form>

          {/* Live Voice Status Indicator Bar */}
          {voiceFeedbackText && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border text-[11px] text-gray-300 animate-fade-in">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isListening ? 'bg-cyan-400 animate-ping' : 'bg-emerald-400'
                }`}
              />
              <span className="flex-1 min-w-0 font-mono truncate">{voiceFeedbackText}</span>
            </div>
          )}
        </div>

        {/* Recent Missions Feed */}
        <div className="glass-panel rounded-2xl p-4 sm:p-6 border border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-accent-violet shrink-0" />
              <span>Recent Missions</span>
            </h3>
            <span className="text-xs text-gray-400">{recentMissions.length} active or recorded</span>
          </div>

          {recentMissions.length === 0 ? (
            <div className="text-center py-8 text-gray-500 text-xs">
              No missions yet. Say <strong className="text-cyan-300">"Hey Trinex, open VS Code"</strong> or speak any command.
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
                    <p className="text-[11px] text-gray-400 break-words">
                      {mission.interpretedIntent}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right text-[11px] text-gray-500 font-mono">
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
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center text-gray-500 hover:text-rose-400 p-1.5 rounded-lg hover:bg-rose-500/10 transition"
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

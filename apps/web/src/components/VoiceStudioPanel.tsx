import React, { useState } from 'react';
import {
  Volume2,
  Mic,
  Play,
  Square,
  Sliders,
  Activity,
  Radio,
  VolumeX,
  Headphones,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { VoiceProfileId } from '@deskpilot/shared-types';
import { audioPlaybackManager } from '../services/AudioPlaybackManager';
import { GlobalVoiceAgentState } from '../hooks/useGlobalVoiceAgent';

interface VoiceStudioPanelProps {
  voiceAgent: GlobalVoiceAgentState;
  compact?: boolean;
}

export const VoiceStudioPanel: React.FC<VoiceStudioPanelProps> = ({
  voiceAgent,
  compact = false
}) => {
  const {
    voiceSnapshot,
    isListening,
    isHandsFree,
    audioLevel,
    audioInputDevices,
    voiceDiagnostics,
    selectVoiceProfile,
    selectMicDevice,
    stopSpeaking,
    toggleMute,
    toggleHandsFree
  } = voiceAgent;

  const { config, playbackStatus, activeSpeakingVoice, catalog } = voiceSnapshot;
  const [testPhrase, setTestPhrase] = useState(
    'Namaste! TRINEX Voice Studio calibration complete. All audio channels are clear.'
  );

  const micSensitivity = config.micSensitivity ?? 1.0;
  const speechRate = config.speechRate ?? 1.0;
  const speechVolume = config.speechVolume ?? 1.0;
  const noiseSuppression = config.noiseSuppression ?? true;
  const echoCancellation = config.echoCancellation ?? true;
  const devAvail = voiceDiagnostics.deviceVoiceAvailability;

  const handleLanguageChange = (langCode: string) => {
    void audioPlaybackManager.updatePreferences({ language: langCode });
  };

  const handleSelectVoice = (voice: VoiceProfileId) => {
    void selectVoiceProfile(voice);
  };

  const handleTestVoice = async () => {
    await audioPlaybackManager.unlockAudioOutput();
    const targetVoice = config.selectedVoice || 'female';
    await audioPlaybackManager.speak(testPhrase, {
      voice: targetVoice,
      ignoreMute: true,
      reason: 'voice_studio_test'
    });
  };

  return (
    <div className={`glass-panel rounded-2xl border border-emerald-500/25 ${compact ? 'p-4' : 'p-4 sm:p-6'} space-y-5`}>
      {/* Header + Live Playback & Listening Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>TRINEX Voice Studio</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5 break-words">
            Configure voice persona, adaptive mic sensitivity, speech rate, volume, language, and live audio diagnostics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border ${
              isListening
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : isHandsFree
                ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
                : 'bg-slate-800/80 text-slate-400 border-slate-700'
            }`}
          >
            <Mic className="w-3 h-3" />
            <span>{isListening ? 'Listening Active' : isHandsFree ? 'Mic Armed' : 'Mic Paused'}</span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border ${
              playbackStatus === 'speaking'
                ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/40'
                : playbackStatus === 'muted'
                ? 'bg-slate-800/80 text-slate-400 border-slate-700'
                : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
            }`}
          >
            <Volume2 className="w-3 h-3" />
            <span>
              {playbackStatus === 'speaking'
                ? activeSpeakingVoice === 'female'
                  ? 'Speaking (Female)'
                  : 'Speaking (TRINEX)'
                : `Playback: ${playbackStatus}`}
            </span>
          </span>
        </div>
      </div>

      {/* Voice Profile Selection */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => handleSelectVoice('female')}
          className={`p-3.5 rounded-xl border text-left transition min-h-[64px] flex items-center justify-between gap-3 ${
            config.selectedVoice === 'female'
              ? 'bg-cyan-500/15 border-cyan-400/60 text-white shadow-lg shadow-cyan-500/10'
              : 'bg-surface-elevated/70 border-border hover:border-border-light text-slate-300'
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold flex items-center gap-2">
              <span>Female Voice</span>
              {devAvail.femaleAvailable ? (
                <span className="text-[10px] font-mono text-emerald-400">Ready</span>
              ) : (
                <span className="text-[10px] font-mono text-amber-400">Unavailable</span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">
              {devAvail.femaleVoiceName || config.femaleVoiceId}
            </p>
          </div>
          {config.selectedVoice === 'female' && (
            <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
          )}
        </button>

        <button
          type="button"
          onClick={() => handleSelectVoice('trinex')}
          className={`p-3.5 rounded-xl border text-left transition min-h-[64px] flex items-center justify-between gap-3 ${
            config.selectedVoice === 'trinex'
              ? 'bg-emerald-500/15 border-emerald-400/60 text-white shadow-lg shadow-emerald-500/10'
              : 'bg-surface-elevated/70 border-border hover:border-border-light text-slate-300'
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold flex items-center gap-2">
              <span>TRINEX Male Voice</span>
              {devAvail.trinexMaleAvailable ? (
                <span className="text-[10px] font-mono text-emerald-400">Ready</span>
              ) : (
                <span className="text-[10px] font-mono text-amber-400">Device Fallback</span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">
              {devAvail.trinexVoiceName || config.trinexVoiceId}
            </p>
          </div>
          {config.selectedVoice === 'trinex' && (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
        </button>
      </div>

      {/* Sliders: Mic Sensitivity, Speech Rate, Volume */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-3 rounded-xl bg-surface-elevated/60 border border-border/70 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">Mic Sensitivity</span>
            <span className="font-mono text-emerald-400">{micSensitivity.toFixed(1)}x</span>
          </div>
          <input
            type="range"
            min="0.4"
            max="2.2"
            step="0.1"
            value={micSensitivity}
            onChange={(e) =>
              void audioPlaybackManager.updatePreferences({
                micSensitivity: parseFloat(e.target.value)
              })
            }
            className="w-full accent-emerald-400"
            aria-label="Microphone sensitivity"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-500">
            <span>Noise-Safe</span>
            <span>High Gain</span>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-surface-elevated/60 border border-border/70 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">Speech Rate</span>
            <span className="font-mono text-cyan-400">{speechRate.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min="0.6"
            max="1.8"
            step="0.05"
            value={speechRate}
            onChange={(e) =>
              void audioPlaybackManager.updatePreferences({
                speechRate: parseFloat(e.target.value)
              })
            }
            className="w-full accent-cyan-400"
            aria-label="Speech rate"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-500">
            <span>0.6x Slow</span>
            <span>1.8x Fast</span>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-surface-elevated/60 border border-border/70 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">Voice Volume</span>
            <span className="font-mono text-emerald-400">{Math.round(speechVolume * 100)}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={speechVolume}
            onChange={(e) =>
              void audioPlaybackManager.updatePreferences({
                speechVolume: parseFloat(e.target.value)
              })
            }
            className="w-full accent-emerald-400"
            aria-label="Voice volume"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-500">
            <span>0%</span>
            <span>100%</span>
          </div>
        </div>
      </div>

      {/* Language, Mic Audio Route (Bluetooth/Headset) & DSP Toggles */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="block text-xs text-slate-400">Recognition &amp; Response Language</label>
          <select
            value={config.language || 'en-IN'}
            onChange={(e) => handleLanguageChange(e.target.value)}
            className="w-full min-h-[40px] bg-surface-elevated border border-border text-xs rounded-xl px-3 py-2 text-white focus:outline-none focus:border-emerald-400"
          >
            <option value="en-IN">Hinglish + Indian English (en-IN)</option>
            <option value="hi-IN">Hindi Devanagari (hi-IN)</option>
            <option value="en-US">International English (en-US)</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs text-slate-400 flex items-center gap-1.5">
            <Headphones className="w-3.5 h-3.5 text-cyan-400" />
            <span>Microphone / Bluetooth Headset Route</span>
          </label>
          <select
            value={config.preferredMicDeviceId || 'default'}
            onChange={(e) => void selectMicDevice(e.target.value)}
            className="w-full min-h-[40px] bg-surface-elevated border border-border text-xs rounded-xl px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
          >
            <option value="default">System Default Microphone / Active Headset</option>
            {audioInputDevices.map((dev) => (
              <option key={dev.deviceId} value={dev.deviceId}>
                {dev.isBluetoothLikely ? `[BT/Headset] ${dev.label}` : dev.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* DSP & Listening Controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() =>
            void audioPlaybackManager.updatePreferences({ noiseSuppression: !noiseSuppression })
          }
          className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
            noiseSuppression
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
              : 'bg-surface-elevated text-slate-400 border-border'
          }`}
        >
          Noise Suppression: {noiseSuppression ? 'ON' : 'OFF'}
        </button>

        <button
          type="button"
          onClick={() =>
            void audioPlaybackManager.updatePreferences({ echoCancellation: !echoCancellation })
          }
          className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
            echoCancellation
              ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
              : 'bg-surface-elevated text-slate-400 border-border'
          }`}
        >
          Echo Cancellation: {echoCancellation ? 'ON' : 'OFF'}
        </button>

        <button
          type="button"
          onClick={toggleHandsFree}
          className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium border transition inline-flex items-center gap-1.5 ${
            isHandsFree
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
              : 'bg-surface-elevated text-slate-400 border-border'
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          <span>Continuous Listening: {isHandsFree ? 'ON' : 'OFF'}</span>
        </button>

        <button
          type="button"
          onClick={() => void toggleMute()}
          className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium border bg-surface-elevated border-border text-slate-200 hover:border-border-light transition inline-flex items-center gap-1.5"
        >
          {config.isMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 text-cyan-400" />}
          <span>{config.isMuted ? 'Unmute Output' : 'Mute Output'}</span>
        </button>
      </div>

      {/* Voice Testing Bar */}
      <div className="p-3.5 rounded-xl bg-surface-elevated/70 border border-border/80 space-y-2.5">
        <div className="text-xs font-medium text-slate-300">Voice Test &amp; Calibration</div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={testPhrase}
            onChange={(e) => setTestPhrase(e.target.value)}
            className="flex-1 min-w-0 min-h-[40px] bg-background/80 border border-border rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
            placeholder="Enter phrase to test active voice..."
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleTestVoice()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Test Voice</span>
            </button>
            {playbackStatus === 'speaking' && (
              <button
                type="button"
                onClick={() => void stopSpeaking()}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Honest Audio Diagnostics Grid */}
      <div className="p-3.5 rounded-xl bg-background/70 border border-border/80 space-y-2.5">
        <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
          <span className="flex items-center gap-1.5 uppercase tracking-wider text-cyan-300">
            <Activity className="w-3.5 h-3.5" />
            <span>Live Audio Diagnostics</span>
          </span>
          <span>Input Level: {audioLevel}%</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[10px] font-mono">
          <div className="p-2 rounded-lg bg-surface border border-border/60">
            <div className="text-slate-500">WEB SPEECH STT</div>
            <div className={voiceDiagnostics.speechRecognitionSupported ? 'text-emerald-400' : 'text-amber-300'}>
              {voiceDiagnostics.speechRecognitionSupported ? 'Available' : 'Cloud Fallback'}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-surface border border-border/60">
            <div className="text-slate-500">RECORDER MIME</div>
            <div className="text-cyan-300 truncate" title={voiceDiagnostics.selectedMimeType || 'Unavailable'}>
              {voiceDiagnostics.selectedMimeType || 'Unavailable'}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-surface border border-border/60">
            <div className="text-slate-500">AUDIOCONTEXT</div>
            <div className={voiceDiagnostics.audioContextState === 'running' ? 'text-emerald-400' : 'text-amber-300'}>
              {voiceDiagnostics.audioContextState}
              {voiceDiagnostics.sampleRate ? ` (${Math.round(voiceDiagnostics.sampleRate / 1000)}kHz)` : ''}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-surface border border-border/60">
            <div className="text-slate-500">NOISE FLOOR / VAD</div>
            <div className="text-slate-200">
              {voiceDiagnostics.noiseFloor} / {voiceDiagnostics.adaptiveThreshold}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-surface border border-border/60">
            <div className="text-slate-500">MIC PERMISSION</div>
            <div
              className={
                voiceDiagnostics.micPermissionState === 'granted'
                  ? 'text-emerald-400'
                  : voiceDiagnostics.micPermissionState === 'denied'
                  ? 'text-rose-400'
                  : 'text-slate-300'
              }
            >
              {voiceDiagnostics.micPermissionState}
              {voiceDiagnostics.lastErrorCode ? ` (${voiceDiagnostics.lastErrorCode})` : ''}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-surface border border-border/60">
            <div className="text-slate-500">TTS PROVIDER</div>
            <div className="text-emerald-300 truncate">
              {catalog?.activeProvider || config.voiceProvider}
            </div>
          </div>
        </div>

        {!devAvail.speechSynthesisSupported && !catalog?.availableProviders?.some((p) => p !== 'web_speech') && (
          <div className="flex items-start gap-2 text-[11px] text-amber-300 pt-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              Browser Web Speech synthesis is unavailable on this device and no cloud TTS key is configured.
            </span>
          </div>
        )}
      </div>
    </div>
  );
};


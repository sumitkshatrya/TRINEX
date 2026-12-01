import React from 'react';
import { ShieldAlert, Globe, Mic, MicOff, Square, Volume2, Menu } from 'lucide-react';
import { OrbState } from '@deskpilot/shared-types';
import { GlobalVoiceAgentState } from '../hooks/useGlobalVoiceAgent';

interface TopHeaderProps {
  title: string;
  orbState: OrbState;
  isEmergencyStopActive: boolean;
  onEmergencyStopToggle: () => void;
  onOpenMobileMenu?: () => void;
  voiceAgent?: GlobalVoiceAgentState;
  onQuickRun?: (cmd: string) => void;
  executionMode?: 'local_desktop' | 'cloud_global';
  backendStatus?: 'connecting' | 'online' | 'offline';
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  title,
  isEmergencyStopActive,
  onEmergencyStopToggle,
  onOpenMobileMenu,
  voiceAgent,
  executionMode = 'local_desktop',
  backendStatus = 'online'
}) => {
  const voiceSnap = voiceAgent?.voiceSnapshot;
  const activeVoice = voiceSnap?.config.selectedVoice;
  const playbackStatus = voiceSnap?.playbackStatus;
  const speakingVoice = voiceSnap?.activeSpeakingVoice;

  return (
    <header className="min-h-[3.75rem] sm:h-16 border-b border-border bg-surface/50 backdrop-blur-md px-3 sm:px-6 py-2 flex items-center justify-between gap-2 select-none shrink-0">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden min-w-[44px] min-h-[44px] -ml-1 flex items-center justify-center rounded-lg text-gray-300 hover:text-white hover:bg-surface-elevated border border-transparent hover:border-border transition shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
        )}
        <h2 className="text-sm sm:text-base font-semibold text-white tracking-tight truncate">
          {title}
        </h2>
        <span
          className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-mono shrink-0 ${
            backendStatus === 'connecting'
              ? 'text-amber-300'
              : backendStatus === 'offline'
              ? 'text-rose-400'
              : executionMode === 'cloud_global'
              ? 'text-cyan-300'
              : 'text-gray-400'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              backendStatus === 'connecting'
                ? 'bg-amber-400 animate-pulse'
                : backendStatus === 'offline'
                ? 'bg-rose-400'
                : executionMode === 'cloud_global'
                ? 'bg-cyan-400'
                : 'bg-emerald-400'
            }`}
          />
          {backendStatus === 'connecting'
            ? 'Connecting Cloud...'
            : backendStatus === 'offline'
            ? 'Backend Offline'
            : executionMode === 'cloud_global'
            ? 'Global Cloud'
            : 'Windows 11 Local'}
        </span>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Global Live Voice Status & Quick Control (Mobile + Desktop) */}
        {voiceAgent && voiceSnap && (
          <div className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-lg bg-surface-elevated border border-border text-[11px] min-w-0">
            <button
              type="button"
              onClick={voiceAgent.toggleHandsFree}
              className="flex items-center gap-1 sm:gap-1.5 text-slate-200 hover:text-white transition min-h-[32px] px-1"
              title={
                voiceAgent.isHandsFree
                  ? 'Hands-free voice control active across all pages (Click to pause)'
                  : 'Hands-free paused (Click to resume)'
              }
            >
              {voiceAgent.isHandsFree ? (
                <Mic
                  className={`w-3.5 h-3.5 shrink-0 ${
                    voiceAgent.isListening ? 'text-cyan-400 animate-pulse' : 'text-emerald-400'
                  }`}
                />
              ) : (
                <MicOff className="w-3.5 h-3.5 shrink-0 text-gray-500" />
              )}
              <span className="hidden sm:inline font-mono">
                {activeVoice === 'female'
                  ? 'Female'
                  : activeVoice === 'trinex'
                  ? 'TRINEX'
                  : 'Voice Setup'}
              </span>
            </button>

            {(playbackStatus === 'speaking' || playbackStatus === 'loading') && (
              <>
                <span className="text-gray-600 hidden sm:inline">|</span>
                <span className="hidden md:flex items-center gap-1 font-mono text-cyan-300">
                  <Volume2 className="w-3 h-3 animate-pulse" />
                  {speakingVoice === 'female' ? 'Female Speaking' : 'TRINEX Speaking'}
                </span>
                <button
                  type="button"
                  onClick={() => void voiceAgent.stopSpeaking()}
                  className="p-1 rounded text-rose-300 hover:bg-rose-500/20 transition"
                  title="Stop speaking"
                  aria-label="Stop speaking"
                >
                  <Square className="w-3 h-3 fill-current" />
                </button>
              </>
            )}
          </div>
        )}

        {/* Multilingual Support Pill */}
        <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-elevated border border-border text-[11px] text-gray-300">
          <Globe className="w-3.5 h-3.5 text-accent-cyan" />
          <span>Hinglish &middot; English &middot; Hindi</span>
        </div>

        {/* Emergency Stop Button */}
        <button
          type="button"
          onClick={onEmergencyStopToggle}
          className={`min-h-[40px] sm:min-h-[36px] flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold tracking-wide transition-all shadow-md ${
            isEmergencyStopActive
              ? 'bg-rose-600 text-white animate-pulse shadow-rose-600/40'
              : 'bg-rose-500/10 text-rose-400 border border-rose-500/30 hover:bg-rose-500/20'
          }`}
          title="Instantaneous circuit breaker halting all agent operations"
        >
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span className="sm:hidden">{isEmergencyStopActive ? 'STOPPED' : 'STOP'}</span>
          <span className="hidden sm:inline">
            {isEmergencyStopActive ? 'STOPPED (Click to Reset)' : 'Emergency STOP'}
          </span>
        </button>
      </div>
    </header>
  );
};

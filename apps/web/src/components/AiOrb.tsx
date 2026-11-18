import React from 'react';
import { OrbState } from '@deskpilot/shared-types';

interface AiOrbProps {
  state: OrbState;
  size?: 'sm' | 'md' | 'lg';
  onClick?: () => void;
}

export const AiOrb: React.FC<AiOrbProps> = ({ state, size = 'md', onClick }) => {
  const sizeClasses = {
    sm: 'w-16 h-16',
    md: 'w-36 h-36',
    lg: 'w-48 h-48'
  };

  const getOrbTheme = (s: OrbState) => {
    switch (s) {
      case 'idle':
        return {
          glow: 'rgba(139, 92, 246, 0.35)',
          gradient: 'from-violet-600 via-indigo-600 to-cyan-500',
          ring: 'border-violet-500/30',
          label: 'Idle',
          animation: 'animate-pulse-subtle'
        };
      case 'listening':
        return {
          glow: 'rgba(6, 182, 212, 0.6)',
          gradient: 'from-cyan-400 via-teal-500 to-blue-600',
          ring: 'border-cyan-400/60 scale-110 animate-ping',
          label: 'Listening...',
          animation: 'animate-pulse'
        };
      case 'transcribing':
        return {
          glow: 'rgba(59, 130, 246, 0.55)',
          gradient: 'from-blue-400 via-indigo-500 to-cyan-400',
          ring: 'border-blue-400/50 animate-spin-slow',
          label: 'Transcribing Speech',
          animation: 'animate-pulse'
        };
      case 'understanding':
        return {
          glow: 'rgba(168, 85, 247, 0.6)',
          gradient: 'from-purple-500 via-fuchsia-500 to-indigo-600',
          ring: 'border-fuchsia-400/40 animate-spin',
          label: 'Understanding Intent',
          animation: 'animate-pulse'
        };
      case 'planning':
        return {
          glow: 'rgba(234, 179, 8, 0.5)',
          gradient: 'from-amber-400 via-violet-500 to-cyan-400',
          ring: 'border-amber-400/50 animate-spin-slow',
          label: 'Planning Mission Steps',
          animation: 'animate-pulse'
        };
      case 'awaiting_approval':
        return {
          glow: 'rgba(245, 158, 11, 0.8)',
          gradient: 'from-amber-500 via-orange-600 to-rose-500',
          ring: 'border-amber-400 animate-bounce',
          label: 'Awaiting Your Approval',
          animation: 'animate-pulse'
        };
      case 'executing':
        return {
          glow: 'rgba(6, 182, 212, 0.7)',
          gradient: 'from-cyan-400 via-violet-600 to-indigo-700',
          ring: 'border-cyan-300 animate-spin',
          label: 'Executing Step',
          animation: 'animate-pulse'
        };
      case 'verifying':
        return {
          glow: 'rgba(16, 185, 129, 0.65)',
          gradient: 'from-emerald-400 via-teal-500 to-cyan-500',
          ring: 'border-emerald-400/60 animate-pulse',
          label: 'Verifying Outcome',
          animation: 'animate-pulse'
        };
      case 'completed':
        return {
          glow: 'rgba(16, 185, 129, 0.5)',
          gradient: 'from-emerald-400 via-teal-600 to-indigo-600',
          ring: 'border-emerald-500/40',
          label: 'Mission Completed',
          animation: 'animate-pulse-subtle'
        };
      case 'failed':
        return {
          glow: 'rgba(244, 63, 94, 0.7)',
          gradient: 'from-rose-500 via-red-600 to-amber-700',
          ring: 'border-rose-500 animate-pulse',
          label: 'Mission Failed',
          animation: ''
        };
      case 'offline':
      default:
        return {
          glow: 'rgba(107, 114, 128, 0.2)',
          gradient: 'from-gray-600 via-gray-700 to-slate-800',
          ring: 'border-gray-600/30',
          label: 'Agent Offline',
          animation: ''
        };
    }
  };

  const theme = getOrbTheme(state);

  return (
    <div className="flex flex-col items-center justify-center cursor-pointer select-none" onClick={onClick}>
      <div className={`relative flex items-center justify-center ${sizeClasses[size]}`}>
        {/* Outer Aura Glow */}
        <div
          className="absolute inset-0 rounded-full blur-2xl transition-all duration-700"
          style={{ background: theme.glow }}
        />

        {/* Orbit Ring */}
        <div
          className={`absolute -inset-2 rounded-full border border-dashed transition-all duration-500 ${theme.ring}`}
        />

        {/* Core Sphere */}
        <div
          className={`relative w-full h-full rounded-full bg-gradient-to-tr ${theme.gradient} shadow-2xl flex items-center justify-center overflow-hidden transition-all duration-700 ${theme.animation}`}
        >
          {/* Inner Light Reflection */}
          <div className="absolute top-2 left-3 w-1/3 h-1/3 rounded-full bg-white/30 blur-sm pointer-events-none" />
          
          {/* Animated Center Core */}
          <div className="w-1/3 h-1/3 rounded-full bg-white/20 blur-md animate-ping" />
        </div>
      </div>

      {size !== 'sm' && (
        <div className="mt-4 flex items-center gap-2 px-3 py-1 rounded-full bg-surface-elevated/80 border border-border text-xs font-medium text-gray-300 backdrop-blur-md">
          <span className="w-2 h-2 rounded-full animate-ping" style={{ backgroundColor: theme.glow }} />
          <span>{theme.label}</span>
        </div>
      )}
    </div>
  );
};

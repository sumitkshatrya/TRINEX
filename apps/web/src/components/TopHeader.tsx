import React from 'react';
import { ShieldAlert, AlertTriangle, CheckCircle, Globe, Terminal } from 'lucide-react';
import { OrbState } from '@deskpilot/shared-types';

interface TopHeaderProps {
  title: string;
  orbState: OrbState;
  isEmergencyStopActive: boolean;
  onEmergencyStopToggle: () => void;
  onQuickRun?: (cmd: string) => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  title,
  orbState,
  isEmergencyStopActive,
  onEmergencyStopToggle,
  onQuickRun
}) => {
  return (
    <header className="h-16 border-b border-border bg-surface/50 backdrop-blur-md px-6 flex items-center justify-between select-none">
      <div className="flex items-center gap-3">
        <h2 className="text-base font-semibold text-white tracking-tight">{title}</h2>
        <span className="text-xs text-gray-500 font-mono">/ Windows 11</span>
      </div>

      <div className="flex items-center gap-3">
        {/* Multilingual Support Pill */}
        <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-elevated border border-border text-[11px] text-gray-300">
          <Globe className="w-3.5 h-3.5 text-accent-cyan" />
          <span>Hinglish &middot; English &middot; Hindi</span>
        </div>

        {/* Emergency Stop Button */}
        <button
          onClick={onEmergencyStopToggle}
          className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold tracking-wide transition-all shadow-md ${
            isEmergencyStopActive
              ? 'bg-rose-600 text-white animate-pulse shadow-rose-600/40'
              : 'bg-rose-500/10 text-rose-400 border border-rose-500/30 hover:bg-rose-500/20'
          }`}
          title="Instantaneous circuit breaker halting all agent operations"
        >
          <ShieldAlert className="w-4 h-4" />
          <span>{isEmergencyStopActive ? 'STOPPED (Click to Reset)' : 'Emergency STOP'}</span>
        </button>
      </div>
    </header>
  );
};

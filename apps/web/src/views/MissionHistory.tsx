import React, { useState } from 'react';
import { History, Search, Play, Clock, Trash2 } from 'lucide-react';
import { Mission } from '@deskpilot/shared-types';

interface MissionHistoryProps {
  missions: Mission[];
  onSelectMission: (m: Mission) => void;
  onReplayMission: (id: string) => Promise<void>;
  onDeleteMission?: (id: string) => Promise<void>;
  onClearAllMissions?: () => Promise<void>;
}

export const MissionHistory: React.FC<MissionHistoryProps> = ({
  missions,
  onSelectMission,
  onReplayMission,
  onDeleteMission,
  onClearAllMissions
}) => {
  const [filter, setFilter] = useState<'all' | 'completed' | 'failed' | 'cancelled'>('all');
  const [query, setQuery] = useState('');

  const filtered = missions.filter((m) => {
    const matchesFilter = filter === 'all' || m.status === filter;
    const matchesQuery =
      m.userPrompt.toLowerCase().includes(query.toLowerCase()) ||
      m.interpretedIntent.toLowerCase().includes(query.toLowerCase());
    return matchesFilter && matchesQuery;
  });

  return (
    <div className="page-scroll-container">
      <div className="page-inner-container space-y-6">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="responsive-heading font-semibold text-white flex items-center gap-2">
              <History className="w-5 h-5 text-accent-cyan shrink-0" />
              <span>Mission History &amp; Time Machine</span>
            </h2>
            <p className="text-xs text-gray-400 mt-0.5 break-words">
              Audit past missions, inspect execution outcomes, and safely replay idempotent workflows.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 w-full xl:w-auto shrink-0">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search history..."
                className="w-full sm:w-56 min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg pl-8 pr-3 py-1.5 text-white placeholder-gray-500 focus:outline-none focus:border-accent-violet"
              />
            </div>

            {missions.length > 0 && onClearAllMissions && (
              <button
                type="button"
                onClick={onClearAllMissions}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-surface hover:bg-rose-950/40 border border-border hover:border-rose-800 text-xs text-rose-300 flex items-center justify-center gap-1.5 transition shrink-0"
                title="Clear all mission history"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear History</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {(['all', 'completed', 'failed', 'cancelled'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status)}
              className={`min-h-[36px] text-xs px-3 py-1.5 rounded-lg uppercase font-mono font-medium transition ${
                filter === status
                  ? 'bg-accent-violet/20 text-accent-violet border border-accent-violet/30'
                  : 'bg-surface text-gray-400 hover:text-white border border-border'
              }`}
            >
              {status}
            </button>
          ))}
        </div>

        <div className="glass-panel rounded-xl divide-y divide-border/40 overflow-hidden">
          {filtered.map((m) => (
            <div
              key={m.id}
              onClick={() => onSelectMission(m)}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-elevated/40 cursor-pointer transition select-none"
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-mono text-gray-500 break-all">{m.id}</span>
                  <span
                    className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                      m.status === 'completed'
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : m.status === 'failed'
                        ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                        : 'bg-gray-800 text-gray-400 border-gray-700'
                    }`}
                  >
                    {m.status}
                  </span>
                  <span className="text-xs font-semibold text-white break-words">
                    {m.userPrompt}
                  </span>
                </div>
                <p className="text-xs text-gray-400 break-words">{m.interpretedIntent}</p>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-gray-400 shrink-0">
                <span className="flex items-center gap-1 font-mono text-[11px] text-gray-500">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{new Date(m.createdAt).toLocaleTimeString()}</span>
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onReplayMission(m.id);
                    }}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center p-2 rounded-lg bg-surface hover:bg-accent-violet text-gray-400 hover:text-white transition"
                    title="Re-run Mission"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                  </button>

                  {onDeleteMission && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteMission(m.id);
                      }}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center p-2 rounded-lg bg-surface hover:bg-rose-500/20 text-gray-400 hover:text-rose-400 border border-transparent hover:border-rose-500/30 transition"
                      title="Delete Mission"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}

          {filtered.length === 0 && (
            <div className="p-8 text-center text-xs text-gray-500">
              No missions found matching query.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

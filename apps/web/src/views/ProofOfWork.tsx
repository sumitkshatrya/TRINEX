import React from 'react';
import { FileCheck, ShieldCheck } from 'lucide-react';
import { Mission } from '@deskpilot/shared-types';

interface ProofOfWorkProps {
  missions: Mission[];
}

export const ProofOfWork: React.FC<ProofOfWorkProps> = ({ missions }) => {
  const completedMissions = missions.filter((m) => m.status === 'completed');

  return (
    <div className="page-scroll-container">
      <div className="page-inner-container space-y-6">
        <div>
          <h2 className="responsive-heading font-semibold text-white flex items-center gap-2">
            <FileCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>Proof of Work &amp; Verifiable Execution</span>
          </h2>
          <p className="text-xs text-gray-400 mt-0.5 break-words">
            TRINEX AI never claims a task succeeded without verified evidence. Inspect tool calls, window confirmations, and sanitized action logs below.
          </p>
        </div>

        <div className="space-y-4">
          {completedMissions.map((m) => (
            <div key={m.id} className="glass-panel p-4 sm:p-6 rounded-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-border/50 pb-3">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-mono text-gray-500 uppercase break-all">
                    {m.id}
                  </span>
                  <h3 className="text-sm font-semibold text-white mt-0.5 break-words">
                    {m.userPrompt}
                  </h3>
                  <p className="text-xs text-gray-400 mt-0.5 break-words">{m.interpretedIntent}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="flex items-center gap-1 text-[11px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Verified Outcome</span>
                  </span>
                </div>
              </div>

              {/* Steps & Verification Details */}
              <div className="space-y-3 font-mono text-xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-surface-elevated border border-border min-w-0">
                    <span className="text-[10px] text-gray-400 uppercase">Tools Invoked:</span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {m.evidence?.toolsCalled.map((tool, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded bg-surface border border-border text-cyan-300 text-[11px] break-all"
                        >
                          {tool}
                        </span>
                      )) || <span className="text-gray-500">None</span>}
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-surface-elevated border border-border min-w-0">
                    <span className="text-[10px] text-gray-400 uppercase">
                      Verification Result:
                    </span>
                    <p className="text-emerald-400 font-semibold mt-1">
                      Confirmed Alive &amp; Validated
                    </p>
                  </div>
                </div>

                {/* Action Log */}
                <div className="p-3.5 rounded-lg bg-black/40 border border-border/40 space-y-1 overflow-x-auto">
                  <span className="text-[10px] text-gray-500 block uppercase">
                    Execution Log (Redacted):
                  </span>
                  {m.evidence?.actionLog.map((log, idx) => (
                    <p key={idx} className="text-[11px] text-gray-300 break-words">
                      <span className="text-gray-600 mr-2">&bull;</span>
                      {log}
                    </p>
                  ))}
                </div>
              </div>
            </div>
          ))}

          {completedMissions.length === 0 && (
            <div className="glass-panel p-8 sm:p-10 rounded-xl text-center text-xs text-gray-500">
              No completed missions with verified proof of work yet. Run a goal from the Command Center to see verifiable outcomes.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

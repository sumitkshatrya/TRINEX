import React, { useState } from 'react';
import {
  Rocket,
  CheckCircle2,
  AlertTriangle,
  Play,
  FileCheck,
  Terminal,
  Trash2,
  RotateCcw
} from 'lucide-react';
import { Mission } from '@deskpilot/shared-types';

interface MissionControlProps {
  missions: Mission[];
  selectedMission: Mission | null;
  onSelectMission: (m: Mission) => void;
  onRunMission: (id: string) => Promise<void>;
  onCancelMission: (id: string) => Promise<void>;
  onApproveStep: (missionId: string, stepId: string) => Promise<void>;
  onRejectStep: (missionId: string, stepId: string) => Promise<void>;
  onDeleteMission?: (id: string) => Promise<void>;
  onClearAllMissions?: () => Promise<void>;
}

export const MissionControl: React.FC<MissionControlProps> = ({
  missions,
  selectedMission,
  onSelectMission,
  onRunMission,
  onCancelMission,
  onApproveStep,
  onRejectStep,
  onDeleteMission,
  onClearAllMissions
}) => {
  const current = selectedMission || missions[0] || null;
  const [activeTab, setActiveTab] = useState<'timeline' | 'evidence' | 'logs'>('timeline');

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col lg:flex-row overflow-hidden">
      {/* Left/Top Column: Mission Directory */}
      <div className="w-full lg:w-80 shrink-0 max-h-60 lg:max-h-none border-b lg:border-b-0 lg:border-r border-border bg-surface/40 flex flex-col min-h-0">
        <div className="p-3.5 sm:p-4 border-b border-border flex items-center justify-between gap-2 shrink-0">
          <h3 className="text-xs font-semibold text-gray-200 uppercase tracking-wider flex items-center gap-2">
            <Rocket className="w-3.5 h-3.5 text-accent-cyan shrink-0" />
            <span>Missions ({missions.length})</span>
          </h3>
          {missions.length > 0 && onClearAllMissions && (
            <button
              type="button"
              onClick={onClearAllMissions}
              className="text-[10px] text-gray-400 hover:text-rose-400 font-mono transition flex items-center gap-1 hover:bg-rose-500/10 px-2 py-1 rounded"
              title="Clear all missions"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear All</span>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-border/30">
          {missions.map((m) => {
            const isSelected = current?.id === m.id;
            return (
              <div
                key={m.id}
                onClick={() => onSelectMission(m)}
                className={`p-3.5 cursor-pointer transition select-none group relative ${
                  isSelected
                    ? 'bg-surface-elevated border-l-2 border-accent-violet'
                    : 'hover:bg-surface-elevated/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span
                    className={`text-[9px] font-mono px-1.5 py-0.5 rounded uppercase border shrink-0 ${
                      m.status === 'completed'
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : m.status === 'awaiting_approval'
                        ? 'bg-amber-500/10 text-amber-400 border-amber-500/30 animate-pulse'
                        : m.status === 'failed'
                        ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                        : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
                    }`}
                  >
                    {m.status}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] text-gray-500">
                      {new Date(m.createdAt).toLocaleTimeString()}
                    </span>
                    {onDeleteMission && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteMission(m.id);
                        }}
                        className="opacity-100 lg:opacity-0 lg:group-hover:opacity-100 text-gray-500 hover:text-rose-400 p-1 rounded hover:bg-rose-500/10 transition"
                        title="Delete mission"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-xs font-medium text-gray-200 truncate">{m.userPrompt}</p>
                <p className="text-[11px] text-gray-400 truncate mt-0.5">{m.interpretedIntent}</p>
              </div>
            );
          })}

          {missions.length === 0 && (
            <div className="p-6 text-center text-xs text-gray-500">No missions found.</div>
          )}
        </div>
      </div>

      {/* Right/Bottom Column: Mission Detail View */}
      {current ? (
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-y-auto bg-background/50">
          {/* Header Banner */}
          <div className="p-4 sm:p-6 border-b border-border bg-surface/30 space-y-3">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-mono text-gray-500 uppercase break-all">
                  {current.id}
                </span>
                <h2 className="responsive-heading font-semibold text-white mt-0.5 break-words">
                  {current.userPrompt}
                </h2>
                <p className="text-xs text-gray-400 mt-1 break-words">
                  {current.interpretedIntent}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {current.status !== 'completed' &&
                  current.status !== 'cancelled' &&
                  current.status !== 'failed' && (
                  <button
                    type="button"
                    onClick={() => onCancelMission(current.id)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-surface hover:bg-rose-950/40 border border-border hover:border-rose-800 text-xs text-rose-300 transition"
                  >
                    Cancel Mission
                  </button>
                )}

                {onDeleteMission && (
                  <button
                    type="button"
                    onClick={() => onDeleteMission(current.id)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-surface hover:bg-rose-600/20 border border-border hover:border-rose-500/50 text-xs text-rose-400 flex items-center gap-1.5 transition"
                    title="Delete this mission from Mission Control"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Mission</span>
                  </button>
                )}

                {(current.status === 'planning' || current.status === 'failed' || current.status === 'cancelled') && (
                  <button
                    type="button"
                    onClick={() => onRunMission(current.id)}
                    className="min-h-[38px] px-4 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-xs font-medium text-white flex items-center gap-1.5 transition"
                  >
                    {current.status === 'failed' || current.status === 'cancelled' ? (
                      <RotateCcw className="w-3.5 h-3.5" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current" />
                    )}
                    <span>
                      {current.status === 'failed' || current.status === 'cancelled'
                        ? 'Retry Mission'
                        : 'Execute Mission'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Real-Time Task Progress Bar & Expected Outcome */}
            {(() => {
              const totalSteps = current.steps.length || 1;
              const doneSteps = current.steps.filter((s) => s.status === 'completed').length;
              const pct = Math.round((doneSteps / totalSteps) * 100);
              return (
                <div className="p-3 rounded-lg bg-surface-elevated/70 border border-border text-xs space-y-2">
                  <div className="flex items-start sm:items-center justify-between gap-2">
                    <div className="flex items-start sm:items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-accent-cyan flex-shrink-0 mt-0.5 sm:mt-0" />
                      <span className="text-gray-300 break-words">
                        <strong className="text-white">Expected Outcome:</strong> {current.expectedOutcome}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-emerald-300 shrink-0">
                      {doneSteps}/{totalSteps} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-background overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        current.status === 'failed'
                          ? 'bg-rose-500'
                          : current.status === 'awaiting_approval'
                          ? 'bg-amber-400'
                          : 'bg-gradient-to-r from-emerald-400 to-cyan-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })()}

            {/* View Tabs */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-border/40">
              <button
                type="button"
                onClick={() => setActiveTab('timeline')}
                className={`min-h-[36px] px-3 py-1 text-xs rounded-md font-medium transition ${
                  activeTab === 'timeline'
                    ? 'bg-accent-violet/20 text-accent-violet'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                Execution Steps ({current.steps.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('evidence')}
                className={`min-h-[36px] px-3 py-1 text-xs rounded-md font-medium transition ${
                  activeTab === 'evidence'
                    ? 'bg-accent-violet/20 text-accent-violet'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                Proof of Work Evidence
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('logs')}
                className={`min-h-[36px] px-3 py-1 text-xs rounded-md font-medium transition ${
                  activeTab === 'logs'
                    ? 'bg-accent-violet/20 text-accent-violet'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                Sanitized Logs
              </button>
            </div>
          </div>

          {/* Tab Content */}
          <div className="flex-1 p-4 sm:p-6">
            {activeTab === 'timeline' && (
              <div className="space-y-4 max-w-4xl">
                {current.steps.map((step, idx) => (
                  <div
                    key={step.id}
                    className={`p-4 rounded-xl border transition ${
                      step.status === 'awaiting_approval'
                        ? 'bg-amber-950/20 border-amber-500/50 shadow-lg shadow-amber-500/10'
                        : step.status === 'completed'
                        ? 'bg-surface/50 border-border/80'
                        : step.status === 'running'
                        ? 'bg-surface-elevated border-cyan-500/50 animate-pulse'
                        : 'bg-surface/20 border-border/40 opacity-70'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="w-6 h-6 shrink-0 rounded-full bg-surface-elevated border border-border flex items-center justify-center text-[10px] font-mono text-gray-400">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold text-white flex flex-wrap items-center gap-2">
                            <span className="break-words">{step.title}</span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface border border-border text-gray-400 break-all">
                              {step.toolId}
                            </span>
                            <span
                              className={`text-[9px] font-mono px-1.5 py-0.5 rounded uppercase ${
                                step.riskLevel === 'CRITICAL' || step.riskLevel === 'HIGH'
                                  ? 'bg-rose-950/70 text-rose-300 border border-rose-800'
                                  : step.riskLevel === 'MEDIUM'
                                  ? 'bg-amber-950/70 text-amber-300 border border-amber-800'
                                  : 'bg-emerald-950/70 text-emerald-300 border border-emerald-800'
                              }`}
                            >
                              {step.riskLevel} Risk
                            </span>
                          </h4>
                          <p className="text-xs text-gray-400 mt-1 break-words">
                            {step.description}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`self-start text-[10px] font-mono px-2 py-0.5 rounded-full uppercase border shrink-0 ${
                          step.status === 'completed'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            : step.status === 'awaiting_approval'
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                            : step.status === 'failed'
                            ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                            : 'bg-gray-800 text-gray-400 border-gray-700'
                        }`}
                      >
                        {step.status}
                      </span>
                    </div>

                    {/* Approval Action Box */}
                    {step.status === 'awaiting_approval' && (
                      <div className="mt-4 p-3.5 rounded-lg bg-amber-950/30 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start sm:items-center gap-2 text-xs text-amber-200 min-w-0">
                          <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5 sm:mt-0" />
                          <span>
                            Requires authorization — say &quot;approve&quot; / &quot;haan kar do&quot; or &quot;reject&quot; by voice, or click below.
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onRejectStep(current.id, step.id)}
                            className="min-h-[38px] px-3 py-1.5 rounded bg-surface hover:bg-rose-950/50 border border-border text-xs text-rose-300 transition"
                          >
                            Deny
                          </button>
                          <button
                            type="button"
                            onClick={() => onApproveStep(current.id, step.id)}
                            className="min-h-[38px] px-4 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-black transition"
                          >
                            Approve Action
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Step Error Reporting */}
                    {step.error && (
                      <div className="mt-3 p-3 rounded-lg bg-rose-950/40 border border-rose-500/40 font-mono text-[11px] text-rose-200 break-words">
                        Error: {step.error}
                      </div>
                    )}

                    {/* Step Output / Verification Result */}
                    {step.result && (
                      <div className="mt-3 p-3 rounded-lg bg-black/40 border border-border/40 font-mono text-[11px] text-gray-300 space-y-1 overflow-x-auto">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-gray-500 border-b border-border/30 pb-1">
                          <span>Verified: {step.result.verified ? 'YES' : 'NO'}</span>
                          <span>Execution time: {step.result.executionTimeMs}ms</span>
                        </div>
                        <pre className="text-gray-300 whitespace-pre-wrap break-words">
                          {JSON.stringify(step.result.output, null, 2)}
                        </pre>
                        {typeof (step.result.output as any)?.openUrl === 'string' &&
                          /^https?:\/\//i.test((step.result.output as any).openUrl) && (
                            <div className="pt-2 flex flex-wrap items-center gap-2">
                              <a
                                href={(step.result.output as any).openUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 font-sans text-xs font-medium transition"
                              >
                                Open {(step.result.output as any).openUrl}
                              </a>
                              <span className="text-[10px] text-slate-400">
                                Zero-Click active (or say &quot;open here&quot;)
                              </span>
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'evidence' && (
              <div className="glass-panel p-4 sm:p-5 rounded-xl space-y-4 max-w-4xl">
                <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
                  <FileCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Execution Evidence &amp; Verification Report</span>
                </h3>

                <div className="space-y-3 font-mono text-xs">
                  <div className="p-3 rounded-lg bg-surface-elevated border border-border">
                    <p className="text-gray-400 text-[10px]">VERIFIED TOOLS CALLED:</p>
                    <p className="text-cyan-400 mt-1 break-words">
                      {current.evidence?.toolsCalled.join(', ') || 'None'}
                    </p>
                  </div>

                  <div className="p-3 rounded-lg bg-surface-elevated border border-border overflow-x-auto">
                    <p className="text-gray-400 text-[10px]">VERIFICATION DETAILS:</p>
                    <pre className="text-gray-200 mt-1 whitespace-pre-wrap break-words">
                      {JSON.stringify(current.evidence?.verificationDetails, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'logs' && (
              <div className="glass-panel p-4 sm:p-5 rounded-xl space-y-3 max-w-4xl">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400 border-b border-border/50 pb-2">
                  <span className="flex items-center gap-2 font-mono">
                    <Terminal className="w-3.5 h-3.5 text-accent-cyan shrink-0" />
                    <span>Audit Trail Log</span>
                  </span>
                  <span className="text-[10px] text-emerald-400">Secrets Redacted</span>
                </div>

                <div className="font-mono text-[11px] text-gray-300 space-y-1 max-h-96 overflow-y-auto">
                  {current.evidence?.actionLog.map((log, idx) => (
                    <div key={idx} className="py-0.5 flex gap-2">
                      <span className="text-gray-600 shrink-0">[{idx + 1}]</span>
                      <span className="break-words min-w-0">{log}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-gray-500">
          Select or create a mission to view execution timeline.
        </div>
      )}
    </div>
  );
};

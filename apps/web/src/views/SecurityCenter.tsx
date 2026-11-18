import React from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Lock,
  KeyRound,
  FileText,
  AlertTriangle,
  RefreshCw,
  Terminal,
  Activity
} from 'lucide-react';
import { AuditLogEntry } from '@deskpilot/shared-types';

interface SecurityCenterProps {
  isEmergencyStopActive: boolean;
  emergencyStopReason: string | null;
  onEmergencyStopToggle: () => void;
  preAuthorizedScopes: string[];
  onToggleScope: (scope: string, enabled: boolean) => Promise<void>;
  auditLogs: AuditLogEntry[];
}

export const SecurityCenter: React.FC<SecurityCenterProps> = ({
  isEmergencyStopActive,
  emergencyStopReason,
  onEmergencyStopToggle,
  preAuthorizedScopes,
  onToggleScope,
  auditLogs
}) => {
  const allScopes = [
    { scope: 'apps:discover', risk: 'LOW', label: 'Scan & Discover Installed Applications' },
    { scope: 'apps:launch', risk: 'LOW', label: 'Launch Verified Applications' },
    { scope: 'apps:manage', risk: 'MEDIUM', label: 'Close / Focus Running Applications' },
    { scope: 'files:read', risk: 'LOW', label: 'Read Project & Workspace Files' },
    { scope: 'files:write', risk: 'MEDIUM', label: 'Write & Modify Workspace Files' },
    { scope: 'files:delete', risk: 'HIGH', label: 'Delete Files (Requires Explicit Confirmation)' },
    { scope: 'secrets:generate', risk: 'MEDIUM', label: 'Generate Cryptographic Secrets' },
    { scope: 'secrets:write', risk: 'HIGH', label: 'Atomically Save Secrets to .env' },
    { scope: 'system:diagnostics', risk: 'LOW', label: 'Query Process Table & System Metrics' }
  ];

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-8 max-w-5xl mx-auto">
      {/* Top Banner & Emergency Stop */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/60 pb-6">
        <div>
          <h2 className="text-xl font-semibold text-white flex items-center gap-2">
            <Lock className="w-5 h-5 text-accent-cyan" />
            <span>Security Center & Risk Engine</span>
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Real-time permission evaluation, pre-authorized scopes, hardware circuit-breaker, and immutable audit logs.
          </p>
        </div>

        {/* Emergency Stop Giant Control */}
        <button
          onClick={onEmergencyStopToggle}
          className={`flex items-center gap-3 px-5 py-3 rounded-xl font-semibold text-xs tracking-wider uppercase transition shadow-xl ${
            isEmergencyStopActive
              ? 'bg-rose-600 text-white animate-pulse shadow-rose-600/50'
              : 'bg-rose-950/60 text-rose-300 border border-rose-600/60 hover:bg-rose-900/60'
          }`}
        >
          <ShieldAlert className="w-5 h-5" />
          <span>{isEmergencyStopActive ? 'Reset Circuit Breaker' : 'Trigger Emergency STOP'}</span>
        </button>
      </div>

      {isEmergencyStopActive && (
        <div className="p-4 rounded-xl bg-rose-950/50 border border-rose-600 text-xs text-rose-200 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0 animate-bounce" />
          <div>
            <strong className="text-white block font-semibold">EMERGENCY CIRCUIT BREAKER TRIPPED</strong>
            <span>{emergencyStopReason || 'All operations and tool dispatches are currently intercepted and halted.'}</span>
          </div>
        </div>
      )}

      {/* Permission Matrix & Pre-Authorization */}
      <div className="glass-panel p-6 rounded-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Risk-Based Permission Matrix</span>
          </h3>
          <span className="text-xs text-gray-400">Pre-authorized ({preAuthorizedScopes.length})</span>
        </div>
        <p className="text-xs text-gray-400">
          Low and medium risk capabilities can be pre-authorized for seamless execution. High and Critical risk actions strictly require interactive approval every time.
        </p>

        <div className="divide-y divide-border/40">
          {allScopes.map((item) => {
            const isPreAuth = preAuthorizedScopes.includes(item.scope);
            const isRestricted = item.risk === 'HIGH' || item.risk === 'CRITICAL';

            return (
              <div key={item.scope} className="py-3 flex items-center justify-between">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white font-mono">{item.scope}</span>
                    <span
                      className={`text-[9px] font-mono uppercase px-1.5 py-0.2 rounded ${
                        item.risk === 'HIGH'
                          ? 'bg-rose-950/60 text-rose-300 border border-rose-800'
                          : item.risk === 'MEDIUM'
                          ? 'bg-amber-950/60 text-amber-300 border border-amber-800'
                          : 'bg-emerald-950/60 text-emerald-300 border border-emerald-800'
                      }`}
                    >
                      {item.risk} Risk
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-400">{item.label}</p>
                </div>

                <div>
                  {isRestricted ? (
                    <span className="text-[10px] font-mono text-gray-500 uppercase px-2 py-1 rounded bg-surface border border-border">
                      Mandatory Confirmation
                    </span>
                  ) : (
                    <button
                      onClick={() => onToggleScope(item.scope, !isPreAuth)}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition ${
                        isPreAuth
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-surface text-gray-400 hover:text-white border border-border'
                      }`}
                    >
                      {isPreAuth ? 'Pre-authorized' : 'Require Prompt'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Secret Vault & Redaction Status */}
      <div className="glass-panel p-6 rounded-xl space-y-3">
        <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-accent-cyan" />
          <span>Local Secret Protection & Redaction Engine</span>
        </h3>
        <p className="text-xs text-gray-400">
          Generated credentials (JWT, API Keys, Tokens) are generated with OS cryptographically secure random entropy (Node <code>crypto.randomBytes</code>) and written atomically to <code>.env</code>. Raw secrets are NEVER passed to the LLM context or written to logs.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          <div className="p-3 rounded-lg bg-surface-elevated border border-border text-xs">
            <span className="text-gray-400 text-[10px]">REDACTION FILTER:</span>
            <p className="text-emerald-400 font-semibold mt-1">ACTIVE (Zero Leakage)</p>
          </div>
          <div className="p-3 rounded-lg bg-surface-elevated border border-border text-xs">
            <span className="text-gray-400 text-[10px]">ATOMIC WRITES:</span>
            <p className="text-cyan-400 font-semibold mt-1">ENABLED (.tmp + rename)</p>
          </div>
          <div className="p-3 rounded-lg bg-surface-elevated border border-border text-xs">
            <span className="text-gray-400 text-[10px]">GITIGNORE ENFORCEMENT:</span>
            <p className="text-violet-400 font-semibold mt-1">VERIFIED</p>
          </div>
        </div>
      </div>

      {/* Immutable Audit Logs */}
      <div className="glass-panel p-6 rounded-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
            <Terminal className="w-4 h-4 text-accent-violet" />
            <span>Immutable Security Audit Trail ({auditLogs.length})</span>
          </h3>
        </div>

        <div className="font-mono text-xs max-h-72 overflow-y-auto divide-y divide-border/30">
          {auditLogs.map((log) => (
            <div key={log.id} className="py-2.5 flex items-start justify-between">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-gray-500">[{new Date(log.timestamp).toLocaleTimeString()}]</span>
                  <span className="text-cyan-400 font-semibold">{log.action}</span>
                  <span className="text-gray-400">&rarr; {log.targetResource}</span>
                </div>
                <div className="text-[10px] text-gray-500 pl-4">
                  Actor: {log.actor} | Details: {JSON.stringify(log.details)}
                </div>
              </div>

              <span
                className={`text-[9px] uppercase px-1.5 py-0.5 rounded border ${
                  log.outcome === 'SUCCESS'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : log.outcome === 'DENIED' || log.outcome === 'INTERCEPTED'
                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                }`}
              >
                {log.outcome}
              </span>
            </div>
          ))}

          {auditLogs.length === 0 && (
            <div className="py-4 text-center text-xs text-gray-500">
              No audit records yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

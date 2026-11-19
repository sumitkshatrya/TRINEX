import React, { useState, useEffect } from 'react';
import { Layers, CheckCircle2, ShieldCheck, RefreshCw, Activity, Terminal, Server } from 'lucide-react';
import { apiFetch } from '../App';

export const IntegrationsHub: React.FC = () => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [apiOnline, setApiOnline] = useState(true);
  const [discoveredCount, setDiscoveredCount] = useState<number>(0);
  const [lastCheck, setLastCheck] = useState<string>(new Date().toLocaleTimeString());

  const checkHealth = async () => {
    setIsRefreshing(true);
    try {
      const res = await apiFetch('/api/v1/health');
      if (res.ok) {
        setApiOnline(true);
      } else {
        setApiOnline(false);
      }

      const appsRes = await apiFetch('/api/v1/apps');
      if (appsRes.ok) {
        const data = await appsRes.json();
        setDiscoveredCount(data.totalCount || 0);
      }
      setLastCheck(new Date().toLocaleTimeString());
    } catch {
      setApiOnline(false);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    checkHealth();
  }, []);

  const integrations = [
    {
      id: 'windows_agent',
      name: 'Windows 11 Native Local Agent',
      status: apiOnline ? 'Connected' : 'Offline',
      type: 'Local IPC / Process',
      description: `Discovers installed applications (${discoveredCount} apps found), launches verified binaries, and inspects window handles.`,
      permissions: ['apps:discover', 'apps:launch', 'system:diagnostics']
    },
    {
      id: 'vscode',
      name: 'Visual Studio Code',
      status: 'Connected',
      type: 'Editor & Workspace Host',
      description: 'Workspace project inspection, code navigation, and safe extension audit.',
      permissions: ['files:read', 'apps:launch']
    },
    {
      id: 'mongodb',
      name: 'MongoDB Atlas',
      status: 'Configured',
      type: 'Database Service',
      description: 'Cluster health diagnostics, secret redaction, and connection string testing.',
      permissions: ['database:inspect', 'secrets:write']
    },
    {
      id: 'github',
      name: 'GitHub CLI & Git Repository',
      status: 'Ready',
      type: 'Version Control',
      description: 'Repository status, commit audit, and branch verification in local workspace.',
      permissions: ['files:read']
    },
    {
      id: 'trinex_voice',
      name: 'TRINEX Hands-Free Voice Agent',
      status: 'Active',
      type: 'Voice Engine & AI VAD',
      description: 'OpenRouter Gemini 2.5 Flash audio transcription with 1.8s automatic silence detection.',
      permissions: ['voice:listen', 'voice:transcribe']
    }
  ];

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-white flex items-center gap-2">
            <Layers className="w-5 h-5 text-accent-cyan" />
            <span>Integrations Hub</span>
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Manage local Windows agents, cloud databases, IDEs, and external service connectors with transparent permission scopes.
          </p>
        </div>

        <button
          onClick={checkHealth}
          disabled={isRefreshing}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border text-xs text-gray-300 hover:text-white transition disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-accent-cyan' : ''}`} />
          <span>Refresh Diagnostics ({lastCheck})</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {integrations.map((item) => (
          <div key={item.id} className="glass-panel p-5 rounded-xl space-y-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-mono text-gray-500 uppercase">{item.type}</span>
                <span
                  className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                    item.status === 'Connected' || item.status === 'Active' || item.status === 'Ready' || item.status === 'Configured'
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                  }`}
                >
                  {item.status}
                </span>
              </div>
              <h4 className="text-sm font-semibold text-white">{item.name}</h4>
              <p className="text-xs text-gray-400 mt-1">{item.description}</p>
            </div>

            <div className="pt-3 border-t border-border/40 flex items-center justify-between text-[11px]">
              <div className="flex flex-wrap gap-1">
                {item.permissions.map((p) => (
                  <span key={p} className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-surface border border-border text-gray-400">
                    {p}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

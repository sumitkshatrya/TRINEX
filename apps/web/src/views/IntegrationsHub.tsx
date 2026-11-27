import React, { useState, useEffect } from 'react';
import { Layers, RefreshCw } from 'lucide-react';
import { apiFetch } from '../App';

export const IntegrationsHub: React.FC = () => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [apiOnline, setApiOnline] = useState(true);
  const [discoveredCount, setDiscoveredCount] = useState<number>(0);
  const [toolsCount, setToolsCount] = useState<number>(0);
  const [voiceActive, setVoiceActive] = useState<boolean>(false);
  const [lastCheck, setLastCheck] = useState<string>(new Date().toLocaleTimeString());

  const checkHealth = async () => {
    setIsRefreshing(true);
    try {
      const [res, appsRes, voiceRes] = await Promise.all([
        apiFetch('/api/v1/health'),
        apiFetch('/api/v1/apps'),
        apiFetch('/api/v1/voice/status')
      ]);
      setApiOnline(res.ok);
      if (res.ok) {
        const healthData = await res.json();
        setToolsCount(healthData.registeredToolsCount ?? 0);
      }

      if (appsRes.ok) {
        const data = await appsRes.json();
        setDiscoveredCount(data.count ?? data.apps?.length ?? 0);
      }
      if (voiceRes.ok) {
        const voiceData = await voiceRes.json();
        setVoiceActive(Boolean(voiceData.nativeTtsAvailable || voiceData.aiVoiceApiKeyConfigured));
      } else {
        setVoiceActive(false);
      }
      setLastCheck(new Date().toLocaleTimeString());
    } catch {
      setApiOnline(false);
      setVoiceActive(false);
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
      description: `Discovers installed applications (${discoveredCount} apps found, ${toolsCount} registered tools), launches verified binaries, and inspects window handles.`,
      permissions: ['apps:discover', 'apps:launch', 'system:diagnostics']
    },
    {
      id: 'vscode',
      name: 'Visual Studio Code',
      status: apiOnline ? 'Connected' : 'Offline',
      type: 'Editor & Workspace Host',
      description: 'Workspace project inspection, code navigation, and safe extension audit.',
      permissions: ['files:read', 'apps:launch']
    },
    {
      id: 'mongodb',
      name: 'Local Vault & Persistence Store',
      status: apiOnline ? 'Configured' : 'Offline',
      type: 'Atomic JSON Store & Secret Vault',
      description: 'Atomic local persistence store, secret redaction, and verified permission policy enforcement.',
      permissions: ['database:inspect', 'secrets:write']
    },
    {
      id: 'github',
      name: 'GitHub CLI & Git Repository',
      status: apiOnline ? 'Ready' : 'Offline',
      type: 'Version Control',
      description: 'Repository status, commit audit, and branch verification in local workspace.',
      permissions: ['files:read']
    },
    {
      id: 'trinex_voice',
      name: 'TRINEX Hands-Free Voice Agent',
      status: apiOnline && voiceActive ? 'Active' : apiOnline ? 'Ready' : 'Offline',
      type: 'Voice Engine & AI VAD',
      description: 'Hybrid Web Speech + Whisper/Gemini audio transcription with single-session TTS playback.',
      permissions: ['voice:listen', 'voice:transcribe']
    }
  ];

  return (
    <div className="page-scroll-container">
      <div className="page-inner-container space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="responsive-heading font-semibold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-accent-cyan shrink-0" />
              <span>Integrations Hub</span>
            </h2>
            <p className="text-xs text-gray-400 mt-0.5 break-words">
              Manage local Windows agents, cloud databases, IDEs, and external service connectors with transparent permission scopes.
            </p>
          </div>

          <button
            type="button"
            onClick={checkHealth}
            disabled={isRefreshing}
            className="w-full sm:w-auto min-h-[40px] flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-surface border border-border text-xs text-gray-300 hover:text-white transition disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-accent-cyan' : ''}`} />
            <span>Refresh Diagnostics ({lastCheck})</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {integrations.map((item) => (
            <div
              key={item.id}
              className="glass-panel p-4 sm:p-5 rounded-xl space-y-3 flex flex-col justify-between min-w-0"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <span className="text-[10px] font-mono text-gray-500 uppercase">
                    {item.type}
                  </span>
                  <span
                    className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border shrink-0 ${
                      item.status === 'Connected' ||
                      item.status === 'Active' ||
                      item.status === 'Ready' ||
                      item.status === 'Configured'
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <h4 className="text-sm font-semibold text-white break-words">{item.name}</h4>
                <p className="text-xs text-gray-400 mt-1 break-words">{item.description}</p>
              </div>

              <div className="pt-3 border-t border-border/40 flex items-center justify-between text-[11px]">
                <div className="flex flex-wrap gap-1.5">
                  {item.permissions.map((p) => (
                    <span
                      key={p}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface border border-border text-gray-400"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

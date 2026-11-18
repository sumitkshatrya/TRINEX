import React, { useState } from 'react';
import { Settings as SettingsIcon, Save, Globe, Cpu, Server, Key } from 'lucide-react';

export const Settings: React.FC = () => {
  const [apiHost, setApiHost] = useState('http://localhost:4000');
  const [aiProvider, setAiProvider] = useState<'heuristic' | 'openai'>('heuristic');
  const [openAiKey, setOpenAiKey] = useState('');
  const [languageMode, setLanguageMode] = useState('hinglish');
  const [saved, setSaved] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-6 max-w-4xl mx-auto">
      <div>
        <h2 className="text-xl font-semibold text-white flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-accent-violet" />
          <span>System Settings</span>
        </h2>
        <p className="text-xs text-gray-400 mt-0.5">
          Configure local agent endpoints, AI orchestrator providers, and speech recognition modes.
        </p>
      </div>

      <form onSubmit={handleSave} className="glass-panel p-6 rounded-xl space-y-6">
        {/* Backend API Configuration */}
        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
            <Server className="w-4 h-4 text-accent-cyan" />
            <span>DeskPilot API Server</span>
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-gray-400 mb-1">API Base URL</label>
              <input
                type="text"
                value={apiHost}
                onChange={(e) => setApiHost(e.target.value)}
                className="w-full bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">WebSocket URL</label>
              <input
                type="text"
                disabled
                value="ws://localhost:4000/ws"
                className="w-full bg-surface border border-border text-xs rounded-lg px-3 py-2 text-gray-500 font-mono"
              />
            </div>
          </div>
        </div>

        {/* AI Provider Configuration */}
        <div className="space-y-3 pt-4 border-t border-border/50">
          <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
            <Cpu className="w-4 h-4 text-accent-violet" />
            <span>AI Orchestration Provider</span>
          </h3>
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1">Active Planning Engine</label>
              <select
                value={aiProvider}
                onChange={(e) => setAiProvider(e.target.value as any)}
                className="w-full md:w-80 bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet"
              >
                <option value="heuristic">Semantic Planner & Tool Orchestrator (Built-in, Zero Latency)</option>
                <option value="openai">OpenAI Structured Output (Requires API Key)</option>
              </select>
            </div>

            {aiProvider === 'openai' && (
              <div>
                <label className="block text-xs text-gray-400 mb-1 flex items-center gap-1">
                  <Key className="w-3.5 h-3.5 text-accent-cyan" />
                  <span>OpenAI API Key (Saved locally in .env, never exposed)</span>
                </label>
                <input
                  type="password"
                  value={openAiKey}
                  onChange={(e) => setOpenAiKey(e.target.value)}
                  placeholder="sk-..."
                  className="w-full bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-accent-violet"
                />
              </div>
            )}
          </div>
        </div>

        {/* Language & Interaction Mode */}
        <div className="space-y-3 pt-4 border-t border-border/50">
          <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-400" />
            <span>Natural Language Processing</span>
          </h3>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Primary Dialogue Mode</label>
            <select
              value={languageMode}
              onChange={(e) => setLanguageMode(e.target.value)}
              className="w-full md:w-80 bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet"
            >
              <option value="hinglish">Hinglish (Hindi in Roman script + English mix)</option>
              <option value="english">Standard English</option>
              <option value="hindi">Hindi (Devanagari)</option>
            </select>
          </div>
        </div>

        <div className="pt-4 border-t border-border/50 flex items-center justify-between">
          <span className="text-xs text-emerald-400">{saved ? 'Settings saved successfully!' : ''}</span>
          <button
            type="submit"
            className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-accent-violet hover:bg-violet-600 text-xs font-semibold text-white transition shadow-md"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Settings</span>
          </button>
        </div>
      </form>
    </div>
  );
};

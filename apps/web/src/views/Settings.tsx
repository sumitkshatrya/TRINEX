import React, { useState, useEffect } from 'react';
import {
  Settings as SettingsIcon,
  Save,
  Globe,
  Cpu,
  Server,
  Volume2,
  Play,
  Square,
  AlertTriangle,
  Clock
} from 'lucide-react';
import { VoiceProfileId, VoiceProviderId } from '@deskpilot/shared-types';
import { detectBrowserTimezone, isValidIanaTimezone } from '@deskpilot/voice-engine';
import { resolveApiBase, apiFetch, notifyApiBaseChanged } from '../App';
import {
  audioPlaybackManager,
  AudioPlaybackSnapshot
} from '../services/AudioPlaybackManager';

const COMMON_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney'
];

export const Settings: React.FC = () => {
  const cloudApiFallback =
    (import.meta.env && import.meta.env.VITE_API_BASE
      ? String(import.meta.env.VITE_API_BASE).trim().replace(/\/+$/, '')
      : '') || 'https://trinex-ayt9.onrender.com';

  const getDefaultApiHost = () => {
    if (typeof window === 'undefined') return 'http://localhost:4000';
    if (/\.(netlify\.app|netlify\.live)$/i.test(window.location.hostname)) {
      return cloudApiFallback;
    }
    if (window.location.protocol === 'file:' || window.location.port === '5173') {
      return 'http://localhost:4000';
    }
    return window.location.origin;
  };

  const [apiHost, setApiHost] = useState(resolveApiBase() || getDefaultApiHost());
  const [apiToken, setApiToken] = useState(() => {
    try {
      return typeof window !== 'undefined'
        ? window.localStorage?.getItem('trinex_api_token') || ''
        : '';
    } catch {
      return '';
    }
  });
  const [browserVoices, setBrowserVoices] = useState<Array<{ name: string; lang: string }>>([]);
  const defaultWsUrl = apiHost.startsWith('http')
    ? `${apiHost.replace(/^http/, 'ws').replace(/\/+$/, '')}/ws`
    : typeof window !== 'undefined'
    ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`
    : 'ws://localhost:4000/ws';

  const [backendAiStatus, setBackendAiStatus] = useState<{
    aiVoiceApiKeyConfigured: boolean;
    nativeTtsAvailable: boolean;
    availableProviders: string[];
  } | null>(null);
  const [languageMode, setLanguageMode] = useState('hinglish');
  const [speechRate, setSpeechRate] = useState(1.0);
  const [speechVolume, setSpeechVolume] = useState(1.0);
  const [micSensitivity, setMicSensitivity] = useState(1.0);
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [echoCancellation, setEchoCancellation] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [greetingEnabled, setGreetingEnabled] = useState(true);
  const [autoGreetingEnabled, setAutoGreetingEnabled] = useState(true);
  const [timezoneMode, setTimezoneMode] = useState<'auto' | 'manual'>('auto');
  const [manualTimezone, setManualTimezone] = useState(() => detectBrowserTimezone());
  const [timezoneError, setTimezoneError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [voiceSnap, setVoiceSnap] = useState<AudioPlaybackSnapshot>(() =>
    audioPlaybackManager.getSnapshot()
  );

  const detectedTz = detectBrowserTimezone();

  useEffect(() => {
    const syncFromConfig = (cfg: AudioPlaybackSnapshot['config']) => {
      if (cfg.language === 'hi-IN') setLanguageMode('hindi');
      else if (cfg.language === 'en-US') setLanguageMode('english');
      else setLanguageMode('hinglish');

      setSpeechRate(typeof cfg.speechRate === 'number' ? cfg.speechRate : 1.0);
      setSpeechVolume(typeof cfg.speechVolume === 'number' ? cfg.speechVolume : 1.0);
      setMicSensitivity(typeof cfg.micSensitivity === 'number' ? cfg.micSensitivity : 1.0);
      setNoiseSuppression(cfg.noiseSuppression ?? true);
      setEchoCancellation(cfg.echoCancellation ?? true);
      setVoiceEnabled(cfg.voiceEnabled !== false && !cfg.isMuted);
      setGreetingEnabled(cfg.greetingEnabled !== false);
      setAutoGreetingEnabled(cfg.autoGreetingEnabled !== false);
      setTimezoneMode(cfg.timezoneMode || 'auto');
      if (cfg.manualTimezone) {
        setManualTimezone(cfg.manualTimezone);
      }
    };

    void audioPlaybackManager.loadConfig().then(syncFromConfig);
    void apiFetch('/api/v1/voice/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success) {
          setBackendAiStatus({
            aiVoiceApiKeyConfigured: Boolean(data.aiVoiceApiKeyConfigured),
            nativeTtsAvailable: Boolean(data.nativeTtsAvailable),
            availableProviders: Array.isArray(data.catalog?.availableProviders)
              ? data.catalog.availableProviders
              : []
          });
        }
      })
      .catch(() => {});
    const unsub = audioPlaybackManager.subscribe((snap) => {
      setVoiceSnap(snap);
    });

    const loadVoices = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const list = window.speechSynthesis
          .getVoices()
          .map((v) => ({ name: v.name, lang: v.lang }))
          .filter((v) => v.name);
        setBrowserVoices(list);
      }
    };
    loadVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    }

    return () => {
      unsub();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
      }
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setTimezoneError(null);

    const normalizedHost = apiHost.trim().replace(/\/+$/, '');
    if (normalizedHost && !/^https?:\/\/.+/i.test(normalizedHost)) {
      setTimezoneError('API Base URL must start with http:// or https://');
      return;
    }

    if (timezoneMode === 'manual' && !isValidIanaTimezone(manualTimezone)) {
      setTimezoneError('Please enter a valid IANA timezone (e.g. America/New_York, Europe/London).');
      return;
    }

    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        if (!normalizedHost || normalizedHost === window.location.origin) {
          window.localStorage.removeItem('trinex_api_base');
        } else {
          window.localStorage.setItem('trinex_api_base', normalizedHost);
        }
        if (apiToken.trim()) {
          window.localStorage.setItem('trinex_api_token', apiToken.trim());
        } else {
          window.localStorage.removeItem('trinex_api_token');
        }
        notifyApiBaseChanged();
      }
    } catch {}

    const langMap: Record<string, string> = {
      hinglish: 'en-IN',
      english: 'en-US',
      hindi: 'hi-IN'
    };
    await audioPlaybackManager.updatePreferences({
      language: langMap[languageMode] || 'en-IN',
      voiceEnabled,
      isMuted: !voiceEnabled,
      greetingEnabled,
      autoGreetingEnabled,
      speechRate,
      speechVolume,
      micSensitivity,
      noiseSuppression,
      echoCancellation,
      timezoneMode,
      manualTimezone: timezoneMode === 'manual' ? manualTimezone.trim() : undefined,
      detectedTimezone: detectedTz
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const { config, catalog, playbackStatus, activeSpeakingVoice } = voiceSnap;

  const handleVoiceSwitch = async (voice: VoiceProfileId) => {
    await audioPlaybackManager.selectVoice(voice, { speakConfirmation: true });
  };

  const handleProviderChange = async (provider: VoiceProviderId) => {
    await audioPlaybackManager.updatePreferences({ voiceProvider: provider });
  };

  const handleVoiceEnabledToggle = async () => {
    const next = !voiceEnabled;
    setVoiceEnabled(next);
    await audioPlaybackManager.updatePreferences({
      voiceEnabled: next,
      isMuted: !next
    });
  };

  return (
    <div className="page-scroll-container">
      <div className="page-inner-container space-y-6">
        <div>
          <h2 className="responsive-heading font-semibold text-white flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-accent-violet shrink-0" />
            <span>TRINEX System &amp; Personalization Settings</span>
          </h2>
          <p className="text-xs text-gray-400 mt-0.5 break-words">
            Configure TRINEX voice personalization, automatic timezone greetings, speech synthesis speed/volume, and local agent endpoints.
          </p>
        </div>

        {/* Voice Agent & TTS Preferences */}
        <div className="glass-panel p-4 sm:p-6 rounded-xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-accent-cyan shrink-0" />
              <span>Voice Agent &amp; TRINEX Audio Configuration</span>
            </h3>
            <span className="text-[11px] font-mono text-gray-400">
              Status:{' '}
              <strong className="text-cyan-300">
                {playbackStatus === 'speaking'
                  ? activeSpeakingVoice === 'female'
                    ? 'Female Speaking'
                    : 'TRINEX Speaking'
                  : playbackStatus}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-xs text-gray-400">Selected Voice Persona</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => void handleVoiceSwitch('female')}
                  className={`flex-1 min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium border transition ${
                    config.selectedVoice === 'female'
                      ? 'bg-pink-500/20 border-pink-400/60 text-pink-200'
                      : 'bg-surface-elevated border-border text-gray-400 hover:text-white'
                  }`}
                >
                  Female Voice
                </button>
                <button
                  type="button"
                  onClick={() => void handleVoiceSwitch('trinex')}
                  className={`flex-1 min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium border transition ${
                    config.selectedVoice === 'trinex'
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                      : 'bg-surface-elevated border-border text-gray-400 hover:text-white'
                  }`}
                >
                  TRINEX Male Voice
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs text-gray-400">
                TTS Provider (Single Active Output)
              </label>
              <select
                value={config.voiceProvider}
                onChange={(e) => void handleProviderChange(e.target.value as VoiceProviderId)}
                className="w-full min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet"
              >
                <option value="web_speech">Web Speech Synthesis (Browser / Electron)</option>
                <option value="windows_sapi">Windows SAPI Desktop (System.Speech)</option>
                <option value="openai_tts">OpenAI TTS (Requires OPENAI_API_KEY)</option>
                <option value="elevenlabs">ElevenLabs (Requires ELEVENLABS_API_KEY)</option>
              </select>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-surface-elevated/80 border border-border/80 space-y-2 text-[11px] font-mono">
            <div className="flex flex-wrap items-center justify-between gap-1 text-gray-300">
              <span>Female Voice ID:</span>
              <span className="text-pink-300 break-all">{config.femaleVoiceId}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-gray-300">
              <span>TRINEX Male Voice ID:</span>
              <span className="text-cyan-300 break-all">{config.trinexVoiceId}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-gray-300">
              <span>Custom Neural TRINEX Voice Configured:</span>
              <span
                className={
                  config.trinexCustomVoiceConfigured ? 'text-emerald-400' : 'text-amber-300'
                }
              >
                {config.trinexCustomVoiceConfigured
                  ? 'Yes (Custom ID)'
                  : 'No (Using Local Male Fallback)'}
              </span>
            </div>
            {!config.trinexCustomVoiceConfigured && catalog?.trinexVoice?.requiredEnvVars && (
              <div className="pt-1.5 text-amber-200/90 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span className="break-words">
                  To use a custom neural TRINEX voice ID, configure{' '}
                  {catalog.trinexVoice.requiredEnvVars.join(' or ')} in your backend{' '}
                  <code>.env</code>.
                </span>
              </div>
            )}
          </div>

          {browserVoices.length > 0 && (
            <div className="space-y-1.5">
              <label className="block text-xs text-gray-400">
                Active Browser / Neural Voice Override (Optional)
              </label>
              <select
                value={browserVoices.some((v) => v.name === config.voiceId) ? config.voiceId : ''}
                onChange={(e) => {
                  const chosen = e.target.value;
                  void audioPlaybackManager.updatePreferences({ voiceId: chosen });
                }}
                className="w-full min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet"
              >
                <option value="">
                  Auto-Select Best Neural Voice ({config.selectedVoice === 'female' ? 'Female' : 'TRINEX Male'})
                </option>
                {browserVoices.map((v) => (
                  <option key={`${v.name}_${v.lang}`} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          )}

          {voiceSnap.lastError && (
            <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="break-words">{voiceSnap.lastError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                void audioPlaybackManager.speak(
                  config.selectedVoice === 'female'
                    ? 'Hello, this is the TRINEX female voice.'
                    : 'Hello, this is TRINEX male voice speaking.'
                )
              }
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-xs font-medium text-cyan-200 flex items-center gap-1.5 transition"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Test Active Voice</span>
            </button>

            <button
              type="button"
              onClick={() => void audioPlaybackManager.stopAll('settings_stop')}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-medium text-rose-300 flex items-center gap-1.5 transition"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop Playback</span>
            </button>

            <button
              type="button"
              onClick={() => void handleVoiceEnabledToggle()}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg border text-xs font-medium transition ${
                voiceEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-surface-elevated border-border text-gray-300 hover:text-white'
              }`}
            >
              {voiceEnabled ? 'Voice Output: Enabled' : 'Voice Output: Disabled'}
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="glass-panel p-4 sm:p-6 rounded-xl space-y-6">
          {/* Voice Personalization, Greetings & Timezone */}
          <div className="space-y-4">
            <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
              <Clock className="w-4 h-4 text-accent-cyan shrink-0" />
              <span>Personalization, Greetings &amp; Timezone</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-surface-elevated/70 border border-border cursor-pointer">
                <div className="min-w-0">
                  <span className="text-xs font-medium text-white block">Enable Time-Based Greeting</span>
                  <span className="text-[11px] text-gray-400">Display morning/afternoon/evening/night greeting</span>
                </div>
                <input
                  type="checkbox"
                  checked={greetingEnabled}
                  onChange={(e) => setGreetingEnabled(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400 shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-surface-elevated/70 border border-border cursor-pointer">
                <div className="min-w-0">
                  <span className="text-xs font-medium text-white block">Automatic Spoken Greeting</span>
                  <span className="text-[11px] text-gray-400">Speak greeting automatically once per session</span>
                </div>
                <input
                  type="checkbox"
                  checked={autoGreetingEnabled}
                  onChange={(e) => setAutoGreetingEnabled(e.target.checked)}
                  disabled={!greetingEnabled}
                  className="w-4 h-4 accent-cyan-400 shrink-0 disabled:opacity-40"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-gray-400">
                  <span>Speech Speed</span>
                  <span className="font-mono text-cyan-300">{speechRate.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={speechRate}
                  onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-gray-400">
                  <span>Speech Volume</span>
                  <span className="font-mono text-cyan-300">{Math.round(speechVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={speechVolume}
                  onChange={(e) => setSpeechVolume(parseFloat(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs text-gray-400 mb-1">Timezone Detection Mode</label>
                <select
                  value={timezoneMode}
                  onChange={(e) => setTimezoneMode(e.target.value as 'auto' | 'manual')}
                  className="w-full min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet"
                >
                  <option value="auto">Automatic (Browser Detected: {detectedTz})</option>
                  <option value="manual">Manual Timezone Override</option>
                </select>
              </div>

              {timezoneMode === 'manual' ? (
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Manual IANA Timezone</label>
                  <select
                    value={COMMON_TIMEZONES.includes(manualTimezone) ? manualTimezone : '__custom'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom') setManualTimezone(e.target.value);
                    }}
                    className="w-full min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet mb-2"
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                    <option value="__custom">Custom IANA identifier...</option>
                  </select>
                  <input
                    type="text"
                    value={manualTimezone}
                    onChange={(e) => setManualTimezone(e.target.value)}
                    placeholder="e.g. America/New_York"
                    className="w-full min-h-[38px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-1.5 text-white font-mono focus:outline-none focus:border-accent-violet"
                  />
                  {timezoneError && (
                    <p className="text-[11px] text-rose-400 mt-1">{timezoneError}</p>
                  )}
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-surface-elevated/60 border border-border flex flex-col justify-center">
                  <span className="text-[11px] text-gray-400">Active Session Timezone</span>
                  <span className="text-xs font-mono text-emerald-300 mt-0.5">{detectedTz}</span>
                </div>
              )}
            </div>
          </div>

          {/* Backend API Configuration */}
          <div className="space-y-3 pt-4 border-t border-border/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
                <Server className="w-4 h-4 text-accent-cyan shrink-0" />
                <span>TRINEX API Server (Local &amp; Global)</span>
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setApiHost(cloudApiFallback);
                    try {
                      window.localStorage?.setItem('trinex_api_base', cloudApiFallback);
                      notifyApiBaseChanged();
                    } catch {}
                  }}
                  className="px-2.5 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[11px] font-mono text-cyan-200 transition"
                >
                  Global Cloud
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApiHost('http://localhost:4000');
                    try {
                      window.localStorage?.setItem('trinex_api_base', 'http://localhost:4000');
                      notifyApiBaseChanged();
                    } catch {}
                  }}
                  className="px-2.5 py-1 rounded-md bg-surface-elevated hover:bg-surface border border-border text-[11px] font-mono text-gray-300 transition"
                >
                  Local Desktop
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-gray-400 mb-1">API Base URL</label>
                <input
                  type="text"
                  value={apiHost}
                  onChange={(e) => setApiHost(e.target.value)}
                  className="w-full min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">WebSocket URL</label>
                <input
                  type="text"
                  disabled
                  value={defaultWsUrl}
                  className="w-full min-h-[40px] bg-surface border border-border text-xs rounded-lg px-3 py-2 text-gray-500 font-mono"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-gray-400 mb-1">
                  API Bearer Token (Optional — Required if backend sets AUTH_REQUIRED=true or TRINEX_API_TOKEN)
                </label>
                <input
                  type="password"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Optional Bearer token for secured TRINEX API..."
                  autoComplete="off"
                  className="w-full min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-accent-violet"
                />
              </div>
            </div>
          </div>

          {/* AI Provider Configuration */}
          <div className="space-y-3 pt-4 border-t border-border/50">
            <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
              <Cpu className="w-4 h-4 text-accent-violet shrink-0" />
              <span>AI Orchestration &amp; Speech Capabilities (Backend .env)</span>
            </h3>
            <div className="p-3.5 rounded-lg bg-surface-elevated/70 border border-border text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-gray-400">Semantic + LLM Planning:</span>
                <span className="font-mono text-emerald-300">
                  {backendAiStatus?.aiVoiceApiKeyConfigured
                    ? 'Cloud LLM Key Active (+ Built-in Fallback)'
                    : 'Built-in Semantic Planner (Zero Latency)'}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-gray-400">Available TTS Engines:</span>
                <span className="font-mono text-cyan-300">
                  {backendAiStatus?.availableProviders?.join(', ') || 'web_speech'}
                </span>
              </div>
              <p className="text-[11px] text-gray-400 pt-1">
                For security, API keys (<code>OPENROUTER_API_KEY</code>, <code>OPENAI_API_KEY</code>, <code>ELEVENLABS_API_KEY</code>) are managed exclusively via backend <code>.env</code> and never transmitted or stored in browser storage.
              </p>
            </div>
          </div>

          {/* Language & Interaction Mode */}
          <div className="space-y-3 pt-4 border-t border-border/50">
            <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Natural Language Processing</span>
            </h3>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Primary Dialogue Mode</label>
              <select
                value={languageMode}
                onChange={(e) => setLanguageMode(e.target.value)}
                className="w-full md:w-80 min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet"
              >
                <option value="hinglish">Hinglish (Hindi in Roman script + English mix)</option>
                <option value="english">Standard English</option>
                <option value="hindi">Hindi (Devanagari)</option>
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs text-emerald-400">
              {saved ? 'Settings saved successfully!' : ''}
            </span>
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[42px] flex items-center justify-center gap-1.5 px-5 py-2 rounded-lg bg-accent-violet hover:bg-violet-600 text-xs font-semibold text-white transition shadow-md"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

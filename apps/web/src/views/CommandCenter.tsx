import React, { useState } from 'react';
import { Send, Mic, MicOff, Play, CheckCircle2, AlertCircle, Clock, ShieldCheck, ArrowRight } from 'lucide-react';
import { AiOrb } from '../components/AiOrb';
import { OrbState, Mission } from '@deskpilot/shared-types';

interface CommandCenterProps {
  orbState: OrbState;
  recentMissions: Mission[];
  onSubmitPrompt: (prompt: string) => Promise<void>;
  onDirectLaunchApp: (appName: string) => Promise<void>;
  onSelectMission: (mission: Mission) => void;
}

export const CommandCenter: React.FC<CommandCenterProps> = ({
  orbState,
  recentMissions,
  onSubmitPrompt,
  onDirectLaunchApp,
  onSelectMission
}) => {
  const [prompt, setPrompt] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isSubmitting) return;

    setIsSubmitting(true);
    try {
      await onSubmitPrompt(prompt.trim());
      setPrompt('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSuggestionClick = (text: string) => {
    setPrompt(text);
  };

  const toggleVoice = () => {
    if (!isListening) {
      setIsListening(true);
      // Native Web Speech recognition fallback if available
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.lang = 'hi-IN'; // accepts Hindi & Hinglish
        recognition.continuous = false;
        recognition.interimResults = false;

        recognition.onresult = (event: any) => {
          const transcript = event.results[0][0].transcript;
          setPrompt(transcript);
          setIsListening(false);
        };

        recognition.onerror = () => setIsListening(false);
        recognition.onend = () => setIsListening(false);
        recognition.start();
      } else {
        // Mock prompt for dev if browser speech unavailable
        setTimeout(() => {
          setPrompt('VS Code open karo');
          setIsListening(false);
        }, 1500);
      }
    } else {
      setIsListening(false);
    }
  };

  const suggestions = [
    { label: 'VS Code open karo', lang: 'Hinglish', desc: 'Launch and verify Visual Studio Code' },
    { label: 'JWT secret generate karke env file mein save karo', lang: 'Hinglish', desc: 'Create 256-bit crypto secret' },
    { label: 'Mera project inspect karo', lang: 'Hinglish', desc: 'Safe read-only project audit' },
    { label: 'Running processes dikhao', lang: 'Hinglish', desc: 'List active Windows apps' }
  ];

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-8 max-w-6xl mx-auto">
      {/* Greeting & AI Orb Section */}
      <div className="text-center space-y-3 pt-4">
        <h1 className="text-3xl font-bold tracking-tight text-white">
          Your Digital World. <span className="bg-gradient-to-r from-violet-400 to-cyan-400 bg-clip-text text-transparent">One Intelligent Mind.</span>
        </h1>
        <p className="text-sm text-gray-400 max-w-lg mx-auto">
          Express any goal in Hindi, Hinglish, or English. DeskPilot plans, validates risk, executes authorized actions, and verifies real outcomes.
        </p>

        <div className="py-6 flex justify-center">
          <AiOrb state={orbState} size="lg" />
        </div>
      </div>

      {/* Prominent Command Input Form */}
      <div className="max-w-2xl mx-auto">
        <form onSubmit={handleSubmit} className="relative group">
          <div className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-violet-600/30 to-cyan-500/30 blur-lg transition duration-300 group-hover:opacity-100 opacity-60" />

          <div className="relative flex items-center bg-surface-elevated border border-border-light rounded-2xl p-2 shadow-2xl focus-within:border-accent-violet">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. 'VS Code open karo' or 'JWT secret generate karke env mein save karo'..."
              className="flex-1 bg-transparent px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none"
              disabled={isSubmitting}
            />

            <button
              type="button"
              onClick={toggleVoice}
              className={`p-2.5 rounded-xl transition-all mr-1.5 ${
                isListening
                  ? 'bg-rose-500/20 text-rose-400 animate-pulse'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-surface'
              }`}
              title="Voice Input (Push to Talk)"
            >
              {isListening ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            </button>

            <button
              type="submit"
              disabled={!prompt.trim() || isSubmitting}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-40 text-white font-medium text-xs flex items-center gap-1.5 shadow-md shadow-violet-600/20 transition-all"
            >
              <span>Execute</span>
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>

        {/* Suggestion Chips */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {suggestions.map((s, idx) => (
            <button
              key={idx}
              onClick={() => handleSuggestionClick(s.label)}
              className="px-3 py-1.5 rounded-lg bg-surface/80 hover:bg-surface-elevated border border-border/80 text-xs text-gray-300 flex items-center gap-2 transition"
            >
              <span className="text-[10px] uppercase font-mono px-1 py-0.2 rounded bg-violet-950/60 text-violet-300 border border-violet-800/40">
                {s.lang}
              </span>
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Quick Launch & Discovered Shortcuts */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
        <div
          onClick={() => onDirectLaunchApp('Visual Studio Code')}
          className="glass-panel p-4 rounded-xl hover:border-accent-violet/60 cursor-pointer transition flex items-center justify-between group"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
              <Play className="w-5 h-5 fill-current" />
            </div>
            <div>
              <h4 className="text-xs font-semibold text-white group-hover:text-accent-cyan transition">Visual Studio Code</h4>
              <p className="text-[11px] text-gray-400">Launch & Verify Window</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-gray-500 group-hover:translate-x-1 transition" />
        </div>

        <div
          onClick={() => onDirectLaunchApp('Notepad')}
          className="glass-panel p-4 rounded-xl hover:border-accent-violet/60 cursor-pointer transition flex items-center justify-between group"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
              <Play className="w-5 h-5 fill-current" />
            </div>
            <div>
              <h4 className="text-xs font-semibold text-white group-hover:text-accent-cyan transition">Notepad</h4>
              <p className="text-[11px] text-gray-400">Standard Text Editor</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-gray-500 group-hover:translate-x-1 transition" />
        </div>

        <div
          onClick={() => onDirectLaunchApp('Windows Terminal')}
          className="glass-panel p-4 rounded-xl hover:border-accent-violet/60 cursor-pointer transition flex items-center justify-between group"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
              <Play className="w-5 h-5 fill-current" />
            </div>
            <div>
              <h4 className="text-xs font-semibold text-white group-hover:text-accent-cyan transition">Windows Terminal</h4>
              <p className="text-[11px] text-gray-400">Modern Shell & CLI</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-gray-500 group-hover:translate-x-1 transition" />
        </div>
      </div>

      {/* Recent Missions Summary */}
      <div className="glass-panel p-5 rounded-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-accent-cyan" />
            <span>Recent Active Missions</span>
          </h3>
          <span className="text-xs text-gray-400">{recentMissions.length} Missions</span>
        </div>

        {recentMissions.length === 0 ? (
          <div className="py-8 text-center text-xs text-gray-500">
            No missions yet. Enter a goal above to start your first verified mission.
          </div>
        ) : (
          <div className="divide-y divide-border/40">
            {recentMissions.slice(0, 4).map((m) => (
              <div
                key={m.id}
                onClick={() => onSelectMission(m)}
                className="py-3 flex items-center justify-between cursor-pointer hover:bg-surface-elevated/40 px-2 rounded-lg transition"
              >
                <div className="space-y-0.5">
                  <p className="text-xs font-medium text-gray-200">{m.userPrompt}</p>
                  <p className="text-[11px] text-gray-400">{m.interpretedIntent}</p>
                </div>

                <div className="flex items-center gap-3">
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-full uppercase border ${
                      m.status === 'completed'
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : m.status === 'awaiting_approval'
                        ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                        : m.status === 'failed'
                        ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                        : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
                    }`}
                  >
                    {m.status}
                  </span>
                  <span className="text-[10px] text-gray-500">
                    {new Date(m.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

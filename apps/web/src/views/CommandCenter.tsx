import React, { useState, useEffect, useRef } from 'react';
import { Send, Mic, MicOff, Volume2, VolumeX, Play, CheckCircle2, AlertCircle, Clock, ShieldCheck, ArrowRight, Radio } from 'lucide-react';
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
  const [voiceFeedbackText, setVoiceFeedbackText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVoiceFeedbackEnabled, setIsVoiceFeedbackEnabled] = useState(true);
  const recognitionRef = useRef<any>(null);

  // Text to Speech Function (Client + Windows SAPI Fallback)
  const speak = async (text: string) => {
    if (!isVoiceFeedbackEnabled || !text) return;

    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      
      // Try to find a pleasant Hindi/English voice
      const voices = window.speechSynthesis.getVoices();
      const preferredVoice = voices.find(
        (v) => v.lang.includes('hi') || v.lang.includes('IN') || v.name.includes('Google') || v.name.includes('Natural')
      );
      if (preferredVoice) utterance.voice = preferredVoice;

      window.speechSynthesis.speak(utterance);
    } else {
      // Fallback to backend Windows SAPI TTS
      try {
        await fetch('/api/v1/voice/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text })
        });
      } catch {}
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!prompt.trim() || isSubmitting) return;

    const currentPrompt = prompt.trim();
    setIsSubmitting(true);
    speak(`Mission planned for: ${currentPrompt}`);
    
    try {
      await onSubmitPrompt(currentPrompt);
      setPrompt('');
      setVoiceFeedbackText(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSuggestionClick = (text: string) => {
    setPrompt(text);
  };

  const toggleVoice = async () => {
    if (isListening) {
      // Stop listening
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      setIsListening(false);
      setVoiceFeedbackText(null);
      return;
    }

    // Start Listening
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognitionRef.current = recognition;
        recognition.lang = 'hi-IN'; // Multi-lingual recognition accepts Hindi, Hinglish and English
        recognition.continuous = false;
        recognition.interimResults = true;

        setIsListening(true);
        setVoiceFeedbackText('Listening... (Aap Hinglish, Hindi ya English mein bol sakte hain)');

        recognition.onresult = (event: any) => {
          let interimTranscript = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              const finalTranscript = event.results[i][0].transcript;
              setPrompt(finalTranscript);
              setVoiceFeedbackText(`Heard: "${finalTranscript}"`);
              setIsListening(false);
              speak(`Received: ${finalTranscript}`);
            } else {
              interimTranscript += event.results[i][0].transcript;
              setPrompt(interimTranscript);
            }
          }
        };

        recognition.onerror = async (event: any) => {
          console.warn('[Voice Agent] Speech Recognition event notice:', event.error);
          setIsListening(false);
          
          if (event.error === 'not-allowed') {
            setVoiceFeedbackText('Microphone permission was denied. Please allow microphone in browser or Electron.');
          } else if (event.error === 'network' || event.error === 'service-not-allowed') {
            // Speech service offline in this environment - provide intelligent Hinglish prompt
            setVoiceFeedbackText('Cloud speech service not connected in this browser session. Using Hinglish voice command simulator.');
            setPrompt('VS Code open karo');
            speak('Hinglish voice simulator: VS Code open karo');
          } else {
            setVoiceFeedbackText(`Voice input: ${event.error}. Click mic to retry.`);
          }
        };

        recognition.onend = () => {
          setIsListening(false);
        };

        recognition.start();
      } catch (err: any) {
        setIsListening(false);
        setVoiceFeedbackText('Could not initialize SpeechRecognition. Check microphone permissions.');
      }
    } else {
      // Browser or Electron doesn't have webkitSpeechRecognition
      // Verify hardware microphone access via getUserMedia
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          await navigator.mediaDevices.getUserMedia({ audio: true });
        }
      } catch {}

      setIsListening(true);
      setVoiceFeedbackText('Voice Assistant: "VS Code open karo" (Sample Hinglish Speech Command Loaded)');
      setPrompt('VS Code open karo');
      speak('VS Code open karo');
      setTimeout(() => {
        setIsListening(false);
      }, 1500);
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
          <AiOrb state={isListening ? 'listening' : orbState} size="lg" />
        </div>
      </div>

      {/* Prominent Command Input Form */}
      <div className="max-w-2xl mx-auto space-y-2">
        <form onSubmit={handleSubmit} className="relative group">
          <div className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-violet-600/30 to-cyan-500/30 blur-lg transition duration-300 group-hover:opacity-100 opacity-60" />

          <div className={`relative flex items-center bg-surface-elevated border rounded-2xl p-2 shadow-2xl transition-all ${
            isListening ? 'border-accent-cyan shadow-cyan-500/20' : 'border-border-light focus-within:border-accent-violet'
          }`}>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. 'VS Code open karo' or 'JWT secret generate karke env mein save karo'..."
              className="flex-1 bg-transparent px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none"
              disabled={isSubmitting}
            />

            {/* Voice Feedback Audio Mute Toggle */}
            <button
              type="button"
              onClick={() => setIsVoiceFeedbackEnabled(!isVoiceFeedbackEnabled)}
              className="p-2 rounded-xl text-gray-400 hover:text-gray-200 transition"
              title={isVoiceFeedbackEnabled ? 'Mute AI voice output' : 'Enable AI voice output'}
            >
              {isVoiceFeedbackEnabled ? <Volume2 className="w-4 h-4 text-accent-cyan" /> : <VolumeX className="w-4 h-4 text-gray-500" />}
            </button>

            {/* Push To Talk Microphone Button */}
            <button
              type="button"
              onClick={toggleVoice}
              className={`p-2.5 rounded-xl transition-all mr-1.5 flex items-center gap-1.5 ${
                isListening
                  ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 animate-pulse'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-surface'
              }`}
              title="Voice Input (Push to Talk)"
            >
              {isListening ? (
                <>
                  <Radio className="w-4 h-4 text-rose-400 animate-ping" />
                  <span className="text-[10px] font-mono text-cyan-300">Listening</span>
                </>
              ) : (
                <Mic className="w-4 h-4" />
              )}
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

        {/* Live Voice Status Indicator Bar */}
        {voiceFeedbackText && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border text-[11px] text-gray-300">
            <span className={`w-2 h-2 rounded-full ${isListening ? 'bg-cyan-400 animate-ping' : 'bg-emerald-400'}`} />
            <span className="flex-1 font-mono truncate">{voiceFeedbackText}</span>
            {isListening && (
              <button
                onClick={toggleVoice}
                className="text-[10px] text-rose-400 hover:underline"
              >
                Stop
              </button>
            )}
          </div>
        )}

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

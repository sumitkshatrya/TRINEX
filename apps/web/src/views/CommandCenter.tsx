import React, { useState, useEffect, useRef } from 'react';
import { Send, Mic, MicOff, Volume2, VolumeX, Play, CheckCircle2, AlertCircle, Clock, ShieldCheck, ArrowRight, Radio, Sparkles, Trash2 } from 'lucide-react';
import { AiOrb } from '../components/AiOrb';
import { OrbState, Mission } from '@deskpilot/shared-types';

interface CommandCenterProps {
  orbState: OrbState;
  recentMissions: Mission[];
  onSubmitPrompt: (prompt: string) => Promise<void>;
  onDirectLaunchApp: (appName: string) => Promise<void>;
  onSelectMission: (mission: Mission) => void;
  onDeleteMission?: (id: string) => Promise<void>;
}

export const CommandCenter: React.FC<CommandCenterProps> = ({
  orbState,
  recentMissions,
  onSubmitPrompt,
  onDirectLaunchApp,
  onSelectMission,
  onDeleteMission
}) => {
  const [prompt, setPrompt] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [voiceFeedbackText, setVoiceFeedbackText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVoiceFeedbackEnabled, setIsVoiceFeedbackEnabled] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isContinuousListening, setIsContinuousListening] = useState(false);

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const continuousListeningRef = useRef(false);
  const maxRecordTimeoutRef = useRef<any>(null);

  const getApiBase = () => {
    return (typeof location !== 'undefined' && (location.protocol === 'file:' || location.port === '5173'))
      ? 'http://localhost:4000'
      : '';
  };

  // Text to Speech Function (Client + Windows SAPI Fallback)
  const speak = async (text: string) => {
    if (!isVoiceFeedbackEnabled || !text) return;

    // 1. Try Client Speech Synthesis
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        
        const voices = window.speechSynthesis.getVoices();
        const preferredVoice = voices.find(
          (v) => v.lang.includes('hi') || v.lang.includes('IN') || v.name.includes('Google') || v.name.includes('Natural')
        );
        if (preferredVoice) utterance.voice = preferredVoice;

        window.speechSynthesis.speak(utterance);
      } catch {}
    }

    // 2. Also invoke native Windows SAPI TTS via backend
    try {
      const apiBase = getApiBase();
      await fetch(`${apiBase}/api/v1/voice/speak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      });
    } catch {}
  };

  const handleSubmit = async (e?: React.FormEvent, directText?: string) => {
    if (e) e.preventDefault();
    const textToSubmit = (directText || prompt).trim();
    if (!textToSubmit || isSubmitting) return;

    setIsSubmitting(true);
    setVoiceFeedbackText(`Trinex executing: "${textToSubmit}"...`);
    speak(`Trinex executing: ${textToSubmit}`);
    
    try {
      await onSubmitPrompt(textToSubmit);
      setPrompt('');
      setVoiceFeedbackText(null);
    } finally {
      setIsSubmitting(false);
      // If Hands-Free auto-listen mode is enabled, re-arm listening after execution
      if (continuousListeningRef.current) {
        setTimeout(() => {
          if (continuousListeningRef.current && !isSubmitting) {
            startVoiceCapture();
          }
        }, 1800);
      }
    }
  };

  const handleSuggestionClick = (text: string, autoExecute = false) => {
    setPrompt(text);
    if (autoExecute) {
      handleSubmit(undefined, text);
    }
  };

  // Cleanup audio streams and listeners
  const stopAudioCapture = () => {
    if (maxRecordTimeoutRef.current) {
      clearTimeout(maxRecordTimeoutRef.current);
      maxRecordTimeoutRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        audioContextRef.current.close();
      } catch {}
      audioContextRef.current = null;
    }
    setIsListening(false);
    setIsRecordingAudio(false);
    setAudioLevel(0);
  };

  useEffect(() => {
    return () => {
      stopAudioCapture();
    };
  }, []);

  const startVoiceCapture = async () => {
    if (isListening || isRecordingAudio) return;

    setIsListening(true);
    setVoiceFeedbackText('Listening... (Aap boliye, jaise "VS Code open karo", "Notepad chalao", etc.)');
    audioChunksRef.current = [];

    // 1. Initialize Microphone Audio Stream & Volume Meter with Voice Activity Detection (VAD)
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        setIsRecordingAudio(true);

        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;

        // Setup audio visualizer & silence detection
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          audioContextRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);

          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          let hasSpoken = false;
          let lastSpeechTime = Date.now();
          let silenceTriggered = false;

          const updateMeter = () => {
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i++) {
              sum += dataArray[i];
            }
            const avg = sum / dataArray.length;
            const level = Math.min(100, Math.round((avg / 128) * 100));
            setAudioLevel(level);

            // VAD: Track speech volume. When user speaks and then stays silent for 1.8s, automatically process!
            if (level > 12) {
              hasSpoken = true;
              lastSpeechTime = Date.now();
            } else if (hasSpoken && !silenceTriggered && Date.now() - lastSpeechTime > 1800) {
              silenceTriggered = true;
              stopAudioCapture();
              return;
            }

            animFrameRef.current = requestAnimationFrame(updateMeter);
          };
          updateMeter();
        }

        // Safety timeout: Auto-stop after 12s if user didn't speak
        maxRecordTimeoutRef.current = setTimeout(() => {
          stopAudioCapture();
        }, 12000);

        mediaRecorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };

        mediaRecorder.onstop = async () => {
          stream.getTracks().forEach((track) => track.stop());
          if (maxRecordTimeoutRef.current) {
            clearTimeout(maxRecordTimeoutRef.current);
            maxRecordTimeoutRef.current = null;
          }

          if (audioChunksRef.current.length > 0) {
            setVoiceFeedbackText('Recognizing your speech...');
            const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
            
            // Convert to base64
            const reader = new FileReader();
            reader.readAsDataURL(audioBlob);
            reader.onloadend = async () => {
              const base64Data = (reader.result as string)?.split(',')[1];
              if (base64Data) {
                try {
                  const apiBase = getApiBase();
                  const res = await fetch(`${apiBase}/api/v1/voice/transcribe-audio`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ audioBase64: base64Data })
                  });
                  const data = await res.json();
                  if (data.rawTranscript && data.rawTranscript.trim()) {
                    const heard = data.rawTranscript.trim();
                    setPrompt(heard);
                    setVoiceFeedbackText(`Executing: "${heard}"...`);
                    // Automatically plan and execute the command!
                    handleSubmit(undefined, heard);
                  } else if (data.error) {
                    setVoiceFeedbackText(data.error);
                  }
                } catch (err: any) {
                  console.warn('Audio transcription error:', err);
                  setVoiceFeedbackText('Voice transcription request failed.');
                }
              }
            };
          }
        };

        mediaRecorder.start(250);
      }
    } catch (err) {
      console.warn('Microphone stream access notice:', err);
      setVoiceFeedbackText('Microphone permission denied or device not found.');
      setIsListening(false);
      setIsRecordingAudio(false);
    }

    // 2. Web Speech Recognition (Browser Only):
    const isElectronEnv =
      typeof navigator !== 'undefined' &&
      (/electron/i.test(navigator.userAgent) ||
       Boolean((window as any).deskPilotNative?.isElectron) ||
       Boolean((window as any).electron?.isDesktop));

    if (!isElectronEnv) {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        try {
          const recognition = new SpeechRecognition();
          recognitionRef.current = recognition;
          recognition.lang = 'hi-IN';
          recognition.continuous = false;
          recognition.interimResults = true;

          recognition.onresult = (event: any) => {
            let interimTranscript = '';
            for (let i = event.resultIndex; i < event.results.length; ++i) {
              if (event.results[i].isFinal) {
                const finalTranscript = event.results[i][0].transcript;
                setPrompt(finalTranscript);
                setVoiceFeedbackText(`Executing: "${finalTranscript}"...`);
                stopAudioCapture();
                handleSubmit(undefined, finalTranscript);
              } else {
                interimTranscript += event.results[i][0].transcript;
                setPrompt(interimTranscript);
              }
            }
          };

          recognition.onerror = (event: any) => {
            console.warn('[Voice Agent] Web Speech recognition notice:', event.error);
            if (event.error === 'not-allowed') {
              setVoiceFeedbackText('Microphone permission denied. Please allow microphone in settings.');
              stopAudioCapture();
            }
          };

          recognition.start();
        } catch (err) {
          console.warn('SpeechRecognition failed to start in browser:', err);
        }
      }
    }
  };

  const toggleVoice = () => {
    if (isListening || isRecordingAudio) {
      stopAudioCapture();
      setVoiceFeedbackText('Voice recording captured. Processing...');
    } else {
      startVoiceCapture();
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-8 max-w-6xl mx-auto">
      {/* Greeting & AI Orb Section */}
      <div className="text-center space-y-3 pt-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-xs font-mono text-cyan-300">
          <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
          <span>TRINEX • Autonomous Desktop Voice Agent</span>
        </div>

        <h1 className="text-3xl font-bold tracking-tight text-white">
          Meet <span className="bg-gradient-to-r from-violet-400 via-cyan-300 to-indigo-400 bg-clip-text text-transparent">TRINEX</span>. Your Digital World, In One Voice.
        </h1>
        {/* <p className="text-sm text-gray-400 max-w-lg mx-auto">
          Say <strong className="text-cyan-300 font-mono">"Trinex, [command]"</strong> in Hindi, Hinglish, or English. Trinex plans, executes, and controls your Windows PC hands-free.
        </p> */}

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
              placeholder="Say 'Trinex, VS Code open karo' or 'Trinex, Notepad chalao'..."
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

            {/* Hands-Free Voice Agent Auto-Listen Mode Toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !isContinuousListening;
                setIsContinuousListening(next);
                continuousListeningRef.current = next;
                if (next && !isListening) {
                  startVoiceCapture();
                } else if (!next && isListening) {
                  stopAudioCapture();
                }
              }}
              className={`p-2 rounded-xl text-xs flex items-center gap-1 transition ${
                isContinuousListening
                  ? 'bg-violet-500/25 text-violet-300 border border-violet-500/50 shadow-sm shadow-violet-500/20'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-surface'
              }`}
              title={
                isContinuousListening
                  ? 'Hands-Free Auto-Listen is ON: DeskPilot listens continuously without clicking (Click to disable)'
                  : 'Enable Hands-Free Auto-Listen (Continuous Voice Mode): Speak anytime without clicking'
              }
            >
              <Sparkles className={`w-3.5 h-3.5 ${isContinuousListening ? 'text-violet-400 animate-spin' : ''}`} />
              <span className="hidden sm:inline text-[11px] font-mono">
                {isContinuousListening ? 'Hands-Free' : 'Auto'}
              </span>
            </button>

            {/* Push To Talk / Voice Detection Microphone Button */}
            <button
              type="button"
              onClick={toggleVoice}
              className={`p-2.5 rounded-xl transition-all mr-1.5 flex items-center gap-1.5 ${
                isListening
                  ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 animate-pulse'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-surface'
              }`}
              title={isListening ? 'Listening (Speak now, auto-executes on silence or click to stop)' : 'Click to Speak (Auto-executes on silence)'}
            >
              {isListening ? (
                <>
                  <Radio className="w-4 h-4 text-rose-400 animate-ping" />
                  <span className="text-[10px] font-mono text-cyan-300">
                    {audioLevel > 5 ? `Active (${audioLevel}%)` : 'Listening...'}
                  </span>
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
                className="text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/40 px-2 py-0.5 rounded hover:bg-rose-500/30"
              >
                Stop & Send
              </button>
            )}
          </div>
        )}
      </div>

      {/* Recent Missions Feed */}
      <div className="glass-panel rounded-2xl p-6 border border-border space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-accent-violet" />
            <span>Recent Missions</span>
          </h3>
          <span className="text-xs text-gray-400">{recentMissions.length} active or recorded</span>
        </div>

        {recentMissions.length === 0 ? (
          <div className="text-center py-8 text-gray-500 text-xs">
            No missions yet. Enter a goal above or click a suggestion to start DeskPilot.
          </div>
        ) : (
          <div className="space-y-3">
            {recentMissions.slice(0, 5).map((mission) => (
              <div
                key={mission.id}
                onClick={() => onSelectMission(mission)}
                className="p-3.5 rounded-xl bg-surface hover:bg-surface-elevated border border-border/60 hover:border-border-light cursor-pointer transition flex items-center justify-between"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-white">{mission.userPrompt}</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded font-mono font-medium ${
                      mission.status === 'completed'
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        : mission.status === 'executing'
                        ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20'
                        : mission.status === 'awaiting_approval'
                        ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                        : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                    }`}>
                      {mission.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-400">{mission.interpretedIntent}</p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right text-[11px] text-gray-500 font-mono">
                    {mission.steps.filter((s) => s.status === 'completed').length}/{mission.steps.length} steps
                  </div>
                  {onDeleteMission && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteMission(mission.id);
                      }}
                      className="text-gray-500 hover:text-rose-400 p-1.5 rounded-lg hover:bg-rose-500/10 transition"
                      title="Delete Mission"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

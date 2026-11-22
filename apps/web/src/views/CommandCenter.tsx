import React, { useState, useEffect, useRef } from 'react';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Play,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldCheck,
  ArrowRight,
  Radio,
  Sparkles,
  Trash2
} from 'lucide-react';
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
  const [voiceFeedbackText, setVoiceFeedbackText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVoiceFeedbackEnabled, setIsVoiceFeedbackEnabled] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isHandsFree, setIsHandsFree] = useState(true);

  // Audio & Stream References
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const animFrameRef = useRef<number | null>(null);
  const isRecordingSliceRef = useRef<boolean>(false);
  const lastSpeechTimeRef = useRef<number>(0);
  const isProcessingRef = useRef<boolean>(false);
  const handsFreeRef = useRef<boolean>(true);
  const speechRecognitionRef = useRef<any>(null);

  const getApiBase = () => {
    return typeof location !== 'undefined' && (location.protocol === 'file:' || location.port === '5173')
      ? 'http://localhost:4000'
      : '';
  };

  // Play Futuristic Harmonic Audio Chimes
  const playWakeChime = () => {
    if (!isVoiceFeedbackEnabled) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      // Tone 1: F#5 (740Hz)
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(740, now);
      gain1.gain.setValueAtTime(0.12, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.12);

      // Tone 2: B5 (987Hz)
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(987, now + 0.08);
      gain2.gain.setValueAtTime(0.15, now + 0.08);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.08);
      osc2.stop(now + 0.28);
    } catch {}
  };

  const playExecuteChime = () => {
    if (!isVoiceFeedbackEnabled) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.15); // G5
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    } catch {}
  };

  // Text to Speech Function (Client + Windows SAPI Fallback)
  const speak = async (text: string) => {
    if (!isVoiceFeedbackEnabled || !text) return;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;

        const voices = window.speechSynthesis.getVoices();
        const preferredVoice = voices.find(
          (v) =>
            v.lang.includes('hi') ||
            v.lang.includes('IN') ||
            v.name.includes('Google') ||
            v.name.includes('Natural')
        );
        if (preferredVoice) utterance.voice = preferredVoice;

        window.speechSynthesis.speak(utterance);
      } catch {}
    }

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
      setTimeout(() => {
        setVoiceFeedbackText(null);
      }, 3000);
    } finally {
      setIsSubmitting(false);
      isProcessingRef.current = false;
    }
  };

  // Process recorded audio slice
  const handleAudioSlice = async (blob: Blob) => {
    if (isProcessingRef.current || blob.size < 1000) {
      isProcessingRef.current = false;
      return;
    }

    isProcessingRef.current = true;
    setVoiceFeedbackText('TRINEX is analyzing your voice...');

    try {
      const reader = new FileReader();
      reader.readAsDataURL(blob);
      reader.onloadend = async () => {
        const base64Data = (reader.result as string)?.split(',')[1];
        if (!base64Data) {
          isProcessingRef.current = false;
          setVoiceFeedbackText(null);
          return;
        }

        try {
          const apiBase = getApiBase();
          const res = await fetch(`${apiBase}/api/v1/voice/transcribe-audio`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64: base64Data })
          });

          const data = await res.json();
          const heard = data.rawTranscript?.trim();

          if (heard) {
            const clean = heard.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();

            // Wake-word only detection (Supports Trinex and phonetic Trinax/Trainex)
            const isWakeWordOnly =
              clean === 'hey trinex' ||
              clean === 'trinex' ||
              clean === 'suno trinex' ||
              clean === 'hi trinex' ||
              clean === 'hello trinex' ||
              clean === 'hey trinax' ||
              clean === 'trinax' ||
              clean === 'suno trinax' ||
              clean === 'hi trinax' ||
              clean === 'hello trinax' ||
              clean === 'hey trainex' ||
              clean === 'trainex';

            if (isWakeWordOnly) {
              playWakeChime();
              setVoiceFeedbackText('TRINEX: Haan boliye! (I am listening, what should I do?)');
              speak('Yes, I am listening');
              isProcessingRef.current = false;
            } else {
              // Command received!
              playExecuteChime();
              setPrompt(heard);
              setVoiceFeedbackText(`Executing: "${heard}"...`);
              await handleSubmit(undefined, heard);
            }
          } else {
            setVoiceFeedbackText(null);
            isProcessingRef.current = false;
          }
        } catch (err) {
          console.warn('Transcription request error:', err);
          setVoiceFeedbackText(null);
          isProcessingRef.current = false;
        }
      };
    } catch {
      isProcessingRef.current = false;
      setVoiceFeedbackText(null);
    }
  };

  // Continuous Hands-Free VAD Loop
  const startContinuousVadLoop = () => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }

    const analyser = analyserRef.current;
    if (!analyser) return;

    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      if (!handsFreeRef.current) {
        setAudioLevel(0);
        return;
      }

      analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) {
        sum += dataArray[i];
      }
      const avg = sum / dataArray.length;
      const level = Math.min(100, Math.round((avg / 128) * 100));
      setAudioLevel(level);

      const now = Date.now();

      // Voice Activity Detection threshold (level > 10)
      if (level > 10 && !isProcessingRef.current) {
        lastSpeechTimeRef.current = now;

        if (!isRecordingSliceRef.current && streamRef.current && streamRef.current.active) {
          isRecordingSliceRef.current = true;
          setIsListening(true);
          setVoiceFeedbackText('Hearing speech...');
          audioChunksRef.current = [];

          try {
            const mr = new MediaRecorder(streamRef.current);
            mediaRecorderRef.current = mr;

            mr.ondataavailable = (e) => {
              if (e.data && e.data.size > 0) {
                audioChunksRef.current.push(e.data);
              }
            };

            mr.onstop = () => {
              isRecordingSliceRef.current = false;
              setIsListening(false);
              if (audioChunksRef.current.length > 0) {
                handleAudioSlice(new Blob(audioChunksRef.current, { type: 'audio/webm' }));
              }
            };

            mr.start(200);
          } catch (err) {
            console.warn('MediaRecorder slice error:', err);
            isRecordingSliceRef.current = false;
            setIsListening(false);
          }
        }
      } else if (
        isRecordingSliceRef.current &&
        now - lastSpeechTimeRef.current > 1400 // 1.4s of silence after speaking
      ) {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          try {
            mediaRecorderRef.current.stop();
          } catch {}
        }
      }

      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);
  };

  // Web Speech Recognition Engine (for instant live typing & wake words)
  const initSpeechRecognition = () => {
    if (typeof window === 'undefined') return;
    const SpeechRecognitionClass =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognitionClass) return;

    try {
      if (speechRecognitionRef.current) {
        try {
          speechRecognitionRef.current.abort();
        } catch {}
      }

      const recognition = new SpeechRecognitionClass();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-IN';

      recognition.onresult = (event: any) => {
        let interimText = '';
        let finalText = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal) {
            finalText += item[0].transcript;
          } else {
            interimText += item[0].transcript;
          }
        }

        const currentSpeech = (finalText || interimText).trim();
        if (currentSpeech) {
          setPrompt(currentSpeech);
          setVoiceFeedbackText(`Listening: "${currentSpeech}"`);
        }

        if (finalText && finalText.trim().length > 1) {
          const clean = finalText.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();

          const isWakeWordOnly =
            clean === 'hey trinex' ||
            clean === 'trinex' ||
            clean === 'suno trinex' ||
            clean === 'hi trinex' ||
            clean === 'hello trinex' ||
            clean === 'hey trinax' ||
            clean === 'trinax' ||
            clean === 'suno trinax' ||
            clean === 'hi trinax' ||
            clean === 'hello trinax' ||
            clean === 'hey trainex' ||
            clean === 'trainex';

          if (isWakeWordOnly) {
            playWakeChime();
            setVoiceFeedbackText('TRINEX: Haan boliye! (I am listening, what should I do?)');
            speak('Yes, I am listening');
            setPrompt('');
          } else {
            playExecuteChime();
            setVoiceFeedbackText(`Executing: "${finalText.trim()}"...`);
            handleSubmit(undefined, finalText.trim());
          }
        }
      };

      recognition.onerror = (e: any) => {
        if (e.error !== 'no-speech' && e.error !== 'aborted') {
          console.warn('[WebSpeech] Recognition notice:', e.error);
        }
      };

      recognition.onend = () => {
        if (handsFreeRef.current) {
          try {
            recognition.start();
          } catch {}
        }
      };

      recognition.start();
      speechRecognitionRef.current = recognition;
    } catch (err: any) {
      console.warn('[WebSpeech] Speech recognition notice:', err.message);
    }
  };

  // Initialize Microphone & Web Audio Engine
  const initHandsFreeMic = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;

    try {
      if (!streamRef.current || !streamRef.current.active) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
        streamRef.current = stream;
      }

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx && (!audioContextRef.current || audioContextRef.current.state === 'closed')) {
        const ctx = new AudioCtx();
        audioContextRef.current = ctx;
        const source = ctx.createMediaStreamSource(streamRef.current);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        analyserRef.current = analyser;
      }

      startContinuousVadLoop();
      initSpeechRecognition();
    } catch (err: any) {
      console.warn('[Hands-Free] Mic access notice:', err?.message || err);
    }
  };

  // Stop Hands-Free Audio
  const stopHandsFree = () => {
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.abort();
      } catch {}
      speechRecognitionRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        audioContextRef.current.close();
      } catch {}
      audioContextRef.current = null;
    }
    setIsListening(false);
    isRecordingSliceRef.current = false;
    isProcessingRef.current = false;
    setAudioLevel(0);
  };

  // Toggle Hands-Free Listening
  const toggleHandsFree = () => {
    const next = !isHandsFree;
    setIsHandsFree(next);
    handsFreeRef.current = next;

    if (next) {
      initHandsFreeMic();
    } else {
      stopHandsFree();
      setVoiceFeedbackText('Hands-free voice recognition paused.');
      setTimeout(() => setVoiceFeedbackText(null), 2500);
    }
  };

  // Start Hands-Free on mount automatically
  useEffect(() => {
    handsFreeRef.current = true;
    initHandsFreeMic();

    const handleUnlock = () => {
      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
        audioContextRef.current.resume();
      }
    };

    window.addEventListener('click', handleUnlock, { once: true });
    window.addEventListener('keydown', handleUnlock, { once: true });

    return () => {
      window.removeEventListener('click', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
      stopHandsFree();
    };
  }, []);

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-8 max-w-6xl mx-auto">
      {/* Greeting & AI Orb Section */}
      <div className="text-center space-y-3 pt-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-xs font-mono text-cyan-300">
          <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
          <span>TRINEX • Always-Listening Desktop Voice Agent</span>
        </div>

        <h1 className="text-3xl font-bold tracking-tight text-white">
          Meet <span className="bg-gradient-to-r from-violet-400 via-cyan-300 to-indigo-400 bg-clip-text text-transparent">TRINEX</span>. Your Digital World, In One Voice.
        </h1>

        <div className="py-6 flex justify-center">
          <AiOrb state={isListening ? 'listening' : orbState} size="lg" />
        </div>
      </div>

      {/* Prominent Command Input Form & Live Hands-Free Status */}
      <div className="max-w-2xl mx-auto space-y-3">
        {/* Hands-Free Wake Word Live Status Banner */}
        <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-surface border border-border/80 shadow-inner">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5">
              {isHandsFree ? (
                <>
                  <span
                    className={`animate-ping absolute inline-flex h-full w-full rounded-full ${
                      audioLevel > 10 ? 'bg-cyan-400' : 'bg-emerald-400'
                    } opacity-75`}
                  />
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                      audioLevel > 10 ? 'bg-cyan-400' : 'bg-emerald-500'
                    }`}
                  />
                </>
              ) : (
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-gray-500" />
              )}
            </span>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono font-medium text-gray-200">
                {isHandsFree ? (
                  audioLevel > 10 ? (
                    <span className="text-cyan-300 font-semibold flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5 animate-pulse text-cyan-400" />
                      TRINEX Hearing You... ({audioLevel}%)
                    </span>
                  ) : (
                    <span>
                      TRINEX Live • Say <strong className="text-cyan-300">"Hey Trinex"</strong> anytime (No clicks needed)
                    </span>
                  )
                ) : (
                  <span className="text-gray-400">Hands-Free Paused (Click to enable)</span>
                )}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Live 8-bar Volume Audio Waveform */}
            {isHandsFree && (
              <div className="flex items-center gap-0.5 h-3 w-16 px-1">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((bar) => {
                  const threshold = bar * 11;
                  const isActive = audioLevel >= threshold;
                  return (
                    <span
                      key={bar}
                      className={`flex-1 rounded-full transition-all duration-75 ${
                        isActive ? 'bg-cyan-400 shadow-sm shadow-cyan-400' : 'bg-gray-700/60'
                      }`}
                      style={{
                        height: isActive ? `${Math.max(4, Math.min(12, (audioLevel / 100) * 12))}px` : '3px'
                      }}
                    />
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={toggleHandsFree}
              className={`text-[10px] font-mono px-2 py-0.5 rounded border transition ${
                isHandsFree
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-surface-elevated text-gray-400 border-border hover:text-white'
              }`}
            >
              {isHandsFree ? 'HANDS-FREE ON' : 'PAUSED'}
            </button>
          </div>
        </div>

        {/* Command Form */}
        <form onSubmit={handleSubmit} className="relative group">
          <div className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-violet-600/30 to-cyan-500/30 blur-lg transition duration-300 group-hover:opacity-100 opacity-60" />

          <div
            className={`relative flex items-center bg-surface-elevated border rounded-2xl p-2 shadow-2xl transition-all ${
              isListening
                ? 'border-accent-cyan shadow-cyan-500/20'
                : 'border-border-light focus-within:border-accent-violet'
            }`}
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Say 'Hey Trinex, open VS Code' or 'Trinex, Notepad chalao' (Zero clicks needed)..."
              className="flex-1 bg-transparent px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none"
              disabled={isSubmitting}
            />

            {/* Voice Feedback Audio Mute Toggle */}
            <button
              type="button"
              onClick={() => setIsVoiceFeedbackEnabled(!isVoiceFeedbackEnabled)}
              className="p-2 rounded-xl text-gray-400 hover:text-gray-200 transition"
              title={isVoiceFeedbackEnabled ? 'Mute AI voice output & chimes' : 'Enable AI voice output & chimes'}
            >
              {isVoiceFeedbackEnabled ? (
                <Volume2 className="w-4 h-4 text-accent-cyan" />
              ) : (
                <VolumeX className="w-4 h-4 text-gray-500" />
              )}
            </button>

            {/* Hands-Free Voice Agent Auto-Listen Toggle */}
            <button
              type="button"
              onClick={toggleHandsFree}
              className={`p-2 rounded-xl text-xs flex items-center gap-1.5 transition ${
                isHandsFree
                  ? 'bg-violet-500/25 text-violet-300 border border-violet-500/50 shadow-sm shadow-violet-500/20'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-surface'
              }`}
              title={
                isHandsFree
                  ? 'Hands-Free Wake Word is ACTIVE: Say "Hey Trinex" anytime (Click to pause)'
                  : 'Hands-Free is PAUSED: Click to enable always-on wake word'
              }
            >
              <Sparkles className={`w-3.5 h-3.5 ${isHandsFree ? 'text-cyan-400 animate-spin' : ''}`} />
              <span className="hidden sm:inline text-[11px] font-mono">
                {isHandsFree ? 'Hands-Free' : 'Paused'}
              </span>
            </button>

            {/* Microphone Status Button */}
            <button
              type="button"
              onClick={toggleHandsFree}
              className={`p-2.5 rounded-xl transition-all mr-1.5 flex items-center gap-1.5 ${
                isListening
                  ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 animate-pulse'
                  : isHandsFree
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-surface'
              }`}
              title={
                isListening
                  ? 'Hearing Speech... (Auto-executes on pause)'
                  : isHandsFree
                  ? 'Microphone is Live & Always Listening for "Hey Trinex"'
                  : 'Microphone Paused (Click to resume)'
              }
            >
              {isListening ? (
                <>
                  <Radio className="w-4 h-4 text-cyan-400 animate-ping" />
                  <span className="text-[10px] font-mono text-cyan-300">
                    {audioLevel > 5 ? `${audioLevel}%` : 'Hearing...'}
                  </span>
                </>
              ) : isHandsFree ? (
                <Mic className="w-4 h-4 text-emerald-400" />
              ) : (
                <MicOff className="w-4 h-4 text-gray-500" />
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

        {/* Quick Command Suggestions / Action Chips */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <span className="text-[11px] text-gray-500 font-mono flex items-center gap-1 mr-1">
            <Sparkles className="w-3 h-3 text-cyan-400" />
            Try commands:
          </span>
          {[
            { label: 'VS Code open karo', icon: '💻' },
            { label: 'Wellfound par job search aur auto apply karo', icon: '🚀' },
            { label: 'LinkedIn par React developer job dhundo', icon: '💼' },
            { label: 'Notepad chalao', icon: '📝' },
            { label: 'Wellfound open karo', icon: '🌐' },
            { label: 'Chrome me YouTube on karo', icon: '🎥' },
            { label: 'Calculator kholo', icon: '🧮' },
            { label: 'JWT secret generate karo', icon: '🔑' },
            { label: 'Clear all missions', icon: '🧹' }
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => {
                setPrompt(chip.label);
                handleSubmit(undefined, chip.label);
              }}
              className="text-xs px-2.5 py-1.5 rounded-xl bg-surface/80 hover:bg-surface-elevated border border-border/70 hover:border-cyan-500/40 text-gray-300 hover:text-white transition flex items-center gap-1.5 shadow-sm active:scale-95"
            >
              <span>{chip.icon}</span>
              <span>{chip.label}</span>
            </button>
          ))}
        </div>

        {/* Live Voice Status Indicator Bar */}
        {voiceFeedbackText && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border text-[11px] text-gray-300 animate-fade-in">
            <span
              className={`w-2 h-2 rounded-full ${
                isListening ? 'bg-cyan-400 animate-ping' : 'bg-emerald-400'
              }`}
            />
            <span className="flex-1 font-mono truncate">{voiceFeedbackText}</span>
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
            No missions yet. Say <strong className="text-cyan-300">"Hey Trinex, open VS Code"</strong> or speak any command.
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
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-mono font-medium ${
                        mission.status === 'completed'
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          : mission.status === 'executing'
                          ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20'
                          : mission.status === 'awaiting_approval'
                          ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                          : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                      }`}
                    >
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

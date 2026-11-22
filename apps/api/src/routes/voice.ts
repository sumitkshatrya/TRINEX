import { Router } from 'express';
import { execFile } from 'node:child_process';
import { LanguageDetector } from '@deskpilot/voice-engine';
import { AppState } from '../state.js';

export function createVoiceRouter(state: AppState): Router {
  const router = Router();

  // Status of Voice System
  router.get('/voice/status', (req, res) => {
    res.json({
      success: true,
      supportedLanguages: ['hi', 'hinglish', 'en'],
      nativeTtsAvailable: process.platform === 'win32',
      speechRecognitionMode: 'hybrid_web_and_local',
      aiVoiceApiKeyConfigured: Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY),
      timestamp: new Date().toISOString()
    });
  });

  // Text-To-Speech (Native Windows SAPI Synthesizer via safe EncodedCommand)
  router.post('/voice/speak', async (req, res) => {
    const { text, language = 'en' } = req.body;
    if (!text || typeof text !== 'string') {
      res.status(400).json({ success: false, error: 'Text is required for speech synthesis' });
      return;
    }

    const cleanText = text.replace(/['"`;$|&><\\]/g, ' ').slice(0, 300);

    if (process.platform === 'win32') {
      try {
        const psScript = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.Rate = 0
$synth.Volume = 90
$synth.Speak('${cleanText}')
$synth.Dispose()
`;
        const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
        
        // Execute speech asynchronously without blocking response
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], (err) => {
          if (err) console.warn('[Voice API] SAPI TTS playback error:', err.message);
        });

        res.json({
          success: true,
          message: 'Speech synthesis dispatched',
          text: cleanText,
          provider: 'windows_sapi'
        });
        return;
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
        return;
      }
    }

    res.json({
      success: true,
      message: 'Speech synthesis requested on non-windows platform (fallback to web client TTS)',
      text: cleanText,
      provider: 'client_fallback'
    });
  });

  // Audio stream transcription endpoint (accepts base64 audio payload)
  router.post('/voice/transcribe-audio', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm', promptHint } = req.body;

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        res.status(400).json({ success: false, error: 'audioBase64 string is required' });
        return;
      }

      // 1. Check if OpenRouter API Key is configured (uses multimodal Google Gemini 2.5 Flash for Hindi/Hinglish/English)
      if (process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim() !== '') {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 12000);

          const openRouterRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
              'Content-Type': 'application/json',
              'HTTP-Referer': 'https://deskpilot.ai',
              'X-Title': 'DeskPilot AI Voice Engine'
            },
            body: JSON.stringify({
              model: 'google/gemini-2.5-flash',
              max_tokens: 80,
              temperature: 0.1,
              messages: [
                {
                  role: 'user',
                  content: [
                    {
                      type: 'text',
                      text: 'Transcribe this voice audio recording accurately. The speaker is talking to their Windows AI assistant TRINEX in Hindi, Hinglish, or English (for example: "Trinex, VS Code open karo", "Hey Trinex, Notepad chalao", "Trinex, Chrome me YouTube on karo", "Trinex, mission delete karo"). Return ONLY the exact spoken command or sentence, without markdown, quotes, formatting or introductory commentary. If the audio is silent or no speech is audible, return EMPTY.'
                    },
                    {
                      type: 'image_url',
                      image_url: {
                        url: `data:${mimeType};base64,${audioBase64}`
                      }
                    }
                  ]
                }
              ]
            }),
            signal: controller.signal
          });
          clearTimeout(timeout);

          if (openRouterRes.ok) {
            const data = (await openRouterRes.json()) as any;
            let transcript = data.choices?.[0]?.message?.content?.trim() || '';
            transcript = transcript.replace(/^["'`]|["'`]$/g, '').trim();

            if (transcript && transcript.toUpperCase() !== 'EMPTY' && transcript.length > 1) {
              const language = LanguageDetector.detect(transcript);
              const normalized = LanguageDetector.normalizeIntent(transcript);

              res.json({
                success: true,
                rawTranscript: transcript,
                language,
                normalizedIntent: normalized,
                provider: 'openrouter_gemini_audio'
              });
              return;
            }
          } else {
            const errData = await openRouterRes.json().catch(() => ({}));
            console.warn('[Voice API] OpenRouter transcription notice:', openRouterRes.status, errData);
          }
        } catch (err: any) {
          console.warn('[Voice API] OpenRouter audio transcription notice:', err.message);
        }
      }

      // 2. Check if OpenAI API Key is present for Whisper
      if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim() !== '') {
        try {
          const audioBuffer = Buffer.from(audioBase64, 'base64');
          const formData = new FormData();
          const blob = new Blob([audioBuffer], { type: mimeType });
          formData.append('file', blob, 'recording.webm');
          formData.append('model', 'whisper-1');
          formData.append('prompt', promptHint || 'DeskPilot automation: VS Code open karo, Notepad chalao, Inspect project');

          const whisperRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
            },
            body: formData
          });

          if (whisperRes.ok) {
            const whisperData = (await whisperRes.json()) as { text: string };
            const transcript = whisperData.text || '';
            const language = LanguageDetector.detect(transcript);
            const normalized = LanguageDetector.normalizeIntent(transcript);

            res.json({
              success: true,
              rawTranscript: transcript,
              language,
              normalizedIntent: normalized,
              provider: 'openai_whisper'
            });
            return;
          }
        } catch (err: any) {
          console.warn('[Voice API] OpenAI Whisper transcription error:', err.message);
        }
      }

      // 3. Check if Gemini API key is configured
      if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== '') {
        try {
          const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
          const geminiRes = await fetch(geminiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      inlineData: {
                        mimeType,
                        data: audioBase64
                      }
                    },
                    {
                      text: 'Transcribe this voice audio accurately. It may be in Hindi, Hinglish, or English. Return only the exact spoken words.'
                    }
                  ]
                }
              ]
            })
          });

          if (geminiRes.ok) {
            const geminiData = (await geminiRes.json()) as any;
            const transcript = geminiData.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
            const language = LanguageDetector.detect(transcript);
            const normalized = LanguageDetector.normalizeIntent(transcript);

            res.json({
              success: true,
              rawTranscript: transcript,
              language,
              normalizedIntent: normalized,
              provider: 'gemini_audio'
            });
            return;
          }
        } catch (err: any) {
          console.warn('[Voice API] Gemini Audio transcription error:', err.message);
        }
      }

      // 4. Fallback if a prompt hint was provided
      if (promptHint && promptHint.trim()) {
        const language = LanguageDetector.detect(promptHint);
        const normalized = LanguageDetector.normalizeIntent(promptHint);
        res.json({
          success: true,
          rawTranscript: promptHint,
          language,
          normalizedIntent: normalized,
          provider: 'hint_fallback'
        });
        return;
      }

      // 5. If no audible speech detected
      res.status(400).json({
        success: false,
        error: 'No audible speech was recognized. Please speak clearly into your microphone.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Intent Transcription & Normalization
  router.post('/voice/transcribe', async (req, res) => {
    const { text } = req.body;
    if (!text || typeof text !== 'string') {
      res.status(400).json({ success: false, error: 'Transcript text is required' });
      return;
    }

    const language = LanguageDetector.detect(text);
    const normalized = LanguageDetector.normalizeIntent(text);

    res.json({
      success: true,
      rawTranscript: text,
      language,
      normalizedIntent: normalized
    });
  });

  return router;
}

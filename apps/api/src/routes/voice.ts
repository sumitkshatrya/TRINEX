import { Router } from 'express';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { LanguageDetector } from '@deskpilot/voice-engine';
import { AppState } from '../state.js';

const execAsync = promisify(exec);

export function createVoiceRouter(state: AppState): Router {
  const router = Router();

  // Status of Voice System
  router.get('/voice/status', (req, res) => {
    res.json({
      success: true,
      supportedLanguages: ['hi', 'hinglish', 'en'],
      nativeTtsAvailable: process.platform === 'win32',
      speechRecognitionMode: 'hybrid_web_and_local',
      timestamp: new Date().toISOString()
    });
  });

  // Text-To-Speech (Native Windows SAPI Synthesizer)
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
        `;
        // Execute speech asynchronously without blocking response
        execAsync(`powershell -NoProfile -Command "${psScript.replace(/\n/g, ' ')}"`)
          .catch((err) => console.warn('TTS playback error:', err.message));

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

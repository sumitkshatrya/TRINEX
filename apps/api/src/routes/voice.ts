import { Router } from 'express';
import { z } from 'zod';
import {
  LanguageDetector,
  VOICE_ONBOARDING_PROMPT,
  generateTimeBasedGreeting,
  isValidIanaTimezone,
  resolveEffectiveTimezone
} from '@deskpilot/voice-engine';
import {
  PlaybackStatusSchema,
  TimezoneModeSchema,
  VoiceProfileIdSchema,
  VoiceProviderIdSchema
} from '@deskpilot/shared-types';
import { AppState } from '../state.js';
import { validateBody } from '../middleware/validation.js';

const VoiceSpeakSchema = z.object({
  text: z
    .string()
    .min(1, 'Text is required for speech synthesis')
    .max(1000, 'Text exceeds limit of 1000 characters'),
  language: z.string().optional(),
  voice: VoiceProfileIdSchema.optional(),
  provider: VoiceProviderIdSchema.optional(),
  userId: z.string().min(1).optional(),
  sessionId: z.string().optional()
});

const VoiceConfigUpdateSchema = z.object({
  userId: z.string().min(1).optional(),
  selectedVoice: VoiceProfileIdSchema.nullable().optional(),
  hasCompletedVoiceSetup: z.boolean().optional(),
  voiceProvider: VoiceProviderIdSchema.optional(),
  voiceId: z.string().optional(),
  language: z.string().optional(),
  isMuted: z.boolean().optional(),
  voiceEnabled: z.boolean().optional(),
  greetingEnabled: z.boolean().optional(),
  autoGreetingEnabled: z.boolean().optional(),
  speechRate: z.number().min(0.5).max(2.0).optional(),
  speechVolume: z.number().min(0).max(1).optional(),
  micSensitivity: z.number().min(0.2).max(2.5).optional(),
  noiseSuppression: z.boolean().optional(),
  echoCancellation: z.boolean().optional(),
  preferredMicDeviceId: z.string().max(256).optional(),
  timezoneMode: TimezoneModeSchema.optional(),
  manualTimezone: z
    .string()
    .refine((tz) => tz === '' || isValidIanaTimezone(tz), 'Invalid IANA timezone identifier')
    .optional(),
  detectedTimezone: z
    .string()
    .refine((tz) => tz === '' || isValidIanaTimezone(tz), 'Invalid IANA timezone identifier')
    .optional(),
  playbackStatus: PlaybackStatusSchema.optional()
});

const VoiceStopSchema = z.object({
  userId: z.string().min(1).optional(),
  reason: z.string().optional()
});

const ALLOWED_AUDIO_MIME_BASES = new Map<string, { normalizedMime: string; ext: string; format: string }>([
  ['audio/webm', { normalizedMime: 'audio/webm', ext: 'webm', format: 'webm' }],
  ['audio/mp4', { normalizedMime: 'audio/mp4', ext: 'mp4', format: 'mp4' }],
  ['audio/m4a', { normalizedMime: 'audio/mp4', ext: 'm4a', format: 'mp4' }],
  ['audio/x-m4a', { normalizedMime: 'audio/mp4', ext: 'm4a', format: 'mp4' }],
  ['audio/aac', { normalizedMime: 'audio/aac', ext: 'aac', format: 'aac' }],
  ['audio/wav', { normalizedMime: 'audio/wav', ext: 'wav', format: 'wav' }],
  ['audio/x-wav', { normalizedMime: 'audio/wav', ext: 'wav', format: 'wav' }],
  ['audio/wave', { normalizedMime: 'audio/wav', ext: 'wav', format: 'wav' }],
  ['audio/mpeg', { normalizedMime: 'audio/mpeg', ext: 'mp3', format: 'mp3' }],
  ['audio/mp3', { normalizedMime: 'audio/mpeg', ext: 'mp3', format: 'mp3' }],
  ['audio/ogg', { normalizedMime: 'audio/ogg', ext: 'ogg', format: 'ogg' }]
]);

export function normalizeAudioMimeType(rawMime?: string): {
  valid: boolean;
  normalizedMime: string;
  ext: string;
  format: string;
} {
  const cleaned = String(rawMime || 'audio/webm')
    .trim()
    .toLowerCase();
  const base = cleaned.split(';')[0]?.trim() || '';
  const match = ALLOWED_AUDIO_MIME_BASES.get(base);
  if (!match) {
    return { valid: false, normalizedMime: base, ext: 'webm', format: 'webm' };
  }
  return { valid: true, ...match };
}

const VoiceTranscribeAudioSchema = z.object({
  audioBase64: z
    .string()
    .min(1, 'audioBase64 string is required')
    .max(8_000_000, 'Audio payload exceeds maximum allowed size'),
  mimeType: z
    .string()
    .max(120)
    .refine((val) => normalizeAudioMimeType(val).valid, {
      message: 'Unsupported or invalid audio MIME type. Supported: webm, mp4/m4a, aac, wav, mp3/mpeg, ogg'
    })
    .optional()
    .default('audio/webm'),
  promptHint: z.string().max(300).optional()
});

const VoiceTranscribeSchema = z.object({
  text: z.string().min(1, 'Transcript text is required').max(2000)
});

function resolveUserId(req: any): string {
  const fromBody = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  const fromQuery = typeof req.query?.userId === 'string' ? req.query.userId.trim() : '';
  const fromHeader =
    typeof req.headers?.['x-user-id'] === 'string' ? req.headers['x-user-id'].trim() : '';
  const candidate = fromBody || fromQuery || fromHeader || 'default';
  if (
    candidate === '__proto__' ||
    candidate === 'constructor' ||
    candidate === 'prototype' ||
    !/^[a-zA-Z0-9_.-]{1,64}$/.test(candidate)
  ) {
    return 'default';
  }
  return candidate;
}

export function createVoiceRouter(state: AppState): Router {
  const router = Router();

  // Status & Capabilities of Voice System
  router.get('/voice/status', (req, res) => {
    const userId = resolveUserId(req);
    const catalog = state.voiceSessionManager.getEnvironmentVoiceCapability();
    const voiceConfig = state.voiceSessionManager.getConfig(userId);
    const activeSession = state.voiceSessionManager.getActiveSession(userId);

    res.json({
      success: true,
      supportedLanguages: ['hi', 'hinglish', 'en'],
      nativeTtsAvailable: process.platform === 'win32',
      speechRecognitionMode: 'hybrid_web_and_local',
      aiVoiceApiKeyConfigured: Boolean(
        process.env.OPENAI_API_KEY ||
          process.env.GEMINI_API_KEY ||
          process.env.OPENROUTER_API_KEY
      ),
      onboardingPrompt: VOICE_ONBOARDING_PROMPT,
      voiceConfig,
      catalog,
      activeSession: activeSession
        ? {
            sessionId: activeSession.sessionId,
            generationId: activeSession.generationId,
            selectedVoice: activeSession.selectedVoice,
            provider: activeSession.provider,
            voiceId: activeSession.voiceId,
            startedAt: activeSession.startedAt
          }
        : null,
      timestamp: new Date().toISOString()
    });
  });

  // Voice provider health & capability diagnostics
  router.get('/voice/diagnostics', (req, res) => {
    const userId = resolveUserId(req);
    const catalog = state.voiceSessionManager.getEnvironmentVoiceCapability();
    const voiceConfig = state.voiceSessionManager.getConfig(userId);
    res.json({
      success: true,
      platform: process.platform,
      cloudTranscriptionConfigured: Boolean(
        process.env.OPENROUTER_API_KEY?.trim() ||
          process.env.OPENAI_API_KEY?.trim() ||
          process.env.GEMINI_API_KEY?.trim()
      ),
      supportedUploadMimeTypes: Array.from(ALLOWED_AUDIO_MIME_BASES.keys()),
      providerHealth: catalog.providerHealth || [],
      activeProvider: catalog.activeProvider,
      availableProviders: catalog.availableProviders,
      voiceConfig,
      timestamp: new Date().toISOString()
    });
  });

  // Get persisted user voice preference & catalog
  router.get('/voice/config', (req, res) => {
    const userId = resolveUserId(req);
    const voiceConfig = state.voiceSessionManager.getConfig(userId);
    const catalog = state.voiceSessionManager.getEnvironmentVoiceCapability();

    res.json({
      success: true,
      voiceConfig,
      catalog,
      onboardingPrompt: VOICE_ONBOARDING_PROMPT
    });
  });

  // Compute localized time-based greeting using client or persisted IANA timezone
  router.get('/voice/greeting', (req, res) => {
    const userId = resolveUserId(req);
    const voiceConfig = state.voiceSessionManager.getConfig(userId);
    const queryTz = typeof req.query?.timezone === 'string' ? req.query.timezone.trim() : undefined;
    const { timezone, source } = resolveEffectiveTimezone({
      timezoneMode: voiceConfig.timezoneMode,
      manualTimezone: voiceConfig.manualTimezone,
      detectedTimezone: voiceConfig.detectedTimezone,
      browserTimezone: isValidIanaTimezone(queryTz) ? queryTz : undefined
    });
    const greeting = generateTimeBasedGreeting({ timeZone: timezone });

    res.json({
      success: true,
      greeting,
      timezoneSource: source,
      greetingEnabled: voiceConfig.greetingEnabled,
      autoGreetingEnabled: voiceConfig.autoGreetingEnabled,
      voiceEnabled: voiceConfig.voiceEnabled && !voiceConfig.isMuted,
      selectedVoice: voiceConfig.selectedVoice,
      hasCompletedVoiceSetup: voiceConfig.hasCompletedVoiceSetup
    });
  });

  // Update persisted user voice preference (cancels active audio if voice switched or muted)
  router.put('/voice/config', validateBody(VoiceConfigUpdateSchema), (req, res) => {
    const userId = resolveUserId(req);
    const updated = state.voiceSessionManager.updateConfig(userId, req.body);
    const catalog = state.voiceSessionManager.getEnvironmentVoiceCapability();

    state.logAudit('user', 'voice:config_update', userId, 'LOW', 'SUCCESS', {
      selectedVoice: updated.selectedVoice,
      voiceProvider: updated.voiceProvider,
      isMuted: updated.isMuted
    });

    res.json({
      success: true,
      voiceConfig: updated,
      catalog
    });
  });

  // Explicit voice selection endpoint (Female or TRINEX)
  router.post(
    '/voice/select',
    validateBody(
      z.object({
        userId: z.string().min(1).optional(),
        voice: VoiceProfileIdSchema,
        provider: VoiceProviderIdSchema.optional()
      })
    ),
    (req, res) => {
      const userId = resolveUserId(req);
      const { voice, provider } = req.body;

      state.voiceSessionManager.stopSession(userId, `switched_to_${voice}`);
      const updated = state.voiceSessionManager.updateConfig(userId, {
        selectedVoice: voice,
        hasCompletedVoiceSetup: true,
        voiceProvider: provider,
        playbackStatus: 'idle'
      });

      state.logAudit('user', 'voice:select', voice, 'LOW', 'SUCCESS', {
        userId,
        voiceId: updated.voiceId,
        provider: updated.voiceProvider
      });

      res.json({
        success: true,
        voiceConfig: updated,
        catalog: state.voiceSessionManager.getEnvironmentVoiceCapability()
      });
    }
  );

  // Stop active backend TTS playback immediately
  router.post('/voice/stop', validateBody(VoiceStopSchema), (req, res) => {
    const userId = resolveUserId(req);
    const result = state.voiceSessionManager.stopSession(
      userId,
      req.body.reason || 'stopped_via_api'
    );
    state.voiceSessionManager.updateConfig(userId, { playbackStatus: 'stopped' });

    res.json({
      success: true,
      ...result
    });
  });

  // Text-To-Speech (Single active session, strict voice isolation, cloud or SAPI fallback)
  router.post('/voice/speak', validateBody(VoiceSpeakSchema), async (req, res) => {
    const userId = resolveUserId(req);
    const { text, language = 'en', voice, provider, sessionId } = req.body;

    try {
      const result = await state.voiceSessionManager.speak({
        userId,
        text,
        language,
        voice,
        provider,
        sessionId
      });

      res.json({
        success: !result.cancelled,
        ...result,
        text
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Audio stream transcription endpoint (accepts base64 audio payload)
  router.post('/voice/transcribe-audio', validateBody(VoiceTranscribeAudioSchema), async (req, res) => {
    const requestAbort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) {
        requestAbort.abort('client_disconnected');
      }
    });

    try {
      const { audioBase64, mimeType = 'audio/webm', promptHint } = req.body;
      const mimeMeta = normalizeAudioMimeType(mimeType);
      const cleanMime = mimeMeta.normalizedMime;
      const audioFormat = mimeMeta.format;

      const providerErrors: string[] = [];

      // 1. Check if OpenRouter API Key is configured (uses multimodal Gemini audio models for Hindi/Hinglish/English)
      if (process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim() !== '') {
        const candidateModels = [
          process.env.OPENROUTER_AUDIO_MODEL?.trim(),
          'google/gemini-3.8-flash',
          'google/gemini-4-neon'
        ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

        for (const modelId of candidateModels) {
          try {
            const timeout = setTimeout(() => requestAbort.abort('timeout'), 12000);

            const openRouterRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
                'Content-Type': 'application/json',
                'HTTP-Referer': 'https://trinex.ai',
                'X-Title': 'TRINEX AI Voice Engine'
              },
              body: JSON.stringify({
                model: modelId,
                max_tokens: 80,
                temperature: 0.1,
                messages: [
                  {
                    role: 'user',
                    content: [
                      {
                        type: 'text',
                        text: 'Transcribe this voice audio recording accurately. The speaker is talking to their AI assistant TRINEX in Hindi, Hinglish, or English (for example: "Trinex, VS Code open karo", "Hey Trinex, Notepad chalao", "Trinex, YouTube open karo", "Trinex, mission delete karo"). Return ONLY the exact spoken command or sentence, without markdown, quotes, formatting or introductory commentary. If the audio is silent or no speech is audible, return EMPTY.'
                      },
                      {
                        type: 'input_audio',
                        input_audio: {
                          data: audioBase64,
                          format: audioFormat
                        }
                      }
                    ]
                  }
                ]
              }),
              signal: requestAbort.signal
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
                  mimeType: cleanMime,
                  provider: `openrouter:${modelId}`
                });
                return;
              }
              break;
            } else {
              const errData = (await openRouterRes.json().catch(() => ({}))) as any;
              const errMsg = errData?.error?.message || `HTTP ${openRouterRes.status}`;
              providerErrors.push(`OpenRouter (${modelId}): ${errMsg}`);
              console.warn('[Voice API] OpenRouter transcription notice:', openRouterRes.status, errMsg);
              // Stop retrying other models if balance/auth error (401/402)
              if (openRouterRes.status === 401 || openRouterRes.status === 402) {
                break;
              }
            }
          } catch (err: any) {
            if (requestAbort.signal.aborted) {
              return;
            }
            providerErrors.push(`OpenRouter (${modelId}): ${err.message}`);
            console.warn('[Voice API] OpenRouter audio transcription notice:', err.message);
          }
        }
      }

      // 2. Check if OpenAI API Key is present for Whisper
      if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim() !== '') {
        try {
          const audioBuffer = Buffer.from(audioBase64, 'base64');
          const formData = new FormData();
          const blob = new Blob([audioBuffer], { type: cleanMime });
          formData.append('file', blob, `recording.${mimeMeta.ext}`);
          formData.append('model', 'whisper-1');
          formData.append(
            'prompt',
            promptHint || 'TRINEX automation: VS Code open karo, Notepad chalao, Inspect project'
          );

          const whisperRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
            },
            body: formData,
            signal: requestAbort.signal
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
              mimeType: cleanMime,
              provider: 'openai_whisper'
            });
            return;
          }
        } catch (err: any) {
          if (requestAbort.signal.aborted) return;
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
                        mimeType: cleanMime,
                        data: audioBase64
                      }
                    },
                    {
                      text: 'Transcribe this voice audio accurately. It may be in Hindi, Hinglish, or English. Return only the exact spoken words.'
                    }
                  ]
                }
              ]
            }),
            signal: requestAbort.signal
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
          if (requestAbort.signal.aborted) return;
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

      // 5. Silent frame or cloud provider failure
      res.json({
        success: false,
        rawTranscript: '',
        cloudProviderError: providerErrors.length > 0 ? providerErrors[0] : undefined,
        message:
          providerErrors.length > 0
            ? `Cloud STT unavailable (${providerErrors[0]}). Browser Speech Recognition / Push-to-Talk remains active.`
            : 'No audible speech was recognized. Continuous listening remains active.'
      });
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  });

  // Intent Transcription & Normalization
  router.post('/voice/transcribe', validateBody(VoiceTranscribeSchema), async (req, res) => {
    const { text } = req.body;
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

import { Router } from 'express';
import { z } from 'zod';
import {
  LanguageDetector,
  VOICE_ONBOARDING_PROMPT,
  generateTimeBasedGreeting,
  getSupportedAudioMimeTypes,
  isValidIanaTimezone,
  normalizeAudioMimeType,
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
import { requireRole } from '../middleware/auth.js';

export { normalizeAudioMimeType };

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
  if (req.auth?.authenticated && req.auth.role !== 'admin' && req.auth.userId) {
    return req.auth.userId;
  }
  const fromBody = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  const fromQuery = typeof req.query?.userId === 'string' ? req.query.userId.trim() : '';
  const fromHeader =
    typeof req.headers?.['x-user-id'] === 'string' ? req.headers['x-user-id'].trim() : '';
  const candidate = fromBody || fromQuery || fromHeader || req.auth?.userId || 'default';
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
      nativeTtsAvailable: catalog.availableProviders.includes('windows_sapi'),
      speechRecognitionMode: 'hybrid_web_and_local',
      aiVoiceApiKeyConfigured: Boolean(
        process.env.OPENAI_API_KEY?.trim() ||
          process.env.GEMINI_API_KEY?.trim() ||
          process.env.OPENROUTER_API_KEY?.trim()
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

  // Voice provider health & capability diagnostics (actively refreshes Windows SAPI probe when requested)
  router.get('/voice/diagnostics', async (req, res) => {
    const userId = resolveUserId(req);
    const forceRefresh = req.query?.refresh === 'true' || req.query?.refresh === '1';
    const catalog = await state.voiceSessionManager.refreshCapabilities(forceRefresh);
    const voiceConfig = state.voiceSessionManager.getConfig(userId);
    const sttHealth = state.voiceSessionManager.sttOrchestrator.getHealthSnapshots();
    const sapiProbe = state.voiceSessionManager.windowsSapiProvider.getCachedProbe();

    res.json({
      success: true,
      platform: process.platform,
      cloudTranscriptionConfigured: Boolean(
        process.env.OPENROUTER_API_KEY?.trim() ||
          process.env.OPENAI_API_KEY?.trim() ||
          process.env.GEMINI_API_KEY?.trim()
      ),
      supportedUploadMimeTypes: getSupportedAudioMimeTypes(),
      providerHealth: catalog.providerHealth || [],
      sttProviderHealth: sttHealth,
      windowsSapi: sapiProbe
        ? {
            available: sapiProbe.available,
            powershellFound: Boolean(sapiProbe.powershellPath),
            voiceCount: sapiProbe.voices.length,
            error: sapiProbe.error,
            checkedAt: sapiProbe.checkedAt
          }
        : null,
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
  router.put('/voice/config', requireRole('operator'), validateBody(VoiceConfigUpdateSchema), (req, res) => {
    const userId = resolveUserId(req);
    const updated = state.voiceSessionManager.updateConfig(userId, req.body);
    const catalog = state.voiceSessionManager.getEnvironmentVoiceCapability();

    state.logAudit(req.auth?.userId || userId, 'voice:config_update', userId, 'LOW', 'SUCCESS', {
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
    requireRole('operator'),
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
  router.post('/voice/stop', requireRole('operator'), validateBody(VoiceStopSchema), (req, res) => {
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

  // Text-To-Speech (Single active session, strict voice isolation, cloud or verified SAPI fallback)
  router.post('/voice/speak', requireRole('operator'), validateBody(VoiceSpeakSchema), async (req, res) => {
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
        success: !result.cancelled && !result.error,
        ...result,
        text
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Audio stream transcription endpoint with independent per-provider timeouts & client-disconnect cancellation
  router.post('/voice/transcribe-audio', requireRole('operator'), validateBody(VoiceTranscribeAudioSchema), async (req, res) => {
    const clientAbort = new AbortController();
    const onDisconnect = () => {
      if (!res.writableEnded && !clientAbort.signal.aborted) {
        clientAbort.abort('client_disconnected');
      }
    };
    req.on('aborted', onDisconnect);
    res.on('close', () => {
      if (!res.writableFinished) {
        onDisconnect();
      }
    });

    try {
      const { audioBase64, mimeType = 'audio/webm', promptHint } = req.body;
      const mimeMeta = normalizeAudioMimeType(mimeType);

      const sttResult = await state.voiceSessionManager.sttOrchestrator.transcribeWithFallback(
        {
          audioBase64,
          mimeType,
          normalizedMime: mimeMeta.normalizedMime,
          ext: mimeMeta.ext,
          format: mimeMeta.format,
          promptHint
        },
        clientAbort.signal
      );

      if (sttResult.cancelled || clientAbort.signal.aborted || res.writableEnded) {
        return;
      }

      if (sttResult.success && sttResult.transcript) {
        const language = LanguageDetector.detect(sttResult.transcript);
        const normalized = LanguageDetector.normalizeIntent(sttResult.transcript);

        res.json({
          success: true,
          rawTranscript: sttResult.transcript,
          language,
          normalizedIntent: normalized,
          mimeType: mimeMeta.normalizedMime,
          provider: sttResult.provider,
          attempts: sttResult.attempts,
          totalLatencyMs: sttResult.totalLatencyMs
        });
        return;
      }

      // Prompt hint fallback only when audio itself was not recognized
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

      const providerHealth = state.voiceSessionManager.sttOrchestrator.getHealthSnapshots();
      if (sttResult.emptyAudio || sttResult.configuredProviderCount === 0) {
        res.json({
          success: false,
          rawTranscript: '',
          emptyAudio: Boolean(sttResult.emptyAudio),
          cloudTranscriptionConfigured: sttResult.configuredProviderCount > 0,
          attempts: sttResult.attempts,
          providerHealth,
          message:
            sttResult.configuredProviderCount === 0
              ? 'No cloud STT API key configured. Browser Speech Recognition / Push-to-Talk remains active.'
              : 'No audible speech was recognized. Continuous listening remains active.'
        });
        return;
      }

      const status = sttResult.deadlineExceeded ? 504 : 502;
      res.status(status).json({
        success: false,
        rawTranscript: '',
        cloudProviderError: sttResult.errors[0] || 'All STT providers failed',
        providerErrors: sttResult.errors,
        attempts: sttResult.attempts,
        providerHealth,
        totalLatencyMs: sttResult.totalLatencyMs,
        message: `Cloud STT unavailable (${sttResult.errors[0] || 'provider failure'}). Browser Speech Recognition / Push-to-Talk remains active.`
      });
    } catch (err: any) {
      if (!res.headersSent && !clientAbort.signal.aborted) {
        res.status(500).json({ success: false, error: err?.message || 'Transcription failed' });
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

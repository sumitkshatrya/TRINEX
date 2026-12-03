import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import {
  VoiceStateMachine,
  isValidWavBytes,
  normalizeMediaError,
  sanitizeVoiceErrorMessage
} from '@deskpilot/voice-engine';
import {
  buildBackendSpawnSpec,
  isSafeExternalUrl,
  isTrustedMediaOrigin
} from '../../apps/desktop/src/backend-launcher.js';
import { STTOrchestrator } from '../../apps/api/src/voice/stt/STTOrchestrator.js';
import { WindowsSAPIProvider, WindowsSAPIExecutor } from '../../apps/api/src/voice/tts/WindowsSAPIProvider.js';
import { PersistenceManager } from '../../apps/api/src/persistence.js';
import { BackendVoiceSessionManager } from '../../apps/api/src/services/voice-session-manager.js';
import { createVoiceRouter } from '../../apps/api/src/routes/voice.js';
import { AudioPlaybackManager } from '../../apps/web/src/services/AudioPlaybackManager.js';
import {
  getMediaStreamWithFallback,
  normalizeAudioCaptureError
} from '../../apps/web/src/services/VoiceCapabilities.js';

function createValidWavBuffer(payloadBytes = 64): Buffer {
  const buf = Buffer.alloc(44 + payloadBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + payloadBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(payloadBytes, 40);
  return buf;
}

describe('P0 Fix 1: Electron Backend Process Startup & Media Origin Security', () => {
  test('buildBackendSpawnSpec enables ELECTRON_RUN_AS_NODE=1 and hidden window', () => {
    const spec = buildBackendSpawnSpec({
      execPath: 'C:\\Program Files\\TRINEX\\TRINEX.exe',
      apiDistPath: 'D:\\TRINEX\\apps\\api\\dist\\index.js',
      workingDir: 'D:\\TRINEX\\apps\\api',
      port: 4000,
      host: '127.0.0.1'
    });

    assert.strictEqual(spec.command, 'C:\\Program Files\\TRINEX\\TRINEX.exe');
    assert.deepStrictEqual(spec.args, ['D:\\TRINEX\\apps\\api\\dist\\index.js']);
    assert.strictEqual(spec.cwd, 'D:\\TRINEX\\apps\\api');
    assert.strictEqual(spec.env.ELECTRON_RUN_AS_NODE, '1');
    assert.strictEqual(spec.env.PORT, '4000');
    assert.strictEqual(spec.windowsHide, true);
  });

  test('isTrustedMediaOrigin restricts microphone access to trusted app URLs only', () => {
    const prodHtmlPath = path.resolve(os.tmpdir(), 'trinex-dist', 'index.html');
    const prodFileUrl = new URL(`file:///${prodHtmlPath.replace(/\\/g, '/')}`).toString();
    const otherFileUrl = new URL(`file:///${path.resolve(os.tmpdir(), 'evil.html').replace(/\\/g, '/')}`).toString();

    const opts = {
      devServerUrl: 'http://localhost:5173',
      prodHtmlPath
    };

    assert.strictEqual(isTrustedMediaOrigin('http://localhost:5173/', opts), true);
    assert.strictEqual(isTrustedMediaOrigin(prodFileUrl, opts), true);
    assert.strictEqual(isTrustedMediaOrigin(otherFileUrl, opts), false);
    assert.strictEqual(isTrustedMediaOrigin('https://evil.example.com', opts), false);
    assert.strictEqual(isTrustedMediaOrigin('javascript:alert(1)', opts), false);

    assert.strictEqual(isSafeExternalUrl('https://github.com'), true);
    assert.strictEqual(isSafeExternalUrl('javascript:alert(1)'), false);
    assert.strictEqual(isSafeExternalUrl('file:///C:/Windows/System32/cmd.exe'), false);
  });
});

describe('P0 Fix 2: STT Provider Fallback & Timeout Isolation', () => {
  test('OpenRouter timeout triggers independent OpenAI Whisper fallback cleanly', async () => {
    const prevOr = process.env.OPENROUTER_API_KEY;
    const prevOai = process.env.OPENAI_API_KEY;
    const prevGem = process.env.GEMINI_API_KEY;

    process.env.OPENROUTER_API_KEY = 'or-test-key';
    process.env.OPENAI_API_KEY = 'sk-test-key';
    delete process.env.GEMINI_API_KEY;

    let openRouterCalls = 0;
    let whisperCalls = 0;

    const mockFetch = (async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('openrouter.ai')) {
        openRouterCalls += 1;
        // Hang until provider's independent AbortSignal fires
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Provider timeout', 'AbortError'));
          });
        });
      }
      if (u.includes('api.openai.com')) {
        whisperCalls += 1;
        assert.strictEqual(init?.signal?.aborted, false, 'Whisper must receive fresh un-aborted signal');
        return new Response(JSON.stringify({ text: 'Open VS Code' }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${u}`);
    }) as unknown as typeof fetch;

    try {
      const orchestrator = new STTOrchestrator({
        fetchFn: mockFetch,
        providerTimeoutMs: 220,
        overallDeadlineMs: 5000,
        maxRetriesPerProvider: 0
      });

      const clientAbort = new AbortController();
      const result = await orchestrator.transcribeWithFallback(
        {
          audioBase64: Buffer.from('fake-audio').toString('base64'),
          mimeType: 'audio/webm',
          normalizedMime: 'audio/webm',
          ext: 'webm',
          format: 'webm'
        },
        clientAbort.signal
      );

      assert.strictEqual(result.success, true);
      assert.strictEqual(result.provider, 'openai_whisper');
      assert.strictEqual(result.transcript, 'Open VS Code');
      assert.ok(openRouterCalls >= 1);
      assert.strictEqual(whisperCalls, 1);

      const health = orchestrator.getHealthSnapshots();
      const orHealth = health.find((h) => (h.provider as string) === 'openrouter');
      const oaiHealth = health.find((h) => (h.provider as string) === 'openai_whisper');
      assert.strictEqual(orHealth?.healthy, false);
      assert.strictEqual(oaiHealth?.healthy, true);
    } finally {
      if (prevOr === undefined) delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = prevOr;
      if (prevOai === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOai;
      if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGem;
    }
  });

  test('OpenRouter + Whisper failure falls back to Gemini using header auth (no secret in URL)', async () => {
    const prevOr = process.env.OPENROUTER_API_KEY;
    const prevOai = process.env.OPENAI_API_KEY;
    const prevGem = process.env.GEMINI_API_KEY;

    process.env.OPENROUTER_API_KEY = 'or-test-key';
    process.env.OPENAI_API_KEY = 'sk-test-key';
    process.env.GEMINI_API_KEY = 'AIzaTestSecretKey12345';

    let geminiUrlUsed = '';
    let geminiHeaderKey = '';

    const mockFetch = (async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('openrouter.ai')) {
        return new Response(JSON.stringify({ error: { message: 'Invalid key' } }), { status: 401 });
      }
      if (u.includes('api.openai.com')) {
        return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), { status: 429 });
      }
      if (u.includes('generativelanguage.googleapis.com')) {
        geminiUrlUsed = u;
        geminiHeaderKey = String((init?.headers as any)?.['x-goog-api-key'] || '');
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Notepad kholo' }] } }]
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected URL: ${u}`);
    }) as unknown as typeof fetch;

    try {
      const orchestrator = new STTOrchestrator({
        fetchFn: mockFetch,
        providerTimeoutMs: 500,
        overallDeadlineMs: 5000,
        maxRetriesPerProvider: 0
      });

      const res = await orchestrator.transcribeWithFallback(
        {
          audioBase64: Buffer.from('fake-audio').toString('base64'),
          mimeType: 'audio/webm',
          normalizedMime: 'audio/webm',
          ext: 'webm',
          format: 'webm'
        },
        new AbortController().signal
      );

      assert.strictEqual(res.success, true);
      assert.strictEqual(res.provider, 'gemini_audio');
      assert.strictEqual(res.transcript, 'Notepad kholo');
      assert.ok(!geminiUrlUsed.includes('AIza'), 'Gemini API key must never be sent in URL query string');
      assert.strictEqual(geminiHeaderKey, 'AIzaTestSecretKey12345');
    } finally {
      if (prevOr === undefined) delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = prevOr;
      if (prevOai === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOai;
      if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGem;
    }
  });

  test('Client disconnect stops retries and skips remaining fallback providers; HTTP returns 502 on all-fail', async () => {
    const prevOr = process.env.OPENROUTER_API_KEY;
    const prevOai = process.env.OPENAI_API_KEY;
    const prevGem = process.env.GEMINI_API_KEY;

    process.env.OPENROUTER_API_KEY = 'or-test-key';
    process.env.OPENAI_API_KEY = 'sk-test-key-secret-value';
    delete process.env.GEMINI_API_KEY;

    let whisperCalledAfterAbort = false;
    const clientAbort = new AbortController();

    const abortAwareFetch = (async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('openrouter.ai')) {
        clientAbort.abort('client_disconnected');
        return new Response(JSON.stringify({ error: { message: 'failed' } }), { status: 500 });
      }
      if (u.includes('api.openai.com')) {
        whisperCalledAfterAbort = true;
        return new Response(JSON.stringify({ text: 'Should not run' }), { status: 200 });
      }
      throw new Error('Unexpected fetch');
    }) as unknown as typeof fetch;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-stt-http-'));
    try {
      const orchestrator = new STTOrchestrator({
        fetchFn: abortAwareFetch,
        providerTimeoutMs: 500,
        overallDeadlineMs: 5000,
        maxRetriesPerProvider: 1
      });

      const cancelledRes = await orchestrator.transcribeWithFallback(
        {
          audioBase64: Buffer.from('abc').toString('base64'),
          mimeType: 'audio/webm',
          normalizedMime: 'audio/webm',
          ext: 'webm',
          format: 'webm'
        },
        clientAbort.signal
      );
      assert.strictEqual(cancelledRes.cancelled, true);
      assert.strictEqual(whisperCalledAfterAbort, false);

      // Verify HTTP route returns 502 with structured sanitized errors when all providers fail
      const failingFetch = (async () =>
        new Response(
          JSON.stringify({ error: { message: 'Auth failed Bearer sk-secret1234567890' } }),
          { status: 500 }
        )) as unknown as typeof fetch;

      const persistence = new PersistenceManager(tmpDir);
      const voiceSessionManager = new BackendVoiceSessionManager(persistence, undefined, {
        fetchFn: failingFetch
      });
      const fakeState = { persistence, voiceSessionManager, logAudit: () => ({}) } as any;
      const app = express();
      app.use(express.json());
      app.use('/api/v1', createVoiceRouter(fakeState));

      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const port = (server.address() as any).port;

      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/v1/voice/transcribe-audio`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: Buffer.from('audio-bytes').toString('base64'),
            mimeType: 'audio/webm'
          })
        });
        assert.strictEqual(res.status, 502);
        const body = await res.json();
        assert.strictEqual(body.success, false);
        assert.ok(Array.isArray(body.providerErrors) && body.providerErrors.length >= 2);
        assert.ok(!JSON.stringify(body).includes('sk-secret1234567890'));
      } finally {
        await persistence.close();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevOr === undefined) delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = prevOr;
      if (prevOai === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOai;
      if (prevGem === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGem;
    }
  });
});

describe('P0 Fix 3: Windows SAPI Verification, WAV Output & Cloud Fallback', () => {
  test('WindowsSAPIProvider discovers real voices, verifies WAV, cleans temp files, and reports errors honestly', async () => {
    let wroteWavPath: string | null = null;
    let mode: 'ok' | 'fail_exit' | 'bad_wav' = 'ok';

    const mockExecutor: WindowsSAPIExecutor = {
      findPowerShell: async () => 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      runEncodedScript: async (_psExe, encodedCmd) => {
        const script = Buffer.from(encodedCmd, 'base64').toString('utf16le');
        if (script.includes('GetInstalledVoices')) {
          return {
            exitCode: 0,
            stdout: JSON.stringify([
              { id: 'Microsoft Ravi', name: 'Microsoft Ravi', gender: 'Male', culture: 'en-IN' },
              { id: 'Microsoft Heera', name: 'Microsoft Heera', gender: 'Female', culture: 'en-IN' }
            ]),
            stderr: '',
            timedOut: false,
            cancelled: false
          };
        }

        // Extract base64 wav path from script
        const match = script.match(/FromBase64String\('([^']+)'\)\)\s*\r?\n\$synth/);
        if (match?.[1]) {
          wroteWavPath = Buffer.from(match[1], 'base64').toString('utf8');
        }

        if (mode === 'fail_exit') {
          return {
            exitCode: 1,
            stdout: '',
            stderr: 'SelectVoice failed: Voice not installed',
            timedOut: false,
            cancelled: false
          };
        }

        if (wroteWavPath) {
          fs.writeFileSync(
            wroteWavPath,
            mode === 'bad_wav' ? Buffer.from('not-a-wav') : createValidWavBuffer(128)
          );
        }

        return {
          exitCode: 0,
          stdout: '',
          stderr: '',
          timedOut: false,
          cancelled: false
        };
      }
    };

    const sapi = new WindowsSAPIProvider(mockExecutor);
    if (process.platform === 'win32') {
      const voices = await sapi.listVoices();
      assert.strictEqual(voices.length, 2);
      assert.strictEqual(voices[0]?.id, 'Microsoft Ravi');
      assert.strictEqual(voices[1]?.id, 'Microsoft Heera');

      // Success synthesis verifies WAV & cleans temp file
      const okRes = await sapi.synthesize(
        { text: 'Namaste TRINEX', selectedVoice: 'female' },
        { signal: new AbortController().signal, timeoutMs: 5000 }
      );
      assert.strictEqual(okRes.success, true);
      assert.strictEqual(okRes.voiceId, 'Microsoft Heera');
      assert.strictEqual(okRes.mimeType, 'audio/wav');
      assert.ok(okRes.audioBase64 && okRes.audioBase64.length > 20);
      assert.ok(wroteWavPath && !fs.existsSync(wroteWavPath), 'Temp WAV file must be deleted after synthesis');

      // Exit code 1 reports failure honestly
      mode = 'fail_exit';
      const failRes = await sapi.synthesize(
        { text: 'Fail test', selectedVoice: 'trinex' },
        { signal: new AbortController().signal, timeoutMs: 5000 }
      );
      assert.strictEqual(failRes.success, false);
      assert.ok(failRes.error?.includes('SelectVoice failed'));

      // Invalid WAV bytes rejected & temp file cleaned up
      mode = 'bad_wav';
      const badWavRes = await sapi.synthesize(
        { text: 'Corrupt wav test', selectedVoice: 'trinex' },
        { signal: new AbortController().signal, timeoutMs: 5000 }
      );
      assert.strictEqual(badWavRes.success, false);
      assert.ok(badWavRes.error?.includes('invalid WAV'));
      assert.ok(wroteWavPath && !fs.existsSync(wroteWavPath), 'Temp WAV file must be deleted even on invalid WAV');
    }

    assert.strictEqual(isValidWavBytes(createValidWavBuffer(32)), true);
    assert.strictEqual(isValidWavBytes(Buffer.from('short')), false);
  });

  test('BackendVoiceSessionManager falls back to Cloud TTS if Windows SAPI fails & AudioPlaybackManager plays SAPI WAV', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-sapi-fallback-'));
    const prevOai = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'sk-cloud-fallback-key';

    const failingSapiExecutor: WindowsSAPIExecutor = {
      findPowerShell: async () => null,
      runEncodedScript: async () => ({
        exitCode: 1,
        stdout: '',
        stderr: 'No PowerShell',
        timedOut: false,
        cancelled: false
      })
    };

    const cloudFetch = (async (url: string) => {
      if (String(url).includes('audio/speech')) {
        return new Response(Buffer.from('mock-mp3-audio').buffer, { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    try {
      const persistence = new PersistenceManager(tmpDir);
      const sapiProvider = new WindowsSAPIProvider(failingSapiExecutor);
      const mgr = new BackendVoiceSessionManager(persistence, undefined, {
        fetchFn: cloudFetch,
        windowsSapiProvider: sapiProvider
      });

      if (process.platform === 'win32') {
        const res = await mgr.speak({
          userId: 'sapi_fail_user',
          text: 'Testing SAPI fallback to Cloud TTS',
          provider: 'windows_sapi'
        });
        assert.strictEqual(res.played, true);
        assert.strictEqual(res.provider, 'openai_tts');
        assert.strictEqual(res.fallbackFrom, 'windows_sapi');
        assert.ok(res.audioBase64);
      }

      // Frontend AudioPlaybackManager plays WAV audioBase64 returned from windows_sapi
      let playedSrc = '';
      const wavB64 = createValidWavBuffer(32).toString('base64');
      const frontendFetch = (async (url: string) => {
        if (String(url).includes('/api/v1/voice/speak')) {
          return new Response(
            JSON.stringify({
              success: true,
              played: true,
              provider: 'windows_sapi',
              voiceId: 'Microsoft Ravi',
              audioBase64: wavB64,
              mimeType: 'audio/wav'
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }) as unknown as typeof fetch;

      const audioMgr = new AudioPlaybackManager('sapi_wav_user', {
        speechSynthesis: null,
        fetchFn: frontendFetch,
        createBroadcastChannel: null,
        storage: null,
        createAudioElement: (src) => {
          playedSrc = src;
          const el: any = {
            src,
            currentTime: 0,
            onended: null,
            onerror: null,
            play: async () => {
              setTimeout(() => el.onended?.(), 5);
            },
            pause: () => {}
          };
          return el;
        }
      });

      const outcome = await audioMgr.speak('Play verified SAPI wav', { provider: 'windows_sapi' });
      assert.strictEqual(outcome.played, true);
      assert.strictEqual(outcome.provider, 'windows_sapi');
      assert.ok(playedSrc.length > 10);
      audioMgr.dispose();
      await persistence.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevOai === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOai;
    }
  });
});

describe('P0 Fix 4: Windows 11 Microphone Fallbacks, Error Normalization & State Machine', () => {
  test('getMediaStreamWithFallback recovers from OverconstrainedError', async () => {
    let calls = 0;
    const fakeStream = { active: true, getTracks: () => [] } as unknown as MediaStream;
    const mockMediaDevices = {
      getUserMedia: async (constraints: MediaStreamConstraints) => {
        calls += 1;
        if (calls === 1) {
          assert.ok((constraints.audio as MediaTrackConstraints).deviceId);
          throw new DOMException('Constraint not satisfied', 'OverconstrainedError');
        }
        return fakeStream;
      }
    };

    const res = await getMediaStreamWithFallback(mockMediaDevices, {
      preferredDeviceId: 'missing-bt-headset-id'
    });
    assert.strictEqual(calls, 2);
    assert.strictEqual(res.usedFallbackConstraints, true);
    assert.strictEqual(res.stream, fakeStream);
  });

  test('normalizeAudioCaptureError, sanitizeVoiceErrorMessage & VoiceStateMachine work accurately', () => {
    assert.strictEqual(
      normalizeAudioCaptureError(new DOMException('Denied', 'NotAllowedError')).code,
      'MIC_PERMISSION_DENIED'
    );
    assert.strictEqual(
      normalizeAudioCaptureError(new DOMException('No mic', 'NotFoundError')).code,
      'MIC_NOT_FOUND'
    );
    assert.strictEqual(
      normalizeAudioCaptureError(new DOMException('Busy', 'NotReadableError')).code,
      'MIC_BUSY'
    );
    assert.strictEqual(
      normalizeMediaError(new DOMException('Bad constraints', 'OverconstrainedError')).code,
      'MIC_OVERCONSTRAINED'
    );

    const scrubbed = sanitizeVoiceErrorMessage(
      'GET https://generativelanguage.googleapis.com?key=AIzaSecret12345 failed with Bearer sk-1234567890abcdef'
    );
    assert.ok(!scrubbed.includes('AIzaSecret12345'));
    assert.ok(!scrubbed.includes('sk-1234567890abcdef'));

    const sm = new VoiceStateMachine();
    assert.strictEqual(sm.getState(), 'IDLE');
    assert.strictEqual(sm.transition('LISTENING', 'mic_started', 1), true);
    assert.strictEqual(sm.transition('PROCESSING', 'audio_captured', 1), true);
    assert.strictEqual(sm.transition('UNDERSTANDING', 'nlp', 1), true);
    assert.strictEqual(sm.transition('PLANNING', 'planner', 1), true);
    assert.strictEqual(sm.transition('SPEAKING', 'tts', 1), true);
    assert.strictEqual(sm.transition('INTERRUPTED', 'barge_in', 2), true);
    assert.strictEqual(sm.getState(), 'INTERRUPTED');
  });
});

import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeAdaptiveVadThreshold,
  createAdaptiveVadState,
  evaluateAdaptiveVadFrame,
  isMobileOrExclusiveMicEnvironment,
  selectBestMediaRecorderMimeType
} from '../../apps/web/src/services/VoiceCapabilities.js';
import { AudioPlaybackManager } from '../../apps/web/src/services/AudioPlaybackManager.js';
import { PersistenceManager } from '../../apps/api/src/persistence.js';
import { BackendVoiceSessionManager } from '../../apps/api/src/services/voice-session-manager.js';

describe('Adaptive VAD, Mobile MediaRecorder & Cross-Device Voice Capabilities', () => {
  test('selectBestMediaRecorderMimeType supports WebM (Chrome/Android) and MP4 (iOS Safari/Chrome)', () => {
    const iosRecorder: any = {
      isTypeSupported: (mime: string) => mime.startsWith('audio/mp4')
    };
    assert.strictEqual(selectBestMediaRecorderMimeType(iosRecorder), 'audio/mp4;codecs=mp4a.40.2');

    const androidRecorder: any = {
      isTypeSupported: (mime: string) => mime.startsWith('audio/webm')
    };
    assert.strictEqual(selectBestMediaRecorderMimeType(androidRecorder), 'audio/webm;codecs=opus');

    assert.strictEqual(selectBestMediaRecorderMimeType(undefined), null);
  });

  test('Adaptive VAD adjusts threshold dynamically to ambient noise floor and sensitivity', () => {
    const state = createAdaptiveVadState(2);
    const quietThreshold = computeAdaptiveVadThreshold(state.noiseFloor, 1.0);

    // Feed elevated ambient noise frames below threshold; noise floor rises smoothly
    for (let i = 0; i < 20; i++) {
      evaluateAdaptiveVadFrame(state, 8, 1000 + i * 50, {
        sensitivity: 1.0,
        isRecording: false
      });
    }
    const noisyThreshold = computeAdaptiveVadThreshold(state.noiseFloor, 1.0);
    assert.ok(noisyThreshold > quietThreshold, 'Threshold should adapt upward in noisy environments');

    // Requires 2 consecutive speech frames to start recording (prevents transient click triggers)
    const f1 = evaluateAdaptiveVadFrame(state, 35, 3000, {
      sensitivity: 1.0,
      isRecording: false
    });
    assert.strictEqual(f1.shouldStartRecording, false);

    const f2 = evaluateAdaptiveVadFrame(state, 35, 3050, {
      sensitivity: 1.0,
      isRecording: false
    });
    assert.strictEqual(f2.shouldStartRecording, true);

    // Stops recording after hangoverMs of silence
    const fStop = evaluateAdaptiveVadFrame(state, 2, 3800, {
      sensitivity: 1.0,
      isRecording: true,
      hangoverMs: 650
    });
    assert.strictEqual(fStop.shouldStopRecording, true);
  });

  test('AudioPlaybackManager reports device voice availability honestly and enforces echo cooldown', async () => {
    const emptySynth = {
      speaking: false,
      pending: false,
      getVoices: () => [],
      speak: () => {},
      cancel: () => {}
    };

    const manager = new AudioPlaybackManager('diag_user', {
      getApiBase: () => '',
      speechSynthesis: emptySynth,
      createBroadcastChannel: () => null,
      storage: null
    });

    const avail = manager.getDeviceVoiceAvailability();
    assert.strictEqual(avail.speechSynthesisSupported, true);
    assert.strictEqual(avail.femaleAvailable, false);
    assert.strictEqual(avail.trinexMaleAvailable, false);
    assert.strictEqual(avail.totalDeviceVoices, 0);

    assert.strictEqual(manager.isWithinEchoCooldown(400), false);
    manager.dispose();
  });

  test('BackendVoiceSessionManager forwards speechRate/speechVolume to SAPI runner and reports providerHealth', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-voice-rate-'));
    const persistence = new PersistenceManager(tmpDir);
    let capturedOpts: any = null;

    const mgr = new BackendVoiceSessionManager(persistence, {
      spawnSpeak: (_txt, _voice, opts) => {
        capturedOpts = opts;
        return { killed: false, once: () => {}, kill: () => {} } as any;
      },
      killProcess: () => {}
    });

    mgr.updateConfig('u_rate', {
      selectedVoice: 'trinex',
      voiceProvider: 'windows_sapi',
      speechRate: 1.4,
      speechVolume: 0.75
    });

    const cap = mgr.getEnvironmentVoiceCapability();
    assert.ok(Array.isArray(cap.providerHealth) && cap.providerHealth.length >= 3);

    if (process.platform === 'win32') {
      await mgr.speak({ userId: 'u_rate', text: 'Calibration test', provider: 'windows_sapi' });
      assert.strictEqual(capturedOpts?.rate, 1.4);
      assert.strictEqual(capturedOpts?.volume, 0.75);
    }

    await persistence.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('isMobileOrExclusiveMicEnvironment identifies Android, iOS, iPadOS touch, and desktop environments', () => {
    assert.strictEqual(
      isMobileOrExclusiveMicEnvironment(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
        5,
        true
      ),
      true
    );
    assert.strictEqual(
      isMobileOrExclusiveMicEnvironment(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        5,
        true
      ),
      true
    );
    assert.strictEqual(
      isMobileOrExclusiveMicEnvironment(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
        5,
        false
      ),
      true
    );
    assert.strictEqual(
      isMobileOrExclusiveMicEnvironment(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        0,
        false
      ),
      false
    );
  });
});

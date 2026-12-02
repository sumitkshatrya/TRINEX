import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { ChildProcess } from 'node:child_process';
import express from 'express';
import {
  VOICE_ONBOARDING_PROMPT,
  VoiceCommandParser,
  selectBestWebSpeechVoice
} from '@deskpilot/voice-engine';
import { PersistenceManager } from '../../apps/api/src/persistence.js';
import { BackendVoiceSessionManager } from '../../apps/api/src/services/voice-session-manager.js';
import { createVoiceRouter } from '../../apps/api/src/routes/voice.js';
import {
  AudioPlaybackManager,
  AudioPlaybackSnapshot,
  BroadcastChannelLike
} from '../../apps/web/src/services/AudioPlaybackManager.js';

function createMockSpeechSynth() {
  const voices = [
    { name: 'Microsoft Zira Desktop - English (United States)', lang: 'en-US', voiceURI: 'Zira' },
    { name: 'Microsoft David Desktop - English (United States)', lang: 'en-US', voiceURI: 'David' },
    { name: 'Microsoft Mark - English (United States)', lang: 'en-US', voiceURI: 'Mark' }
  ];

  let activeCount = 0;
  let peakConcurrent = 0;
  const spokenHistory: Array<{ text: string; voiceName: string; cancelled: boolean }> = [];
  let currentRecord: { text: string; voiceName: string; cancelled: boolean; utt: any } | null = null;
  let cancelCount = 0;

  const synth = {
    speaking: false,
    pending: false,
    getVoices: () => voices,
    speak: (utt: any) => {
      activeCount += 1;
      if (activeCount > peakConcurrent) peakConcurrent = activeCount;
      synth.speaking = true;
      const rec = {
        text: utt.text,
        voiceName: utt.voice?.name || 'default',
        cancelled: false,
        utt
      };
      currentRecord = rec;
      spokenHistory.push(rec);
      utt.onstart?.();
    },
    cancel: () => {
      cancelCount += 1;
      if (currentRecord && !currentRecord.cancelled) {
        currentRecord.cancelled = true;
        activeCount = Math.max(0, activeCount - 1);
      }
      synth.speaking = false;
      currentRecord = null;
    },
    finishCurrent: () => {
      if (currentRecord && !currentRecord.cancelled) {
        const utt = currentRecord.utt;
        activeCount = Math.max(0, activeCount - 1);
        synth.speaking = false;
        currentRecord = null;
        utt.onend?.();
      }
    }
  };

  return {
    synth,
    finishCurrent: () => synth.finishCurrent(),
    getPeakConcurrent: () => peakConcurrent,
    getActiveCount: () => activeCount,
    getCancelCount: () => cancelCount,
    getSpokenHistory: () => spokenHistory
  };
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    }
  };
}

function createBroadcastHub() {
  const channels = new Set<BroadcastChannelLike>();
  return (name: string): BroadcastChannelLike => {
    const ch: BroadcastChannelLike = {
      onmessage: null,
      postMessage: (msg: any) => {
        for (const other of channels) {
          if (other !== ch && other.onmessage) {
            other.onmessage({ data: msg });
          }
        }
      },
      close: () => {
        channels.delete(ch);
      }
    };
    channels.add(ch);
    return ch;
  };
}

function createMockFetch(
  opts: {
    delayMs?: number;
    failSpeak?: boolean;
    audioBase64?: string;
  } = {}
) {
  let savedConfig: any = null;
  const stoppedCalls: any[] = [];

  const fetchFn = (async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('/api/v1/voice/config')) {
      if (!init?.method || init.method === 'GET') {
        return new Response(
          JSON.stringify({
            success: true,
            voiceConfig: savedConfig || {
              userId: 'default',
              selectedVoice: null,
              hasCompletedVoiceSetup: false,
              voiceProvider: 'web_speech',
              voiceId: '',
              femaleVoiceId: 'Microsoft Zira Desktop',
              trinexVoiceId: 'Microsoft David Desktop',
              trinexCustomVoiceConfigured: false,
              language: 'en-IN',
              audioFormat: 'speech_synthesis',
              playbackStatus: 'idle',
              isMuted: false,
              updatedAt: new Date().toISOString()
            }
          }),
          { status: 200 }
        );
      }
      const patch = JSON.parse(String(init.body || '{}'));
      savedConfig = { ...(savedConfig || {}), ...patch };
      return new Response(JSON.stringify({ success: true, voiceConfig: savedConfig }), {
        status: 200
      });
    }

    if (u.includes('/api/v1/voice/select')) {
      const body = JSON.parse(String(init?.body || '{}'));
      savedConfig = {
        userId: body.userId || 'default',
        selectedVoice: body.voice,
        hasCompletedVoiceSetup: true,
        voiceProvider: body.provider || 'web_speech',
        voiceId:
          body.voice === 'female' ? 'Microsoft Zira Desktop' : 'Microsoft David Desktop',
        femaleVoiceId: 'Microsoft Zira Desktop',
        trinexVoiceId: 'Microsoft David Desktop',
        trinexCustomVoiceConfigured: false,
        language: 'en-IN',
        audioFormat: 'speech_synthesis',
        playbackStatus: 'idle',
        isMuted: false,
        updatedAt: new Date().toISOString()
      };
      return new Response(JSON.stringify({ success: true, voiceConfig: savedConfig }), {
        status: 200
      });
    }

    if (u.includes('/api/v1/voice/stop')) {
      stoppedCalls.push(JSON.parse(String(init?.body || '{}')));
      return new Response(JSON.stringify({ success: true, stopped: true }), { status: 200 });
    }

    if (u.includes('/api/v1/voice/speak')) {
      if (opts.delayMs) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, opts.delayMs);
          init?.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }
      if (opts.failSpeak) {
        return new Response(JSON.stringify({ success: false, error: 'TTS Provider Down' }), {
          status: 500
        });
      }
      return new Response(
        JSON.stringify({
          success: true,
          played: Boolean(opts.audioBase64),
          audioBase64: opts.audioBase64,
          mimeType: 'audio/mpeg',
          voiceId: 'mock_cloud_voice'
        }),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({ success: true }), { status: 200 });
  }) as unknown as typeof fetch;

  return { fetchFn, getSavedConfig: () => savedConfig, stoppedCalls };
}

describe('Voice Engine Command Parser & Voice Selection', () => {
  test('VoiceCommandParser handles all required control and switching commands without false positives', () => {
    assert.deepStrictEqual(VoiceCommandParser.parse('Switch to female voice.'), {
      type: 'switch_voice',
      voice: 'female'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Use female voice.'), {
      type: 'switch_voice',
      voice: 'female'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Switch to TRINEX voice.'), {
      type: 'switch_voice',
      voice: 'trinex'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Use male voice.'), {
      type: 'switch_voice',
      voice: 'trinex'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Stop speaking.'), {
      type: 'stop_speaking'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Mute voice.'), {
      type: 'mute_voice'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Resume voice.'), {
      type: 'resume_voice'
    });

    // Must NOT hijack normal assistant wake-word commands
    assert.strictEqual(VoiceCommandParser.parse('Hey Trinex, open VS Code'), null);
    assert.strictEqual(VoiceCommandParser.parse('Trinex, Notepad chalao'), null);

    // Sidebar navigation across all 11 DeskPilot AI sections (English & Hinglish)
    assert.deepStrictEqual(VoiceCommandParser.parse('Open Command Center'), {
      type: 'navigate_section',
      section: 'command_center',
      label: 'Command Center'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Mission Control kholo'), {
      type: 'navigate_section',
      section: 'mission_control',
      label: 'Mission Control'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Hey Trinex Digital World dikhao'), {
      type: 'navigate_section',
      section: 'digital_explorer',
      label: 'Digital World'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Go to Skill Forge'), {
      type: 'navigate_section',
      section: 'skill_forge',
      label: 'Skill Forge'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Personal Brain open karo'), {
      type: 'navigate_section',
      section: 'personal_brain',
      label: 'Personal Brain'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Show Mission History'), {
      type: 'navigate_section',
      section: 'mission_history',
      label: 'Mission History'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Proof of Work kholo'), {
      type: 'navigate_section',
      section: 'proof_of_work',
      label: 'Proof of Work'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Open Integrations Hub'), {
      type: 'navigate_section',
      section: 'integrations',
      label: 'Integrations Hub'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Marketplace dikhao'), {
      type: 'navigate_section',
      section: 'marketplace',
      label: 'Marketplace'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Go to Security Center'), {
      type: 'navigate_section',
      section: 'security_center',
      label: 'Security Center'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Settings kholo'), {
      type: 'navigate_section',
      section: 'settings',
      label: 'Settings'
    });

    // Global action voice commands
    assert.deepStrictEqual(VoiceCommandParser.parse('Emergency stop'), {
      type: 'app_action',
      action: 'emergency_stop'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Refresh apps'), {
      type: 'app_action',
      action: 'refresh_apps'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Approve pending step'), {
      type: 'app_action',
      action: 'approve_pending'
    });
    assert.deepStrictEqual(VoiceCommandParser.parse('Remember that my workspace is D drive'), {
      type: 'add_memory',
      content: 'my workspace is d drive'
    });

    // During onboarding, concise answers select the voice
    assert.deepStrictEqual(
      VoiceCommandParser.parse('TRINEX', { awaitingSelection: true }),
      { type: 'switch_voice', voice: 'trinex' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('female', { awaitingSelection: true }),
      { type: 'switch_voice', voice: 'female' }
    );
    // Wake-word commands containing "Trinex" must NOT be hijacked into voice selection
    assert.strictEqual(
      VoiceCommandParser.parse('Hey Trinex, open YouTube', { awaitingSelection: true }),
      null
    );
    assert.strictEqual(
      VoiceCommandParser.parse('Trinex open Google', { awaitingSelection: true }),
      null
    );

    // Zero-click contextual approvals, pending URL voice control, Voice Studio & cancel/restart commands
    assert.strictEqual(VoiceCommandParser.parse('yes', { hasPendingApproval: false }), null);
    assert.deepStrictEqual(
      VoiceCommandParser.parse('yes', { hasPendingApproval: true }),
      { type: 'app_action', action: 'approve_pending' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('approve karo'),
      { type: 'app_action', action: 'approve_pending' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('nahi', { hasPendingApproval: true }),
      { type: 'app_action', action: 'reject_pending' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('yahi kholo'),
      { type: 'app_action', action: 'open_pending_url' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('open here'),
      { type: 'app_action', action: 'open_pending_url' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('cancel', { hasPendingPopup: true }),
      { type: 'app_action', action: 'dismiss_pending_url' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('Hey Trinex open voice studio'),
      { type: 'app_action', action: 'open_voice_studio' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('mission cancel karo'),
      { type: 'app_action', action: 'cancel_mission' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('restart voice'),
      { type: 'app_action', action: 'restart_voice' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('zero click off karo'),
      { type: 'app_action', action: 'disable_zero_click_nav' }
    );
    assert.deepStrictEqual(
      VoiceCommandParser.parse('zero click on karo'),
      { type: 'app_action', action: 'enable_zero_click_nav' }
    );
  });

  test('selectBestWebSpeechVoice enforces strict gender separation between Female and TRINEX', () => {
    const voices = [
      { name: 'Microsoft Zira Desktop', lang: 'en-US' },
      { name: 'Microsoft David Desktop', lang: 'en-US' },
      { name: 'Microsoft Mark', lang: 'en-US' }
    ];

    const female = selectBestWebSpeechVoice(voices, 'female');
    assert.ok(female?.name.includes('Zira'));

    const trinex = selectBestWebSpeechVoice(voices, 'trinex');
    assert.ok(trinex && (trinex.name.includes('Mark') || trinex.name.includes('David')));
    assert.ok(!trinex?.name.includes('Zira'));
  });
});

describe('Frontend AudioPlaybackManager Lifecycle & Race Protection', () => {
  test('1-7: Onboarding prompt, Female selection, immediate switch to TRINEX, and switch back with zero overlap', async () => {
    const mockSynth = createMockSpeechSynth();
    const mockFetch = createMockFetch();
    const storage = createMemoryStorage();

    const manager = new AudioPlaybackManager('user_1', {
      speechSynthesis: mockSynth.synth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, lang: 'en-IN', voice: null }),
      fetchFn: mockFetch.fetchFn,
      storage,
      createBroadcastChannel: null
    });

    const snapshots: AudioPlaybackSnapshot[] = [];
    manager.subscribe((s) => snapshots.push(s));

    // Step 1: First-time onboarding uses Female voice
    const onboardPromise = manager.speakOnboardingPrompt();
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(mockSynth.getSpokenHistory()[0]?.text, VOICE_ONBOARDING_PROMPT);
    assert.ok(mockSynth.getSpokenHistory()[0]?.voiceName.includes('Zira'));
    mockSynth.finishCurrent();
    await onboardPromise;

    // Step 2 & 3: Select Female voice and start speaking
    const femaleSelPromise = manager.selectVoice('female');
    await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(manager.getSnapshot().config.selectedVoice, 'female');
    assert.strictEqual(manager.getSnapshot().activeSpeakingVoice, 'female');
    mockSynth.finishCurrent();
    await femaleSelPromise;

    // Start long female speech, then switch to TRINEX mid-playback
    const longFemaleSpeak = manager.speak('Executing a long task with female voice');
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(manager.getSnapshot().activeSpeakingVoice, 'female');

    // Step 3-5: Switch to TRINEX while Female is speaking -> Female stops immediately, TRINEX acknowledges
    const switchToTrinex = manager.selectVoice('trinex');
    await new Promise((r) => setTimeout(r, 60));

    assert.strictEqual(mockSynth.getPeakConcurrent(), 1, 'Never more than 1 active utterance at a time');
    assert.strictEqual(manager.getSnapshot().config.selectedVoice, 'trinex');
    assert.strictEqual(manager.getSnapshot().activeSpeakingVoice, 'trinex');
    const latestSpoken = mockSynth.getSpokenHistory()[mockSynth.getSpokenHistory().length - 1]!;
    assert.ok(
      latestSpoken.voiceName.includes('Mark') || latestSpoken.voiceName.includes('David'),
      'Acknowledgement must speak in TRINEX male voice'
    );
    mockSynth.finishCurrent();
    await Promise.all([longFemaleSpeak, switchToTrinex]);

    // Step 6-7: Switch back to Female while TRINEX is speaking
    const trinexSpeak = manager.speak('TRINEX is speaking now');
    await new Promise((r) => setTimeout(r, 20));
    const switchBack = manager.selectVoice('female');
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(mockSynth.getPeakConcurrent(), 1);
    assert.strictEqual(manager.getSnapshot().activeSpeakingVoice, 'female');
    mockSynth.finishCurrent();
    await Promise.all([trinexSpeak, switchBack]);

    // Verify no snapshot ever had both voices or invalid state
    for (const snap of snapshots) {
      assert.ok(
        snap.activeSpeakingVoice === null ||
          snap.activeSpeakingVoice === 'female' ||
          snap.activeSpeakingVoice === 'trinex'
      );
    }
    manager.dispose();
  });

  test('8: 10 rapid consecutive voice commands never overlap and only latest plays', async () => {
    const mockSynth = createMockSpeechSynth();
    const mockFetch = createMockFetch();
    const manager = new AudioPlaybackManager('rapid_user', {
      speechSynthesis: mockSynth.synth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, lang: 'en-IN', voice: null }),
      fetchFn: mockFetch.fetchFn,
      storage: createMemoryStorage(),
      createBroadcastChannel: null
    });

    await manager.selectVoice('trinex', { speakConfirmation: false });

    const promises = [];
    for (let i = 1; i <= 10; i++) {
      promises.push(manager.speak(`Command number ${i}`));
    }

    await new Promise((r) => setTimeout(r, 80));
    assert.strictEqual(mockSynth.getPeakConcurrent(), 1, 'Peak concurrent playback must remain 1');
    assert.strictEqual(mockSynth.getActiveCount(), 1, 'Only the latest command should remain active');
    const history = mockSynth.getSpokenHistory();
    assert.strictEqual(history[history.length - 1]?.text, 'Command number 10');

    mockSynth.finishCurrent();
    const results = await Promise.all(promises);
    const playedCount = results.filter((r) => r.played).length;
    assert.strictEqual(playedCount, 1);
    manager.dispose();
  });

  test('9 & 10: Slow network cloud TTS response is rejected when stale, and failed TTS falls back cleanly', async () => {
    const mockSynth = createMockSpeechSynth();
    const slowFetch = createMockFetch({
      delayMs: 120,
      audioBase64: Buffer.from('fake-mp3').toString('base64')
    });

    let audioPlayCalls = 0;
    const manager = new AudioPlaybackManager('net_user', {
      speechSynthesis: mockSynth.synth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, lang: 'en-IN', voice: null }),
      createAudioElement: (src) => ({
        src,
        currentTime: 0,
        onended: null,
        onerror: null,
        play: async () => {
          audioPlayCalls += 1;
        },
        pause: () => {}
      }),
      fetchFn: slowFetch.fetchFn,
      storage: createMemoryStorage(),
      createBroadcastChannel: null
    });

    await manager.updatePreferences({ voiceProvider: 'elevenlabs' });
    await manager.selectVoice('trinex', { speakConfirmation: false });

    // Start slow cloud request, then immediately cancel/supersede it
    const slowReq = manager.speak('Old slow response');
    await new Promise((r) => setTimeout(r, 15));
    await manager.stopAll('newer_session_started');
    const slowOutcome = await slowReq;

    assert.strictEqual(slowOutcome.played, false);
    assert.strictEqual(audioPlayCalls, 0, 'Stale slow cloud TTS must NEVER play');

    // Failed TTS request should fall back cleanly to Web Speech without throwing
    const failFetch = createMockFetch({ failSpeak: true });
    const failManager = new AudioPlaybackManager('fail_user', {
      speechSynthesis: mockSynth.synth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, lang: 'en-IN', voice: null }),
      fetchFn: failFetch.fetchFn,
      storage: createMemoryStorage(),
      createBroadcastChannel: null
    });
    await failManager.updatePreferences({ voiceProvider: 'elevenlabs' });
    await failManager.selectVoice('female', { speakConfirmation: false });

    const fallbackPromise = failManager.speak('Fallback test');
    await new Promise((r) => setTimeout(r, 40));
    mockSynth.finishCurrent();
    const fallbackOutcome = await fallbackPromise;
    assert.strictEqual(fallbackOutcome.played, true);
    assert.strictEqual(fallbackOutcome.provider, 'web_speech');

    manager.dispose();
    failManager.dispose();
  });

  test('11, 13, 14, 15: Persistence across refresh, multi-tab sync, unmount cleanup, and mic interruption', async () => {
    const sharedStorage = createMemoryStorage();
    const sharedFetch = createMockFetch();
    const createBC = createBroadcastHub();

    const synthTab1 = createMockSpeechSynth();
    const synthTab2 = createMockSpeechSynth();

    // Tab 1 selects TRINEX
    const tab1 = new AudioPlaybackManager('same_user', {
      speechSynthesis: synthTab1.synth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, lang: 'en-IN', voice: null }),
      fetchFn: sharedFetch.fetchFn,
      storage: sharedStorage,
      createBroadcastChannel: createBC
    });
    await tab1.selectVoice('trinex', { speakConfirmation: false });

    // Test 11: Simulate browser refresh -> new instance loads saved preference & skips onboarding
    const refreshedTab = new AudioPlaybackManager('same_user', {
      speechSynthesis: synthTab2.synth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, lang: 'en-IN', voice: null }),
      fetchFn: sharedFetch.fetchFn,
      storage: sharedStorage,
      createBroadcastChannel: createBC
    });
    const loaded = await refreshedTab.loadConfig('same_user');
    assert.strictEqual(loaded.selectedVoice, 'trinex');
    assert.strictEqual(loaded.hasCompletedVoiceSetup, true);

    // Test 13: Multi-tab coordination — Tab 1 starts speaking, then Tab 2 starts speaking -> Tab 1 cancels!
    const tab1Speak = tab1.speak('Tab 1 speaking');
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(tab1.getSnapshot().activeSpeakingVoice, 'trinex');

    const tab2Speak = refreshedTab.speak('Tab 2 taking over');
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(synthTab1.getActiveCount(), 0, 'Tab 1 must stop when Tab 2 starts playback');

    // Test 15: Microphone interruption while TTS is playing
    assert.strictEqual(refreshedTab.isCurrentlySpeaking(), true);
    await refreshedTab.stopAll('mic_interruption');
    assert.strictEqual(refreshedTab.isCurrentlySpeaking(), false);
    assert.strictEqual(refreshedTab.getSnapshot().playbackStatus, 'stopped');
    synthTab2.finishCurrent();

    // Test 14: Component unmount / dispose stops active speech & chimes cleanly
    let chimeClosed = false;
    const unmountTab = new AudioPlaybackManager('unmount_user', {
      speechSynthesis: synthTab1.synth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, lang: 'en-IN', voice: null }),
      createAudioContext: () =>
        ({
          currentTime: 0,
          destination: {},
          createOscillator: () => ({
            type: 'sine',
            frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
            connect: () => {},
            start: () => {},
            stop: () => {}
          }),
          createGain: () => ({
            gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
            connect: () => {}
          }),
          close: async () => {
            chimeClosed = true;
          }
        }) as any,
      fetchFn: sharedFetch.fetchFn,
      storage: createMemoryStorage(),
      createBroadcastChannel: null
    });
    unmountTab.playChime('wake');
    unmountTab.dispose();
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(chimeClosed, true, 'Chime AudioContext must close on dispose');

    await Promise.all([tab1Speak, tab2Speak]);
    tab1.dispose();
    refreshedTab.dispose();
  });
});

describe('BackendVoiceSessionManager Multi-User Isolation, SAPI Lock & Persistence', () => {
  test('12 & SAPI lock: Enforces single speaker SAPI process, isolates per-user config, and persists across restart', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskpilot-voice-test-'));
    const spawnedProcs: Array<{ voiceName: string; killed: boolean; emitter: EventEmitter }> = [];

    const mockSapiRunner = {
      spawnSpeak: (_text: string, voiceName: string) => {
        const emitter = new EventEmitter() as ChildProcess & { killed: boolean };
        emitter.killed = false;
        const record = { voiceName, killed: false, emitter };
        spawnedProcs.push(record);
        return emitter;
      },
      killProcess: (proc: ChildProcess) => {
        const found = spawnedProcs.find((p) => p.emitter === proc);
        if (found) {
          found.killed = true;
          (proc as any).killed = true;
        }
      }
    };

    try {
      const persistence = new PersistenceManager(tmpDir);
      const manager = new BackendVoiceSessionManager(persistence, mockSapiRunner);

      // User A chooses female, User B chooses trinex
      const cfgA = manager.updateConfig('userA', {
        selectedVoice: 'female',
        hasCompletedVoiceSetup: true,
        voiceProvider: 'windows_sapi'
      });
      const cfgB = manager.updateConfig('userB', {
        selectedVoice: 'trinex',
        hasCompletedVoiceSetup: true,
        voiceProvider: 'windows_sapi'
      });

      assert.strictEqual(cfgA.selectedVoice, 'female');
      assert.strictEqual(cfgB.selectedVoice, 'trinex');
      assert.strictEqual(cfgA.trinexCustomVoiceConfigured, false);

      if (process.platform === 'win32') {
        // User A speaks on local SAPI speaker
        const resA = await manager.speak({ userId: 'userA', text: 'Hello from female', provider: 'windows_sapi' });
        assert.strictEqual(resA.played, true);
        assert.strictEqual(resA.voiceId, 'Microsoft Zira Desktop');
        assert.strictEqual(spawnedProcs[0]?.killed, false);

        // User B speaks on local SAPI speaker -> User A's SAPI process MUST be killed immediately
        const resB = await manager.speak({ userId: 'userB', text: 'Hello from TRINEX', provider: 'windows_sapi' });
        assert.strictEqual(resB.played, true);
        assert.strictEqual(resB.voiceId, 'Microsoft David Desktop');
        assert.strictEqual(spawnedProcs[0]?.killed, true, 'Previous SAPI process must be killed before new one speaks');
        assert.strictEqual(spawnedProcs[1]?.killed, false);

        // Stop User B
        const stopRes = manager.stopSession('userB', 'test_stop');
        assert.strictEqual(stopRes.stopped, true);
        assert.strictEqual(spawnedProcs[1]?.killed, true);
      }

      // Flush and reload PersistenceManager to simulate restart
      persistence.flushSync();
      const reloadedPersistence = new PersistenceManager(tmpDir);
      const reloadedManager = new BackendVoiceSessionManager(reloadedPersistence, mockSapiRunner);

      assert.strictEqual(reloadedManager.getConfig('userA').selectedVoice, 'female');
      assert.strictEqual(reloadedManager.getConfig('userB').selectedVoice, 'trinex');
      assert.strictEqual(reloadedManager.getConfig('userB').hasCompletedVoiceSetup, true);
      await persistence.close();
      await reloadedPersistence.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('HTTP Voice Routes (/voice/status, /voice/config, /voice/select, /voice/speak, /voice/stop)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskpilot-voice-http-'));
    const persistence = new PersistenceManager(tmpDir);
    const voiceSessionManager = new BackendVoiceSessionManager(persistence);
    const fakeState = {
      persistence,
      voiceSessionManager,
      logAudit: () => ({})
    } as any;

    const app = express();
    app.use(express.json());
    app.use('/api/v1', createVoiceRouter(fakeState));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as any).port;
    const base = `http://127.0.0.1:${port}/api/v1`;

    try {
      const statusRes = await fetch(`${base}/voice/status?userId=http_user`);
      const statusData = await statusRes.json();
      assert.strictEqual(statusRes.status, 200);
      assert.strictEqual(statusData.success, true);
      assert.strictEqual(statusData.onboardingPrompt, VOICE_ONBOARDING_PROMPT);
      assert.strictEqual(statusData.voiceConfig.hasCompletedVoiceSetup, false);

      const selectRes = await fetch(`${base}/voice/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'http_user', voice: 'trinex' })
      });
      const selectData = await selectRes.json();
      assert.strictEqual(selectRes.status, 200);
      assert.strictEqual(selectData.voiceConfig.selectedVoice, 'trinex');
      assert.strictEqual(selectData.voiceConfig.hasCompletedVoiceSetup, true);

      const speakRes = await fetch(`${base}/voice/speak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'http_user', text: 'Test TRINEX route', voice: 'trinex' })
      });
      const speakData = await speakRes.json();
      assert.strictEqual(speakRes.status, 200);
      assert.strictEqual(speakData.selectedVoice, 'trinex');
      assert.strictEqual(speakData.provider, 'web_speech');

      const stopRes = await fetch(`${base}/voice/stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'http_user', reason: 'http_test_stop' })
      });
      const stopData = await stopRes.json();
      assert.strictEqual(stopRes.status, 200);
      assert.strictEqual(stopData.success, true);

      // Prototype-pollution userId must normalize safely to 'default'
      const protoRes = await fetch(`${base}/voice/config?userId=__proto__`);
      const protoData = await protoRes.json();
      assert.strictEqual(protoRes.status, 200);
      assert.strictEqual(protoData.voiceConfig.userId, 'default');
    } finally {
      await persistence.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('16-21: StrictMode reactivate, single AudioContext chime reuse, echo guard, play() error recovery & state machine', async () => {
    const mockSynth = createMockSpeechSynth();
    const mockFetch = createMockFetch();
    let audioCtxCreations = 0;
    let audioCtxResumes = 0;
    let audioCtxClosed = false;

    const manager = new AudioPlaybackManager('state_user', {
      speechSynthesis: mockSynth.synth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, volume: 1, lang: 'en-IN', voice: null }),
      createAudioContext: () => {
        audioCtxCreations += 1;
        return {
          state: 'suspended',
          currentTime: 0,
          destination: {},
          resume: async () => {
            audioCtxResumes += 1;
          },
          createOscillator: () => ({
            type: 'sine',
            frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
            connect: () => {},
            start: () => {},
            stop: () => {}
          }),
          createGain: () => ({
            gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
            connect: () => {}
          }),
          close: async () => {
            audioCtxClosed = true;
          }
        } as any;
      },
      fetchFn: mockFetch.fetchFn,
      storage: createMemoryStorage(),
      createBroadcastChannel: null
    });

    // State machine initial state: IDLE
    assert.strictEqual(manager.getSnapshot().voiceAgentState, 'IDLE');

    // LISTENING -> PROCESSING -> SPEAKING -> INTERRUPTED
    manager.setListeningState(true);
    assert.strictEqual(manager.getSnapshot().voiceAgentState, 'LISTENING');
    manager.setListeningState(false);

    manager.setProcessingState(true);
    assert.strictEqual(manager.getSnapshot().voiceAgentState, 'PROCESSING');
    manager.setProcessingState(false);

    // Chimes reuse a SINGLE AudioContext and resume if suspended
    manager.playChime('wake');
    manager.playChime('execute');
    assert.strictEqual(audioCtxCreations, 1, 'Must never create multiple simultaneous AudioContexts for chimes');
    assert.strictEqual(audioCtxResumes, 2, 'Must resume suspended AudioContext');

    // StrictMode dispose + reactivate recovery
    manager.dispose();
    const disposedOutcome = await manager.speak('Should not play while disposed');
    assert.strictEqual(disposedOutcome.played, false);
    assert.strictEqual(disposedOutcome.reason, 'disposed');
    assert.strictEqual(audioCtxClosed, true);

    manager.reactivate();
    const speakPromise = manager.speak('TRINEX is speaking now');
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(manager.getSnapshot().voiceAgentState, 'SPEAKING');
    assert.strictEqual(manager.isLikelySelfEcho('trinex is speaking'), true);
    assert.strictEqual(manager.isLikelySelfEcho('open vs code'), false);

    // Interruption transitions to INTERRUPTED
    await manager.stopAll('mic_interruption');
    assert.strictEqual(manager.getSnapshot().voiceAgentState, 'INTERRUPTED');
    await speakPromise;

    // Error state & clean restart recovery without page refresh
    manager.setErrorState('Microphone permission denied');
    assert.strictEqual(manager.getSnapshot().voiceAgentState, 'ERROR');
    assert.strictEqual(manager.getSnapshot().lastError, 'Microphone permission denied');
    manager.setErrorState(null);
    assert.strictEqual(manager.getSnapshot().voiceAgentState, 'IDLE');
    assert.strictEqual(manager.getSnapshot().lastError, null);

    // Cloud TTS audio.play() rejection surfaces error cleanly
    const audioFetch = createMockFetch({
      audioBase64: Buffer.from('fake-mp3').toString('base64')
    });
    const rejectManager = new AudioPlaybackManager('reject_user', {
      speechSynthesis: mockSynth.synth,
      createAudioElement: (src) => ({
        src,
        currentTime: 0,
        onended: null,
        onerror: null,
        play: async () => {
          throw new Error('NotAllowedError: play() failed');
        },
        pause: () => {}
      }),
      fetchFn: audioFetch.fetchFn,
      storage: createMemoryStorage(),
      createBroadcastChannel: null
    });
    await rejectManager.updatePreferences({ voiceProvider: 'openai_tts' });
    await rejectManager.selectVoice('trinex', { speakConfirmation: false });
    const rejectOutcome = await rejectManager.speak('Test autoplay rejection');
    assert.strictEqual(rejectOutcome.played, false);
    assert.strictEqual(rejectOutcome.reason, 'play_rejected');
    assert.strictEqual(rejectManager.getSnapshot().voiceAgentState, 'ERROR');
    assert.ok(rejectManager.getSnapshot().lastError?.includes('NotAllowedError'));

    manager.dispose();
    rejectManager.dispose();
  });

  test('22: Comma-separated neural TRINEX_VOICE_ID priority list & gender safety', async () => {
    const voices = [
      { name: 'Microsoft David Desktop', lang: 'en-US' },
      { name: 'Microsoft Zira Desktop', lang: 'en-US' },
      { name: 'Google UK English Male', lang: 'en-GB' },
      { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US' }
    ];

    // Skips missing Andrew Online, skips Aria (female) even if accidentally listed, picks Google UK English Male
    const pickedMale = selectBestWebSpeechVoice(
      voices,
      'trinex',
      'Microsoft Andrew Online (Natural),Microsoft Aria Online (Natural),Google UK English Male'
    );
    assert.strictEqual(pickedMale?.name, 'Google UK English Male');

    const pickedFemale = selectBestWebSpeechVoice(
      voices,
      'female',
      'Google UK English Male,Microsoft Aria Online (Natural)'
    );
    assert.strictEqual(
      pickedFemale?.name,
      'Microsoft Aria Online (Natural) - English (United States)'
    );

    const prevTrinexEnv = process.env.TRINEX_VOICE_ID;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-custom-voice-'));
    try {
      process.env.TRINEX_VOICE_ID = 'Microsoft Andrew Online (Natural),Google UK English Male';
      const persistence = new PersistenceManager(tmpDir);
      const sessionMgr = new BackendVoiceSessionManager(persistence);
      const cfg = sessionMgr.updateConfig('neural_user', {
        selectedVoice: 'trinex',
        hasCompletedVoiceSetup: true
      });
      assert.strictEqual(cfg.trinexCustomVoiceConfigured, true);
      assert.ok(cfg.trinexVoiceId.includes('Microsoft Andrew Online (Natural)'));
      await persistence.close();
    } finally {
      if (prevTrinexEnv === undefined) {
        delete process.env.TRINEX_VOICE_ID;
      } else {
        process.env.TRINEX_VOICE_ID = prevTrinexEnv;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

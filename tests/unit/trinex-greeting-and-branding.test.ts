import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import {
  DEFAULT_GREETING_BOUNDARIES,
  SessionGreetingTracker,
  TRINEX_GREETING_TEMPLATES,
  VOICE_ONBOARDING_PROMPT,
  detectBrowserTimezone,
  generateTimeBasedGreeting,
  getLocalTimeParts,
  getTimePeriod,
  isValidIanaTimezone,
  resolveEffectiveTimezone
} from '@deskpilot/voice-engine';
import { PersistenceManager } from '../../apps/api/src/persistence.js';
import { BackendVoiceSessionManager } from '../../apps/api/src/services/voice-session-manager.js';
import { createVoiceRouter } from '../../apps/api/src/routes/voice.js';
import { createHealthRouter } from '../../apps/api/src/routes/health.js';
import { AudioPlaybackManager } from '../../apps/web/src/services/AudioPlaybackManager.js';

/**
 * Helper to construct a UTC Date that maps to an exact local wall-clock (hour:minute)
 * in the target IANA timezone, independent of the host machine's timezone.
 */
function createDateAtLocalTime(timeZone: string, year: number, month: number, day: number, hour: number, minute: number): Date {
  // Start with a UTC guess and iteratively adjust by timezone offset
  let utcMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let i = 0; i < 3; i++) {
    const parts = getLocalTimeParts(new Date(utcMs), timeZone);
    const localTotalMins = parts.hour * 60 + parts.minute;
    const targetTotalMins = hour * 60 + minute;
    let diffMins = targetTotalMins - localTotalMins;
    if (diffMins > 720) diffMins -= 1440;
    if (diffMins < -720) diffMins += 1440;
    if (diffMins === 0) break;
    utcMs += diffMins * 60_000;
  }
  return new Date(utcMs);
}

describe('TRINEX Automatic Timezone Detection & Greeting Engine', () => {
  const REQUIRED_TIMEZONES = [
    'Asia/Kolkata',
    'Europe/London',
    'America/New_York',
    'America/Los_Angeles',
    'Asia/Dubai',
    'Asia/Tokyo',
    'Australia/Sydney'
  ];

  const BOUNDARY_CASES: Array<{
    hour: number;
    minute: number;
    expectedPeriod: 'morning' | 'afternoon' | 'evening' | 'night';
  }> = [
    { hour: 5, minute: 0, expectedPeriod: 'morning' },
    { hour: 11, minute: 59, expectedPeriod: 'morning' },
    { hour: 12, minute: 0, expectedPeriod: 'afternoon' },
    { hour: 16, minute: 59, expectedPeriod: 'afternoon' },
    { hour: 17, minute: 0, expectedPeriod: 'evening' },
    { hour: 20, minute: 59, expectedPeriod: 'evening' },
    { hour: 21, minute: 0, expectedPeriod: 'night' },
    { hour: 0, minute: 0, expectedPeriod: 'night' },
    { hour: 4, minute: 59, expectedPeriod: 'night' }
  ];

  test('detectBrowserTimezone & isValidIanaTimezone handle valid, invalid, and fallback timezones', () => {
    const detected = detectBrowserTimezone();
    assert.ok(isValidIanaTimezone(detected));

    for (const tz of REQUIRED_TIMEZONES) {
      assert.strictEqual(isValidIanaTimezone(tz), true, `Expected ${tz} to be valid`);
    }
    assert.strictEqual(isValidIanaTimezone('Invalid/Mars_City'), false);
    assert.strictEqual(isValidIanaTimezone(''), false);

    // Manual override respected when valid; auto revalidates browser timezone
    assert.deepStrictEqual(
      resolveEffectiveTimezone({
        timezoneMode: 'manual',
        manualTimezone: 'America/New_York',
        browserTimezone: 'Asia/Kolkata'
      }),
      { timezone: 'America/New_York', source: 'manual_override' }
    );

    assert.deepStrictEqual(
      resolveEffectiveTimezone({
        timezoneMode: 'auto',
        manualTimezone: 'America/New_York',
        browserTimezone: 'Europe/London'
      }),
      { timezone: 'Europe/London', source: 'browser_auto' }
    );

    assert.deepStrictEqual(
      resolveEffectiveTimezone({
        timezoneMode: 'auto',
        browserTimezone: 'Invalid/Zone'
      }),
      { timezone: 'UTC', source: 'fallback_utc' }
    );
  });

  test('all 9 clock boundaries resolve accurately across all 7 international timezones (including DST)', () => {
    // Test across both winter (Jan 15) and summer DST (Jul 15)
    for (const [month, day] of [
      [1, 15],
      [7, 15]
    ] as const) {
      for (const tz of REQUIRED_TIMEZONES) {
        for (const c of BOUNDARY_CASES) {
          const mockNow = createDateAtLocalTime(tz, 2026, month, day, c.hour, c.minute);
          const greeting = generateTimeBasedGreeting({ now: mockNow, timeZone: tz });

          assert.strictEqual(
            greeting.hour,
            c.hour,
            `${tz} (${month}/${day}) expected hour ${c.hour}, got ${greeting.hour}`
          );
          assert.strictEqual(
            greeting.minute,
            c.minute,
            `${tz} (${month}/${day}) expected minute ${c.minute}, got ${greeting.minute}`
          );
          assert.strictEqual(
            greeting.period,
            c.expectedPeriod,
            `${tz} at ${c.hour}:${c.minute} expected ${c.expectedPeriod}, got ${greeting.period}`
          );
          assert.strictEqual(greeting.message, TRINEX_GREETING_TEMPLATES[c.expectedPeriod]);
        }
      }
    }
  });

  test('getTimePeriod respects configurable greeting boundaries', () => {
    assert.strictEqual(DEFAULT_GREETING_BOUNDARIES.morningStartHour, 5);
    assert.strictEqual(getTimePeriod(6, { morningStartHour: 7 }), 'night');
    assert.strictEqual(getTimePeriod(7, { morningStartHour: 7 }), 'morning');
  });

  test('SessionGreetingTracker & AudioPlaybackManager.speakGreeting enforce idempotent once-per-session speech', async () => {
    const tracker = new SessionGreetingTracker();
    assert.strictEqual(tracker.markDisplayed('sess_1'), true);
    assert.strictEqual(tracker.markDisplayed('sess_1'), false);
    assert.strictEqual(tracker.markSpoken('sess_1'), true);
    assert.strictEqual(tracker.markSpoken('sess_1'), false);

    const spokenUtterances: any[] = [];
    const mockSynth = {
      speaking: false,
      pending: false,
      getVoices: () => [
        { name: 'Microsoft Zira Desktop', lang: 'en-US' },
        { name: 'Microsoft David Desktop', lang: 'en-US' }
      ],
      speak: (utt: any) => {
        spokenUtterances.push(utt);
        utt.onstart?.();
        utt.onend?.();
      },
      cancel: () => {}
    };

    const manager = new AudioPlaybackManager('greet_user', {
      speechSynthesis: mockSynth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, volume: 1, lang: 'en-IN', voice: null }),
      fetchFn: (async () => new Response(JSON.stringify({ success: true }), { status: 200 })) as any,
      storage: null,
      createBroadcastChannel: null
    });

    // Before voice setup completes, greeting speech must wait for voice selection
    const beforeSetup = await manager.speakGreeting(TRINEX_GREETING_TEMPLATES.morning, 'sess_a');
    assert.strictEqual(beforeSetup.played, false);
    assert.strictEqual(beforeSetup.reason, 'greeting_suppressed_by_config');

    // Configure TRINEX voice + custom rate/volume
    await manager.selectVoice('trinex', { speakConfirmation: false });
    await manager.updatePreferences({ speechRate: 1.25, speechVolume: 0.75 });

    // First greeting speaks once using selected voice + speed + volume
    const first = await manager.speakGreeting(TRINEX_GREETING_TEMPLATES.morning, 'sess_a');
    assert.strictEqual(first.played, true);
    assert.strictEqual(first.voice, 'trinex');
    assert.strictEqual(spokenUtterances.length, 1);
    assert.strictEqual(spokenUtterances[0].rate, 1.25);
    assert.strictEqual(spokenUtterances[0].volume, 0.75);
    assert.ok(spokenUtterances[0].voice.name.includes('David'));

    // Second greeting in same session is deduplicated
    const duplicate = await manager.speakGreeting(TRINEX_GREETING_TEMPLATES.morning, 'sess_a');
    assert.strictEqual(duplicate.played, false);
    assert.strictEqual(duplicate.reason, 'already_greeted_session');
    assert.strictEqual(spokenUtterances.length, 1);

    // Muted / disabled greeting suppresses speech
    await manager.updatePreferences({ voiceEnabled: false });
    const muted = await manager.speakGreeting(TRINEX_GREETING_TEMPLATES.evening, 'sess_b');
    assert.strictEqual(muted.played, false);
    assert.strictEqual(muted.reason, 'greeting_suppressed_by_config');

    manager.dispose();
  });

  test('Backend /voice/greeting, /voice/config persistence, /health brand & TRINEX brand artifacts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trinex-brand-test-'));
    const persistence = new PersistenceManager(tmpDir);
    const voiceSessionManager = new BackendVoiceSessionManager(persistence);
    const fakeState = {
      persistence,
      voiceSessionManager,
      permissionEngine: { isEmergencyStopActive: () => false },
      toolRegistry: { list: () => [] },
      missionEngine: { listMissions: () => [] },
      logAudit: () => ({})
    } as any;

    const app = express();
    app.use(express.json());
    app.use('/api/v1', createVoiceRouter(fakeState));
    app.use('/api/v1', createHealthRouter(fakeState));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as any).port;
    const base = `http://127.0.0.1:${port}/api/v1`;

    try {
      const healthRes = await fetch(`${base}/health`);
      const healthData = await healthRes.json();
      assert.strictEqual(healthData.brand, 'TRINEX AI');

      // Persist personalization settings
      const putRes = await fetch(`${base}/voice/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: 'tz_user',
          voiceEnabled: true,
          greetingEnabled: true,
          autoGreetingEnabled: true,
          speechRate: 1.15,
          speechVolume: 0.85,
          timezoneMode: 'manual',
          manualTimezone: 'Asia/Tokyo'
        })
      });
      const putData = await putRes.json();
      assert.strictEqual(putRes.status, 200);
      assert.strictEqual(putData.voiceConfig.speechRate, 1.15);
      assert.strictEqual(putData.voiceConfig.speechVolume, 0.85);
      assert.strictEqual(putData.voiceConfig.timezoneMode, 'manual');
      assert.strictEqual(putData.voiceConfig.manualTimezone, 'Asia/Tokyo');

      // Greeting endpoint honors manual timezone override
      const greetRes = await fetch(`${base}/voice/greeting?userId=tz_user&timezone=Europe/London`);
      const greetData = await greetRes.json();
      assert.strictEqual(greetRes.status, 200);
      assert.strictEqual(greetData.greeting.timeZone, 'Asia/Tokyo');
      assert.strictEqual(greetData.timezoneSource, 'manual_override');
      assert.ok(greetData.greeting.message.includes('TRINEX'));

      // Verify brand artifacts on disk
      const rootDir = fs.existsSync(path.join(process.cwd(), 'apps/web/index.html'))
        ? process.cwd()
        : path.resolve(process.cwd(), '..');
      const indexHtml = fs.readFileSync(path.join(rootDir, 'apps/web/index.html'), 'utf-8');
      const manifestRaw = fs.readFileSync(
        path.join(rootDir, 'apps/web/public/manifest.webmanifest'),
        'utf-8'
      );
      const manifest = JSON.parse(manifestRaw);

      assert.ok(indexHtml.includes('<title>TRINEX'));
      assert.ok(!indexHtml.includes('DeskPilot'));
      assert.strictEqual(manifest.name, 'TRINEX');
      assert.strictEqual(manifest.short_name, 'TRINEX');
      assert.ok(fs.existsSync(path.join(rootDir, 'apps/web/public/trinex-icon.svg')));
      assert.strictEqual(
        VOICE_ONBOARDING_PROMPT,
        'Welcome to TRINEX! Which voice would you prefer? Female voice or TRINEX male voice?'
      );
    } finally {
      await persistence.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

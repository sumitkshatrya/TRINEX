export type GreetingPeriod = 'morning' | 'afternoon' | 'evening' | 'night';

export interface GreetingBoundaries {
  morningStartHour: number;
  afternoonStartHour: number;
  eveningStartHour: number;
  nightStartHour: number;
}

export const DEFAULT_GREETING_BOUNDARIES: GreetingBoundaries = {
  morningStartHour: 5,
  afternoonStartHour: 12,
  eveningStartHour: 17,
  nightStartHour: 21
};

export const TRINEX_GREETING_TEMPLATES: Record<GreetingPeriod, string> = {
  morning: 'Good morning! Welcome back to TRINEX. How can I help you today?',
  afternoon: 'Good afternoon! Welcome back to TRINEX. What would you like to work on today?',
  evening: 'Good evening! Welcome back to TRINEX. How can I assist you?',
  night: 'Hello! Welcome to TRINEX. Working late? How can I help you tonight?'
};

export interface LocalTimeParts {
  hour: number;
  minute: number;
  formattedTime: string;
  timeZone: string;
}

export interface TimeGreetingResult {
  period: GreetingPeriod;
  message: string;
  hour: number;
  minute: number;
  formattedTime: string;
  timeZone: string;
}

/**
 * Validates whether a string is a supported IANA timezone identifier (e.g. "America/New_York").
 */
export function isValidIanaTimezone(timeZone: string | undefined | null): timeZone is string {
  if (!timeZone || typeof timeZone !== 'string' || !timeZone.trim()) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timeZone.trim() }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/**
 * Detects the runtime's local IANA timezone without hardcoding any region.
 * Falls back gracefully to 'UTC' if Intl timezone resolution is unavailable.
 */
export function detectBrowserTimezone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidIanaTimezone(resolved)) {
      return resolved;
    }
  } catch {}
  return 'UTC';
}

/**
 * Resolves the effective timezone for greeting generation, honoring manual override
 * when enabled and revalidating automatic browser timezone on each session.
 */
export function resolveEffectiveTimezone(prefs: {
  timezoneMode?: 'auto' | 'manual';
  manualTimezone?: string;
  detectedTimezone?: string;
  browserTimezone?: string;
} = {}): {
  timezone: string;
  source: 'browser_auto' | 'manual_override' | 'fallback_utc';
} {
  if (prefs.timezoneMode === 'manual' && isValidIanaTimezone(prefs.manualTimezone)) {
    return { timezone: prefs.manualTimezone.trim(), source: 'manual_override' };
  }

  const candidateBrowser = prefs.browserTimezone ?? detectBrowserTimezone();
  if (isValidIanaTimezone(candidateBrowser)) {
    return { timezone: candidateBrowser.trim(), source: 'browser_auto' };
  }

  if (isValidIanaTimezone(prefs.detectedTimezone)) {
    return { timezone: prefs.detectedTimezone.trim(), source: 'browser_auto' };
  }

  return { timezone: 'UTC', source: 'fallback_utc' };
}

/**
 * Extracts DST-accurate local 24h hour and minute in the specified IANA timezone.
 */
export function getLocalTimeParts(date: Date = new Date(), timeZone?: string): LocalTimeParts {
  const effectiveTz = isValidIanaTimezone(timeZone) ? timeZone.trim() : detectBrowserTimezone();

  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: effectiveTz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
    const parts = formatter.formatToParts(date);
    const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '0';
    const minuteStr = parts.find((p) => p.type === 'minute')?.value ?? '0';
    const rawHour = Number.parseInt(hourStr, 10);
    const rawMinute = Number.parseInt(minuteStr, 10);
    const hour = Number.isFinite(rawHour) ? ((rawHour % 24) + 24) % 24 : date.getUTCHours();
    const minute = Number.isFinite(rawMinute) ? Math.min(59, Math.max(0, rawMinute)) : date.getUTCMinutes();
    const formattedTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

    return { hour, minute, formattedTime, timeZone: effectiveTz };
  } catch {
    const hour = date.getUTCHours();
    const minute = date.getUTCMinutes();
    return {
      hour,
      minute,
      formattedTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      timeZone: 'UTC'
    };
  }
}

/**
 * Determines the greeting period for a local 24-hour clock hour using configurable boundaries.
 * Default ranges:
 * - Morning:   05:00 – 11:59
 * - Afternoon: 12:00 – 16:59
 * - Evening:   17:00 – 20:59
 * - Night:     21:00 – 04:59
 */
export function getTimePeriod(
  hour: number,
  boundaries: Partial<GreetingBoundaries> = {}
): GreetingPeriod {
  const cfg: GreetingBoundaries = {
    ...DEFAULT_GREETING_BOUNDARIES,
    ...boundaries
  };
  const h = ((Math.floor(hour) % 24) + 24) % 24;

  if (h >= cfg.morningStartHour && h < cfg.afternoonStartHour) {
    return 'morning';
  }
  if (h >= cfg.afternoonStartHour && h < cfg.eveningStartHour) {
    return 'afternoon';
  }
  if (h >= cfg.eveningStartHour && h < cfg.nightStartHour) {
    return 'evening';
  }
  return 'night';
}

/**
 * Generates the localized time-based TRINEX greeting for the supplied Date and IANA timezone.
 */
export function generateTimeBasedGreeting(options: {
  now?: Date;
  timeZone?: string;
  boundaries?: Partial<GreetingBoundaries>;
} = {}): TimeGreetingResult {
  const now = options.now ?? new Date();
  const { hour, minute, formattedTime, timeZone } = getLocalTimeParts(now, options.timeZone);
  const period = getTimePeriod(hour, options.boundaries);

  return {
    period,
    message: TRINEX_GREETING_TEMPLATES[period],
    hour,
    minute,
    formattedTime,
    timeZone
  };
}

/**
 * Idempotent per-session greeting coordinator that prevents duplicate greetings across
 * React StrictMode double-effects, component rerenders, and route/view navigation.
 */
export class SessionGreetingTracker {
  private greetedSessions = new Set<string>();
  private spokenSessions = new Set<string>();

  public hasDisplayed(sessionId: string): boolean {
    return this.greetedSessions.has(sessionId);
  }

  public markDisplayed(sessionId: string): boolean {
    if (!sessionId || this.greetedSessions.has(sessionId)) {
      return false;
    }
    this.greetedSessions.add(sessionId);
    return true;
  }

  public hasSpoken(sessionId: string): boolean {
    return this.spokenSessions.has(sessionId);
  }

  public markSpoken(sessionId: string): boolean {
    if (!sessionId || this.spokenSessions.has(sessionId)) {
      return false;
    }
    this.spokenSessions.add(sessionId);
    this.greetedSessions.add(sessionId);
    return true;
  }

  public reset(sessionId?: string): void {
    if (sessionId) {
      this.greetedSessions.delete(sessionId);
      this.spokenSessions.delete(sessionId);
    } else {
      this.greetedSessions.clear();
      this.spokenSessions.clear();
    }
  }
}

import { VoiceProfileId } from '@deskpilot/shared-types';

export * from './greeting.js';
export * from './core/VoiceStateMachine.js';
export * from './core/VoiceErrorHandler.js';
export * from './audio/AudioFormatConverter.js';
export * from './stt/STTProvider.js';
export * from './tts/TTSProvider.js';
export * from './diagnostics/VoiceDiagnostics.js';

export type SupportedLanguage = 'en' | 'hi' | 'hinglish';

export const VOICE_ONBOARDING_PROMPT =
  'Welcome to TRINEX! Which voice would you prefer? Female voice or TRINEX male voice?';

export interface VoiceState {
  isListening: boolean;
  isSpeaking: boolean;
  currentLanguage: SupportedLanguage;
  volumeLevel: number;
}

export type AppNavSection =
  | 'command_center'
  | 'mission_control'
  | 'digital_explorer'
  | 'skill_forge'
  | 'personal_brain'
  | 'mission_history'
  | 'proof_of_work'
  | 'integrations'
  | 'marketplace'
  | 'security_center'
  | 'settings';

export type VoiceControlCommand =
  | { type: 'switch_voice'; voice: VoiceProfileId }
  | { type: 'stop_speaking' }
  | { type: 'mute_voice' }
  | { type: 'resume_voice' }
  | { type: 'navigate_section'; section: AppNavSection; label: string }
  | {
      type: 'app_action';
      action:
        | 'emergency_stop'
        | 'emergency_reset'
        | 'refresh_apps'
        | 'clear_missions'
        | 'delete_latest_mission'
        | 'approve_pending'
        | 'reject_pending'
        | 'run_latest_mission'
        | 'cancel_mission'
        | 'restart_voice'
        | 'open_voice_studio'
        | 'close_voice_studio'
        | 'open_pending_url'
        | 'dismiss_pending_url'
        | 'enable_zero_click_nav'
        | 'disable_zero_click_nav';
    }
  | { type: 'add_memory'; content: string };

export interface WebSpeechVoiceLike {
  name: string;
  lang: string;
  voiceURI?: string;
  default?: boolean;
  localService?: boolean;
}

const KNOWN_FEMALE_VOICE_HINTS = [
  'zira',
  'aria',
  'jenny',
  'heera',
  'kalpana',
  'swara',
  'neerja',
  'samantha',
  'victoria',
  'karen',
  'moira',
  'tessa',
  'fiona',
  'serena',
  'susan',
  'hazel',
  'libby',
  'sonia',
  'female',
  'woman'
];

const KNOWN_MALE_VOICE_HINTS = [
  'david',
  'mark',
  'guy',
  'ravi',
  'hemant',
  'madhur',
  'prabhat',
  'daniel',
  'george',
  'ryan',
  'alex',
  'fred',
  'oliver',
  'arthur',
  'richard',
  'james',
  'male',
  'man'
];

/**
 * Selects the best matching Web Speech API voice for the requested profile.
 * Never selects a known male voice for 'female', and never selects a known female voice for 'trinex'.
 */
export function selectBestWebSpeechVoice<T extends WebSpeechVoiceLike>(
  voices: readonly T[],
  profile: VoiceProfileId,
  customVoiceId?: string
): T | null {
  if (!voices || voices.length === 0) return null;

  const isKnownFemale = (v: T) => {
    const name = `${v.name} ${v.voiceURI || ''}`.toLowerCase();
    return KNOWN_FEMALE_VOICE_HINTS.some((hint) => name.includes(hint));
  };

  const isKnownMale = (v: T) => {
    const name = `${v.name} ${v.voiceURI || ''}`.toLowerCase();
    return KNOWN_MALE_VOICE_HINTS.some((hint) => name.includes(hint));
  };

  const isGenderCompatible = (v: T) =>
    profile === 'female' ? !isKnownMale(v) : !isKnownFemale(v);

  if (customVoiceId && customVoiceId.trim()) {
    const targets = customVoiceId
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    for (const target of targets) {
      const exactMatch = voices.find(
        (v) =>
          isGenderCompatible(v) &&
          (v.name.toLowerCase() === target ||
            (v.voiceURI && v.voiceURI.toLowerCase() === target))
      );
      if (exactMatch) return exactMatch;
    }

    for (const target of targets) {
      const partialMatch = voices.find(
        (v) =>
          isGenderCompatible(v) &&
          (v.name.toLowerCase().includes(target) ||
            (v.voiceURI && v.voiceURI.toLowerCase().includes(target)))
      );
      if (partialMatch) return partialMatch;
    }
  }

  const scoreLocale = (v: T) => {
    const lang = (v.lang || '').toLowerCase();
    if (lang.includes('en-in') || lang.includes('hi-in')) return 3;
    if (lang.includes('en-us') || lang.includes('en-gb') || lang.startsWith('en')) return 2;
    return 1;
  };

  if (profile === 'female') {
    const femaleMatches = voices.filter((v) => isKnownFemale(v) && !isKnownMale(v));
    if (femaleMatches.length > 0) {
      return [...femaleMatches].sort((a, b) => {
        const nameA = a.name.toLowerCase();
        const nameB = b.name.toLowerCase();
        const natA = nameA.includes('natural') || nameA.includes('neural') || nameA.includes('google') ? 2 : 0;
        const natB = nameB.includes('natural') || nameB.includes('neural') || nameB.includes('google') ? 2 : 0;
        return natB + scoreLocale(b) - (natA + scoreLocale(a));
      })[0]!;
    }

    // Fallback to any voice that is not explicitly male
    const nonMale = voices.filter((v) => !isKnownMale(v));
    return nonMale[0] || voices[0] || null;
  }

  // 'trinex' male voice
  const maleMatches = voices.filter((v) => isKnownMale(v) && !isKnownFemale(v));
  if (maleMatches.length > 0) {
    return [...maleMatches].sort((a, b) => {
      const nameA = a.name.toLowerCase();
      const nameB = b.name.toLowerCase();
      const natA = nameA.includes('natural') || nameA.includes('neural') || nameA.includes('mark') || nameA.includes('guy') ? 2 : 0;
      const natB = nameB.includes('natural') || nameB.includes('neural') || nameB.includes('mark') || nameB.includes('guy') ? 2 : 0;
      return natB + scoreLocale(b) - (natA + scoreLocale(a));
    })[0]!;
  }

  const nonFemale = voices.filter((v) => !isKnownFemale(v));
  return nonFemale[0] || null;
}

export class VoiceCommandParser {
  /**
   * Parses explicit voice control commands such as:
   * - "Switch to female voice" / "Use female voice"
   * - "Switch to TRINEX voice" / "Use male voice" / "Switch to male voice"
   * - "Stop speaking" / "Mute voice" / "Resume voice"
   *
   * When awaitingSelection is true (first-time onboarding), also recognizes bare "female" / "trinex" / "male".
   */
  public static parse(
    input: string,
    options: {
      awaitingSelection?: boolean;
      hasPendingApproval?: boolean;
      hasPendingPopup?: boolean;
    } = {}
  ): VoiceControlCommand | null {
    if (!input || !input.trim()) return null;
    const clean = input
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!clean) return null;

    // Strip optional wake word prefix early so wake-word-prefixed control commands parse consistently
    const withoutWake = clean
      .replace(/^(?:hey|hay|hi|high|hair|hear|hello|suno|ok|okay)?\s*(?:trinex|trinax|trainex|trimex|trynex|trinx|trenex|trinox)\s+/i, '')
      .trim();

    // Pending blocked-popup controls via voice (zero-click navigation)
    if (
      /\b(open here|open in this tab|open in same tab|same tab|same tab mein kholo|same tab me kholo|yahi kholo|yahi open karo|issi tab me kholo|open link|open pending|redirect karo)\b/.test(
        withoutWake
      ) ||
      (options.hasPendingPopup &&
        /^(?:open|open it|kholo|haan|yes|haan kholo|karo|launch|go)$/.test(withoutWake))
    ) {
      return { type: 'app_action', action: 'open_pending_url' };
    }
    if (
      /\b(cancel redirect|stay here|yahi ruko|dismiss popup|dont redirect|do not redirect)\b/.test(
        withoutWake
      ) ||
      (options.hasPendingPopup && /^(?:cancel|ruko|stay|nahi|mat kholo)$/.test(withoutWake))
    ) {
      return { type: 'app_action', action: 'dismiss_pending_url' };
    }

    // Zero-click auto-redirect preference toggles via voice
    if (/\b(enable|start|turn on|activate)\s+(zero click|auto redirect|same tab fallback)\b/.test(withoutWake) || /\b(zero click|auto redirect)\s+(on|chalu|enable)\s*(karo)?\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'enable_zero_click_nav' };
    }
    if (/\b(disable|stop|turn off)\s+(zero click|auto redirect|same tab fallback)\b/.test(withoutWake) || /\b(zero click|auto redirect)\s+(off|band|disable)\s*(karo)?\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'disable_zero_click_nav' };
    }

    // Stop speaking
    if (
      /\b(stop speaking|stop talking|stop voice|stop audio|be quiet|quiet please|shut up|chup ho jao|chup karo|bolna band karo)\b/.test(
        clean
      )
    ) {
      return { type: 'stop_speaking' };
    }

    // Mute voice
    if (
      /\b(mute voice|mute audio|mute speech|voice mute|mute yourself)\b/.test(clean) ||
      clean === 'mute'
    ) {
      return { type: 'mute_voice' };
    }

    // Resume / unmute voice
    if (
      /\b(resume voice|unmute voice|unmute audio|unmute speech|voice resume|enable voice|resume speaking)\b/.test(
        clean
      ) ||
      clean === 'unmute'
    ) {
      return { type: 'resume_voice' };
    }

    // Explicit switch to Female voice
    if (
      /\b(switch to|change to|use|select|choose|activate|set|enable)\s+(the\s+)?(female|woman|lady|girl)\s*(voice|mode)?\b/.test(
        clean
      ) ||
      clean === 'female voice'
    ) {
      return { type: 'switch_voice', voice: 'female' };
    }

    // Explicit switch to TRINEX / Male voice
    if (
      /\b(switch to|change to|use|select|choose|activate|set|enable)\s+(the\s+)?(trinex|trinax|trainex|male|man|boy)\s*(male\s*)?(voice|mode)?\b/.test(
        clean
      ) ||
      clean === 'trinex voice' ||
      clean === 'trinex male voice' ||
      clean === 'male voice'
    ) {
      return { type: 'switch_voice', voice: 'trinex' };
    }

    // During initial onboarding selection, accept concise replies (never hijack wake-word action commands!)
    if (options.awaitingSelection) {
      const hasActionOrTarget =
        /\b(open|launch|start|run|visit|browse|kholo|khol|chalao|band|delete|clear|inspect|search|approve|reject|click|dabao|remember|mission|youtube|google|github|gmail|vscode|notepad|chrome|settings|status|hello|hi|hey)\b/.test(
          clean
        );
      if (!hasActionOrTarget) {
        if (/\bfemale\b/.test(clean) && !/\bmale\b/.test(clean.replace(/\bfemale\b/g, ''))) {
          return { type: 'switch_voice', voice: 'female' };
        }
        if (
          /^(?:i want |prefer |choose |select )?(?:trinex|trinax|trainex|male)(?:\s+(?:male|voice|mode)){0,2}$/.test(
            clean
          )
        ) {
          return { type: 'switch_voice', voice: 'trinex' };
        }
      }
    }

    // Emergency Stop / Reset & Voice Session Controls
    if (/\b(emergency stop|halt everything|stop everything|sab band karo)\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'emergency_stop' };
    }
    if (/\b(reset emergency|resume operations|emergency stop hatao|emergency reset)\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'emergency_reset' };
    }
    if (/\b(restart|reset|reload)\s+(voice|mic|microphone|listening)\b/.test(withoutWake) || /\b(voice|mic)\s+(restart|reset)\s*(karo)?\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'restart_voice' };
    }
    if (/\b(open|show|launch)\s+(the\s+)?voice studio\b/.test(withoutWake) || /\bvoice studio\s+(open|kholo|dikhao)\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'open_voice_studio' };
    }
    if (/\b(close|hide)\s+(the\s+)?voice studio\b/.test(withoutWake) || /\bvoice studio\s+(close|band)\s*(karo)?\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'close_voice_studio' };
    }

    // Sidebar Section Navigation (English & Hinglish)
    const sectionRules: Array<{ section: AppNavSection; label: string; aliases: string[] }> = [
      { section: 'command_center', label: 'Command Center', aliases: ['command center', 'home', 'main dashboard'] },
      { section: 'mission_control', label: 'Mission Control', aliases: ['mission control'] },
      { section: 'digital_explorer', label: 'Digital World', aliases: ['digital world', 'digital explorer', 'world explorer'] },
      { section: 'skill_forge', label: 'Skill Forge', aliases: ['skill forge'] },
      { section: 'personal_brain', label: 'Personal Brain', aliases: ['personal brain', 'my brain', 'brain memory'] },
      { section: 'mission_history', label: 'Mission History', aliases: ['mission history'] },
      { section: 'proof_of_work', label: 'Proof of Work', aliases: ['proof of work'] },
      { section: 'integrations', label: 'Integrations Hub', aliases: ['integrations hub', 'integration hub', 'integrations'] },
      { section: 'marketplace', label: 'Marketplace', aliases: ['marketplace', 'skill marketplace', 'market place'] },
      { section: 'security_center', label: 'Security Center', aliases: ['security center', 'permissions center'] },
      { section: 'settings', label: 'Settings', aliases: ['settings', 'voice settings', 'system settings', 'preferences'] }
    ];

    const hasNavIntent =
      /\b(open|go to|goto|show|switch to|navigate to|view|kholo|khol|dikhao|jao|le chalo|chalo|par jao|me jao|mein jao)\b/.test(
        withoutWake
      );

    for (const rule of sectionRules) {
      const matchedAlias = rule.aliases.find(
        (alias) =>
          withoutWake === alias ||
          (hasNavIntent && new RegExp(`\\b${alias}\\b`).test(withoutWake))
      );
      if (matchedAlias) {
        return { type: 'navigate_section', section: rule.section, label: rule.label };
      }
    }

    // Direct UI Actions across sections
    if (/\b(refresh|rescan|scan)\s+(apps|applications|digital world)\b/.test(withoutWake) || /\bapps\s+(refresh|scan)\s+karo\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'refresh_apps' };
    }
    if (
      /\b(approve|accept|allow)\s+(step|mission|pending|request|action|it)\b/.test(withoutWake) ||
      /\b(step|mission|action)\s+approve\s+karo\b/.test(withoutWake) ||
      /\b(approve|allow)\s+karo\b/.test(withoutWake) ||
      (options.hasPendingApproval &&
        /^(?:approve|allow|accept|confirm|proceed|yes|haan|ha|ok|okay|haan kar do|kar do|theek hai)$/.test(
          withoutWake
        ))
    ) {
      return { type: 'app_action', action: 'approve_pending' };
    }
    if (
      /\b(reject|deny|decline)\s+(step|mission|pending|request|action|it)\b/.test(withoutWake) ||
      /\b(step|mission|action)\s+(reject|deny)\s+karo\b/.test(withoutWake) ||
      /\b(reject|deny)\s+karo\b/.test(withoutWake) ||
      (options.hasPendingApproval &&
        /^(?:reject|deny|decline|no|nahi|mat karo|cancel)$/.test(withoutWake))
    ) {
      return { type: 'app_action', action: 'reject_pending' };
    }
    if (/\b(cancel|abort|stop)\s+(the\s+)?(active\s+|current\s+)?mission\b/.test(withoutWake) || /\bmission\s+(cancel|roko|band)\s*(karo)?\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'cancel_mission' };
    }
    if (/\b(run|start|replay|retry)\s+(latest\s+)?mission\b/.test(withoutWake) || /\bmission\s+(run|start|chalao|retry)\s*(karo)?\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'run_latest_mission' };
    }
    if (/\b(clear|delete)\s+all\s+missions\b/.test(withoutWake) || /\b(saari|sari|sab)\s+missions?\s+(delete|clear|hatao)\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'clear_missions' };
    }
    if (/\b(delete|remove)\s+(latest|last|recent)?\s*mission\b/.test(withoutWake) || /\bmission\s+(delete|hatao|remove)\s*(karo)?\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'delete_latest_mission' };
    }

    // Personal Brain Memory Save via Voice
    const memoryMatch = withoutWake.match(/^(?:remember that|save memory|remember|yaad rakhna|yaad rakho|brain me save karo)\s+(.+)$/i);
    if (memoryMatch && memoryMatch[1] && memoryMatch[1].trim().length > 2) {
      return { type: 'add_memory', content: memoryMatch[1].trim() };
    }

    return null;
  }
}

export class LanguageDetector {
  private static HINGLISH_KEYWORDS = [
    'karo',
    'khol',
    'kholo',
    'chalao',
    'dikhao',
    'band',
    'banado',
    'mera',
    'meri',
    'mere',
    'mujhe',
    'hai',
    'hain',
    'batao',
    'run karo',
    'open karo',
    'start karo'
  ];

  public static detect(text: string): SupportedLanguage {
    if (!text || text.trim() === '') return 'en';

    // 1. Check Devanagari script range [\u0900-\u097F]
    if (/[\u0900-\u097F]/.test(text)) {
      return 'hi';
    }

    // 2. Check Hinglish phonetic patterns
    const words = text.toLowerCase().split(/\s+/);
    const hasHinglish = words.some((word) => this.HINGLISH_KEYWORDS.includes(word));
    if (hasHinglish) {
      return 'hinglish';
    }

    return 'en';
  }

  /**
   * Normalizes Hinglish/Hindi intents into standardized English commands for tool execution
   * e.g., "VS Code open karo" -> "open VS Code"
   */
  public static normalizeIntent(input: string): {
    normalizedAction: string;
    target: string;
    originalLanguage: SupportedLanguage;
  } {
    const lang = this.detect(input);
    // Strip wake word including common STT phonetic variants
    let clean = input
      .replace(/^(?:hey|hay|hi|high|hair|hear|hello|suno|ok|okay)?\s*(?:trinex|trinax|trainex|trimex|trynex|trinx|trenex|trinox)[,:\s]*/i, '')
      .trim();
    if (!clean) clean = input.trim();
    const lower = clean.toLowerCase();

    // Pattern: "delete mission", "mission delete karo", "clear missions", "delete all missions"
    if (
      (lower.includes('mission') || lower.includes('missions') || lower.includes('history')) &&
      (lower.includes('delete') || lower.includes('hatao') || lower.includes('hata do') || lower.includes('clear') || lower.includes('mitado') || lower.includes('remove'))
    ) {
      const isAll = lower.includes('all') || lower.includes('saari') || lower.includes('sari') || lower.includes('sab') || lower.includes('clear');
      return {
        normalizedAction: isAll ? 'clear_all_missions' : 'delete_mission',
        target: isAll ? 'all' : 'recent',
        originalLanguage: lang
      };
    }

    // Pattern: "[target] open/khol/chalao/run karo" (must be at end of phrase so "open Instagram" isn't split backwards)
    const openMatch = lower.match(/^(.+?)\s+(open|khol|kholo|chalao|run)\s*(karo|do)?$/i);
    if (openMatch && openMatch[1]) {
      const candidateTarget = openMatch[1].trim();
      if (!/^(open|launch|start|run|kholo|khol|chalao|karo|do)$/i.test(candidateTarget)) {
        return {
          normalizedAction: 'launch',
          target: candidateTarget,
          originalLanguage: lang
        };
      }
    }

    // Pattern: "open/launch/run [target]"
    const directMatch = lower.match(/^(?:open|launch|run|start|visit)\s+(.+)$/i);
    if (directMatch && directMatch[1]) {
      return {
        normalizedAction: 'launch',
        target: directMatch[1].trim(),
        originalLanguage: lang
      };
    }

    // Pattern: "secret generate karo" or "generate secret"
    if (lower.includes('secret') && (lower.includes('generate') || lower.includes('banao') || lower.includes('banado'))) {
      return {
        normalizedAction: 'generate_secret',
        target: 'jwt',
        originalLanguage: lang
      };
    }

    return {
      normalizedAction: 'interpret',
      target: input,
      originalLanguage: lang
    };
  }
}

const CLIENT_WEB_SERVICES: Record<string, string> = {
  'well found': 'https://wellfound.com',
  'wellfound': 'https://wellfound.com',
  'angellist': 'https://wellfound.com',
  'angel list': 'https://wellfound.com',
  'instagram': 'https://www.instagram.com',
  'insta': 'https://www.instagram.com',
  'facebook': 'https://www.facebook.com',
  'fb': 'https://www.facebook.com',
  'threads': 'https://www.threads.net',
  'snapchat': 'https://web.snapchat.com',
  'telegram': 'https://web.telegram.org',
  'pinterest': 'https://www.pinterest.com',
  'quora': 'https://www.quora.com',
  'twitch': 'https://www.twitch.tv',
  'tiktok': 'https://www.tiktok.com',
  'medium': 'https://medium.com',
  'chatgpt': 'https://chatgpt.com',
  'chat gpt': 'https://chatgpt.com',
  'claude': 'https://claude.ai',
  'gemini': 'https://gemini.google.com',
  'perplexity': 'https://www.perplexity.ai',
  'grok': 'https://grok.com',
  'deepseek': 'https://chat.deepseek.com',
  'figma': 'https://www.figma.com',
  'canva': 'https://www.canva.com',
  'notion': 'https://www.notion.so',
  'slack': 'https://app.slack.com',
  'trello': 'https://trello.com',
  'zoom': 'https://zoom.us',
  'google meet': 'https://meet.google.com',
  'meet': 'https://meet.google.com',
  'google drive': 'https://drive.google.com',
  'drive': 'https://drive.google.com',
  'google docs': 'https://docs.google.com',
  'google sheets': 'https://sheets.google.com',
  'google maps': 'https://maps.google.com',
  'maps': 'https://maps.google.com',
  'google calendar': 'https://calendar.google.com',
  'google translate': 'https://translate.google.com',
  'linkedin': 'https://www.linkedin.com',
  'twitter': 'https://x.com',
  'x.com': 'https://x.com',
  'netflix': 'https://www.netflix.com',
  'spotify': 'https://open.spotify.com',
  'prime video': 'https://www.primevideo.com',
  'amazon prime': 'https://www.primevideo.com',
  'hotstar': 'https://www.hotstar.com',
  'jiohotstar': 'https://www.hotstar.com',
  'amazon': 'https://www.amazon.in',
  'flipkart': 'https://www.flipkart.com',
  'myntra': 'https://www.myntra.com',
  'zomato': 'https://www.zomato.com',
  'swiggy': 'https://www.swiggy.com',
  'wikipedia': 'https://www.wikipedia.org',
  'reddit': 'https://www.reddit.com',
  'whatsapp': 'https://web.whatsapp.com',
  'discord': 'https://discord.com',
  'gmail': 'https://mail.google.com',
  'stackoverflow': 'https://stackoverflow.com',
  'stack overflow': 'https://stackoverflow.com',
  'leetcode': 'https://leetcode.com',
  'vercel': 'https://vercel.com',
  'netlify': 'https://app.netlify.com',
  'supabase': 'https://supabase.com',
  'firebase': 'https://console.firebase.google.com',
  'youtube': 'https://www.youtube.com',
  'github': 'https://github.com',
  'google': 'https://www.google.com',
  'vscode': 'https://vscode.dev',
  'vs code': 'https://vscode.dev',
  'visual studio code': 'https://vscode.dev',
  'ms word': 'https://www.office.com/launch/word',
  'microsoft word': 'https://www.office.com/launch/word',
  'ms excel': 'https://www.office.com/launch/excel',
  'microsoft excel': 'https://www.office.com/launch/excel',
  'ms powerpoint': 'https://www.office.com/launch/powerpoint',
  'microsoft powerpoint': 'https://www.office.com/launch/powerpoint',
  'outlook': 'https://outlook.live.com',
  'onenote': 'https://www.onenote.com'
};

/**
 * Strictly validates an external navigation URL (http/https only, valid hostname, no dangerous schemes).
 */
export function validateExternalNavigationUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  reason?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Empty URL' };
  }
  if (/[\r\n\0\x00-\x1f\s]/.test(trimmed)) {
    return { valid: false, reason: 'URL contains whitespace or control characters' };
  }
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return { valid: false, reason: 'Unsafe URL protocol rejected' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, reason: `Unsupported protocol '${parsed.protocol}'` };
    }
    if (!parsed.hostname || parsed.hostname.length > 253) {
      return { valid: false, reason: 'Invalid hostname' };
    }
    const isLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (!isLocalhost && !parsed.hostname.includes('.')) {
      return { valid: false, reason: 'Hostname must include a valid domain suffix' };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return { valid: false, reason: 'Malformed URL' };
  }
}

/**
 * Synchronously resolves target web URLs for explicit browser navigation commands
 * so click/Enter actions can invoke window.open inside the active user gesture.
 * Never guesses arbitrary domains from unrelated words.
 */
export function resolveClientLaunchUrls(input: string): string[] {
  if (!input || !input.trim()) return [];
  const raw = input
    .trim()
    .replace(
      /^(?:hey|hay|hi|high|hair|hear|hello|suno|ok|okay)?\s*(?:trinex|trinax|trainex|trimex|trynex|trinx|trenex|trinox)[,:\s]*/i,
      ''
    )
    .trim();
  const lower = raw.toLowerCase();
  const hasLaunchVerb =
    /\b(open|launch|start|run|visit|browse|navigate|kholo|khol|chalao|on karo)\b/i.test(lower);
  if (!hasLaunchVerb && !/^https?:\/\//i.test(raw) && !CLIENT_WEB_SERVICES[lower]) {
    return [];
  }

  // Do not treat desktop-only / non-navigation workflows as direct client browser URLs
  if (
    /\b(job|naukri|career|auto apply|secret|evolve|market|demand|audit|inspect|click|dabao|type|fill|bharo|project folder|file explorer)\b/i.test(
      lower
    )
  ) {
    return [];
  }

  const cleaned = raw
    .replace(/^(?:please|pls|just)\s+/i, '')
    .replace(/\b(?:in|on|from|via|with|using|me|mein|par|pe|se)\s+(?:google\s+)?chrome\b/gi, '')
    .replace(/\b(?:google\s+)?chrome\s+(?:me|mein|par|pe|se)\b/gi, '')
    .replace(/\b(?:in|on|from|via|me|mein)\s+(?:the\s+)?browser\b/gi, '')
    .trim();

  const segments = cleaned
    .split(/\s*(?:\band\b|\baur\b|\bthen\b|\bphir\b|&|,)\s*/i)
    .map((s) =>
      s
        .replace(/^(?:please|pls|also|then|open|launch|start|run|visit|browse|navigate\s+to|kholo|khol|chalao)\s+/i, '')
        .replace(/\s+(?:open|launch|start|run|kholo|khol|chalao|on karo|karo|do)$/i, '')
        .trim()
    )
    .filter(Boolean);

  const urls: string[] = [];
  const seen = new Set<string>();
  for (const seg of segments) {
    const segLower = seg.toLowerCase();
    let matched: string | null = null;
    for (const [key, url] of Object.entries(CLIENT_WEB_SERVICES)) {
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(segLower)) {
        matched = url;
        break;
      }
    }
    if (!matched && /^https?:\/\/[^\s]+$/i.test(seg)) {
      const check = validateExternalNavigationUrl(seg);
      if (check.valid && check.normalizedUrl) matched = check.normalizedUrl;
    } else if (!matched && /^[a-zA-Z0-9-]+\.(com|org|net|io|in|co|ai|app|dev)$/i.test(segLower)) {
      const check = validateExternalNavigationUrl(`https://${segLower}`);
      if (check.valid && check.normalizedUrl) matched = check.normalizedUrl;
    }
    if (matched && !seen.has(matched)) {
      seen.add(matched);
      urls.push(matched);
    }
  }
  return urls;
}

export class VoiceEngine {
  private state: VoiceState = {
    isListening: false,
    isSpeaking: false,
    currentLanguage: 'en',
    volumeLevel: 0
  };

  public getState(): VoiceState {
    return { ...this.state };
  }

  public setListening(listening: boolean): void {
    this.state.isListening = listening;
  }

  public setSpeaking(speaking: boolean): void {
    this.state.isSpeaking = speaking;
  }

  public setLanguage(lang: SupportedLanguage): void {
    this.state.currentLanguage = lang;
  }
}

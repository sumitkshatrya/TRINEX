import { VoiceProfileId } from '@deskpilot/shared-types';

export * from './greeting.js';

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
  | { type: 'app_action'; action: 'emergency_stop' | 'emergency_reset' | 'refresh_apps' | 'clear_missions' | 'delete_latest_mission' | 'approve_pending' | 'reject_pending' | 'run_latest_mission' }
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
    options: { awaitingSelection?: boolean } = {}
  ): VoiceControlCommand | null {
    if (!input || !input.trim()) return null;
    const clean = input
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!clean) return null;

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

    // During initial onboarding selection, accept concise replies
    if (options.awaitingSelection) {
      if (/\bfemale\b/.test(clean) && !/\bmale\b/.test(clean.replace(/\bfemale\b/g, ''))) {
        return { type: 'switch_voice', voice: 'female' };
      }
      if (/\b(trinex|trinax|trainex|male)\b/.test(clean)) {
        return { type: 'switch_voice', voice: 'trinex' };
      }
    }

    // Strip optional wake word prefix for section/action commands (including common STT variants)
    const withoutWake = clean
      .replace(/^(?:hey|hay|hi|high|hair|hear|hello|suno|ok|okay)?\s*(?:trinex|trinax|trainex|trimex|trynex|trinx|trenex|trinox)\s+/i, '')
      .trim();

    // Emergency Stop / Reset
    if (/\b(emergency stop|halt everything|stop everything|sab band karo)\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'emergency_stop' };
    }
    if (/\b(reset emergency|resume operations|emergency stop hatao|emergency reset)\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'emergency_reset' };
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
    if (/\b(approve|accept|allow)\s+(step|mission|pending|request)\b/.test(withoutWake) || /\b(step|mission)\s+approve\s+karo\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'approve_pending' };
    }
    if (/\b(reject|deny|decline)\s+(step|mission|pending|request)\b/.test(withoutWake) || /\b(step|mission)\s+reject\s+karo\b/.test(withoutWake)) {
      return { type: 'app_action', action: 'reject_pending' };
    }
    if (/\b(run|start|replay)\s+(latest\s+)?mission\b/.test(withoutWake) || /\bmission\s+(run|start|chalao)\s*(karo)?\b/.test(withoutWake)) {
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

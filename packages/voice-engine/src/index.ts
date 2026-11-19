export type SupportedLanguage = 'en' | 'hi' | 'hinglish';

export interface VoiceState {
  isListening: boolean;
  isSpeaking: boolean;
  currentLanguage: SupportedLanguage;
  volumeLevel: number;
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
    // Strip wake word: "Trinex", "Hey Trinex", "Trinax", "Hey Trinax", "Suno Trinex", etc.
    let clean = input.replace(/^(hey|suno|hi|hello)?\s*(trinex|trinax|trainex)[,:\s]*/i, '').trim();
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

    // Pattern: "[target] open/khol/chalao/run karo"
    const openMatch = lower.match(/(.+?)\s+(open|khol|kholo|chalao|run)\s*(karo|do)?/i);
    if (openMatch && openMatch[1]) {
      return {
        normalizedAction: 'launch',
        target: openMatch[1].trim(),
        originalLanguage: lang
      };
    }

    // Pattern: "open/launch/run [target]"
    const directMatch = lower.match(/^(open|launch|run|start)\s+(.+)$/i);
    if (directMatch && directMatch[2]) {
      return {
        normalizedAction: 'launch',
        target: directMatch[2].trim(),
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

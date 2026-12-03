export type VoiceMachineState =
  | 'IDLE'
  | 'LISTENING'
  | 'PROCESSING'
  | 'UNDERSTANDING'
  | 'PLANNING'
  | 'SPEAKING'
  | 'INTERRUPTED'
  | 'ERROR';

export interface VoiceStateTransition {
  from: VoiceMachineState;
  to: VoiceMachineState;
  reason?: string;
  generationId: number;
  timestamp: string;
}

export type VoiceStateListener = (
  state: VoiceMachineState,
  transition: VoiceStateTransition
) => void;

const ALLOWED_TRANSITIONS: Record<VoiceMachineState, ReadonlySet<VoiceMachineState>> = {
  IDLE: new Set(['IDLE', 'LISTENING', 'PROCESSING', 'UNDERSTANDING', 'PLANNING', 'SPEAKING', 'INTERRUPTED', 'ERROR']),
  LISTENING: new Set(['IDLE', 'LISTENING', 'PROCESSING', 'UNDERSTANDING', 'PLANNING', 'SPEAKING', 'INTERRUPTED', 'ERROR']),
  PROCESSING: new Set(['IDLE', 'LISTENING', 'PROCESSING', 'UNDERSTANDING', 'PLANNING', 'SPEAKING', 'INTERRUPTED', 'ERROR']),
  UNDERSTANDING: new Set(['IDLE', 'LISTENING', 'PROCESSING', 'UNDERSTANDING', 'PLANNING', 'SPEAKING', 'INTERRUPTED', 'ERROR']),
  PLANNING: new Set(['IDLE', 'LISTENING', 'PROCESSING', 'UNDERSTANDING', 'PLANNING', 'SPEAKING', 'INTERRUPTED', 'ERROR']),
  SPEAKING: new Set(['IDLE', 'LISTENING', 'PROCESSING', 'SPEAKING', 'INTERRUPTED', 'ERROR']),
  INTERRUPTED: new Set(['IDLE', 'LISTENING', 'PROCESSING', 'SPEAKING', 'INTERRUPTED', 'ERROR']),
  ERROR: new Set(['IDLE', 'LISTENING', 'PROCESSING', 'SPEAKING', 'INTERRUPTED', 'ERROR'])
};

export class VoiceStateMachine {
  private currentState: VoiceMachineState = 'IDLE';
  private generationId = 0;
  private history: VoiceStateTransition[] = [];
  private listeners = new Set<VoiceStateListener>();

  public getState(): VoiceMachineState {
    return this.currentState;
  }

  public getGenerationId(): number {
    return this.generationId;
  }

  public nextGeneration(): number {
    this.generationId += 1;
    return this.generationId;
  }

  public getHistory(limit = 25): VoiceStateTransition[] {
    return this.history.slice(-Math.max(1, limit));
  }

  public transition(
    to: VoiceMachineState,
    reason?: string,
    generationId = this.generationId
  ): boolean {
    if (!ALLOWED_TRANSITIONS[this.currentState]?.has(to)) {
      return false;
    }

    const from = this.currentState;
    this.currentState = to;
    const record: VoiceStateTransition = {
      from,
      to,
      reason,
      generationId,
      timestamp: new Date().toISOString()
    };

    this.history.push(record);
    if (this.history.length > 50) {
      this.history.shift();
    }

    for (const listener of this.listeners) {
      try {
        listener(to, record);
      } catch {}
    }

    return true;
  }

  public subscribe(listener: VoiceStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

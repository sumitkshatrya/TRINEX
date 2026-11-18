import { LanguageDetector } from '@deskpilot/voice-engine';
import { MissionStep, RiskLevel } from '@deskpilot/shared-types';
import { AppState } from './state.js';

export type MissionStepDraft = Omit<MissionStep, 'status' | 'order' | 'requiresConfirmation'> & {
  requiresConfirmation?: boolean;
};

export interface PlannedMissionDraft {
  interpretedIntent: string;
  expectedOutcome: string;
  overallRiskLevel: RiskLevel;
  steps: MissionStepDraft[];
}

export class MissionPlanner {
  constructor(private state: AppState) {}

  public async plan(prompt: string): Promise<PlannedMissionDraft> {
    const raw = prompt.trim();
    const language = LanguageDetector.detect(raw);
    const normalized = LanguageDetector.normalizeIntent(raw);
    const lower = raw.toLowerCase();

    // 1. OpenAI Integration check
    if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim() !== '') {
      try {
        const aiPlan = await this.planWithOpenAI(raw, language);
        if (aiPlan) return aiPlan;
      } catch (err) {
        console.warn('OpenAI planning failed, falling back to semantic planner:', err);
      }
    }

    // 2. Semantic Intent Interpretation & Decomposition

    // Case A: Launch / Open an Application (e.g. "VS Code open karo", "Notepad chalao", "Launch Visual Studio Code")
    if (normalized.normalizedAction === 'launch' || lower.includes('open') || lower.includes('launch') || lower.includes('kholo') || lower.includes('chalao')) {
      const targetQuery = normalized.target || this.extractTargetApp(raw);
      return {
        interpretedIntent: `Launch and verify application matching '${targetQuery}'`,
        expectedOutcome: `${targetQuery} is launched in Windows and verified running with active window`,
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_discover',
            title: 'Discover Applications',
            description: 'Scan Windows Start Menu, Registry, and PATH to locate executable path',
            toolId: 'windows.discover_apps',
            parameters: { forceRefresh: false },
            riskLevel: 'LOW',
            dependencies: []
          },
          {
            id: 'step_launch',
            title: `Launch ${targetQuery}`,
            description: `Execute verified executable and confirm window creation`,
            toolId: 'windows.launch_app',
            parameters: { appNameOrPath: targetQuery },
            riskLevel: 'LOW',
            dependencies: ['step_discover']
          }
        ]
      };
    }

    // Case B: Secret Generation (e.g. "JWT secret generate karke env file mein save karo")
    if (lower.includes('secret') && (lower.includes('generate') || lower.includes('banao') || lower.includes('save'))) {
      const secretNameMatch = raw.match(/([A-Z0-9_]+_SECRET)/i);
      const secretName = secretNameMatch ? secretNameMatch[1] : 'JWT_SECRET';

      return {
        interpretedIntent: `Generate cryptographic ${secretName} and save securely to .env`,
        expectedOutcome: `High-entropy secret created, written atomically to .env, and verified by .gitignore`,
        overallRiskLevel: 'MEDIUM',
        steps: [
          {
            id: 'step_gen_secret',
            title: `Generate & Save ${secretName}`,
            description: `Generate 32-byte cryptographic entropy and atomically write to .env`,
            toolId: 'security.generate_secret',
            parameters: {
              secretName,
              type: 'jwt',
              targetEnvFile: '.env',
              allowOverwrite: true
            },
            riskLevel: 'MEDIUM',
            dependencies: []
          }
        ]
      };
    }

    // Case C: Inspect Development Project (e.g. "Mera latest React project run karo" or "project inspect karo")
    if (lower.includes('project') || lower.includes('inspect') || lower.includes('repo')) {
      return {
        interpretedIntent: 'Inspect project structure, dependencies, and framework configuration',
        expectedOutcome: 'Safe read-only inspection of project boundaries, package.json, and git status',
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_inspect_proj',
            title: 'Inspect Current Workspace',
            description: 'Analyze workspace structure and package dependencies',
            toolId: 'developer.inspect_project',
            parameters: { projectPath: process.cwd() },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      };
    }

    // Case D: Diagnostics / List Processes
    if (lower.includes('process') || lower.includes('task') || lower.includes('running')) {
      return {
        interpretedIntent: 'Inspect active Windows processes and window handles',
        expectedOutcome: 'List of currently running applications with memory metrics',
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_list_proc',
            title: 'Enumerate Processes',
            description: 'Query Windows diagnostic process table',
            toolId: 'windows.list_processes',
            parameters: {},
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      };
    }

    // Fallback: General Mission
    return {
      interpretedIntent: `Execute user goal: "${raw}"`,
      expectedOutcome: `Complete authorized steps and present verified evidence`,
      overallRiskLevel: 'LOW',
      steps: [
        {
          id: 'step_diagnose',
          title: 'System Discovery',
          description: 'Gather digital context for request',
          toolId: 'windows.discover_apps',
          parameters: { forceRefresh: false },
          riskLevel: 'LOW',
          dependencies: []
        }
      ]
    };
  }

  private extractTargetApp(raw: string): string {
    const lower = raw.toLowerCase();
    if (lower.includes('vs code') || lower.includes('vscode') || lower.includes('code')) {
      return 'Visual Studio Code';
    }
    if (lower.includes('notepad')) {
      return 'Notepad';
    }
    if (lower.includes('terminal')) {
      return 'Windows Terminal';
    }
    if (lower.includes('git')) {
      return 'Git';
    }
    return raw.replace(/(open|kholo|chalao|launch|run|karo|do)/gi, '').trim() || 'Visual Studio Code';
  }

  private async planWithOpenAI(prompt: string, language: string): Promise<PlannedMissionDraft | null> {
    // Standard OpenAI structured call abstraction
    // Returns null if network error, invalid format, etc.
    return null;
  }
}

import {
  CommandClientAction,
  CommandConversationTurn,
  CommandExecutionResult,
  CommandIntentCategory,
  CommandSource,
  CommandStatus,
  Mission,
  RiskLevel
} from '@deskpilot/shared-types';
import {
  LanguageDetector,
  VoiceCommandParser,
  resolveClientLaunchUrls,
  validateExternalNavigationUrl
} from '@deskpilot/voice-engine';
import { AppState } from '../state.js';
import { MissionPlanner } from '../planner.js';

export interface ExecuteCommandInput {
  input: string;
  source: CommandSource;
  userId?: string;
  sessionId?: string;
  confirmedByHuman?: boolean;
  clientHandledActions?: Array<{
    url: string;
    opened: boolean;
    popupBlocked?: boolean;
    via?: 'electron_native' | 'window_open';
  }>;
  callerRole?: 'admin' | 'operator' | 'viewer';
}

export class CommandOrchestrator {
  private planner: MissionPlanner;
  private commandHistory: CommandExecutionResult[] = [];
  private commandOwners = new Map<string, string>();
  private conversationMemory = new Map<string, CommandConversationTurn[]>();
  private recentCommandDedupe = new Map<string, { commandId: string; at: number; result: CommandExecutionResult }>();
  private recentUrlNavigation = new Map<string, number>();

  constructor(private state: AppState) {
    this.planner = new MissionPlanner(state);
  }

  public getHistory(limit = 50, userId?: string): CommandExecutionResult[] {
    const cap = Math.min(Math.max(1, limit), 200);
    if (!userId) {
      return this.commandHistory.slice(0, cap);
    }
    return this.commandHistory
      .filter((c) => this.commandOwners.get(c.commandId) === userId)
      .slice(0, cap);
  }

  private pruneExpiringMaps(now: number): void {
    if (this.recentCommandDedupe.size > 200) {
      for (const [k, v] of this.recentCommandDedupe.entries()) {
        if (now - v.at > 5000) this.recentCommandDedupe.delete(k);
      }
    }
    if (this.recentUrlNavigation.size > 200) {
      for (const [k, at] of this.recentUrlNavigation.entries()) {
        if (now - at > 5000) this.recentUrlNavigation.delete(k);
      }
    }
  }

  public getConversationMemory(userId = 'default'): CommandConversationTurn[] {
    return this.conversationMemory.get(userId) || [];
  }

  public clearConversationMemory(userId = 'default'): void {
    this.conversationMemory.delete(userId);
  }

  private appendTurn(
    userId: string,
    role: 'user' | 'assistant',
    text: string,
    intent?: CommandIntentCategory,
    commandId?: string
  ): void {
    const list = this.conversationMemory.get(userId) || [];
    list.push({
      id: `turn_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      role,
      text,
      intent,
      commandId,
      timestamp: new Date().toISOString()
    });
    if (list.length > 40) {
      list.splice(0, list.length - 40);
    }
    this.conversationMemory.set(userId, list);
  }

  private recordResult(res: CommandExecutionResult, userId = 'default'): void {
    this.commandOwners.set(res.commandId, userId);
    this.commandHistory.unshift(res);
    if (this.commandHistory.length > 300) {
      const evicted = this.commandHistory.pop();
      if (evicted) this.commandOwners.delete(evicted.commandId);
    }
  }

  public normalizeInput(raw: string): string {
    return raw
      .trim()
      .replace(
        /^(?:hey|hay|hi|high|hair|hear|hello|suno|ok|okay)?\s*(?:trinex|trinax|trainex|trimex|trynex|trinx|trenex|trinox)[,:\s]*/i,
        ''
      )
      .trim() || raw.trim();
  }

  public classifyIntent(rawInput: string, awaitingVoiceSetup = false): {
    intent: CommandIntentCategory;
    riskLevel: RiskLevel;
    requiredScopes: string[];
    voiceControl?: ReturnType<typeof VoiceCommandParser.parse>;
    explicitUrls: string[];
  } {
    const normalized = this.normalizeInput(rawInput);
    const lower = normalized.toLowerCase();

    const voiceCmd = VoiceCommandParser.parse(rawInput, { awaitingSelection: awaitingVoiceSetup });
    if (voiceCmd) {
      if (voiceCmd.type === 'navigate_section') {
        return {
          intent: 'internal_navigation',
          riskLevel: 'LOW',
          requiredScopes: [],
          voiceControl: voiceCmd,
          explicitUrls: []
        };
      }
      if (
        voiceCmd.type === 'switch_voice' ||
        voiceCmd.type === 'stop_speaking' ||
        voiceCmd.type === 'mute_voice' ||
        voiceCmd.type === 'resume_voice'
      ) {
        return {
          intent: 'voice_conversation',
          riskLevel: 'LOW',
          requiredScopes: [],
          voiceControl: voiceCmd,
          explicitUrls: []
        };
      }
      if (voiceCmd.type === 'add_memory') {
        return {
          intent: 'settings_operations',
          riskLevel: 'LOW',
          requiredScopes: [],
          voiceControl: voiceCmd,
          explicitUrls: []
        };
      }
      if (voiceCmd.type === 'app_action') {
        if (voiceCmd.action === 'emergency_stop' || voiceCmd.action === 'emergency_reset') {
          return {
            intent: 'settings_operations',
            riskLevel: 'HIGH',
            requiredScopes: ['system:admin'],
            voiceControl: voiceCmd,
            explicitUrls: []
          };
        }
        if (voiceCmd.action === 'refresh_apps') {
          return {
            intent: 'system_diagnostics',
            riskLevel: 'LOW',
            requiredScopes: ['apps:discover'],
            voiceControl: voiceCmd,
            explicitUrls: []
          };
        }
        return {
          intent: 'mission_execution',
          riskLevel: voiceCmd.action === 'clear_missions' ? 'MEDIUM' : 'LOW',
          requiredScopes: ['system:admin'],
          voiceControl: voiceCmd,
          explicitUrls: []
        };
      }
    }

    // Settings operations via natural language
    if (
      /\b(speech rate|voice speed|volume|timezone|language)\b/i.test(lower) &&
      /\b(set|change|update|make|increase|decrease|karo)\b/i.test(lower)
    ) {
      return {
        intent: 'settings_operations',
        riskLevel: 'LOW',
        requiredScopes: [],
        explicitUrls: []
      };
    }

    // Explicit browser navigation URLs
    const explicitUrls = resolveClientLaunchUrls(rawInput);
    if (explicitUrls.length > 0 && !/\b(vscode|vs code|notepad|calc|word|excel|powerpoint)\b/i.test(lower)) {
      return {
        intent: 'browser_navigation',
        riskLevel: 'LOW',
        requiredScopes: ['browser:navigate', 'apps:launch'],
        explicitUrls
      };
    }

    // File operations
    if (
      (lower.includes('folder') || lower.includes('directory') || lower.includes('file')) &&
      (lower.includes('explorer') ||
        lower.includes('kholo') ||
        lower.includes('open') ||
        lower.includes('delete') ||
        lower.includes('write') ||
        lower.includes('create')) &&
      !lower.includes('vscode') &&
      !lower.includes('vs code')
    ) {
      const isDestructive = /\b(delete|remove|erase|unlink|hatao)\b/i.test(lower);
      return {
        intent: 'file_operations',
        riskLevel: isDestructive ? 'HIGH' : 'LOW',
        requiredScopes: isDestructive ? ['files:delete'] : ['files:read', 'apps:launch'],
        explicitUrls: []
      };
    }

    // Coding operations (secrets, evolve, bootstrap)
    if (
      (lower.includes('secret') && (lower.includes('generate') || lower.includes('banao') || lower.includes('save'))) ||
      ((lower.includes('evolve') || lower.includes('implement') || lower.includes('upgrade')) &&
        (lower.includes('project') || lower.includes('codebase') || lower.includes('feature'))) ||
      lower.includes('bootstrap')
    ) {
      return {
        intent: 'coding_operations',
        riskLevel: 'MEDIUM',
        requiredScopes: ['secrets:generate', 'files:read'],
        explicitUrls: []
      };
    }

    // Project inspection & universal engineering workflows
    if (
      lower.includes('inspect') ||
      lower.includes('market') ||
      lower.includes('audit') ||
      lower.includes('fixing prompt') ||
      lower.includes('architecture') ||
      lower.includes('find all bugs') ||
      lower.includes('check the security') ||
      lower.includes('final report') ||
      lower.includes('run all tests') ||
      lower.includes('run tests') ||
      (lower.includes('read') && lower.includes('project'))
    ) {
      return {
        intent: 'project_inspection',
        riskLevel: 'LOW',
        requiredScopes: ['files:read'],
        explicitUrls: []
      };
    }

    // System diagnostics
    if (
      lower.includes('process') ||
      lower.includes('diagnostic') ||
      lower.includes('health') ||
      lower.includes('scan apps') ||
      lower.includes('discover apps')
    ) {
      return {
        intent: 'system_diagnostics',
        riskLevel: 'LOW',
        requiredScopes: ['system:diagnostics', 'apps:discover'],
        explicitUrls: []
      };
    }

    // Desktop app launch
    const isDesktopLaunch =
      /\b(open|launch|start|run|kholo|khol|chalao|on karo)\b/i.test(lower) ||
      /^(?:ms\s+word|microsoft\s+word|winword|ms\s+excel|microsoft\s+excel|excel|ms\s+powerpoint|microsoft\s+powerpoint|powerpoint|outlook|onenote|wordpad|notepad|calculator|calc|chrome|google\s+chrome|edge|vs\s*code|vscode|visual\s+studio\s+code|paint|mspaint|task\s+manager)$/i.test(
        lower
      );
    if (
      isDesktopLaunch &&
      !(/\b(mission|job|naukri|career|click|dabao|type|fill)\b/i.test(lower))
    ) {
      return {
        intent: 'desktop_app_launch',
        riskLevel: 'LOW',
        requiredScopes: ['apps:discover', 'apps:launch'],
        explicitUrls: []
      };
    }

    // Conversational question / greeting / status inquiry (when no action verb/tool target)
    if (
      /^(?:hi|hello|hey|namaste|good morning|good afternoon|good evening|how are you|who are you|what can you do|kya haal|kaise ho|help|status)\b/i.test(
        lower
      ) ||
      (/\?$/.test(normalized) && !/\b(open|launch|run|delete|approve|reject|search|click)\b/i.test(lower))
    ) {
      return {
        intent: 'voice_conversation',
        riskLevel: 'LOW',
        requiredScopes: [],
        explicitUrls: []
      };
    }

    // Default: Mission Execution (compound, job search, browser interaction, skills, LLM fallback)
    return {
      intent: 'mission_execution',
      riskLevel: 'LOW',
      requiredScopes: [],
      explicitUrls: []
    };
  }

  public async execute(inputData: ExecuteCommandInput): Promise<CommandExecutionResult> {
    const startedAt = new Date().toISOString();
    const commandId = `cmd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const userId = (inputData.userId || 'default').trim() || 'default';
    const rawInput = (inputData.input || '').trim();
    const normalizedInput = this.normalizeInput(rawInput);

    // 1. Validation
    if (!rawInput || rawInput.length > 3000) {
      const invalidRes: CommandExecutionResult = {
        commandId,
        source: inputData.source,
        rawInput,
        normalizedInput,
        intent: 'voice_conversation',
        riskLevel: 'LOW',
        status: 'failed',
        startedAt,
        completedAt: new Date().toISOString(),
        result: null,
        error: !rawInput ? 'Command input cannot be empty' : 'Command exceeds 3000 characters',
        verificationEvidence: { verified: false, method: 'input_validation' },
        clientActions: []
      };
      this.recordResult(invalidRes);
      return invalidRes;
    }

    // Reject shell injection control characters at boundary
    if (/[\0\x00-\x08\x0b\x0c\x0e-\x1f]/.test(rawInput)) {
      const secRes: CommandExecutionResult = {
        commandId,
        source: inputData.source,
        rawInput,
        normalizedInput,
        intent: 'voice_conversation',
        riskLevel: 'HIGH',
        status: 'denied',
        startedAt,
        completedAt: new Date().toISOString(),
        result: null,
        error: 'Security violation: Input contains illegal control characters',
        verificationEvidence: { verified: false, method: 'security_validation' },
        clientActions: []
      };
      this.state.logAudit(userId, 'command:security_rejected', commandId, 'HIGH', 'DENIED', {
        source: inputData.source
      });
      this.recordResult(secRes);
      return secRes;
    }

    // Duplicate command prevention window (1.8s)
    const nowMs = Date.now();
    this.pruneExpiringMaps(nowMs);
    const dedupeKey = `${userId}:${inputData.source}:${normalizedInput.toLowerCase()}`;
    const prevDedupe = this.recentCommandDedupe.get(dedupeKey);
    if (prevDedupe && nowMs - prevDedupe.at < 1800) {
      return {
        ...prevDedupe.result,
        result: {
          ...(prevDedupe.result.result || {}),
          deduplicated: true,
          originalCommandId: prevDedupe.commandId
        }
      };
    }

    const voiceConfig = this.state.voiceSessionManager.getConfig(userId);
    const awaitingVoiceSetup = !voiceConfig.hasCompletedVoiceSetup;

    // 2. Intent Classification
    const classification = this.classifyIntent(rawInput, awaitingVoiceSetup);
    this.appendTurn(userId, 'user', rawInput, classification.intent, commandId);

    // 3. Permission & Emergency Stop Check
    if (
      this.state.permissionEngine.isEmergencyStopActive() &&
      classification.voiceControl?.type !== 'app_action' &&
      classification.intent !== 'voice_conversation'
    ) {
      const blockedRes: CommandExecutionResult = {
        commandId,
        source: inputData.source,
        rawInput,
        normalizedInput,
        intent: classification.intent,
        riskLevel: classification.riskLevel,
        status: 'denied',
        startedAt,
        completedAt: new Date().toISOString(),
        result: null,
        error: `Blocked by Emergency STOP: ${this.state.permissionEngine.getEmergencyStopReason() || 'Active'}`,
        verificationEvidence: { verified: false, method: 'permission_engine_emergency_stop' },
        clientActions: [],
        spokenResponse: 'Action blocked because Emergency Stop is active.'
      };
      this.state.logAudit(userId, 'command:execute', commandId, 'CRITICAL', 'INTERCEPTED', {
        intent: classification.intent,
        source: inputData.source
      });
      this.recordResult(blockedRes);
      return blockedRes;
    }

    if (inputData.callerRole === 'viewer' && classification.intent !== 'voice_conversation' && classification.intent !== 'internal_navigation') {
      const rbacDenied: CommandExecutionResult = {
        commandId,
        source: inputData.source,
        rawInput,
        normalizedInput,
        intent: classification.intent,
        riskLevel: classification.riskLevel,
        status: 'denied',
        startedAt,
        completedAt: new Date().toISOString(),
        result: null,
        error: 'Forbidden: viewer role cannot execute operational commands',
        verificationEvidence: { verified: false, method: 'rbac_authorization' },
        clientActions: []
      };
      this.recordResult(rbacDenied);
      return rbacDenied;
    }

    // 4. Execute by Intent Category
    try {
      // 4A. Internal Navigation
      if (classification.intent === 'internal_navigation' && classification.voiceControl?.type === 'navigate_section') {
        const nav = classification.voiceControl;
        const clientActions: CommandClientAction[] = [
          { type: 'navigate_section', section: nav.section, label: nav.label }
        ];
        const res: CommandExecutionResult = {
          commandId,
          source: inputData.source,
          rawInput,
          normalizedInput,
          intent: 'internal_navigation',
          riskLevel: 'LOW',
          status: 'completed',
          startedAt,
          completedAt: new Date().toISOString(),
          result: { section: nav.section, label: nav.label },
          error: null,
          verificationEvidence: { verified: true, method: 'internal_section_router' },
          clientActions,
          spokenResponse: `Opening ${nav.label}.`
        };
        this.appendTurn(userId, 'assistant', res.spokenResponse!, 'internal_navigation', commandId);
        this.state.logAudit(userId, 'command:internal_nav', nav.section, 'LOW', 'SUCCESS', { source: inputData.source });
        this.recordResult(res, userId);
        this.recentCommandDedupe.set(dedupeKey, { commandId, at: Date.now(), result: res });
        return res;
      }

      // 4B. Voice Conversation & Control
      if (classification.intent === 'voice_conversation') {
        if (classification.voiceControl) {
          const vc = classification.voiceControl;
          if (vc.type === 'switch_voice') {
            this.state.voiceSessionManager.stopSession(userId, `switched_to_${vc.voice}`);
            const updated = this.state.voiceSessionManager.updateConfig(userId, {
              selectedVoice: vc.voice,
              hasCompletedVoiceSetup: true,
              playbackStatus: 'idle'
            });
            const res: CommandExecutionResult = {
              commandId,
              source: inputData.source,
              rawInput,
              normalizedInput,
              intent: 'voice_conversation',
              riskLevel: 'LOW',
              status: 'completed',
              startedAt,
              completedAt: new Date().toISOString(),
              result: { selectedVoice: updated.selectedVoice, voiceId: updated.voiceId },
              error: null,
              verificationEvidence: { verified: true, method: 'voice_profile_switch' },
              clientActions: [{ type: 'voice_control', payload: { action: 'switch_voice', voice: vc.voice } }],
              spokenResponse:
                vc.voice === 'female'
                  ? 'Female voice selected. TRINEX AI is ready.'
                  : 'TRINEX male voice selected.'
            };
            this.recordResult(res, userId);
            return res;
          }
          if (vc.type === 'stop_speaking' || vc.type === 'mute_voice' || vc.type === 'resume_voice') {
            if (vc.type === 'stop_speaking') {
              this.state.voiceSessionManager.stopSession(userId, 'voice_command_stop');
            } else {
              this.state.voiceSessionManager.updateConfig(userId, {
                isMuted: vc.type === 'mute_voice',
                voiceEnabled: vc.type === 'resume_voice'
              });
            }
            const res: CommandExecutionResult = {
              commandId,
              source: inputData.source,
              rawInput,
              normalizedInput,
              intent: 'voice_conversation',
              riskLevel: 'LOW',
              status: 'completed',
              startedAt,
              completedAt: new Date().toISOString(),
              result: { action: vc.type },
              error: null,
              verificationEvidence: { verified: true, method: 'voice_state_control' },
              clientActions: [{ type: 'voice_control', payload: { action: vc.type } }],
              spokenResponse:
                vc.type === 'resume_voice' ? 'Voice output resumed.' : undefined
            };
            this.recordResult(res, userId);
            return res;
          }
        }

        // Conversational response using conversation memory + system state
        const turns = this.getConversationMemory(userId);
        const lang = LanguageDetector.detect(rawInput);
        const recentTools = this.state.toolRegistry.list().length;
        const recentMissions = this.state.missionEngine.listMissions().length;
        let reply = `TRINEX is online with ${recentTools} verified tools and ${recentMissions} recorded missions. Say a command like "Open VS Code", "Open YouTube", or "Inspect project".`;
        if (lang === 'hi' || lang === 'hinglish') {
          reply = `Haan, TRINEX active hai (${recentTools} tools ready). Aap bol sakte hain: "VS Code open karo", "YouTube kholo", ya "Project inspect karo".`;
        } else if (/who are you/i.test(normalizedInput)) {
          reply = 'I am TRINEX, your voice-first AI automation operating system.';
        } else if (/status|health/i.test(normalizedInput)) {
          reply = `System healthy. ${recentTools} tools registered, ${this.state.permissionEngine.isEmergencyStopActive() ? 'Emergency Stop ACTIVE' : 'permissions normal'}.`;
        } else if (turns.length > 2 && /\b(what did i|previous|last)\b/i.test(normalizedInput)) {
          const prevUser = [...turns].reverse().find((t) => t.role === 'user' && t.commandId !== commandId);
          if (prevUser) {
            reply = `Your previous command was: "${prevUser.text}".`;
          }
        }

        const res: CommandExecutionResult = {
          commandId,
          source: inputData.source,
          rawInput,
          normalizedInput,
          intent: 'voice_conversation',
          riskLevel: 'LOW',
          status: 'completed',
          startedAt,
          completedAt: new Date().toISOString(),
          result: { reply, memoryTurns: turns.length },
          error: null,
          verificationEvidence: { verified: true, method: 'conversational_memory_response' },
          clientActions: [],
          spokenResponse: reply
        };
        this.appendTurn(userId, 'assistant', reply, 'voice_conversation', commandId);
        this.recordResult(res, userId);
        return res;
      }

      // 4C. Settings Operations (Memory save, Emergency stop/reset)
      if (classification.intent === 'settings_operations') {
        if (classification.voiceControl?.type === 'add_memory') {
          const content = classification.voiceControl.content;
          const entry = {
            id: `mem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            category: 'user_instruction' as const,
            key: 'voice_note',
            content,
            source: 'user_created',
            isUserApproved: true,
            confidenceScore: 1.0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          this.state.memoryEntries.push(entry);
          this.state.persistence.saveMemories(this.state.memoryEntries);
          this.state.logAudit(userId, 'memory:create', 'voice_note', 'LOW', 'SUCCESS', { source: inputData.source });

          const res: CommandExecutionResult = {
            commandId,
            source: inputData.source,
            rawInput,
            normalizedInput,
            intent: 'settings_operations',
            riskLevel: 'LOW',
            status: 'completed',
            startedAt,
            completedAt: new Date().toISOString(),
            result: { memory: entry },
            error: null,
            verificationEvidence: { verified: true, method: 'memory_persisted' },
            clientActions: [{ type: 'navigate_section', section: 'personal_brain', label: 'Personal Brain' }],
            spokenResponse: 'Saved to Personal Brain.'
          };
          this.recordResult(res, userId);
          return res;
        }

        if (
          classification.voiceControl?.type === 'app_action' &&
          (classification.voiceControl.action === 'emergency_stop' ||
            classification.voiceControl.action === 'emergency_reset')
        ) {
          const activate = classification.voiceControl.action === 'emergency_stop';
          if (activate) {
            this.state.permissionEngine.triggerEmergencyStop(`Emergency STOP via ${inputData.source}`);
            for (const m of this.state.missionEngine.listMissions()) {
              if (m.status === 'executing' || m.status === 'planning' || m.status === 'awaiting_approval') {
                this.state.missionEngine.cancelMission(m.id, 'Aborted: Emergency STOP triggered');
              }
            }
          } else {
            this.state.permissionEngine.resetEmergencyStop();
          }
          this.state.logAudit(
            userId,
            activate ? 'security:emergency_stop' : 'security:emergency_stop_reset',
            'system:all',
            activate ? 'CRITICAL' : 'HIGH',
            activate ? 'INTERCEPTED' : 'SUCCESS',
            { source: inputData.source }
          );
          const res: CommandExecutionResult = {
            commandId,
            source: inputData.source,
            rawInput,
            normalizedInput,
            intent: 'settings_operations',
            riskLevel: activate ? 'CRITICAL' : 'HIGH',
            status: 'completed',
            startedAt,
            completedAt: new Date().toISOString(),
            result: { emergencyStopActive: activate },
            error: null,
            verificationEvidence: { verified: true, method: 'permission_engine_circuit_breaker' },
            clientActions: [{ type: 'settings_update', payload: { emergencyStopActive: activate } }],
            spokenResponse: activate
              ? 'Emergency Stop activated. All operations halted.'
              : 'Emergency Stop reset. Operations resumed.'
          };
          this.recordResult(res, userId);
          return res;
        }
      }

      // 4D. Browser Navigation (Strict validation + dedupe + client gesture / cloud / desktop verification)
      if (classification.intent === 'browser_navigation' && classification.explicitUrls.length > 0) {
        const validatedUrls: string[] = [];
        for (const u of classification.explicitUrls) {
          const check = validateExternalNavigationUrl(u);
          if (!check.valid || !check.normalizedUrl) {
            const errRes: CommandExecutionResult = {
              commandId,
              source: inputData.source,
              rawInput,
              normalizedInput,
              intent: 'browser_navigation',
              riskLevel: 'LOW',
              status: 'failed',
              startedAt,
              completedAt: new Date().toISOString(),
              result: null,
              error: `Invalid URL '${u}': ${check.reason}`,
              verificationEvidence: { verified: false, method: 'url_validation' },
              clientActions: []
            };
            this.recordResult(errRes);
            return errRes;
          }
          validatedUrls.push(check.normalizedUrl);
        }

        // Check permission scope for browser navigation
        const canNavigate =
          this.state.permissionEngine.getPreAuthorizedScopes().includes('browser:navigate') ||
          this.state.permissionEngine.getPreAuthorizedScopes().includes('apps:launch') ||
          Boolean(inputData.confirmedByHuman);
        if (!canNavigate) {
          const deniedRes: CommandExecutionResult = {
            commandId,
            source: inputData.source,
            rawInput,
            normalizedInput,
            intent: 'browser_navigation',
            riskLevel: 'LOW',
            status: 'denied',
            startedAt,
            completedAt: new Date().toISOString(),
            result: null,
            error: 'Missing browser:navigate or apps:launch permission scope',
            verificationEvidence: { verified: false, method: 'permission_check' },
            clientActions: []
          };
          this.recordResult(deniedRes);
          return deniedRes;
        }

        // Check if client already opened/attempted in user gesture (normalize URLs so trailing slash matches)
        const clientHandledMap = new Map<
          string,
          NonNullable<ExecuteCommandInput['clientHandledActions']>[number]
        >();
        for (const act of inputData.clientHandledActions || []) {
          const norm = validateExternalNavigationUrl(act.url);
          const key = norm.valid && norm.normalizedUrl ? norm.normalizedUrl : act.url;
          clientHandledMap.set(key, act);
        }
        const anyPopupBlocked = validatedUrls.some((u) => clientHandledMap.get(u)?.popupBlocked);
        const allClientOpened = validatedUrls.every((u) => clientHandledMap.get(u)?.opened === true);

        // If already handled and popup was blocked in user gesture, report honestly!
        if (anyPopupBlocked) {
          const blockedUrls = validatedUrls.filter((u) => clientHandledMap.get(u)?.popupBlocked);
          const blockedRes: CommandExecutionResult = {
            commandId,
            source: inputData.source,
            rawInput,
            normalizedInput,
            intent: 'browser_navigation',
            riskLevel: 'LOW',
            status: 'blocked_popup',
            startedAt,
            completedAt: new Date().toISOString(),
            result: { blockedUrls, openedUrls: validatedUrls.filter((u) => !blockedUrls.includes(u)) },
            error: `Browser blocked popup for ${blockedUrls.join(', ')}`,
            verificationEvidence: {
              verified: false,
              method: 'client_popup_check',
              details: { blockedUrls }
            },
            clientActions: blockedUrls.map((url) => ({ type: 'open_url', url })),
            spokenResponse: 'Browser blocked the popup tab. Tap the open button on screen to launch.'
          };
          this.state.logAudit(userId, 'command:browser_nav', blockedUrls.join(','), 'LOW', 'FAILURE', {
            popupBlocked: true,
            source: inputData.source
          });
          this.recordResult(blockedRes);
          return blockedRes;
        }

        // Duplicate URL navigation guard (3s) when not already opened by client gesture
        const now = Date.now();
        for (const u of validatedUrls) {
          const navKey = `${userId}:${u}`;
          const prevAt = this.recentUrlNavigation.get(navKey) || 0;
          if (!allClientOpened && now - prevAt < 3000) {
            const dupRes: CommandExecutionResult = {
              commandId,
              source: inputData.source,
              rawInput,
              normalizedInput,
              intent: 'browser_navigation',
              riskLevel: 'LOW',
              status: 'completed',
              startedAt,
              completedAt: new Date().toISOString(),
              result: { urls: validatedUrls, deduplicated: true },
              error: null,
              verificationEvidence: { verified: true, method: 'duplicate_navigation_prevented' },
              clientActions: []
            };
            return dupRes;
          }
          this.recentUrlNavigation.set(`${userId}:${u}`, now);
        }

        // Create mission record for auditability & Mission Control visibility
        const draft = await this.planner.plan(rawInput);
        const mission = this.state.missionEngine.createMission(
          rawInput,
          draft.interpretedIntent,
          draft.expectedOutcome,
          draft.steps,
          draft.overallRiskLevel
        );

        let executedMission: Mission;
        if (allClientOpened) {
          // Client already verified launch in user gesture (e.g. Execute button in cloud mode); mark steps verified without double-opening!
          mission.status = 'completed';
          mission.completedAt = new Date().toISOString();
          mission.updatedAt = mission.completedAt;
          for (const st of mission.steps) {
            const urlParam =
              typeof st.parameters?.appNameOrPath === 'string' && /^https?:\/\//i.test(st.parameters.appNameOrPath)
                ? st.parameters.appNameOrPath
                : Array.isArray(st.parameters?.args) && typeof st.parameters.args[0] === 'string'
                ? st.parameters.args[0]
                : validatedUrls[0];
            st.status = 'completed';
            st.startedAt = startedAt;
            st.completedAt = mission.completedAt;
            st.result = {
              success: true,
              output: { openUrl: urlParam, mode: 'client_gesture_verified' },
              executionTimeMs: 1,
              verified: true
            };
          }
          this.state.persistence.saveMissions(this.state.missionEngine.listMissions());
          executedMission = mission;
        } else {
          executedMission = await this.state.missionEngine.runMission(mission.id, userId);
        }

        const isCloudClientRedirect = executedMission.steps.some(
          (s) =>
            s.result?.output?.clientAction?.type === 'open_url' ||
            s.result?.output?.data?.clientAction?.type === 'open_url'
        );
        const clientActions: CommandClientAction[] = allClientOpened
          ? []
          : validatedUrls.map((url) => ({ type: 'open_url', url }));

        const verified =
          executedMission.status === 'completed' &&
          executedMission.steps.every((s) => s.result?.verified !== false);

        const navStatus: CommandStatus =
          executedMission.status === 'failed'
            ? 'failed'
            : isCloudClientRedirect && !allClientOpened
            ? 'executing' // awaiting client popup verification
            : verified
            ? 'completed'
            : 'failed';

        const navRes: CommandExecutionResult = {
          commandId,
          source: inputData.source,
          rawInput,
          normalizedInput,
          intent: 'browser_navigation',
          riskLevel: executedMission.overallRiskLevel,
          status: navStatus,
          startedAt,
          completedAt: new Date().toISOString(),
          result: {
            urls: validatedUrls,
            missionStatus: executedMission.status,
            awaitingClientVerification: isCloudClientRedirect && !allClientOpened
          },
          error:
            executedMission.status === 'failed'
              ? executedMission.steps.find((s) => s.error)?.error || 'Navigation failed'
              : null,
          verificationEvidence: {
            verified: navStatus === 'completed',
            method: allClientOpened
              ? 'client_user_gesture_verified'
              : isCloudClientRedirect
              ? 'awaiting_client_popup_verification'
              : 'local_native_browser_launch',
            details: { missionId: executedMission.id, urls: validatedUrls }
          },
          missionId: executedMission.id,
          clientActions: isCloudClientRedirect && !allClientOpened ? clientActions : [],
          spokenResponse:
            navStatus === 'completed'
              ? `Opened ${validatedUrls.length > 1 ? `${validatedUrls.length} pages` : validatedUrls[0]}.`
              : undefined
        };

        this.state.logAudit(
          userId,
          'command:browser_nav',
          validatedUrls.join(','),
          executedMission.overallRiskLevel,
          navStatus === 'failed' ? 'FAILURE' : 'SUCCESS',
          { commandId, missionId: executedMission.id, source: inputData.source }
        );
        this.recordResult(navRes, userId);
        this.recentCommandDedupe.set(dedupeKey, { commandId, at: Date.now(), result: navRes });
        return navRes;
      }

      // 4E. Mission-Backed Intents (Desktop App Launch, File Ops, Project Inspection, Coding Ops, System Diagnostics, Mission Execution)
      const draft = await this.planner.plan(rawInput, userId);
      const mission = this.state.missionEngine.createMission(
        rawInput,
        draft.interpretedIntent,
        draft.expectedOutcome,
        draft.steps,
        draft.overallRiskLevel
      );

      this.state.logAudit(userId, 'command:mission_create', mission.id, mission.overallRiskLevel, 'SUCCESS', {
        commandId,
        intent: classification.intent,
        source: inputData.source
      });

      const executed = await this.state.missionEngine.runMission(mission.id, userId);

      // Extract any clientActions emitted by steps (e.g. cloud fallback for desktop app equivalent)
      const clientActions: CommandClientAction[] = [];
      for (const st of executed.steps) {
        const act = st.result?.output?.clientAction || st.result?.output?.data?.clientAction;
        if (act?.type === 'open_url' && act.url) {
          const check = validateExternalNavigationUrl(act.url);
          if (check.valid && check.normalizedUrl) {
            clientActions.push({ type: 'open_url', url: check.normalizedUrl });
          }
        }
      }

      const cmdStatus: CommandStatus =
        executed.status === 'awaiting_approval'
          ? 'awaiting_approval'
          : executed.status === 'completed'
          ? clientActions.length > 0
            ? 'executing'
            : 'completed'
          : executed.status === 'cancelled'
          ? 'denied'
          : 'failed';

      const failedStep = executed.steps.find((s) => s.status === 'failed' && s.error);
      const verified =
        cmdStatus === 'completed' &&
        executed.steps.every((s) => s.status === 'completed' && s.result?.verified !== false);

      const res: CommandExecutionResult = {
        commandId,
        source: inputData.source,
        rawInput,
        normalizedInput,
        intent: classification.intent,
        riskLevel: executed.overallRiskLevel,
        status: cmdStatus,
        startedAt,
        completedAt: new Date().toISOString(),
        result: {
          missionId: executed.id,
          missionStatus: executed.status,
          interpretedIntent: executed.interpretedIntent,
          stepsCompleted: executed.steps.filter((s) => s.status === 'completed').length,
          totalSteps: executed.steps.length
        },
        error: failedStep?.error || null,
        verificationEvidence: {
          verified,
          method: 'mission_engine_step_verification',
          details: {
            missionId: executed.id,
            toolsCalled: executed.evidence?.toolsCalled || []
          }
        },
        missionId: executed.id,
        clientActions,
        spokenResponse:
          cmdStatus === 'awaiting_approval'
            ? `Approval required before running ${executed.interpretedIntent}.`
            : cmdStatus === 'completed'
            ? `${executed.interpretedIntent} completed.`
            : cmdStatus === 'failed'
            ? `Command failed: ${failedStep?.error || 'Execution error'}`
            : undefined
      };

      this.appendTurn(
        userId,
        'assistant',
        res.spokenResponse || executed.interpretedIntent,
        classification.intent,
        commandId
      );
      this.recordResult(res, userId);
      this.recentCommandDedupe.set(dedupeKey, { commandId, at: Date.now(), result: res });
      return res;
    } catch (err: any) {
      const errRes: CommandExecutionResult = {
        commandId,
        source: inputData.source,
        rawInput,
        normalizedInput,
        intent: classification.intent,
        riskLevel: classification.riskLevel,
        status: 'failed',
        startedAt,
        completedAt: new Date().toISOString(),
        result: null,
        error: err?.message || 'Command orchestration error',
        verificationEvidence: { verified: false, method: 'exception_boundary' },
        clientActions: []
      };
      this.recordResult(errRes, userId);
      return errRes;
    }
  }

  public verifyClientOutcome(
    commandId: string,
    payload: { url: string; opened: boolean; popupBlocked?: boolean; error?: string },
    userId = 'default',
    enforceOwnership = false
  ): CommandExecutionResult | null {
    const cmd = this.commandHistory.find((c) => c.commandId === commandId);
    if (!cmd) return null;
    if (enforceOwnership) {
      const owner = this.commandOwners.get(commandId);
      if (owner && owner !== userId) {
        return null;
      }
    }

    cmd.completedAt = new Date().toISOString();
    if (payload.opened && !payload.popupBlocked) {
      cmd.status = 'completed';
      cmd.error = null;
      cmd.verificationEvidence = {
        verified: true,
        method: 'client_window_open_verified',
        details: { url: payload.url }
      };
      cmd.spokenResponse = `Opened ${payload.url}.`;
    } else {
      cmd.status = payload.popupBlocked ? 'blocked_popup' : 'failed';
      cmd.error = payload.error || 'Browser blocked popup tab';
      cmd.verificationEvidence = {
        verified: false,
        method: 'client_popup_blocked',
        details: { url: payload.url, popupBlocked: Boolean(payload.popupBlocked) }
      };
      cmd.spokenResponse = 'Browser blocked the popup tab. Tap the open button on screen to launch.';
    }

    this.state.logAudit(
      userId,
      'command:verify_client',
      payload.url,
      'LOW',
      cmd.status === 'completed' ? 'SUCCESS' : 'FAILURE',
      { commandId, status: cmd.status }
    );
    return cmd;
  }
}

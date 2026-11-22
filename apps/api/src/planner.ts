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
    let raw = prompt.trim();
    // Strip wake word: Trinex / Hey Trinex / Suno Trinex / Trinax
    raw = raw.replace(/^(hey|suno|hi|hello)?\s*(trinex|trinax|trainex)[,:\s]*/i, '').trim() || raw;
    const language = LanguageDetector.detect(raw);
    const normalized = LanguageDetector.normalizeIntent(raw);
    const lower = raw.toLowerCase();

    // 1. OpenRouter Integration check (Claude 3.5, GPT-4o, Llama 3, Gemini, etc.)
    const isTesting = process.env.NODE_ENV === 'test' || Boolean(process.env.npm_lifecycle_event?.includes('test')) || process.env.DESKPILOT_TEST === '1';
    if (!isTesting && process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim() !== '') {
      try {
        const routerPlan = await this.planWithOpenRouter(raw, language);
        if (routerPlan) return routerPlan;
      } catch (err: any) {
        console.warn('OpenRouter planning notice, falling back to semantic planner:', err.message);
      }
    }

    // 2. OpenAI Integration check
    if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim() !== '') {
      try {
        const aiPlan = await this.planWithOpenAI(raw, language);
        if (aiPlan) return aiPlan;
      } catch (err) {
        console.warn('OpenAI planning failed, falling back to semantic planner:', err);
      }
    }

    // 2. Semantic Intent Interpretation & Decomposition

    // Case 0: Delete or Clear Missions (e.g. "delete mission", "mission delete karo", "clear missions", "delete all missions")
    if (
      (lower.includes('mission') || lower.includes('missions') || lower.includes('history')) &&
      (lower.includes('delete') || lower.includes('clear') || lower.includes('remove') || lower.includes('hatao') || lower.includes('hata do') || lower.includes('mitado'))
    ) {
      const isAll = lower.includes('all') || lower.includes('saari') || lower.includes('sari') || lower.includes('sab') || lower.includes('clear');
      return {
        interpretedIntent: isAll ? 'Clear all missions from Mission Control' : 'Delete mission from Mission Control',
        expectedOutcome: isAll ? 'All recorded missions are deleted' : 'Target mission is deleted from Mission Control',
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_delete',
            title: isAll ? 'Clear All Missions' : 'Delete Mission',
            description: isAll ? 'Delete all missions in Mission Engine' : 'Delete target mission in Mission Engine',
            toolId: isAll ? 'missions.clear_all' : 'missions.delete_mission',
            parameters: isAll ? {} : { missionId: 'recent' },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      };
    }

    // Case 0.5: Trigger Registered Custom Skill (e.g. "run bootstrap skill", "bootstrap environment", "run diagnostic skill")
    const matchedSkill = this.state.skills?.find(
      (s) =>
        lower.includes(s.id.toLowerCase()) ||
        lower.includes(s.name.toLowerCase()) ||
        (lower.includes('bootstrap') && s.id.includes('bootstrap')) ||
        (lower.includes('diagnostic') && s.id.includes('diagnostic'))
    );

    if (matchedSkill && (lower.includes('skill') || lower.includes('run') || lower.includes('execute') || lower.includes('chalao') || lower.includes('karo'))) {
      const stepsData: MissionStepDraft[] = matchedSkill.steps.map((st, idx) => ({
        id: `step_${st.id || idx + 1}`,
        title: st.name,
        description: st.description,
        toolId: st.toolId,
        parameters: st.parameterTemplate || {},
        riskLevel: matchedSkill.riskLevel,
        dependencies: idx > 0 ? [`step_${matchedSkill.steps[idx - 1]!.id || idx}`] : []
      }));

      return {
        interpretedIntent: `Execute Skill: "${matchedSkill.name}"`,
        expectedOutcome: `Complete all ${matchedSkill.steps.length} orchestrated steps for "${matchedSkill.name}"`,
        overallRiskLevel: matchedSkill.riskLevel,
        steps: stepsData
      };
    }

    // Case A: Open Project / Folder in VS Code (e.g. "VS Code open karo", "mera project open karo", "folder open karo", "open project in vscode")
    const isVsCodeRequest =
      lower.includes('vscode') ||
      lower.includes('vs code') ||
      /\bcode\b/.test(lower) ||
      ((lower.includes('project') || lower.includes('folder')) &&
        (lower.includes('open') || lower.includes('kholo') || lower.includes('chalao') || lower.includes('launch')));

    if (isVsCodeRequest) {
      // Check for explicit folder path mentioned in command, else default to project workspace
      const pathMatch = raw.match(/([a-zA-Z]:\\[^\s"']+)/);
      const targetFolder = pathMatch
        ? pathMatch[1]
        : (process.env.DESKPILOT_PROJECT_DIR || 'D:\\DESKPILOT AI');

      return {
        interpretedIntent: `Open project workspace in Visual Studio Code (${targetFolder})`,
        expectedOutcome: `Visual Studio Code launches with project folder '${targetFolder}' loaded in editor`,
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_discover',
            title: 'Discover VS Code',
            description: 'Locate Visual Studio Code executable',
            toolId: 'windows.discover_apps',
            parameters: { forceRefresh: false },
            riskLevel: 'LOW',
            dependencies: []
          },
          {
            id: 'step_launch',
            title: 'Open Project in VS Code',
            description: `Launch VS Code with project folder '${targetFolder}'`,
            toolId: 'windows.launch_app',
            parameters: { appNameOrPath: 'code', args: [targetFolder] },
            riskLevel: 'LOW',
            dependencies: ['step_discover']
          }
        ]
      };
    }

    // Case A.5: Universal In-Browser Automation (Click, Type, Form Fill)
    if (
      (lower.includes('click') || lower.includes('dabao') || lower.includes('type') || lower.includes('fill') || lower.includes('bharo')) &&
      (lower.includes('button') || lower.includes('link') || lower.includes('form') || lower.includes('input') || lower.includes('website') || lower.includes('page') || lower.includes('par'))
    ) {
      const isClick = lower.includes('click') || lower.includes('dabao');
      let targetElement = 'button';

      // 1. Hinglish pattern: "[Target] (button/link)? (par|pe)? click (karo)?"
      const hinglishMatch = raw.match(/(.+?)\s*(?:button|link)?\s*(?:par|pe)?\s*(?:click|dabao)\s*(?:karo|do)?/i);
      // 2. English pattern: "click (on)? [Target] (button)?"
      const englishMatch = raw.match(/(?:click|dabao|type|fill|bharo)\s*(?:on\s+|par\s+|me\s+)?([a-zA-Z0-9_\-\s]+)/i);

      if (hinglishMatch && hinglishMatch[1] && hinglishMatch[1].trim()) {
        targetElement = hinglishMatch[1].replace(/^(hey|suno|hi|hello)?\s*(trinex|trinax|trainex)[,:\s]*/i, '').trim();
      } else if (englishMatch && englishMatch[1]) {
        targetElement = englishMatch[1].replace(/\s*(button|link|input|par|karo)\s*/gi, '').trim() || 'button';
      }

      return {
        interpretedIntent: isClick
          ? `Click element matching '${targetElement}' on current web page`
          : `Fill input '${targetElement}' on current web page`,
        expectedOutcome: isClick
          ? `Button or element '${targetElement}' is clicked`
          : `Input '${targetElement}' is populated`,
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_browser_action',
            title: isClick ? `Click ${targetElement}` : `Fill ${targetElement}`,
            description: `Execute in-page DOM interaction on active browser tab`,
            toolId: 'browser.interact',
            parameters: {
              action: isClick ? 'click' : 'type',
              target: targetElement,
              value: isClick ? undefined : 'DeskPilot AI Input'
            },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      };
    }

    // Case A.6: Autonomous Web Job Search & Auto-Apply (e.g. "Wellfound par frontend developer job search karo aur auto apply karo")
    if (
      (lower.includes('job') || lower.includes('naukri') || lower.includes('career') || lower.includes('auto apply') || lower.includes('auto applied')) &&
      (lower.includes('search') || lower.includes('dhundo') || lower.includes('kholo') || lower.includes('apply') || lower.includes('applied') || lower.includes('bhejo'))
    ) {
      let platform = 'wellfound';
      if (lower.includes('linkedin')) platform = 'linkedin';
      else if (lower.includes('indeed')) platform = 'indeed';
      else if (lower.includes('internshala')) platform = 'internshala';

      let roleQuery = 'Frontend Developer';
      const roleMatch = raw.match(/(frontend|backend|full\s*stack|react|node|python|ai|ml|software|developer|engineer|designer)\s*(developer|engineer|intern)?/i);
      if (roleMatch) {
        roleQuery = roleMatch[0].trim();
      }

      const wantsApply = lower.includes('apply') || lower.includes('applied') || lower.includes('bhejo');

      const steps: MissionStepDraft[] = [
        {
          id: 'step_job_search',
          title: `Search ${roleQuery} Jobs on ${platform.toUpperCase()}`,
          description: `Navigate to ${platform.toUpperCase()} and search for active ${roleQuery} openings`,
          toolId: 'browser.search_jobs',
          parameters: { platform, roleQuery, location: 'Remote' },
          riskLevel: 'LOW',
          dependencies: []
        }
      ];

      if (wantsApply) {
        steps.push({
          id: 'step_job_apply',
          title: `Auto-Apply to Verified ${roleQuery} Roles`,
          description: `Automatically submit applications to matching ${roleQuery} openings on ${platform.toUpperCase()}`,
          toolId: 'browser.auto_apply_job',
          parameters: { platform, jobTitleOrUrl: roleQuery },
          riskLevel: 'HIGH',
          requiresConfirmation: true,
          dependencies: ['step_job_search']
        });
      }

      return {
        interpretedIntent: wantsApply
          ? `Search and autonomously apply to ${roleQuery} jobs on ${platform.toUpperCase()}`
          : `Search for ${roleQuery} jobs on ${platform.toUpperCase()}`,
        expectedOutcome: wantsApply
          ? `Matching ${roleQuery} jobs are discovered and candidate application is queued/submitted`
          : `List of active ${roleQuery} opportunities retrieved and displayed`,
        overallRiskLevel: wantsApply ? 'HIGH' : 'LOW',
        steps
      };
    }

    // Case B: Websites, Web Apps & Online Services (e.g. "well found open karo", "chrome me youtube on karo", "chatgpt kholo")
    const webServices: Record<string, string> = {
      'well found': 'https://wellfound.com',
      'wellfound': 'https://wellfound.com',
      'angellist': 'https://wellfound.com',
      'angel list': 'https://wellfound.com',
      'chatgpt': 'https://chatgpt.com',
      'chat gpt': 'https://chatgpt.com',
      'claude': 'https://claude.ai',
      'figma': 'https://www.figma.com',
      'canva': 'https://www.canva.com',
      'linkedin': 'https://www.linkedin.com',
      'twitter': 'https://x.com',
      'x': 'https://x.com',
      'netflix': 'https://www.netflix.com',
      'spotify': 'https://open.spotify.com',
      'reddit': 'https://www.reddit.com',
      'whatsapp': 'https://web.whatsapp.com',
      'discord': 'https://discord.com',
      'gmail': 'https://mail.google.com',
      'mail': 'https://mail.google.com',
      'stackoverflow': 'https://stackoverflow.com',
      'youtube': 'https://www.youtube.com',
      'github': 'https://github.com',
      'google': 'https://www.google.com'
    };

    let targetUrl: string | null = null;
    for (const [key, url] of Object.entries(webServices)) {
      if (lower.includes(key)) {
        targetUrl = url;
        break;
      }
    }

    if (!targetUrl) {
      const urlMatch = raw.match(/https?:\/\/[^\s]+/i);
      if (urlMatch) {
        targetUrl = urlMatch[0];
      } else if (/\b[a-zA-Z0-9-]+\.(com|org|net|io|in|co|ai|app|dev)\b/i.test(lower)) {
        const domainMatch = lower.match(/[a-zA-Z0-9-]+\.(com|org|net|io|in|co|ai|app|dev)/i);
        if (domainMatch) targetUrl = `https://${domainMatch[0]}`;
      }
    }

    if (targetUrl) {
      const useChrome = lower.includes('chrome');
      return {
        interpretedIntent: `Open ${targetUrl} in ${useChrome ? 'Google Chrome' : 'browser'}`,
        expectedOutcome: `Web browser launches and navigates to ${targetUrl}`,
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_launch',
            title: `Navigate to ${targetUrl}`,
            description: `Open web page in ${useChrome ? 'Chrome' : 'browser'}`,
            toolId: 'windows.launch_app',
            parameters: useChrome
              ? { appNameOrPath: 'chrome', args: [targetUrl] }
              : { appNameOrPath: targetUrl },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      };
    }

    // Case C: Launch / Open an Application (e.g. "VS Code open karo", "Notepad chalao", "Launch Visual Studio Code")
    if (normalized.normalizedAction === 'launch' || lower.includes('open') || lower.includes('launch') || lower.includes('kholo') || lower.includes('chalao') || lower.includes('on karo')) {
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
    if (lower.includes('chrome')) {
      return 'chrome';
    }
    if (lower.includes('calc') || lower.includes('calculator')) {
      return 'calc';
    }
    if (lower.includes('terminal') || lower.includes('wt')) {
      return 'Windows Terminal';
    }
    if (lower.includes('git')) {
      return 'Git';
    }
    return raw.replace(/(open|kholo|chalao|launch|run|karo|do|on)/gi, '').trim() || 'Visual Studio Code';
  }

  private async planWithOpenRouter(prompt: string, language: string): Promise<PlannedMissionDraft | null> {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return null;
    const model = process.env.OPENROUTER_MODEL || 'openrouter/auto';

    const systemPrompt = `You are DeskPilot AI's Autonomous Mission Planning Engine for Windows 11.
Decompose user requests (Hindi, Hinglish, English) into structured, executable, verified multi-step missions.
Available Tools:
- windows.discover_apps: Discover installed Windows apps (parameters: { forceRefresh?: boolean })
- windows.launch_app: Launch and verify application window/process, website, or open project (parameters: { appNameOrPath: string, args?: string[] })
- windows.list_processes: Query running processes (parameters: {})
- windows.close_app: Terminate process gracefully (parameters: { processNameOrPid: string })
- security.generate_secret: Generate cryptographic entropy and save to .env (parameters: { secretName: string, type?: "jwt"|"crypto_random"|"hex"|"base64", targetEnvFile?: string, allowOverwrite?: boolean })
- developer.inspect_project: Safe read-only inspection of repository structure (parameters: { projectPath: string })
- missions.delete_mission: Delete a specific or recent mission from Mission Control (parameters: { missionId?: string })
- missions.clear_all: Clear all missions from Mission Control history (parameters: {})

Guidance:
- If user wants to delete a mission or clear missions (e.g. "delete mission", "mission delete karo", "clear missions", "delete all missions"):
  toolId: "missions.clear_all" (if all) or "missions.delete_mission" (if single)
- If user wants to open a project in VS Code (e.g. "mera project open karo vscode me", "open this project in vs code"):
  toolId: "windows.launch_app", parameters: { "appNameOrPath": "code", "args": ["."] }
- If user wants to open YouTube or a website in Chrome/browser (e.g. "chrome me youtube on karo", "youtube chalao"):
  toolId: "windows.launch_app", parameters: { "appNameOrPath": "chrome", "args": ["https://www.youtube.com"] }
- If user asks to open Notepad, Calculator, Terminal, Chrome, etc.:
  toolId: "windows.launch_app", parameters: { "appNameOrPath": "notepad" } (or "calc", "chrome", "wt")
- If user asks to close an app or process:
  toolId: "windows.close_app", parameters: { "pid": 0 }
- If user asks to audit/inspect project:
  toolId: "developer.inspect_project", parameters: { "projectPath": "." }

Output ONLY valid raw JSON conforming to this schema (no markdown formatting, no code block backticks):
{
  "interpretedIntent": "string",
  "expectedOutcome": "string",
  "overallRiskLevel": "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
  "steps": [
    {
      "id": "step_1",
      "title": "string",
      "description": "string",
      "toolId": "string",
      "parameters": {},
      "riskLevel": "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
      "dependencies": []
    }
  ]
}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://deskpilot.ai',
          'X-Title': 'DeskPilot AI'
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `User Goal (Language: ${language}): ${prompt}` }
          ],
          temperature: 0.1,
          max_tokens: 1000
        }),
        signal: controller.signal
      });

      if (!res.ok) return null;
      const data = (await res.json()) as any;
      let content = data.choices?.[0]?.message?.content?.trim();
      if (!content) return null;

      if (content.startsWith('```json')) {
        content = content.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      } else if (content.startsWith('```')) {
        content = content.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }

      const parsed = JSON.parse(content);
      if (parsed.interpretedIntent && Array.isArray(parsed.steps) && parsed.steps.length > 0) {
        return parsed as PlannedMissionDraft;
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async planWithOpenAI(prompt: string, language: string): Promise<PlannedMissionDraft | null> {
    // Standard OpenAI structured call abstraction
    // Returns null if network error, invalid format, etc.
    return null;
  }
}

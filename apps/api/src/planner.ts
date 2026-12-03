import fs from 'node:fs';
import path from 'node:path';
import { LanguageDetector, validateExternalNavigationUrl } from '@deskpilot/voice-engine';
import { MissionStep, RiskLevel } from '@deskpilot/shared-types';
import { AppState } from './state.js';

function resolveProjectRootDir(): string {
  const envRoot = process.env.TRINEX_PROJECT_DIR || process.env.DESKPILOT_PROJECT_DIR;
  if (envRoot && fs.existsSync(envRoot)) {
    return path.resolve(envRoot);
  }
  let dir = path.resolve(process.cwd());
  for (let i = 0; i < 6; i++) {
    if (
      fs.existsSync(path.join(dir, 'package.json')) &&
      fs.existsSync(path.join(dir, 'packages')) &&
      fs.existsSync(path.join(dir, 'apps'))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (fs.existsSync('D:\\TRINEX')) return 'D:\\TRINEX';
  if (fs.existsSync('D:\\DESKPILOT AI')) return 'D:\\DESKPILOT AI';
  return process.cwd();
}

function extractExplicitWindowsPath(raw: string): string | null {
  const quoted = raw.match(/["']([a-zA-Z]:\\[^"']+)["']/);
  if (quoted?.[1]) return quoted[1].trim();
  const unquoted = raw.match(/([a-zA-Z]:\\[^\s"']+)/);
  return unquoted?.[1] ? unquoted[1].trim() : null;
}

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

  private static readonly WEB_SERVICES: Record<string, string> = {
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
    'google': 'https://www.google.com'
  };

  public async plan(prompt: string, userId = 'default'): Promise<PlannedMissionDraft> {
    let raw = prompt.trim();
    // Strip wake word including common STT phonetic mishearings ("hair trimex", "hey trimex", etc.)
    raw =
      raw
        .replace(
          /^(?:hey|hay|hi|high|hair|hear|hello|suno|ok|okay)?\s*(?:trinex|trinax|trainex|trimex|trynex|trinx|trenex|trinox)[,:\s]*/i,
          ''
        )
        .trim() || raw;
    const language = LanguageDetector.detect(raw);

    // 1. Semantic-First Instant Planning (< 1ms) for known commands, apps, websites & compound actions
    const { draft: deterministicDraft, isFallback } = this.planDeterministic(raw, userId);
    if (!isFallback) {
      return deterministicDraft;
    }

    // 2. LLM Fallback only for unrecognized / complex open-ended prompts
    const isTesting =
      process.env.NODE_ENV === 'test' ||
      Boolean(process.env.NODE_TEST_CONTEXT) ||
      Boolean(process.env.npm_lifecycle_event?.includes('test')) ||
      process.env.DESKPILOT_TEST === '1';
    if (!isTesting && process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim() !== '') {
      try {
        const routerPlan = await this.planWithOpenRouter(raw, language);
        if (routerPlan) return routerPlan;
      } catch (err: any) {
        console.warn('OpenRouter planning notice, falling back to semantic planner:', err.message);
      }
    }

    if (!isTesting && process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim() !== '') {
      try {
        const aiPlan = await this.planWithOpenAI(raw, language);
        if (aiPlan) return aiPlan;
      } catch (err) {
        console.warn('OpenAI planning failed, falling back to semantic planner:', err);
      }
    }

    return deterministicDraft;
  }

  private planCompoundLaunch(raw: string): PlannedMissionDraft | null {
    const lower = raw.toLowerCase();
    const hasLaunchVerb =
      /\b(open|launch|start|run|visit|kholo|khol|chalao|on karo)\b/i.test(lower);
    const hasSeparator = /\b(and|aur|then|phir)\b|[&,]/i.test(lower);
    if (!hasLaunchVerb || !hasSeparator) return null;

    // Avoid splitting special multi-clause intents handled by dedicated planners
    if (
      /\b(job|naukri|career|auto apply|secret|evolve|market|demand|audit|click|dabao|type|fill|bharo)\b/i.test(
        lower
      )
    ) {
      return null;
    }

    const useChrome =
      /\b(?:in|on|from|via|with|using|me|mein|par|pe|se)\s+(?:google\s+)?chrome\b/i.test(lower) ||
      /\bchrome\s+(?:me|mein|par|pe|se)\b/i.test(lower);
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
          .replace(/^(?:please|pls|also|then|open|launch|start|run|visit|kholo|khol|chalao)\s+/i, '')
          .replace(/\s+(?:open|launch|start|run|kholo|khol|chalao|on karo|karo|do)$/i, '')
          .trim()
      )
      .filter((s) => s.length > 0);

    if (segments.length < 2) return null;

    const steps: MissionStepDraft[] = [];
    const seenTargets = new Set<string>();

    for (const seg of segments) {
      const segLower = seg.toLowerCase();
      let matchedUrl: string | null = null;
      for (const [key, url] of Object.entries(MissionPlanner.WEB_SERVICES)) {
        const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`\\b${escapedKey}\\b`, 'i').test(segLower)) {
          matchedUrl = url;
          break;
        }
      }
      if (!matchedUrl && /^https?:\/\/[^\s]+$/i.test(seg)) {
        matchedUrl = seg;
      } else if (!matchedUrl && /^[a-zA-Z0-9-]+\.(com|org|net|io|in|co|ai|app|dev)$/i.test(segLower)) {
        matchedUrl = `https://${segLower}`;
      }

      if (matchedUrl) {
        if (seenTargets.has(matchedUrl)) continue;
        seenTargets.add(matchedUrl);
        steps.push({
          id: `step_launch_${steps.length + 1}`,
          title: `Open ${seg}`,
          description: `Launch ${matchedUrl} in ${useChrome ? 'Chrome' : 'browser'}`,
          toolId: 'windows.launch_app',
          parameters: useChrome
            ? { appNameOrPath: 'chrome', args: [matchedUrl] }
            : { appNameOrPath: matchedUrl },
          riskLevel: 'LOW',
          dependencies: []
        });
        continue;
      }

      if (
        segLower === 'vscode' ||
        segLower === 'vs code' ||
        segLower === 'code' ||
        segLower === 'visual studio code'
      ) {
        if (seenTargets.has('code')) continue;
        seenTargets.add('code');
        const root = resolveProjectRootDir();
        steps.push({
          id: `step_launch_${steps.length + 1}`,
          title: 'Open VS Code',
          description: `Launch VS Code with workspace '${root}'`,
          toolId: 'windows.launch_app',
          parameters: { appNameOrPath: 'code', args: [root] },
          riskLevel: 'LOW',
          dependencies: []
        });
        continue;
      }

      const appTarget = this.extractTargetApp(seg);
      if (seenTargets.has(appTarget.toLowerCase())) continue;
      seenTargets.add(appTarget.toLowerCase());
      steps.push({
        id: `step_launch_${steps.length + 1}`,
        title: `Launch ${appTarget}`,
        description: `Launch ${appTarget} immediately`,
        toolId: 'windows.launch_app',
        parameters: { appNameOrPath: appTarget },
        riskLevel: 'LOW',
        dependencies: []
      });
    }

    if (steps.length < 2) return null;

    return {
      interpretedIntent: `Launch ${steps.map((s) => s.title.replace(/^(Open|Launch)\s+/i, '')).join(' & ')} simultaneously`,
      expectedOutcome: `All ${steps.length} requested applications/pages launch immediately`,
      overallRiskLevel: 'LOW',
      steps
    };
  }

  private extractUniversalProjectQuery(raw: string, userId: string): string {
    const userProjects = this.state.tenantManager?.listProjects(userId) || [];
    const lower = raw.toLowerCase();

    // 1. Check exact/partial match against user's registered project names
    const sorted = [...userProjects].sort((a, b) => b.name.length - a.name.length);
    for (const proj of sorted) {
      if (proj.name && lower.includes(proj.name.toLowerCase())) {
        return proj.name;
      }
    }

    // 2. Extract explicit path if provided
    const winPath = extractExplicitWindowsPath(raw);
    if (winPath) return winPath;

    // 3. Extract phrase after "my" / "for" / "in"
    const m = raw.match(/(?:inspect|analyze|open|for|my)\s+(?:the\s+)?([a-zA-Z0-9._-]+)(?:\s+project|\s+app|\s+repo)?/i);
    if (m?.[1] && !/^(project|app|application|python|java|node|react|code|bugs|security|architecture|report|prompt|tests?)$/i.test(m[1])) {
      return m[1].trim();
    }

    return userProjects[0]?.name || '';
  }

  private planUniversalEngineering(raw: string, userId: string): PlannedMissionDraft | null {
    const lower = raw.toLowerCase();
    const userProjects = this.state.tenantManager?.listProjects(userId) || [];

    // 1. Generate Fixing Prompt
    if (
      /\b(generate|create|banao|bana do|write)\s+(a\s+)?(fixing|fix|engineering|repair)\s+prompt\b/i.test(lower) ||
      /\bfixing\s+prompt\s+(banao|generate|create)\b/i.test(lower)
    ) {
      const projectQuery = this.extractUniversalProjectQuery(raw, userId);
      return {
        interpretedIntent: `Generate project-specific fixing prompt${projectQuery ? ` for "${projectQuery}"` : ''}`,
        expectedOutcome: 'Evidence-backed fixing prompt generated from inspected source code and saved safely',
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_generate_prompt',
            title: 'Generate Fixing Prompt',
            description: 'Analyze project source code and produce an actionable fixing prompt',
            toolId: 'developer.generate_fixing_prompt',
            parameters: { projectQuery, goalHint: raw, saveToProject: true },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      };
    }

    // 2. Execute Approved Fixing Prompt (HIGH risk, always requires explicit confirmation)
    if (
      /\b(execute|apply|run)\s+(the\s+)?approved\s+(fixing\s+)?prompt\b/i.test(lower) ||
      /\bapproved\s+(fixing\s+)?prompt\s+(execute|run|apply)\b/i.test(lower)
    ) {
      const projectQuery = this.extractUniversalProjectQuery(raw, userId) || 'current';
      return {
        interpretedIntent: `Execute approved fixing prompt on "${projectQuery}"`,
        expectedOutcome: 'Git checkpoint created, approved edits applied incrementally, and build/tests verified',
        overallRiskLevel: 'HIGH',
        steps: [
          {
            id: 'step_execute_approved_prompt',
            title: `Execute Approved Changes (${projectQuery})`,
            description: 'Create Git checkpoint, apply approved modifications, and run project tests',
            toolId: 'developer.execute_approved_prompt',
            parameters: { projectQuery, edits: [] },
            riskLevel: 'HIGH',
            requiresConfirmation: true,
            dependencies: []
          }
        ]
      };
    }

    // 3. Run All Tests
    if (
      /\b(run\s+all\s+tests|run\s+tests|run\s+test\s+suite|tests\s+(run|chalao)|saare\s+tests)\b/i.test(lower)
    ) {
      const projectQuery = this.extractUniversalProjectQuery(raw, userId);
      return {
        interpretedIntent: `Run automated test suite${projectQuery ? ` for "${projectQuery}"` : ''}`,
        expectedOutcome: 'Allowlisted project test runner executes and reports pass/fail verification',
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_run_tests',
            title: 'Run Project Tests',
            description: 'Execute native project test suite safely',
            toolId: 'developer.run_project_tests',
            parameters: { projectQuery },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      };
    }

    // 4. Language-aware Analysis: Find Bugs / Explain Architecture / Check Security / Final Report / Inspect Named Project
    const hasUniversalAnalysisIntent =
      /\b(find\s+(all\s+)?bugs|explain\s+(the\s+)?architecture|check\s+(the\s+)?security|show\s+(me\s+)?(the\s+)?final\s+report|architecture\s+batao|bugs\s+dhundo|security\s+check\s+karo)\b/i.test(
        lower
      ) ||
      (/\b(inspect|analyze)\b/i.test(lower) &&
        userProjects.some((p) => p.name && lower.includes(p.name.toLowerCase())));

    if (hasUniversalAnalysisIntent) {
      const projectQuery = this.extractUniversalProjectQuery(raw, userId);
      return {
        interpretedIntent: `Perform universal code, architecture & security analysis${projectQuery ? ` on "${projectQuery}"` : ''}`,
        expectedOutcome: 'Structured findings (bugs, security risks, warnings, recommendations) generated with file paths',
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_analyze_project',
            title: 'Analyze Project Codebase',
            description: 'Inspect source code, dependencies, architecture, endpoints, and security',
            toolId: 'developer.analyze_project',
            parameters: { projectQuery },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      };
    }

    // 5. Open Project in Specific IDE (PyCharm, IntelliJ, WebStorm, Android Studio, Cursor, Visual Studio, or named user project)
    const ideMatch = raw.match(/\b(pycharm|intellij(?:\s+idea)?|webstorm|android\s+studio|cursor|visual\s+studio(?:\s+code)?|vs\s*code|vscode)\b/i);
    const hasOpenVerb = /\b(open|launch|kholo|khol|chalao)\b/i.test(lower);
    const matchedRegisteredProj = userProjects.find(
      (p) => p.name && lower.includes(p.name.toLowerCase())
    );

    if (
      hasOpenVerb &&
      ((ideMatch && !/vs\s*code|vscode|visual\s+studio\s+code/i.test(ideMatch[1]!) && (lower.includes('project') || lower.includes('app') || matchedRegisteredProj)) ||
        Boolean(matchedRegisteredProj))
    ) {
      const projectQuery = matchedRegisteredProj?.name || this.extractUniversalProjectQuery(raw, userId);
      const ideQuery = ideMatch?.[1];
      return {
        interpretedIntent: `Open project "${projectQuery}"${ideQuery ? ` in ${ideQuery}` : ' in IDE'}`,
        expectedOutcome: `Project "${projectQuery}" launches in ${ideQuery || 'installed IDE'}`,
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_open_project_ide',
            title: `Open ${projectQuery || 'Project'} in ${ideQuery || 'IDE'}`,
            description: 'Resolve user project and launch installed IDE',
            toolId: 'developer.open_project_in_ide',
            parameters: { projectQuery, ideQuery },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      };
    }

    return null;
  }

  private planDeterministic(raw: string, userId = 'default'): { draft: PlannedMissionDraft; isFallback: boolean } {
    const normalized = LanguageDetector.normalizeIntent(raw);
    const lower = raw.toLowerCase();

    const wrap = (draft: PlannedMissionDraft, isFallback = false) => ({ draft, isFallback });

    // Case 0: Delete or Clear Missions (e.g. "delete mission", "mission delete karo", "clear missions", "delete all missions")
    if (
      (lower.includes('mission') || lower.includes('missions') || lower.includes('history')) &&
      (lower.includes('delete') || lower.includes('clear') || lower.includes('remove') || lower.includes('hatao') || lower.includes('hata do') || lower.includes('mitado'))
    ) {
      const isAll = lower.includes('all') || lower.includes('saari') || lower.includes('sari') || lower.includes('sab') || lower.includes('clear');
      return wrap({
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
      });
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

      return wrap({
        interpretedIntent: `Execute Skill: "${matchedSkill.name}"`,
        expectedOutcome: `Complete all ${matchedSkill.steps.length} orchestrated steps for "${matchedSkill.name}"`,
        overallRiskLevel: matchedSkill.riskLevel,
        steps: stepsData
      });
    }

    // Case A.0: Dedicated Windows Explorer Folder Open (e.g. "mera es project ka folder open karo", "is project ka folder kholo", "project folder kholo", "open project folder in explorer")
    const isExplorerFolderRequest =
      (lower.includes('folder') || lower.includes('directory')) &&
      (lower.includes('explorer') || lower.includes('kholo') || lower.includes('es project') || lower.includes('is project') || lower.includes('windows me'));

    if (isExplorerFolderRequest && !lower.includes('vscode') && !lower.includes('vs code')) {
      const targetFolder = extractExplicitWindowsPath(raw) || resolveProjectRootDir();

      return wrap({
        interpretedIntent: `Open project directory in Windows File Explorer (${targetFolder})`,
        expectedOutcome: `Windows File Explorer opens showing project directory '${targetFolder}'`,
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_open_folder',
            title: 'Open Project Directory in File Explorer',
            description: `Open folder '${targetFolder}' in Windows File Explorer`,
            toolId: 'windows.open_folder',
            parameters: { folderPath: targetFolder, inVsCode: false },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      });
    }

    // Case A.01: Autonomous Project Evolution (e.g. "project me market features add karo", "market demand features add karo", "project evolve karo")
    const isEvolveRequest =
      (lower.includes('evolve') || (lower.includes('add') && !lower.includes('chahiye')) || lower.includes('upgrade') || lower.includes('implement')) &&
      (lower.includes('market') || lower.includes('demand') || lower.includes('feature') || lower.includes('advance')) &&
      (lower.includes('project') || lower.includes('codebase') || lower.includes('system'));

    if (isEvolveRequest) {
      return wrap({
        interpretedIntent: 'Autonomously evolve project with high-demand international market capabilities',
        expectedOutcome: 'Key market demand features applied and registered into active project architecture',
        overallRiskLevel: 'MEDIUM',
        steps: [
          {
            id: 'step_market_analysis',
            title: 'Analyze Market Demands',
            description: 'Evaluate required international market features',
            toolId: 'architect.analyze_market_demand',
            parameters: { focusArea: 'all' },
            riskLevel: 'LOW',
            dependencies: []
          },
          {
            id: 'step_evolve',
            title: 'Apply Autonomous Evolution Upgrades',
            description: 'Implement high-impact features into project workspace',
            toolId: 'architect.evolve_project',
            parameters: {
              featureName: 'International Market Multi-Agent Autonomy',
              description: 'Deploy Architect Agent, continuous hands-free voice, and universal web autofill'
            },
            riskLevel: 'MEDIUM',
            dependencies: ['step_market_analysis']
          }
        ]
      });
    }

    // Case A.02: Market Demand Analysis & Project Evaluation (e.g. "pura project read karo aur batao market demand par kya add karna chahiye", "market demand analysis karo", "analyze international market demand")
    if (
      (lower.includes('market') || lower.includes('demand') || lower.includes('international') || lower.includes('audit')) &&
      (lower.includes('read') || lower.includes('analyze') || lower.includes('batao') || lower.includes('chahiye') || lower.includes('report') || lower.includes('overview'))
    ) {
      return wrap({
        interpretedIntent: 'Analyze project codebase against 2026 international market demand and commercial standards',
        expectedOutcome: 'Comprehensive market gap analysis, readiness score, and prioritized implementation roadmap generated',
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_market_analysis',
            title: 'Analyze International Market Demand',
            description: 'Inspect codebase and benchmark against global commercial leaders (Devin, Claude Code, Cursor, Adept)',
            toolId: 'architect.analyze_market_demand',
            parameters: { focusArea: 'all' },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      });
    }

    // Case A.03: Universal Global Software Engineering Commands (Projects, IDEs, Bugs, Security, Prompts, Tests)
    const universalEngPlan = this.planUniversalEngineering(raw, userId);
    if (universalEngPlan) {
      return wrap(universalEngPlan);
    }

    // Case A.04: Compound Multi-Target Launch (e.g. "open notepad and chrome", "open youtube and github", "vscode aur chrome kholo")
    const compoundPlan = this.planCompoundLaunch(raw);
    if (compoundPlan) {
      return wrap(compoundPlan);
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
      const targetFolder = extractExplicitWindowsPath(raw) || resolveProjectRootDir();

      return wrap({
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
      });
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

      return wrap({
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
              value: isClick ? undefined : 'TRINEX AI Input'
            },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      });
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

      return wrap({
        interpretedIntent: wantsApply
          ? `Search and autonomously apply to ${roleQuery} jobs on ${platform.toUpperCase()}`
          : `Search for ${roleQuery} jobs on ${platform.toUpperCase()}`,
        expectedOutcome: wantsApply
          ? `Matching ${roleQuery} jobs are discovered and candidate application is queued/submitted`
          : `List of active ${roleQuery} opportunities retrieved and displayed`,
        overallRiskLevel: wantsApply ? 'HIGH' : 'LOW',
        steps
      });
    }

    // Case B: Websites, Web Apps & Online Services (e.g. "well found open karo", "chrome me youtube on karo", "chatgpt kholo")
    let targetUrl: string | null = null;
    for (const [key, url] of Object.entries(MissionPlanner.WEB_SERVICES)) {
      const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escapedKey}\\b`, 'i').test(lower)) {
        targetUrl = url;
        break;
      }
    }
    if (!targetUrl && /\b(open|launch|visit)\s+x\b|\bx\s+(open|kholo|chalao)\b/i.test(lower)) {
      targetUrl = 'https://x.com';
    }

    if (!targetUrl) {
      const urlMatch = raw.match(/https?:\/\/[^\s]+/i);
      if (urlMatch) {
        const check = validateExternalNavigationUrl(urlMatch[0]);
        if (check.valid && check.normalizedUrl) {
          targetUrl = check.normalizedUrl;
        }
      } else if (/\b[a-zA-Z0-9-]+\.(com|org|net|io|in|co|ai|app|dev)\b/i.test(lower)) {
        const domainMatch = lower.match(/[a-zA-Z0-9-]+\.(com|org|net|io|in|co|ai|app|dev)/i);
        if (domainMatch) {
          const check = validateExternalNavigationUrl(`https://${domainMatch[0]}`);
          if (check.valid && check.normalizedUrl) {
            targetUrl = check.normalizedUrl;
          }
        }
      }
    }

    const useChromeBrowser =
      /\b(?:in|on|from|via|with|using|me|mein|par|pe|se)\s+(?:google\s+)?chrome\b/i.test(lower) ||
      /\b(?:google\s+)?chrome\s+(?:me|mein|par|pe|se)\b/i.test(lower);
    const isExplicitSearch =
      /\b(search|google search|find online|dhundo|khojo)\b/i.test(lower) &&
      !(/\b(job|naukri|career)\b/i.test(lower));

    if (!targetUrl && isExplicitSearch) {
      const searchTarget = raw
        .replace(/\b(?:in|on|from|via|with|using|me|mein|par|pe|se)\s+(?:google\s+)?chrome\b/gi, ' ')
        .replace(/\b(?:google\s+)?chrome\s+(?:me|mein|par|pe|se)\b/gi, ' ')
        .replace(/\b(?:in|on|from|via|me|mein)\s+(?:the\s+)?browser\b/gi, ' ')
        .replace(/\b(?:please|pls|just|search|google|find online|dhundo|khojo|for|karo|do)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (searchTarget && searchTarget.length >= 2) {
        targetUrl = `https://www.google.com/search?q=${encodeURIComponent(searchTarget)}`;
      }
    }

    if (targetUrl) {
      const useChrome = useChromeBrowser || lower.includes('chrome');
      return wrap({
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
      });
    }

    // Case C: Launch / Open an Application (e.g. "VS Code open karo", "Notepad chalao", "Launch Visual Studio Code", or direct "ms word")
    const bareKnownDesktopApp = /^(?:ms\s+word|microsoft\s+word|winword|ms\s+excel|microsoft\s+excel|excel|ms\s+powerpoint|microsoft\s+powerpoint|powerpoint|outlook|onenote|wordpad|notepad|calculator|calc|chrome|google\s+chrome|edge|vs\s*code|vscode|visual\s+studio\s+code|paint|mspaint|task\s+manager)$/i.test(
      lower.trim()
    );
    if (
      normalized.normalizedAction === 'launch' ||
      bareKnownDesktopApp ||
      lower.includes('open') ||
      lower.includes('launch') ||
      lower.includes('kholo') ||
      lower.includes('chalao') ||
      lower.includes('on karo')
    ) {
      const strippedTarget = raw
        .replace(/\b(please|pls|just|open|launch|start|run|kholo|khol|chalao|on karo|karo|do)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (!strippedTarget) {
        return wrap(
          {
            interpretedIntent: 'Discover installed applications (no specific target provided)',
            expectedOutcome: 'Installed applications scanned and ready for launch',
            overallRiskLevel: 'LOW',
            steps: [
              {
                id: 'step_discover',
                title: 'Discover Applications',
                description: 'Scan installed Windows apps while awaiting target app or website name',
                toolId: 'windows.discover_apps',
                parameters: { forceRefresh: false },
                riskLevel: 'LOW',
                dependencies: []
              }
            ]
          },
          true
        );
      }

      const targetQuery =
        normalized.normalizedAction === 'launch' && normalized.target
          ? normalized.target
          : this.extractTargetApp(raw);
      return wrap({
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
      });
    }

    // Case B: Secret Generation (e.g. "JWT secret generate karke env file mein save karo")
    if (lower.includes('secret') && (lower.includes('generate') || lower.includes('banao') || lower.includes('save'))) {
      const secretNameMatch = raw.match(/([A-Z0-9_]+_SECRET)/i);
      const secretName = secretNameMatch ? secretNameMatch[1] : 'JWT_SECRET';

      return wrap({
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
      });
    }

    // Case C: Inspect Development Project (e.g. "Mera latest React project run karo" or "project inspect karo")
    if (lower.includes('project') || lower.includes('inspect') || lower.includes('repo')) {
      return wrap({
        interpretedIntent: 'Inspect project structure, dependencies, and framework configuration',
        expectedOutcome: 'Safe read-only inspection of project boundaries, package.json, and git status',
        overallRiskLevel: 'LOW',
        steps: [
          {
            id: 'step_inspect_proj',
            title: 'Inspect Current Workspace',
            description: 'Analyze workspace structure and package dependencies',
            toolId: 'developer.inspect_project',
            parameters: { projectPath: resolveProjectRootDir() },
            riskLevel: 'LOW',
            dependencies: []
          }
        ]
      });
    }

    // Case D: Diagnostics / List Processes
    if (lower.includes('process') || lower.includes('task') || lower.includes('running')) {
      return wrap({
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
      });
    }

    // Fallback: General Mission (eligible for optional LLM enrichment when configured)
    return wrap(
      {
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
      },
      true
    );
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

  private buildLlmSystemPrompt(): string {
    return `You are TRINEX AI's Autonomous Mission Planning Engine for Windows 11.
Decompose user requests (Hindi, Hinglish, English) into structured, executable, verified multi-step missions.
Available Tools:
- windows.discover_apps: Discover installed Windows apps (parameters: { forceRefresh?: boolean })
- windows.launch_app: Launch and verify application window/process, website, or open project (parameters: { appNameOrPath: string, args?: string[] })
- windows.list_processes: Query running processes (parameters: {})
- windows.close_app: Terminate process gracefully (parameters: { pid: number })
- windows.open_folder: Open folder in File Explorer or VS Code (parameters: { folderPath?: string, inVsCode?: boolean })
- browser.navigate: Open a web page URL (parameters: { url: string })
- browser.search_jobs: Search jobs on Wellfound, LinkedIn, Indeed, Internshala (parameters: { platform?: string, roleQuery: string, location?: string })
- browser.auto_apply_job: Auto-apply to job posting (HIGH RISK, parameters: { platform?: string, jobTitleOrUrl: string })
- browser.interact: Click, type, or navigate in active page (parameters: { action: "click"|"type"|"navigate", target: string, value?: string })
- security.generate_secret: Generate cryptographic entropy and save to .env (parameters: { secretName: string, type?: "jwt"|"api_key"|"hex"|"base64", targetEnvFile?: string, allowOverwrite?: boolean })
- developer.inspect_project: Safe read-only inspection of repository structure (parameters: { projectPath: string })
- developer.verify_extension: Verify VS Code extension publisher (parameters: { extensionId: string })
- architect.analyze_market_demand: Benchmark codebase against commercial standards (parameters: { focusArea?: string })
- architect.evolve_project: Apply evolution feature plan to roadmap (parameters: { featureName: string, description: string, targetFiles?: string[] })
- architect.inspect_codebase: Read codebase directory safely (parameters: { path?: string })
- researcher.query: Research market trends & capabilities (parameters: { query: string })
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
  }

  private async requestChatCompletionPlan(
    endpoint: string,
    headers: Record<string, string>,
    model: string,
    prompt: string,
    language: string
  ): Promise<PlannedMissionDraft | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: this.buildLlmSystemPrompt() },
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
      const validRisks = new Set<RiskLevel>(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
      if (
        typeof parsed?.interpretedIntent === 'string' &&
        parsed.interpretedIntent.trim() &&
        typeof parsed?.expectedOutcome === 'string' &&
        Array.isArray(parsed.steps) &&
        parsed.steps.length > 0
      ) {
        const sanitizedSteps: MissionStepDraft[] = [];
        for (let idx = 0; idx < parsed.steps.length; idx++) {
          const st = parsed.steps[idx];
          if (!st || typeof st.toolId !== 'string' || !this.state.toolRegistry.has(st.toolId)) {
            return null;
          }
          const toolDef = this.state.toolRegistry.get(st.toolId)!.definition;
          const stepRisk: RiskLevel = validRisks.has(st.riskLevel) ? st.riskLevel : toolDef.riskLevel;
          sanitizedSteps.push({
            id: typeof st.id === 'string' && st.id.trim() ? st.id.trim() : `step_${idx + 1}`,
            title: typeof st.title === 'string' && st.title.trim() ? st.title.trim() : toolDef.name,
            description:
              typeof st.description === 'string' && st.description.trim()
                ? st.description.trim()
                : toolDef.description,
            toolId: st.toolId,
            parameters:
              st.parameters && typeof st.parameters === 'object' && !Array.isArray(st.parameters)
                ? st.parameters
                : {},
            riskLevel: stepRisk,
            dependencies: Array.isArray(st.dependencies)
              ? st.dependencies.filter((d: unknown): d is string => typeof d === 'string')
              : []
          });
        }
        const overallRisk: RiskLevel = validRisks.has(parsed.overallRiskLevel)
          ? parsed.overallRiskLevel
          : 'LOW';
        return {
          interpretedIntent: parsed.interpretedIntent.trim(),
          expectedOutcome: parsed.expectedOutcome.trim(),
          overallRiskLevel: overallRisk,
          steps: sanitizedSteps
        };
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async planWithOpenRouter(prompt: string, language: string): Promise<PlannedMissionDraft | null> {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return null;
    const model = process.env.OPENROUTER_MODEL || 'openrouter/auto';
    return this.requestChatCompletionPlan(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://trinex.ai',
        'X-Title': 'TRINEX AI'
      },
      model,
      prompt,
      language
    );
  }

  private async planWithOpenAI(prompt: string, language: string): Promise<PlannedMissionDraft | null> {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    const model = process.env.OPENAI_MODEL || 'gpt-4o';
    return this.requestChatCompletionPlan(
      'https://api.openai.com/v1/chat/completions',
      {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      model,
      prompt,
      language
    );
  }
}

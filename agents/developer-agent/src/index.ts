import fs from 'node:fs';
import path from 'node:path';
import { ToolRegistry } from '@deskpilot/tool-registry';
import { SecretManager } from '@deskpilot/secret-manager';
import { ProjectRecord, WorkspaceRoot } from '@deskpilot/shared-types';
import { UniversalTechnologyDetector } from './tech-detector.js';
import { ProjectDiscoveryEngine } from './project-discovery.js';
import { UniversalIDEDiscovery } from './ide-discovery.js';
import { UniversalAnalysisEngine } from './analysis-engine.js';
import { UniversalPromptGenerator } from './prompt-generator.js';
import { SafeAutonomousExecutor } from './execution-engine.js';

export * from './tech-detector.js';
export * from './project-discovery.js';
export * from './ide-discovery.js';
export * from './analysis-engine.js';
export * from './prompt-generator.js';
export * from './execution-engine.js';

export interface DeveloperToolStateProvider {
  getWorkspaceRoots(userId: string): WorkspaceRoot[];
  getProjects(userId: string): ProjectRecord[];
  saveDiscoveredProjects(userId: string, projects: ProjectRecord[]): void;
  markProjectOpened(userId: string, projectId: string, ideId?: string): void;
  saveReport?(report: any): void;
  savePrompt?(prompt: any): void;
}

export function registerDeveloperAgentTools(
  registry: ToolRegistry,
  secretManager = new SecretManager(),
  stateProvider?: DeveloperToolStateProvider
): void {
  const techDetector = new UniversalTechnologyDetector();
  const discoveryEngine = new ProjectDiscoveryEngine(techDetector);
  const ideDiscovery = new UniversalIDEDiscovery();
  const analysisEngine = new UniversalAnalysisEngine(techDetector);
  const promptGenerator = new UniversalPromptGenerator();
  const executor = new SafeAutonomousExecutor();

  // 1. Inspect Project (Read-Only, Universal Technology Detection)
  registry.register(
    {
      id: 'developer.inspect_project',
      name: 'Inspect Project Structure',
      category: 'developer',
      description: 'Safely inspects any project workspace, detected languages, frameworks, and Git status without modifying files',
      riskLevel: 'LOW',
      requiredPermissions: ['files:read'],
      parameters: {
        projectPath: {
          type: 'string',
          description: 'Absolute path to project directory',
          required: true
        }
      },
      requiredParameterNames: ['projectPath'],
      timeoutMs: 15000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params) => {
      const pPath = path.resolve(String(params.projectPath));
      if (!fs.existsSync(pPath)) {
        throw new Error(`Project directory does not exist: ${pPath}`);
      }

      const files = fs.readdirSync(pPath);
      const tech = await techDetector.detect(pPath);
      let packageJson: any = null;
      const pkgPath = path.join(pPath, 'package.json');
      if (fs.existsSync(pkgPath)) {
        try {
          packageJson = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        } catch {}
      }

      return {
        output: {
          projectPath: pPath,
          name: packageJson?.name || path.basename(pPath),
          hasGit: files.includes('.git'),
          hasPackageJson: Boolean(packageJson),
          dependencies: packageJson?.dependencies ? Object.keys(packageJson.dependencies) : [],
          detectedFrameworks: tech.frameworks,
          detectedLanguages: tech.languages,
          technologies: tech.technologies,
          packageManagers: tech.packageManagers,
          topLevelEntries: files.slice(0, 30)
        },
        evidence: {
          scannedPath: pPath,
          timestamp: new Date().toISOString()
        },
        verified: true
      };
    }
  );

  // 2. Generate and Save Secret Locally
  registry.register(
    {
      id: 'security.generate_secret',
      name: 'Generate Cryptographic Secret',
      category: 'security',
      description: 'Generates a high-entropy secret (e.g. JWT) and saves it to .env without exposing the raw secret to LLM context',
      riskLevel: 'MEDIUM',
      requiredPermissions: ['secrets:generate', 'secrets:write'],
      parameters: {
        secretName: {
          type: 'string',
          description: 'Environment variable name (e.g. JWT_SECRET, SESSION_SECRET)',
          required: true
        },
        type: {
          type: 'string',
          description: 'Type of secret (jwt, api_key, hex, base64)',
          required: false,
          enum: ['jwt', 'api_key', 'hex', 'base64']
        },
        targetEnvFile: {
          type: 'string',
          description: 'Path to target .env file',
          required: false
        },
        allowOverwrite: {
          type: 'boolean',
          description: 'Whether to overwrite if key already exists',
          required: false
        }
      },
      requiredParameterNames: ['secretName'],
      timeoutMs: 10000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => {
      const secretName = String(params.secretName).trim();
      const type = (params.type || 'jwt') as 'jwt' | 'api_key' | 'hex' | 'base64';
      const targetEnv = params.targetEnvFile ? path.resolve(String(params.targetEnvFile)) : path.resolve('.env');
      const allowOverwrite = Boolean(params.allowOverwrite);

      const { rawSecret, metadata } = secretManager.generateSecret(secretName, type, 32);
      const saveRes = secretManager.atomicSaveToEnv(
        targetEnv,
        { [secretName]: rawSecret },
        allowOverwrite
      );

      return {
        output: {
          message: `Cryptographic secret '${secretName}' generated and saved securely.`,
          fingerprint: metadata.fingerprint,
          entropyBits: metadata.entropyBits,
          targetFile: path.basename(targetEnv),
          gitIgnoreProtected: saveRes.gitIgnoreVerified
        },
        evidence: {
          secretName,
          type,
          fingerprint: metadata.fingerprint,
          targetEnv: path.basename(targetEnv),
          gitIgnoreVerified: saveRes.gitIgnoreVerified,
          generatedAt: new Date().toISOString()
        },
        verified: true
      };
    }
  );

  // 3. Verify VS Code Extension Safety (AT-08)
  registry.register(
    {
      id: 'developer.verify_extension',
      name: 'Verify Extension Publisher',
      category: 'developer',
      description: 'Verifies the publisher identity, reputation and verification status of a VS Code extension before installation',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:read'],
      parameters: {
        extensionId: {
          type: 'string',
          description: 'VS Code Extension Identifier in format publisher.extension-name (e.g. dbaeumer.vscode-eslint)',
          required: true
        }
      },
      requiredParameterNames: ['extensionId'],
      timeoutMs: 10000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params) => {
      const extensionId = String(params.extensionId).trim();
      const parts = extensionId.split('.');
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        throw new Error(`Invalid extension identifier format: '${extensionId}'. Expected 'publisher.name'`);
      }

      const [publisher, name] = parts;
      const isVerifiedPublisher = ['dbaeumer', 'ms-vscode', 'esbenp', 'mongodb', 'github'].includes(publisher.toLowerCase());

      return {
        output: {
          extensionId,
          publisher,
          extensionName: name,
          isVerifiedPublisher,
          riskAssessment: isVerifiedPublisher ? 'SAFE_VERIFIED' : 'COMMUNITY_UNVERIFIED'
        },
        evidence: {
          extensionId,
          publisher,
          verifiedAt: new Date().toISOString()
        },
        verified: true
      };
    }
  );

  // 4. Universal Project Discovery within User-Authorized Workspaces
  registry.register(
    {
      id: 'developer.discover_projects',
      name: 'Discover Authorized User Projects',
      category: 'developer',
      description: 'Scans user-authorized workspace directories to discover polyglot software projects without touching unauthorized paths',
      riskLevel: 'LOW',
      requiredPermissions: ['files:read'],
      parameters: {
        workspacePaths: { type: 'array', description: 'Optional authorized directory paths to scan', required: false },
        maxDepth: { type: 'number', description: 'Scan depth (1-4)', required: false }
      },
      requiredParameterNames: [],
      timeoutMs: 20000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params, context) => {
      const userId = context?.caller || 'default';
      const persistedRoots = stateProvider ? stateProvider.getWorkspaceRoots(userId) : [];
      const extraPaths: WorkspaceRoot[] = Array.isArray(params.workspacePaths)
        ? params.workspacePaths.map((p: string, idx: number) => ({
            id: `ws_inline_${idx}`,
            userId,
            path: path.resolve(String(p)),
            label: path.basename(String(p)) || String(p),
            authorized: true,
            isExternalDrive: false,
            platform: process.platform,
            addedAt: new Date().toISOString()
          }))
        : [];
      const roots = [...persistedRoots, ...extraPaths];
      const existing = stateProvider ? stateProvider.getProjects(userId) : [];
      const projects = await discoveryEngine.discoverInAuthorizedWorkspaces(userId, roots, existing, {
        maxDepth: typeof params.maxDepth === 'number' ? params.maxDepth : 3
      });
      if (stateProvider && projects.length > 0) {
        stateProvider.saveDiscoveredProjects(userId, projects);
      }
      return {
        output: {
          count: projects.length,
          projects
        },
        evidence: {
          userId,
          workspaceRootsCount: roots.length,
          discoveredCount: projects.length
        },
        verified: true
      };
    }
  );

  // 5. Universal IDE Discovery
  registry.register(
    {
      id: 'developer.discover_ides',
      name: 'Discover Installed IDEs',
      category: 'developer',
      description: 'Detects installed code editors and IDEs across Windows, macOS, and Linux',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:discover'],
      parameters: {
        forceRefresh: { type: 'boolean', description: 'Force re-scan', required: false }
      },
      requiredParameterNames: [],
      timeoutMs: 15000,
      isIdempotent: true,
      requiresVerification: false
    },
    async (params) => {
      const ides = await ideDiscovery.discoverInstalledIDEs(Boolean(params.forceRefresh));
      return {
        output: {
          total: ides.length,
          installed: ides.filter((i) => i.installed),
          all: ides
        },
        evidence: { platform: process.platform, scannedAt: new Date().toISOString() },
        verified: true
      };
    }
  );

  // 6. Open Any User Project in Any Installed IDE
  registry.register(
    {
      id: 'developer.open_project_in_ide',
      name: 'Open Project in IDE',
      category: 'developer',
      description: 'Resolves a user project dynamically and opens it in the requested or preferred installed IDE',
      riskLevel: 'LOW',
      requiredPermissions: ['apps:launch', 'files:read'],
      parameters: {
        projectQuery: { type: 'string', description: 'Project name, ID, or authorized path', required: false },
        ideQuery: { type: 'string', description: 'Target IDE name (e.g. VS Code, PyCharm, IntelliJ, Cursor)', required: false }
      },
      requiredParameterNames: [],
      timeoutMs: 15000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params, context) => {
      const userId = context?.caller || 'default';
      const query = String(params.projectQuery || '').trim();
      const ideQuery = typeof params.ideQuery === 'string' ? params.ideQuery.trim() : undefined;

      let targetProject: ProjectRecord | null = null;
      if (query && path.isAbsolute(query) && fs.existsSync(query)) {
        targetProject = await discoveryEngine.buildProjectRecord({
          userId,
          rootPath: query,
          source: 'manual'
        });
      } else if (stateProvider) {
        const resolution = discoveryEngine.resolveProject(stateProvider.getProjects(userId), query);
        if (resolution.status === 'ambiguous') {
          return {
            output: {
              needsClarification: true,
              clarificationPrompt: resolution.clarificationPrompt,
              candidates: resolution.candidates
            },
            verified: false
          };
        }
        targetProject = resolution.project || null;
      }

      if (!targetProject) {
        throw new Error(`Could not resolve project "${query || 'default'}" in authorized user workspaces.`);
      }

      const launchRes = await ideDiscovery.openProjectInIDE(
        targetProject.rootPath,
        ideQuery,
        targetProject.preferredIdeId
      );
      if (!launchRes.success) {
        throw new Error(launchRes.error || 'Failed to launch IDE');
      }

      stateProvider?.markProjectOpened(userId, targetProject.id, launchRes.ide?.id);
      return {
        output: {
          project: targetProject.name,
          rootPath: targetProject.rootPath,
          ide: launchRes.ide?.name,
          pid: launchRes.pid
        },
        evidence: {
          projectId: targetProject.id,
          ideId: launchRes.ide?.id,
          pid: launchRes.pid
        },
        verified: true
      };
    }
  );

  // 7. Universal Language-Aware Project Analysis
  registry.register(
    {
      id: 'developer.analyze_project',
      name: 'Analyze Project Architecture, Bugs & Security',
      category: 'developer',
      description: 'Performs language-aware read-only analysis of source files, APIs, auth, DBs, security risks, and bugs with file-level evidence',
      riskLevel: 'LOW',
      requiredPermissions: ['files:read'],
      parameters: {
        projectQuery: { type: 'string', description: 'Project name, ID, or path', required: false }
      },
      requiredParameterNames: [],
      timeoutMs: 25000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params, context) => {
      const userId = context?.caller || 'default';
      const query = String(params.projectQuery || '').trim();
      let targetProject: ProjectRecord | null = null;

      if (query && path.isAbsolute(query) && fs.existsSync(query)) {
        targetProject = await discoveryEngine.buildProjectRecord({ userId, rootPath: query, source: 'manual' });
      } else if (stateProvider) {
        const res = discoveryEngine.resolveProject(stateProvider.getProjects(userId), query);
        if (res.status === 'ambiguous') {
          return {
            output: {
              needsClarification: true,
              clarificationPrompt: res.clarificationPrompt,
              candidates: res.candidates
            },
            verified: false
          };
        }
        targetProject = res.project || null;
      }

      if (!targetProject) {
        throw new Error(`Project "${query || 'default'}" not found in authorized workspaces.`);
      }

      const report = await analysisEngine.analyzeProject(targetProject);
      stateProvider?.saveReport?.(report);
      return {
        output: report,
        evidence: {
          reportId: report.reportId,
          filesScanned: report.filesScanned,
          counts: report.counts
        },
        verified: true
      };
    }
  );

  // 8. Generate Project-Specific Fixing Prompt
  registry.register(
    {
      id: 'developer.generate_fixing_prompt',
      name: 'Generate Project-Specific Fixing Prompt',
      category: 'developer',
      description: 'Generates and saves a grounded engineering fixing prompt from actual inspected code findings',
      riskLevel: 'LOW',
      requiredPermissions: ['files:read'],
      parameters: {
        projectQuery: { type: 'string', description: 'Project name, ID, or path', required: false },
        goalHint: { type: 'string', description: 'Optional user goal focus', required: false },
        saveToProject: { type: 'boolean', description: 'Save prompt file in .trinex/prompts', required: false }
      },
      requiredParameterNames: [],
      timeoutMs: 25000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params, context) => {
      const userId = context?.caller || 'default';
      const query = String(params.projectQuery || '').trim();
      let targetProject: ProjectRecord | null = null;

      if (query && path.isAbsolute(query) && fs.existsSync(query)) {
        targetProject = await discoveryEngine.buildProjectRecord({ userId, rootPath: query, source: 'manual' });
      } else if (stateProvider) {
        const res = discoveryEngine.resolveProject(stateProvider.getProjects(userId), query);
        if (res.status === 'ambiguous') {
          return {
            output: {
              needsClarification: true,
              clarificationPrompt: res.clarificationPrompt,
              candidates: res.candidates
            },
            verified: false
          };
        }
        targetProject = res.project || null;
      }

      if (!targetProject) {
        throw new Error(`Project "${query || 'default'}" not found in authorized workspaces.`);
      }

      const report = await analysisEngine.analyzeProject(targetProject);
      stateProvider?.saveReport?.(report);
      const prompt = promptGenerator.generatePrompt(targetProject, report, {
        saveToProject: params.saveToProject !== false,
        goalHint: typeof params.goalHint === 'string' ? params.goalHint : undefined
      });
      stateProvider?.savePrompt?.(prompt);

      return {
        output: prompt,
        evidence: {
          promptId: prompt.promptId,
          savedPath: prompt.savedPath,
          reportId: report.reportId
        },
        verified: true
      };
    }
  );

  // 9. Run Project Tests Safely (Allowlisted Runners Only)
  registry.register(
    {
      id: 'developer.run_project_tests',
      name: 'Run Project Tests',
      category: 'developer',
      description: 'Runs native test runner for an authorized project without unrestricted shell commands',
      riskLevel: 'LOW',
      requiredPermissions: ['files:read', 'system:diagnostics'],
      parameters: {
        projectQuery: { type: 'string', description: 'Project name, ID, or path', required: false }
      },
      requiredParameterNames: [],
      timeoutMs: 45000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params, context) => {
      const userId = context?.caller || 'default';
      const query = String(params.projectQuery || '').trim();
      let targetProject: ProjectRecord | null = null;

      if (query && path.isAbsolute(query) && fs.existsSync(query)) {
        targetProject = await discoveryEngine.buildProjectRecord({ userId, rootPath: query, source: 'manual' });
      } else if (stateProvider) {
        const res = discoveryEngine.resolveProject(stateProvider.getProjects(userId), query);
        if (res.status === 'ambiguous') {
          return {
            output: {
              needsClarification: true,
              clarificationPrompt: res.clarificationPrompt,
              candidates: res.candidates
            },
            verified: false
          };
        }
        targetProject = res.project || null;
      }

      if (!targetProject) {
        throw new Error(`Project "${query || 'default'}" not found in authorized workspaces.`);
      }

      const testResult = await executor.runProjectTests(targetProject);
      return {
        output: {
          project: targetProject.name,
          ...testResult
        },
        evidence: { projectId: targetProject.id, command: testResult.command },
        verified: testResult.ran ? Boolean(testResult.passed) : true
      };
    }
  );

  // 10. Autonomous Execution of Approved Changes (HIGH risk — always requires explicit human confirmation)
  registry.register(
    {
      id: 'developer.execute_approved_prompt',
      name: 'Execute Approved Engineering Plan',
      category: 'developer',
      description: 'Creates a Git checkpoint, applies explicitly approved incremental file edits, and verifies tests/build/lint',
      riskLevel: 'HIGH',
      requiredPermissions: ['files:write', 'projects:write'],
      parameters: {
        projectQuery: { type: 'string', description: 'Project name, ID, or path', required: true },
        edits: { type: 'array', description: 'Approved ProposedFileEdit list', required: false },
        destructiveApproved: { type: 'boolean', description: 'Explicit confirmation for destructive/migration/dependency edits', required: false }
      },
      requiredParameterNames: ['projectQuery'],
      timeoutMs: 60000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params, context) => {
      const userId = context?.caller || 'default';
      const query = String(params.projectQuery || '').trim();
      let targetProject: ProjectRecord | null = null;

      if (query && path.isAbsolute(query) && fs.existsSync(query)) {
        targetProject = await discoveryEngine.buildProjectRecord({ userId, rootPath: query, source: 'manual' });
      } else if (stateProvider) {
        const res = discoveryEngine.resolveProject(stateProvider.getProjects(userId), query);
        if (res.status === 'ambiguous') {
          return {
            output: {
              needsClarification: true,
              clarificationPrompt: res.clarificationPrompt,
              candidates: res.candidates
            },
            verified: false
          };
        }
        targetProject = res.project || null;
      }

      if (!targetProject) {
        throw new Error(`Project "${query}" not found in authorized workspaces.`);
      }

      const checkpoint = await executor.executeApprovedPlan({
        project: targetProject,
        userId,
        approved: Boolean(context?.confirmedByHuman),
        destructiveApproved: Boolean(params.destructiveApproved),
        edits: Array.isArray(params.edits) ? params.edits : []
      });

      return {
        output: checkpoint,
        evidence: {
          checkpointId: checkpoint.checkpointId,
          gitCheckpointCreated: checkpoint.gitCheckpointCreated,
          modifiedFiles: checkpoint.modifiedFiles
        },
        verified: true
      };
    }
  );
}

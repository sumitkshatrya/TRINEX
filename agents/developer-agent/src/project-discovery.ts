import fs from 'node:fs';
import path from 'node:path';
import {
  ProjectRecord,
  ProjectResolutionResult,
  WorkspaceRoot
} from '@deskpilot/shared-types';
import { UniversalTechnologyDetector } from './tech-detector.js';

const PROJECT_MARKERS = new Set([
  'package.json',
  'pyproject.toml',
  'requirements.txt',
  'setup.py',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'go.mod',
  'Cargo.toml',
  'composer.json',
  'pubspec.yaml',
  'Dockerfile',
  'docker-compose.yml',
  'dbt_project.yml',
  'Makefile'
]);

const SKIP_SCAN_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '$Recycle.Bin',
  'System Volume Information',
  'Windows',
  'Program Files',
  'Program Files (x86)'
]);

export function normalizeProjectKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isUnsafeRootScanPath(candidatePath: string): boolean {
  const resolved = path.resolve(candidatePath);
  const parsed = path.parse(resolved);
  // Reject bare filesystem roots like "/" or "C:\" to enforce explicit folder authorization
  return resolved === parsed.root;
}

export class ProjectDiscoveryEngine {
  constructor(private techDetector = new UniversalTechnologyDetector()) {}

  private hasProjectMarker(dirPath: string): boolean {
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile() && PROJECT_MARKERS.has(entry.name)) return true;
        if (entry.isFile() && (entry.name.endsWith('.csproj') || entry.name.endsWith('.sln'))) return true;
        if (entry.isDirectory() && entry.name === '.git') return true;
      }
      // Also recognize standalone web projects with index.html
      if (entries.some((e) => e.isFile() && e.name === 'index.html')) return true;
      return false;
    } catch {
      return false;
    }
  }

  private detectGitInfo(projectRoot: string): { hasGit: boolean; gitBranch?: string } {
    const gitDir = path.join(projectRoot, '.git');
    if (!fs.existsSync(gitDir)) return { hasGit: false };
    try {
      const headPath = path.join(gitDir, 'HEAD');
      if (fs.existsSync(headPath)) {
        const head = fs.readFileSync(headPath, 'utf8').trim();
        const m = head.match(/^ref:\s+refs\/heads\/(.+)$/);
        return { hasGit: true, gitBranch: m?.[1] || head.slice(0, 12) };
      }
    } catch {}
    return { hasGit: true };
  }

  public async buildProjectRecord(options: {
    userId: string;
    deviceId?: string;
    rootPath: string;
    workspaceRootId?: string;
    source?: 'discovered' | 'manual';
    existing?: ProjectRecord;
  }): Promise<ProjectRecord> {
    const resolvedRoot = path.resolve(options.rootPath);
    if (!fs.existsSync(resolvedRoot)) {
      throw new Error(`Project directory does not exist: ${resolvedRoot}`);
    }

    const tech = await this.techDetector.detect(resolvedRoot);
    const git = this.detectGitInfo(resolvedRoot);
    let projectName = path.basename(resolvedRoot);

    const pkgPath = path.join(resolvedRoot, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (typeof pkg.name === 'string' && pkg.name.trim() && !pkg.name.startsWith('@')) {
          projectName = pkg.name.trim();
        }
      } catch {}
    }

    const now = new Date().toISOString();
    const id =
      options.existing?.id ||
      `proj_${Buffer.from(`${options.userId}:${resolvedRoot.toLowerCase()}`)
        .toString('base64url')
        .replace(/=/g, '')
        .slice(0, 18)}`;

    return {
      id,
      userId: options.userId,
      deviceId: options.deviceId || options.existing?.deviceId || 'local',
      name: projectName,
      normalizedName: normalizeProjectKey(projectName),
      rootPath: resolvedRoot,
      workspaceRootId: options.workspaceRootId ?? options.existing?.workspaceRootId,
      technologies: tech.technologies,
      languages: tech.languages,
      frameworks: tech.frameworks,
      categories: tech.categories,
      packageManagers: tech.packageManagers,
      hasGit: git.hasGit,
      gitBranch: git.gitBranch,
      preferredIdeId: options.existing?.preferredIdeId,
      lastOpenedAt: options.existing?.lastOpenedAt,
      discoveredAt: options.existing?.discoveredAt || now,
      updatedAt: now,
      source: options.source || options.existing?.source || 'discovered'
    };
  }

  /**
   * Discovers projects strictly within user-authorized workspace roots (bounded depth).
   * Never scans the full filesystem without explicit workspace authorization.
   */
  public async discoverInAuthorizedWorkspaces(
    userId: string,
    workspaceRoots: WorkspaceRoot[],
    existingProjects: ProjectRecord[] = [],
    options: { maxDepth?: number; deviceId?: string } = {}
  ): Promise<ProjectRecord[]> {
    const maxDepth = Math.min(Math.max(1, options.maxDepth ?? 3), 4);
    const discovered = new Map<string, ProjectRecord>();
    const existingByPath = new Map<string, ProjectRecord>();

    for (const p of existingProjects) {
      if (p.userId === userId) {
        existingByPath.set(path.resolve(p.rootPath).toLowerCase(), p);
      }
    }

    const scanDir = async (dir: string, depth: number, wsId: string) => {
      if (depth > maxDepth) return;
      const resolved = path.resolve(dir);
      if (!fs.existsSync(resolved)) return;

      if (this.hasProjectMarker(resolved)) {
        const key = resolved.toLowerCase();
        if (!discovered.has(key)) {
          const rec = await this.buildProjectRecord({
            userId,
            deviceId: options.deviceId,
            rootPath: resolved,
            workspaceRootId: wsId,
            source: 'discovered',
            existing: existingByPath.get(key)
          });
          discovered.set(key, rec);
        }
        // Stop descending once a project root is identified (unless depth === 0 workspace container)
        if (depth > 0) return;
      }

      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(resolved, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (!entry.isDirectory() || SKIP_SCAN_DIRS.has(entry.name) || entry.name.startsWith('.')) {
          continue;
        }
        await scanDir(path.join(resolved, entry.name), depth + 1, wsId);
      }
    };

    for (const ws of workspaceRoots) {
      if (ws.userId !== userId || !ws.authorized) continue;
      if (isUnsafeRootScanPath(ws.path)) continue;
      if (!fs.existsSync(ws.path)) continue;
      await scanDir(ws.path, 0, ws.id);
    }

    // Preserve manually registered projects for this user that still exist on disk
    for (const prev of existingProjects) {
      if (prev.userId !== userId) continue;
      const key = path.resolve(prev.rootPath).toLowerCase();
      if (!discovered.has(key) && prev.source === 'manual' && fs.existsSync(prev.rootPath)) {
        discovered.set(key, prev);
      }
    }

    return Array.from(discovered.values()).sort((a, b) => {
      const aTime = a.lastOpenedAt ? new Date(a.lastOpenedAt).getTime() : 0;
      const bTime = b.lastOpenedAt ? new Date(b.lastOpenedAt).getTime() : 0;
      if (aTime !== bTime) return bTime - aTime;
      return a.name.localeCompare(b.name);
    });
  }

  /**
   * Resolves a user's project reference dynamically, detecting ambiguous identical project names.
   */
  public resolveProject(
    userProjects: ProjectRecord[],
    query: string
  ): ProjectResolutionResult {
    const raw = (query || '').trim();
    if (!raw) {
      return {
        status: userProjects.length === 1 ? 'resolved' : userProjects.length > 1 ? 'ambiguous' : 'not_found',
        project: userProjects.length === 1 ? userProjects[0] : undefined,
        candidates: userProjects,
        clarificationPrompt:
          userProjects.length > 1
            ? `Multiple projects are registered (${userProjects.map((p) => `${p.name} [${p.rootPath}]`).join(', ')}). Which project would you like to use?`
            : undefined
      };
    }

    // 1. Exact ID or exact filesystem path match
    const byId = userProjects.find((p) => p.id === raw);
    if (byId) {
      return { status: 'resolved', project: byId, candidates: [byId] };
    }

    const normalizedQueryPath = raw.toLowerCase();
    const byPath = userProjects.find((p) => p.rootPath.toLowerCase() === normalizedQueryPath);
    if (byPath) {
      return { status: 'resolved', project: byPath, candidates: [byPath] };
    }

    const qNorm = normalizeProjectKey(raw);

    // 2. Exact name or folder-basename match
    const exactMatches = userProjects.filter(
      (p) =>
        p.normalizedName === qNorm ||
        normalizeProjectKey(path.basename(p.rootPath)) === qNorm
    );
    if (exactMatches.length === 1) {
      return { status: 'resolved', project: exactMatches[0], candidates: exactMatches };
    }
    if (exactMatches.length > 1) {
      return {
        status: 'ambiguous',
        candidates: exactMatches,
        clarificationPrompt: `Multiple projects named "${raw}" found: ${exactMatches
          .map((p, idx) => `(${idx + 1}) ${p.name} at ${p.rootPath}`)
          .join('; ')}. Please specify the exact path or project ID.`
      };
    }

    // 3. Partial / substring match
    const partialMatches = userProjects.filter(
      (p) =>
        p.normalizedName.includes(qNorm) ||
        p.rootPath.toLowerCase().includes(normalizedQueryPath) ||
        p.frameworks.some((fw) => fw.toLowerCase() === qNorm) ||
        p.languages.some((lang) => lang.toLowerCase() === qNorm)
    );
    if (partialMatches.length === 1) {
      return { status: 'resolved', project: partialMatches[0], candidates: partialMatches };
    }
    if (partialMatches.length > 1) {
      return {
        status: 'ambiguous',
        candidates: partialMatches,
        clarificationPrompt: `Multiple matching projects found for "${raw}": ${partialMatches
          .map((p, idx) => `(${idx + 1}) ${p.name} (${p.languages.join('/') || 'unknown'}) at ${p.rootPath}`)
          .join('; ')}. Please clarify which one.`
      };
    }

    return {
      status: 'not_found',
      candidates: [],
      clarificationPrompt: `No registered project matched "${raw}". Add an authorized workspace folder or register the project path first.`
    };
  }
}

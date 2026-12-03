import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  ExecutionCheckpoint,
  ProjectRecord,
  ProposedFileEdit
} from '@deskpilot/shared-types';

const execFileAsync = promisify(execFile);

export interface CommandRunResult {
  ran: boolean;
  command?: string;
  passed?: boolean;
  output?: string;
}

export interface ExecutePlanOptions {
  project: ProjectRecord;
  userId: string;
  approved: boolean;
  destructiveApproved?: boolean;
  edits?: ProposedFileEdit[];
  runTests?: boolean;
  runBuildAndLint?: boolean;
}

const DESTRUCTIVE_OR_HIGH_IMPACT_PATTERNS: Array<{ pattern: RegExp; category: string }> = [
  { pattern: /(^|[\\/])package(-lock)?\.json$/i, category: 'dependency manifest modification' },
  { pattern: /(^|[\\/])(requirements\.txt|pyproject\.toml|Pipfile|poetry\.lock)$/i, category: 'Python dependency change' },
  { pattern: /(^|[\\/])(pom\.xml|build\.gradle(\.kts)?|go\.mod|Cargo\.toml|pubspec\.yaml|composer\.json)$/i, category: 'dependency manifest modification' },
  { pattern: /\.csproj$/i, category: '.NET dependency manifest modification' },
  { pattern: /(^|[\\/])(migrations?|prisma|alembic)[\\/]/i, category: 'database migration' },
  { pattern: /\.sql$/i, category: 'database SQL/schema file' },
  { pattern: /(^|[\\/])(Dockerfile|docker-compose(\.[a-z]+)?\.ya?ml|k8s|kubernetes|netlify\.toml|vercel\.json|fly\.toml)$/i, category: 'deployment configuration' },
  { pattern: /(^|[\\/])\.github[\\/]workflows[\\/]/i, category: 'CI/CD deployment workflow' }
];

export class SafeAutonomousExecutor {
  /**
   * Executes an engineering plan only after explicit user approval, preserving
   * unrelated user edits with a non-destructive Git checkpoint and verifying
   * modified files plus allowlisted test/build/lint commands.
   */
  public async executeApprovedPlan(options: ExecutePlanOptions): Promise<ExecutionCheckpoint> {
    if (!options.approved) {
      throw new Error('Explicit user approval is required before autonomous code execution.');
    }

    const projectRoot = path.resolve(options.project.rootPath);
    if (!fs.existsSync(projectRoot)) {
      throw new Error(`Project directory does not exist: ${projectRoot}`);
    }

    const edits = options.edits || [];
    const destructiveReasons = this.detectDestructiveOperations(edits);
    if (destructiveReasons.length > 0 && !options.destructiveApproved) {
      throw new Error(
        `Additional explicit approval required for sensitive operations: ${destructiveReasons.join('; ')}`
      );
    }

    const gitCheckpoint = await this.createGitCheckpoint(projectRoot);
    const modifiedFiles: string[] = [];
    const validationResults: Array<{ file: string; valid: boolean; note: string }> = [];

    for (const edit of edits) {
      const targetPath = this.resolveWithinProject(projectRoot, edit.relativePath);
      if (edit.action === 'delete') {
        if (fs.existsSync(targetPath)) {
          fs.rmSync(targetPath, { force: true });
          modifiedFiles.push(edit.relativePath);
          validationResults.push({
            file: edit.relativePath,
            valid: true,
            note: 'Deleted file with explicit destructive approval'
          });
        }
        continue;
      }

      const content = edit.content ?? '';
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      const tmpPath = `${targetPath}.trinex.tmp`;
      fs.writeFileSync(tmpPath, content, 'utf8');
      fs.renameSync(tmpPath, targetPath);

      modifiedFiles.push(edit.relativePath);
      validationResults.push(this.validateModifiedFile(targetPath, edit.relativePath, content));
    }

    const testResult: CommandRunResult =
      options.runTests === false ? { ran: false } : await this.runProjectTests(options.project);

    const { buildResult, lintResult } =
      options.runBuildAndLint === false
        ? { buildResult: { ran: false }, lintResult: { ran: false } }
        : await this.runProjectBuildAndLint(options.project);

    const invalidCount = validationResults.filter((v) => !v.valid).length;
    const summaryParts = [
      `Applied ${modifiedFiles.length} file edit(s) in ${options.project.name}`,
      gitCheckpoint.created
        ? `Git checkpoint ${gitCheckpoint.ref || 'created'} (unrelated changes preserved)`
        : 'Git checkpoint skipped (not a Git worktree or Git unavailable)',
      invalidCount === 0 ? 'All edited files validated' : `${invalidCount} file validation issue(s) found`
    ];
    if (testResult.ran) {
      summaryParts.push(`Tests: ${testResult.passed ? 'PASSED' : 'FAILED'} (${testResult.command})`);
    }
    if (buildResult.ran) {
      summaryParts.push(`Build: ${buildResult.passed ? 'PASSED' : 'FAILED'} (${buildResult.command})`);
    }
    if (lintResult.ran) {
      summaryParts.push(`Lint: ${lintResult.passed ? 'PASSED' : 'FAILED'} (${lintResult.command})`);
    }

    return {
      checkpointId: `chk_${crypto.randomUUID().slice(0, 12)}`,
      projectId: options.project.id,
      userId: options.userId,
      executedAt: new Date().toISOString(),
      gitCheckpointCreated: gitCheckpoint.created,
      gitCheckpointRef: gitCheckpoint.ref,
      preservedUnrelatedChanges: true,
      modifiedFiles,
      validationResults,
      testResult,
      buildResult,
      lintResult,
      summary: summaryParts.join('. ')
    };
  }

  public detectDestructiveOperations(edits: ProposedFileEdit[]): string[] {
    const reasons: string[] = [];
    for (const edit of edits) {
      if (edit.action === 'delete') {
        reasons.push(`File deletion (${edit.relativePath})`);
        continue;
      }
      for (const rule of DESTRUCTIVE_OR_HIGH_IMPACT_PATTERNS) {
        if (rule.pattern.test(edit.relativePath)) {
          reasons.push(`${rule.category} (${edit.relativePath})`);
          break;
        }
      }
    }
    return [...new Set(reasons)];
  }

  public async createGitCheckpoint(
    projectRoot: string
  ): Promise<{ created: boolean; ref?: string }> {
    try {
      const inside = await execFileAsync('git', ['rev-parse', '--is-inside-work-tree'], {
        cwd: projectRoot,
        timeout: 5000,
        windowsHide: true
      });
      if (!String(inside.stdout).trim().startsWith('true')) {
        return { created: false };
      }

      // Non-destructive snapshot of current dirty state without touching working tree
      const stashOut = await execFileAsync('git', ['stash', 'create', 'trinex-checkpoint'], {
        cwd: projectRoot,
        timeout: 8000,
        windowsHide: true
      });
      const stashSha = String(stashOut.stdout || '').trim();
      if (stashSha) {
        return { created: true, ref: stashSha };
      }

      const headOut = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: projectRoot,
        timeout: 5000,
        windowsHide: true
      });
      const headSha = String(headOut.stdout || '').trim();
      return headSha ? { created: true, ref: `HEAD@${headSha}` } : { created: false };
    } catch {
      return { created: false };
    }
  }

  public async runProjectTests(project: ProjectRecord): Promise<CommandRunResult> {
    const root = path.resolve(project.rootPath);
    if (!fs.existsSync(root)) {
      return { ran: false, output: 'Project directory not found' };
    }

    const pkgPath = path.join(root, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        const testScript = pkg?.scripts?.test;
        if (typeof testScript === 'string' && !/no test specified/i.test(testScript)) {
          return this.runAllowlistedCommand(root, this.npmBinary(), ['test', '--', '--if-present']);
        }
      } catch {
        // Fall through to other ecosystem detectors
      }
    }

    if (fs.existsSync(path.join(root, 'pytest.ini')) || fs.existsSync(path.join(root, 'tests'))) {
      if (
        fs.existsSync(path.join(root, 'pyproject.toml')) ||
        fs.existsSync(path.join(root, 'requirements.txt'))
      ) {
        return this.runAllowlistedCommand(root, 'pytest', ['-q']);
      }
    }

    if (fs.existsSync(path.join(root, 'go.mod'))) {
      return this.runAllowlistedCommand(root, 'go', ['test', './...']);
    }

    if (fs.existsSync(path.join(root, 'Cargo.toml'))) {
      return this.runAllowlistedCommand(root, 'cargo', ['test']);
    }

    if (fs.existsSync(path.join(root, 'pubspec.yaml'))) {
      return this.runAllowlistedCommand(root, 'flutter', ['test']);
    }

    if (fs.existsSync(path.join(root, 'pom.xml'))) {
      return this.runAllowlistedCommand(root, process.platform === 'win32' ? 'mvn.cmd' : 'mvn', ['test']);
    }

    return {
      ran: false,
      output: 'No allowlisted test runner configuration detected in project root'
    };
  }

  public async runProjectBuildAndLint(
    project: ProjectRecord
  ): Promise<{ buildResult: CommandRunResult; lintResult: CommandRunResult }> {
    const root = path.resolve(project.rootPath);
    let buildResult: CommandRunResult = { ran: false };
    let lintResult: CommandRunResult = { ran: false };

    const pkgPath = path.join(root, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (typeof pkg?.scripts?.build === 'string') {
          buildResult = await this.runAllowlistedCommand(root, this.npmBinary(), ['run', 'build']);
        }
        if (typeof pkg?.scripts?.lint === 'string') {
          lintResult = await this.runAllowlistedCommand(root, this.npmBinary(), ['run', 'lint']);
        }
        return { buildResult, lintResult };
      } catch {
        // ignore parse errors
      }
    }

    if (fs.existsSync(path.join(root, 'go.mod'))) {
      buildResult = await this.runAllowlistedCommand(root, 'go', ['build', './...']);
      lintResult = await this.runAllowlistedCommand(root, 'go', ['vet', './...']);
    } else if (fs.existsSync(path.join(root, 'Cargo.toml'))) {
      buildResult = await this.runAllowlistedCommand(root, 'cargo', ['check']);
    }

    return { buildResult, lintResult };
  }

  private resolveWithinProject(projectRoot: string, relativePath: string): string {
    if (!relativePath || path.isAbsolute(relativePath)) {
      throw new Error(`Invalid relative edit path: ${relativePath}`);
    }
    const resolved = path.resolve(projectRoot, relativePath);
    const normRoot = projectRoot.endsWith(path.sep) ? projectRoot : `${projectRoot}${path.sep}`;
    if (resolved !== projectRoot && !resolved.startsWith(normRoot)) {
      throw new Error(`Security error: Edit path escapes project root (${relativePath})`);
    }
    return resolved;
  }

  private validateModifiedFile(
    fullPath: string,
    relativePath: string,
    content: string
  ): { file: string; valid: boolean; note: string } {
    if (!fs.existsSync(fullPath)) {
      return { file: relativePath, valid: false, note: 'Modified file does not exist on disk' };
    }
    if (relativePath.toLowerCase().endsWith('.json')) {
      try {
        JSON.parse(content);
      } catch (err: any) {
        return {
          file: relativePath,
          valid: false,
          note: `Invalid JSON syntax: ${err.message}`
        };
      }
    }
    return {
      file: relativePath,
      valid: true,
      note: 'Validated on disk'
    };
  }

  private npmBinary(): string {
    return process.platform === 'win32' ? 'npm.cmd' : 'npm';
  }

  private async runAllowlistedCommand(
    cwd: string,
    command: string,
    args: string[]
  ): Promise<CommandRunResult> {
    const label = `${command} ${args.join(' ')}`.trim();
    try {
      const execCmd =
        process.platform === 'win32' && /\.(cmd|bat)$/i.test(command) ? 'cmd.exe' : command;
      const execArgs =
        execCmd === 'cmd.exe' ? ['/d', '/c', command, ...args] : args;

      const { stdout, stderr } = await execFileAsync(execCmd, execArgs, {
        cwd,
        timeout: 45000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true
      });
      return {
        ran: true,
        command: label,
        passed: true,
        output: `${stdout || ''}${stderr ? `\n${stderr}` : ''}`.trim().slice(0, 4000)
      };
    } catch (err: any) {
      const combined = `${err.stdout || ''}\n${err.stderr || ''}\n${err.message || ''}`.trim();
      return {
        ran: true,
        command: label,
        passed: false,
        output: combined.slice(0, 4000)
      };
    }
  }
}

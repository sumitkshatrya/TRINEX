import fs from 'node:fs';
import path from 'node:path';
import {
  GeneratedFixingPrompt,
  ProjectAnalysisReport,
  ProjectRecord
} from '@deskpilot/shared-types';

export class UniversalPromptGenerator {
  private resolveSafeOutputPath(projectRoot: string, customOutputDir?: string): string {
    const resolvedProject = path.resolve(projectRoot);
    const targetDir = customOutputDir
      ? path.resolve(customOutputDir)
      : path.join(resolvedProject, '.trinex', 'prompts');

    const rel = path.relative(resolvedProject, targetDir);
    if (customOutputDir && (rel.startsWith('..') || path.isAbsolute(rel))) {
      throw new Error('Security violation: Prompt output directory escapes authorized project root');
    }
    return targetDir;
  }

  public generatePrompt(
    project: ProjectRecord,
    report: ProjectAnalysisReport,
    options: { saveToProject?: boolean; customOutputDir?: string; goalHint?: string } = {}
  ): GeneratedFixingPrompt {
    const bugs = report.findings.filter((f) => f.severity === 'bug');
    const securityRisks = report.findings.filter((f) => f.severity === 'security_risk');
    const warnings = report.findings.filter((f) => f.severity === 'warning');
    const recommendations = report.findings.filter((f) => f.severity === 'recommendation');

    const destructiveOperations: string[] = [];
    if (report.architecture.databaseIntegrations.length > 0 && securityRisks.some((s) => s.category === 'SQL Injection')) {
      destructiveOperations.push('Database query refactoring (verify no schema migration side-effects)');
    }
    if (report.architecture.deploymentConfigs.length > 0 && securityRisks.length > 0) {
      destructiveOperations.push('Security hardening (ensure production env secrets/CORS are updated cleanly)');
    }

    const formatFindingsSection = (title: string, items: typeof report.findings) => {
      if (items.length === 0) return `### ${title}\n- None detected in scanned files.\n`;
      return `### ${title}\n${items
        .map(
          (item, i) =>
            `${i + 1}. **${item.title}** (\`${item.filePath}${item.line ? `:${item.line}` : ''}\`)\n` +
            `   - **Evidence:** \`${item.evidence}\`\n` +
            `   - **Root Cause:** ${item.rootCause}\n` +
            `   - **Proposed Modification:** ${item.proposedFix}`
        )
        .join('\n')}\n`;
    };

    const techStackLines =
      report.technologies.length > 0
        ? report.technologies
            .map((t) => `- **${t.name}** (${t.category} / ${t.language}) — evidence: \`${t.evidence.join('`, `')}\``)
            .join('\n')
        : '- No explicit framework manifest detected; generic source inspection performed.';

    const markdown = [
      `# Autonomous Engineering Fixing Prompt — ${project.name}`,
      ``,
      `- **Project Name:** ${project.name}`,
      `- **Project Root:** \`${project.rootPath}\``,
      `- **Report ID:** \`${report.reportId}\``,
      `- **Generated At:** ${new Date().toISOString()}`,
      options.goalHint ? `- **User Goal:** ${options.goalHint}` : '',
      ``,
      `## 1. Evidence-Based Technology Stack`,
      techStackLines,
      ``,
      `## 2. Observed Architecture`,
      `- **Layers:** ${report.architecture.layers.join(', ') || 'Flat / Single-module'}`,
      `- **Entry Points:** ${report.architecture.entryPoints.join(', ') || 'None detected'}`,
      `- **API Endpoints (${report.architecture.apiEndpoints.length}):** ${report.architecture.apiEndpoints.slice(0, 12).join('; ') || 'None detected'}`,
      `- **Authentication / Authorization:** ${[...report.architecture.authDetected, ...report.architecture.authzDetected].join('; ') || 'None detected'}`,
      `- **Database Integrations:** ${report.architecture.databaseIntegrations.join('; ') || 'None detected'}`,
      `- **Middleware & Validation:** ${[...report.architecture.middleware, ...report.architecture.validation].join('; ') || 'None detected'}`,
      `- **Build & Deployment:** ${[...report.architecture.buildConfigs, ...report.architecture.deploymentConfigs].join(', ') || 'None detected'}`,
      ``,
      `## 3. Confirmed Bugs, Security Risks & Findings`,
      formatFindingsSection(`Confirmed Bugs (${bugs.length})`, bugs),
      formatFindingsSection(`Security Risks (${securityRisks.length})`, securityRisks),
      formatFindingsSection(`Warnings (${warnings.length})`, warnings),
      formatFindingsSection(`Recommendations (${recommendations.length})`, recommendations),
      `## 4. Incremental Implementation Steps`,
      `1. Create a Git checkpoint before modifying files and preserve all unrelated user changes.`,
      `2. Resolve all **Security Risks** first (secret isolation, parameterized SQL, safe process execution, CORS/XSS hardening).`,
      `3. Fix **Confirmed Bugs** (error handling, unhandled edge cases) incrementally with minimal diff scope.`,
      `4. Address **Warnings** and add/extend automated test coverage for each modified module.`,
      `5. Run project build, lint, and test suites after edits and verify zero regressions.`,
      ``,
      `## 5. Security Requirements`,
      `- Never hardcode secrets, tokens, or API keys in source files.`,
      `- Never run unrestricted shell commands or bypass workspace path boundaries.`,
      `- Require explicit additional approval for destructive operations, breaking dependency upgrades, DB migrations, or deployments.`,
      ``,
      `## 6. Testing & Verification Instructions`,
      report.architecture.testFrameworks.length > 0
        ? `- Detected test coverage in: ${report.architecture.testFrameworks.join(', ')}. Run the project's native test, build, and lint commands after applying fixes.`
        : `- No existing test suite was detected. Add targeted unit tests for the fixed modules and verify compilation/startup.`,
      ``,
      `## 7. Acceptance Criteria`,
      `- All security risks and confirmed bugs listed above are resolved with file-level evidence.`,
      `- Unrelated workspace changes remain untouched.`,
      `- Build, lint, and tests pass after the final edit.`
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    let savedPath: string | undefined;
    if (options.saveToProject !== false) {
      const outDir = this.resolveSafeOutputPath(project.rootPath, options.customOutputDir);
      fs.mkdirSync(outDir, { recursive: true });
      const fileName = `fixing-prompt-${Date.now()}.md`;
      savedPath = path.join(outDir, fileName);
      fs.writeFileSync(savedPath, markdown, 'utf8');
    }

    return {
      promptId: `prompt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      projectId: project.id,
      projectName: project.name,
      reportId: report.reportId,
      userId: project.userId,
      createdAt: new Date().toISOString(),
      savedPath,
      markdown,
      approved: false,
      requiresDestructiveApproval: destructiveOperations.length > 0,
      destructiveOperations
    };
  }
}

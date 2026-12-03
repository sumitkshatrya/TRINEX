import fs from 'node:fs';
import path from 'node:path';
import {
  AnalysisFinding,
  ProjectAnalysisReport,
  ProjectRecord
} from '@deskpilot/shared-types';
import { UniversalTechnologyDetector } from './tech-detector.js';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'bin',
  'obj',
  '.dart_tool',
  '.trinex'
]);

const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.java', '.kt', '.go', '.rs', '.php', '.cs', '.dart', '.swift',
  '.json', '.yaml', '.yml', '.toml', '.xml', '.sql', '.html'
]);

function isTestFile(relPath: string): boolean {
  return /(^|[\\/])(tests?|__tests__|spec)([\\/]|$)|\.(test|spec)\.[^.]+$/i.test(relPath);
}

export class UniversalAnalysisEngine {
  constructor(private techDetector = new UniversalTechnologyDetector()) {}

  public async analyzeProject(project: ProjectRecord): Promise<ProjectAnalysisReport> {
    const resolvedRoot = path.resolve(project.rootPath);
    if (!fs.existsSync(resolvedRoot)) {
      throw new Error(`Project directory not found: ${resolvedRoot}`);
    }

    const tech = await this.techDetector.detect(resolvedRoot);
    const findings: AnalysisFinding[] = [];

    const layers = new Set<string>();
    const entryPoints = new Set<string>();
    const apiEndpoints = new Set<string>();
    const authDetected = new Set<string>();
    const authzDetected = new Set<string>();
    const databaseIntegrations = new Set<string>();
    const middleware = new Set<string>();
    const validation = new Set<string>();
    const errorHandling = new Set<string>();
    const testFrameworks = new Set<string>();
    const buildConfigs = new Set<string>();
    const deploymentConfigs = new Set<string>();

    const sourceFiles: string[] = [];
    const walk = (dir: string, depth: number) => {
      if (depth > 5 || sourceFiles.length >= 250) return;
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (sourceFiles.length >= 250) break;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) {
            const lowerDir = entry.name.toLowerCase();
            if (/(routes?|controllers?|api|endpoints?)/.test(lowerDir)) layers.add(`API/Controllers (${entry.name})`);
            if (/(services?|domain|core|engines?)/.test(lowerDir)) layers.add(`Services/Domain (${entry.name})`);
            if (/(models?|entities?|schemas?|db|prisma)/.test(lowerDir)) layers.add(`Data/Models (${entry.name})`);
            if (/(views?|pages?|components?|ui|templates?)/.test(lowerDir)) layers.add(`UI/Presentation (${entry.name})`);
            if (/(middleware|guards?|auth)/.test(lowerDir)) layers.add(`Middleware/Security (${entry.name})`);
            if (/(tests?|__tests__|spec)/.test(lowerDir)) layers.add(`Testing (${entry.name})`);
            walk(full, depth + 1);
          }
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          const rel = path.relative(resolvedRoot, full);
          if (CODE_EXTENSIONS.has(ext) || entry.name === 'Dockerfile' || entry.name === '.gitignore' || entry.name === '.env') {
            sourceFiles.push(rel);
          }
        }
      }
    };
    walk(resolvedRoot, 0);

    let findingSeq = 0;
    const addFinding = (f: Omit<AnalysisFinding, 'id'>) => {
      findingSeq += 1;
      findings.push({ id: `finding_${findingSeq}`, ...f });
    };

    // Check .env vs .gitignore exposure
    const hasEnvFile = fs.existsSync(path.join(resolvedRoot, '.env'));
    const gitIgnorePath = path.join(resolvedRoot, '.gitignore');
    if (hasEnvFile) {
      let envIgnored = false;
      if (fs.existsSync(gitIgnorePath)) {
        const gi = fs.readFileSync(gitIgnorePath, 'utf8');
        envIgnored = gi.split(/\r?\n/).some((line) => /^\s*(\.env\*?|\.env\.local)\s*$/.test(line));
      }
      if (!envIgnored) {
        addFinding({
          severity: 'security_risk',
          category: 'Secrets & Environment',
          title: '.env file is not protected by .gitignore',
          filePath: fs.existsSync(gitIgnorePath) ? '.gitignore' : '.env',
          evidence: '.env exists in project root without an active .env rule in .gitignore',
          rootCause: 'Environment secrets may be accidentally committed to version control.',
          proposedFix: 'Add ".env" and ".env.*" (excluding .env.example) to .gitignore.',
          language: 'generic'
        });
      }
    }

    // Scan manifests & source files
    for (const relPath of sourceFiles) {
      const fullPath = path.join(resolvedRoot, relPath);
      const baseName = path.basename(relPath);
      const ext = path.extname(relPath).toLowerCase();
      const testFile = isTestFile(relPath);

      if (/^(index|main|app|server|manage|Program)\.(ts|tsx|js|py|go|rs|cs|dart|java)$/i.test(baseName)) {
        entryPoints.add(relPath);
      }
      if (/^(package\.json|tsconfig.*\.json|pyproject\.toml|pom\.xml|build\.gradle.*|Cargo\.toml|go\.mod|Makefile|pubspec\.yaml)$/i.test(baseName)) {
        buildConfigs.add(relPath);
      }
      if (/^(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml|netlify\.toml|render\.yaml|vercel\.json)$/i.test(baseName) || relPath.includes('.github')) {
        deploymentConfigs.add(relPath);
      }

      let content = '';
      try {
        const st = fs.statSync(fullPath);
        if (st.size > 256 * 1024) continue;
        content = fs.readFileSync(fullPath, 'utf8');
      } catch {
        continue;
      }

      const lines = content.split(/\r?\n/);

      // Architecture signals
      if (baseName === 'package.json') {
        if (/prisma|mongoose|typeorm|sequelize|"pg"|"mysql2"|drizzle-orm|sqlite3/i.test(content)) {
          databaseIntegrations.add(`ORM/SQL/NoSQL (${relPath})`);
        }
        if (/jsonwebtoken|passport|next-auth|@auth/i.test(content)) {
          authDetected.add(`JWT/Session/OAuth (${relPath})`);
        }
        if (/"zod"|"joi"|class-validator|"yup"/i.test(content)) {
          validation.add(`Schema Validation (${relPath})`);
        }
        if (/"jest"|"vitest"|"mocha"|"playwright"/i.test(content)) {
          testFrameworks.add(`JS/TS Tests (${relPath})`);
        }
      } else if (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.jsx') {
        for (const line of lines) {
          const expressMatch = line.match(/(?:app|router)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/i);
          if (expressMatch) apiEndpoints.add(`${expressMatch[1]!.toUpperCase()} ${expressMatch[2]} (${relPath})`);
          const nestMatch = line.match(/@(Get|Post|Put|Patch|Delete)\(\s*['"`]?([^'"`\)]*)['"`]?\s*\)/);
          if (nestMatch) apiEndpoints.add(`${nestMatch[1]!.toUpperCase()} /${nestMatch[2] || ''} (${relPath})`);
        }
        if (/jwt|jsonwebtoken|passport|oauth|express-session|bearer/i.test(content)) authDetected.add(`JWT/Session/OAuth (${relPath})`);
        if (/requireRole|checkRole|RBAC|hasPermission|isAdmin/i.test(content)) authzDetected.add(`Role/Permission Guard (${relPath})`);
        if (/prisma|mongoose|typeorm|sequelize|pg|mysql2/i.test(content)) databaseIntegrations.add(`ORM/SQL/NoSQL (${relPath})`);
        if (/helmet|cors|rateLimit|createRateLimiter|express\.json/i.test(content)) middleware.add(`HTTP Middleware (${relPath})`);
        if (/\bzod\b|\bjoi\b|class-validator|yup/i.test(content)) validation.add(`Schema Validation (${relPath})`);
        if (/try\s*\{|app\.use\(\s*\(err/i.test(content)) errorHandling.add(`Exception/Error Handler (${relPath})`);
        if (/\b(jest|vitest|mocha|node:test|playwright)\b/i.test(content)) testFrameworks.add(`JS/TS Tests (${relPath})`);
      } else if (ext === '.py') {
        for (const line of lines) {
          const pyApi = line.match(/@(?:app|router|bp)\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/i);
          if (pyApi) apiEndpoints.add(`${pyApi[1]!.toUpperCase()} ${pyApi[2]} (${relPath})`);
        }
        if (/Depends\(|OAuth2|jwt|flask_login|django\.contrib\.auth/i.test(content)) authDetected.add(`Python Auth (${relPath})`);
        if (/permission_classes|login_required|requires_role/i.test(content)) authzDetected.add(`Python Authz (${relPath})`);
        if (/sqlalchemy|django\.db|pymongo|psycopg|asyncpg/i.test(content)) databaseIntegrations.add(`Python DB (${relPath})`);
        if (/pydantic|marshmallow|WTForms/i.test(content)) validation.add(`Python Validation (${relPath})`);
        if (/pytest|unittest/i.test(content)) testFrameworks.add(`Python Tests (${relPath})`);
      } else if (ext === '.go' || ext === '.java' || ext === '.kt' || ext === '.php' || ext === '.rs' || ext === '.cs') {
        if (/GetMapping|PostMapping|RequestMapping|HandleFunc|Route::|HttpGet|actix_web|axum/i.test(content)) {
          apiEndpoints.add(`Controller/Handler in ${relPath}`);
        }
        if (/SpringSecurity|jwt|AuthMiddleware|Authorize/i.test(content)) authDetected.add(`Backend Auth (${relPath})`);
        if (/gorm|jpa|hibernate|eloquent|sqlx|EntityFramework|DbContext/i.test(content)) databaseIntegrations.add(`Backend DB (${relPath})`);
        if (/junit|testng|phpunit|testing\.T|#\[test\]|xunit|nunit/i.test(content)) testFrameworks.add(`Test Suite (${relPath})`);
      }

      if (testFile) continue;

      // Line-by-line bug & security pattern checks
      lines.forEach((lineText, idx) => {
        const lineNum = idx + 1;
        const trimmed = lineText.trim();
        if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) return;

        // 1. Hardcoded secret / token / password assignment
        if (
          /(api[_-]?key|secret|password|jwt_secret|private[_-]?key)\s*[:=]\s*['"`](?!<|process\.env|os\.environ|\$\{)[A-Za-z0-9_+\/=-]{10,}['"`]/i.test(lineText) &&
          !/example|placeholder|your_|changeme|dummy|test/i.test(lineText)
        ) {
          addFinding({
            severity: 'security_risk',
            category: 'Hardcoded Secret',
            title: 'Potential hardcoded credential or secret literal',
            filePath: relPath,
            line: lineNum,
            evidence: trimmed.slice(0, 120),
            rootCause: 'Sensitive key or password appears hardcoded in source code instead of environment configuration.',
            proposedFix: 'Move the credential to environment variables / SecretManager and rotate any exposed key.',
            language: ext.replace('.', '') || 'text'
          });
        }

        // 2. Dynamic code evaluation (eval / new Function)
        if (/\beval\s*\(|new\s+Function\s*\(/.test(lineText)) {
          addFinding({
            severity: 'security_risk',
            category: 'Code Injection',
            title: 'Unsafe dynamic code evaluation detected',
            filePath: relPath,
            line: lineNum,
            evidence: trimmed.slice(0, 120),
            rootCause: 'eval() or Function() executes arbitrary strings and introduces code-injection risk.',
            proposedFix: 'Replace dynamic evaluation with structured parsing (JSON.parse) or explicit dispatch tables.',
            language: ext.replace('.', '') || 'js'
          });
        }

        // 3. Shell injection risk
        if (
          (/child_process.*exec\s*\(|subprocess\.(run|Popen|call).*shell\s*=\s*True/i.test(lineText)) &&
          (/\$\{|\+\s*[a-zA-Z_]|f['"]/.test(lineText))
        ) {
          addFinding({
            severity: 'security_risk',
            category: 'Command Injection',
            title: 'Interpolated shell command execution',
            filePath: relPath,
            line: lineNum,
            evidence: trimmed.slice(0, 120),
            rootCause: 'Interpolating variables into a shell string allows command injection via shell meta-characters.',
            proposedFix: 'Use execFile / spawn with an explicit argument array and shell: false (or subprocess.run list args).',
            language: ext === '.py' ? 'python' : 'js'
          });
        }

        // 4. SQL string interpolation
        if (
          /['"`]\s*(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b.*\$\{|\b(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b.*['"`]\s*\+\s*[a-zA-Z_]/i.test(lineText)
        ) {
          addFinding({
            severity: 'security_risk',
            category: 'SQL Injection',
            title: 'String-interpolated SQL query detected',
            filePath: relPath,
            line: lineNum,
            evidence: trimmed.slice(0, 120),
            rootCause: 'Building SQL queries with string concatenation or template interpolation permits SQL injection.',
            proposedFix: 'Use parameterized queries / prepared statements or ORM query builders.',
            language: ext.replace('.', '') || 'sql'
          });
        }

        // 5. XSS sink
        if (/dangerouslySetInnerHTML|\.innerHTML\s*=/.test(lineText)) {
          addFinding({
            severity: 'security_risk',
            category: 'XSS Risk',
            title: 'Direct HTML DOM injection sink',
            filePath: relPath,
            line: lineNum,
            evidence: trimmed.slice(0, 120),
            rootCause: 'Assigning unescaped HTML strings to DOM sinks can lead to Cross-Site Scripting (XSS).',
            proposedFix: 'Render safe React/framework text nodes or sanitize HTML explicitly with DOMPurify before insertion.',
            language: 'js'
          });
        }

        // 6. Wildcard CORS
        if (/cors\(\s*\)|origin\s*:\s*['"]\*['"]|Allow-Origin['"]?\s*,\s*['"]\*['"]/i.test(lineText)) {
          addFinding({
            severity: 'warning',
            category: 'Access Control',
            title: 'Permissive wildcard CORS configuration',
            filePath: relPath,
            line: lineNum,
            evidence: trimmed.slice(0, 120),
            rootCause: 'Allowing all origins weakens cross-origin isolation for authenticated APIs.',
            proposedFix: 'Restrict CORS origins to an explicit environment-configured allowlist.',
            language: ext.replace('.', '') || 'js'
          });
        }

        // 7. Silent empty catch block
        if (/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(lineText)) {
          addFinding({
            severity: 'bug',
            category: 'Error Handling',
            title: 'Empty catch block silently swallows exceptions',
            filePath: relPath,
            line: lineNum,
            evidence: trimmed.slice(0, 120),
            rootCause: 'Silent catch blocks hide runtime failures and make debugging or recovery impossible.',
            proposedFix: 'Log or propagate contextual errors, or explicitly handle expected fallback states.',
            language: ext.replace('.', '') || 'js'
          });
        }

        // 8. Python unsafe deserialization
        if (ext === '.py' && (/pickle\.loads?\(/.test(lineText) || /yaml\.load\([^,)]*\)/.test(lineText))) {
          addFinding({
            severity: 'security_risk',
            category: 'Insecure Deserialization',
            title: 'Unsafe pickle/yaml.load deserialization',
            filePath: relPath,
            line: lineNum,
            evidence: trimmed.slice(0, 120),
            rootCause: 'pickle.load and yaml.load without SafeLoader can execute arbitrary code on untrusted input.',
            proposedFix: 'Use json.loads or yaml.safe_load instead.',
            language: 'python'
          });
        }
      });
    }

    // Structural recommendations
    if (testFrameworks.size === 0) {
      addFinding({
        severity: 'recommendation',
        category: 'Testing',
        title: 'No automated test suite detected',
        filePath: '.',
        evidence: `Scanned ${sourceFiles.length} files across ${project.name} without finding test files or test framework configuration.`,
        rootCause: 'Lack of automated tests increases regression risk during autonomous or manual edits.',
        proposedFix: `Add automated unit/integration tests using the native framework for ${tech.languages.join(', ') || 'this stack'}.`,
        language: tech.languages[0] || 'generic'
      });
    }

    if (buildConfigs.size === 0) {
      addFinding({
        severity: 'warning',
        category: 'Build Configuration',
        title: 'No standard build/dependency manifest detected',
        filePath: '.',
        evidence: 'Could not locate package.json, pyproject.toml, pom.xml, go.mod, Cargo.toml, or equivalent manifest.',
        rootCause: 'Automated dependency and build verification cannot run reliably without a standard manifest.',
        proposedFix: 'Add an explicit dependency and build configuration file for reproducibility.',
        language: 'generic'
      });
    }

    const counts = {
      bugs: findings.filter((f) => f.severity === 'bug').length,
      securityRisks: findings.filter((f) => f.severity === 'security_risk').length,
      warnings: findings.filter((f) => f.severity === 'warning').length,
      recommendations: findings.filter((f) => f.severity === 'recommendation').length
    };

    const summary = `Analyzed "${project.name}" (${tech.languages.join(', ') || 'Unknown Language'}; frameworks: ${
      tech.frameworks.join(', ') || 'None'
    }) across ${sourceFiles.length} files. Found ${counts.bugs} bug(s), ${counts.securityRisks} security risk(s), ${counts.warnings} warning(s), and ${counts.recommendations} recommendation(s).`;

    return {
      reportId: `rep_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      projectId: project.id,
      projectName: project.name,
      rootPath: resolvedRoot,
      userId: project.userId,
      analyzedAt: new Date().toISOString(),
      summary,
      filesScanned: sourceFiles.length,
      technologies: tech.technologies,
      architecture: {
        layers: Array.from(layers),
        entryPoints: Array.from(entryPoints),
        apiEndpoints: Array.from(apiEndpoints).slice(0, 40),
        authDetected: Array.from(authDetected),
        authzDetected: Array.from(authzDetected),
        databaseIntegrations: Array.from(databaseIntegrations),
        middleware: Array.from(middleware),
        validation: Array.from(validation),
        errorHandling: Array.from(errorHandling),
        testFrameworks: Array.from(testFrameworks),
        buildConfigs: Array.from(buildConfigs),
        deploymentConfigs: Array.from(deploymentConfigs)
      },
      findings,
      counts,
      capabilities: {
        supportedAnalyzers: tech.supportedAnalyzers,
        unsupportedNotes: tech.unsupportedNotes
      }
    };
  }
}

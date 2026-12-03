import fs from 'node:fs';
import path from 'node:path';
import { DetectedTechnology, TechCategory } from '@deskpilot/shared-types';

export interface TechDetectionSummary {
  technologies: DetectedTechnology[];
  languages: string[];
  frameworks: string[];
  categories: TechCategory[];
  packageManagers: string[];
  supportedAnalyzers: string[];
  unsupportedNotes: string[];
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'bin',
  'obj',
  '.dart_tool',
  'vendor'
]);

function safeReadText(filePath: string, maxBytes = 128 * 1024): string {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > maxBytes * 4) return '';
    return fs.readFileSync(filePath, 'utf8').slice(0, maxBytes);
  } catch {
    return '';
  }
}

export class UniversalTechnologyDetector {
  public async detect(projectRoot: string): Promise<TechDetectionSummary> {
    const resolved = path.resolve(projectRoot);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Project directory does not exist: ${resolved}`);
    }

    const techMap = new Map<string, DetectedTechnology>();
    const languages = new Set<string>();
    const frameworks = new Set<string>();
    const packageManagers = new Set<string>();

    const addTech = (
      name: string,
      category: TechCategory,
      language: string,
      confidence: number,
      evidencePath: string
    ) => {
      const key = `${name}:${category}`;
      const existing = techMap.get(key);
      if (existing) {
        if (!existing.evidence.includes(evidencePath)) {
          existing.evidence.push(evidencePath);
        }
        existing.confidence = Math.max(existing.confidence, confidence);
      } else {
        techMap.set(key, {
          name,
          category,
          language,
          confidence,
          evidence: [evidencePath]
        });
      }
      languages.add(language);
      frameworks.add(name);
    };

    const topEntries = fs.readdirSync(resolved, { withFileTypes: true });
    const topNames = new Set(topEntries.map((e) => e.name));

    // Collect shallow inventory (up to 3 levels, bounded 400 files) for evidence-based detection
    const filesInventory: string[] = [];
    const walk = (dir: string, depth: number) => {
      if (depth > 3 || filesInventory.length >= 400) return;
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (filesInventory.length >= 400) break;
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) {
            walk(path.join(dir, entry.name), depth + 1);
          }
        } else if (entry.isFile()) {
          filesInventory.push(path.relative(resolved, path.join(dir, entry.name)));
        }
      }
    };
    walk(resolved, 0);

    // 1. Node.js / JS / TS ecosystem
    const pkgPath = path.join(resolved, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkgText = safeReadText(pkgPath);
      try {
        const pkg = JSON.parse(pkgText || '{}');
        const allDeps: Record<string, string> = {
          ...(pkg.dependencies || {}),
          ...(pkg.devDependencies || {}),
          ...(pkg.peerDependencies || {})
        };
        const isTs = Boolean(allDeps.typescript || topNames.has('tsconfig.json'));
        const lang = isTs ? 'TypeScript' : 'JavaScript';
        addTech('Node.js', 'backend', lang, 0.95, 'package.json');

        if (topNames.has('package-lock.json')) packageManagers.add('npm');
        if (topNames.has('yarn.lock')) packageManagers.add('yarn');
        if (topNames.has('pnpm-lock.yaml')) packageManagers.add('pnpm');
        if (!packageManagers.size) packageManagers.add('npm');

        if (allDeps.react) addTech('React', 'frontend', lang, 0.98, 'package.json');
        if (allDeps.next) addTech('Next.js', 'frontend', lang, 0.98, 'package.json');
        if (allDeps.vue) addTech('Vue', 'frontend', lang, 0.98, 'package.json');
        if (allDeps['@angular/core'] || topNames.has('angular.json')) {
          addTech('Angular', 'frontend', 'TypeScript', 0.98, 'package.json');
        }
        if (allDeps.svelte) addTech('Svelte', 'frontend', lang, 0.98, 'package.json');
        if (allDeps.express) addTech('Express', 'backend', lang, 0.98, 'package.json');
        if (allDeps['@nestjs/core']) addTech('NestJS', 'backend', 'TypeScript', 0.98, 'package.json');
        if (allDeps['react-native']) addTech('React Native', 'mobile', lang, 0.98, 'package.json');
        if (pkg.bin) addTech('CLI Tool', 'cli', lang, 0.92, 'package.json');
        if (allDeps.openai || allDeps['@anthropic-ai/sdk'] || allDeps.langchain) {
          addTech('AI/ML', 'ai_ml', lang, 0.9, 'package.json');
        }
        if (allDeps.prisma || allDeps.mongoose || allDeps.pg || allDeps.mysql2 || allDeps.typeorm) {
          addTech('Database Integration', 'database', lang, 0.9, 'package.json');
        }
        if (allDeps.jest || allDeps.vitest || allDeps.mocha || allDeps.playwright) {
          addTech('Automated Testing', 'testing', lang, 0.9, 'package.json');
        }
      } catch {
        addTech('Node.js', 'backend', 'JavaScript', 0.75, 'package.json');
      }
    }

    // 2. Python ecosystem
    const pyManifests = ['requirements.txt', 'pyproject.toml', 'setup.py', 'Pipfile'].filter((f) =>
      topNames.has(f)
    );
    const hasPyFiles = filesInventory.some((f) => f.endsWith('.py'));
    if (pyManifests.length > 0 || hasPyFiles) {
      const evidenceFile = pyManifests[0] || filesInventory.find((f) => f.endsWith('.py'))!;
      const pyText = pyManifests.map((m) => safeReadText(path.join(resolved, m))).join('\n').toLowerCase();
      addTech('Python', 'backend', 'Python', 0.95, evidenceFile);
      if (topNames.has('Pipfile')) packageManagers.add('pipenv');
      else if (pyText.includes('[tool.poetry]')) packageManagers.add('poetry');
      else packageManagers.add('pip');

      if (pyText.includes('django') || topNames.has('manage.py')) {
        addTech('Django', 'backend', 'Python', 0.96, topNames.has('manage.py') ? 'manage.py' : evidenceFile);
      }
      if (pyText.includes('flask')) addTech('Flask', 'backend', 'Python', 0.96, evidenceFile);
      if (pyText.includes('fastapi')) addTech('FastAPI', 'backend', 'Python', 0.96, evidenceFile);
      if (
        pyText.includes('torch') ||
        pyText.includes('tensorflow') ||
        pyText.includes('scikit-learn') ||
        pyText.includes('transformers') ||
        pyText.includes('langchain')
      ) {
        addTech('AI/ML', 'ai_ml', 'Python', 0.95, evidenceFile);
      }
      if (
        pyText.includes('pyspark') ||
        pyText.includes('airflow') ||
        pyText.includes('pandas') ||
        pyText.includes('polars') ||
        topNames.has('dbt_project.yml')
      ) {
        addTech('Data Engineering', 'data', 'Python', 0.93, evidenceFile);
      }
      if (pyText.includes('pytest')) {
        addTech('pytest', 'testing', 'Python', 0.95, evidenceFile);
      }
      if (pyText.includes('[project.scripts]') || pyText.includes('typer') || pyText.includes('click')) {
        addTech('CLI Tool', 'cli', 'Python', 0.88, evidenceFile);
      }
    }

    // 3. Java / Spring Boot / Android
    if (topNames.has('pom.xml') || topNames.has('build.gradle') || topNames.has('build.gradle.kts')) {
      const manifest = topNames.has('pom.xml')
        ? 'pom.xml'
        : topNames.has('build.gradle')
        ? 'build.gradle'
        : 'build.gradle.kts';
      const content = safeReadText(path.join(resolved, manifest)).toLowerCase();
      packageManagers.add(manifest === 'pom.xml' ? 'maven' : 'gradle');
      const isKotlin = content.includes('kotlin') || manifest.endsWith('.kts');
      const jvmLang = isKotlin ? 'Kotlin' : 'Java';
      addTech('Java/JVM', 'backend', jvmLang, 0.95, manifest);
      if (content.includes('spring-boot')) {
        addTech('Spring Boot', 'backend', jvmLang, 0.97, manifest);
      }
      if (content.includes('com.android.application') || filesInventory.some((f) => f.endsWith('AndroidManifest.xml'))) {
        addTech('Android', 'mobile', jvmLang, 0.96, manifest);
      }
    }

    // 4. PHP / Laravel
    if (topNames.has('composer.json') || filesInventory.some((f) => f.endsWith('.php'))) {
      const evidence = topNames.has('composer.json')
        ? 'composer.json'
        : filesInventory.find((f) => f.endsWith('.php'))!;
      const compText = topNames.has('composer.json')
        ? safeReadText(path.join(resolved, 'composer.json')).toLowerCase()
        : '';
      addTech('PHP', 'backend', 'PHP', 0.94, evidence);
      if (topNames.has('composer.json')) packageManagers.add('composer');
      if (topNames.has('artisan') || compText.includes('laravel/framework')) {
        addTech('Laravel', 'backend', 'PHP', 0.97, topNames.has('artisan') ? 'artisan' : 'composer.json');
      }
    }

    // 5. Go
    if (topNames.has('go.mod') || filesInventory.some((f) => f.endsWith('.go'))) {
      const evidence = topNames.has('go.mod') ? 'go.mod' : filesInventory.find((f) => f.endsWith('.go'))!;
      addTech('Go', 'backend', 'Go', 0.96, evidence);
      if (topNames.has('go.mod')) packageManagers.add('go modules');
      const goModText = safeReadText(path.join(resolved, 'go.mod')).toLowerCase();
      const goCliFile = filesInventory.find((f) => /^cmd[\\/]/i.test(f));
      if (goModText.includes('cobra') || goModText.includes('urfave/cli') || goCliFile) {
        addTech('CLI Tool', 'cli', 'Go', 0.9, goCliFile || 'go.mod');
      }
    }

    // 6. Rust
    if (topNames.has('Cargo.toml') || filesInventory.some((f) => f.endsWith('.rs'))) {
      const evidence = topNames.has('Cargo.toml') ? 'Cargo.toml' : filesInventory.find((f) => f.endsWith('.rs'))!;
      addTech('Rust', 'backend', 'Rust', 0.96, evidence);
      if (topNames.has('Cargo.toml')) packageManagers.add('cargo');
      const cargoText = safeReadText(path.join(resolved, 'Cargo.toml')).toLowerCase();
      if (cargoText.includes('clap')) addTech('CLI Tool', 'cli', 'Rust', 0.9, 'Cargo.toml');
    }

    // 7. .NET / C#
    const csproj = filesInventory.find((f) => f.endsWith('.csproj') || f.endsWith('.sln'));
    if (csproj || filesInventory.some((f) => f.endsWith('.cs'))) {
      const evidence = csproj || filesInventory.find((f) => f.endsWith('.cs'))!;
      addTech('.NET', 'backend', 'C#', 0.95, evidence);
      packageManagers.add('nuget/dotnet');
    }

    // 8. Mobile (Flutter / iOS)
    if (topNames.has('pubspec.yaml')) {
      const pubText = safeReadText(path.join(resolved, 'pubspec.yaml')).toLowerCase();
      if (pubText.includes('flutter')) {
        addTech('Flutter', 'mobile', 'Dart', 0.98, 'pubspec.yaml');
        packageManagers.add('pub');
      } else {
        addTech('Dart', 'backend', 'Dart', 0.9, 'pubspec.yaml');
      }
    }
    const iosMarker = filesInventory.find(
      (f) => f.endsWith('.xcodeproj') || f.endsWith('Podfile') || f.endsWith('Package.swift') || f.endsWith('.swift')
    );
    if (iosMarker) {
      addTech('iOS', 'mobile', 'Swift', 0.92, iosMarker);
    }

    // 9. Web Static HTML/CSS/JS
    if (
      !techMap.has('React:frontend') &&
      !techMap.has('Next.js:frontend') &&
      !techMap.has('Vue:frontend') &&
      !techMap.has('Angular:frontend') &&
      !techMap.has('Svelte:frontend') &&
      filesInventory.some((f) => f.endsWith('.html'))
    ) {
      const htmlFile = filesInventory.find((f) => f.endsWith('.html'))!;
      addTech('HTML/CSS/JS', 'frontend', 'HTML/JavaScript', 0.88, htmlFile);
    }

    // 10. Docker, Kubernetes & Microservices
    if (topNames.has('Dockerfile') || topNames.has('docker-compose.yml') || topNames.has('compose.yaml')) {
      const dockerEv = topNames.has('Dockerfile')
        ? 'Dockerfile'
        : topNames.has('docker-compose.yml')
        ? 'docker-compose.yml'
        : 'compose.yaml';
      addTech('Docker', 'devops', 'Dockerfile', 0.98, dockerEv);
    }

    const k8sFile = filesInventory.find((f) => {
      if (!f.endsWith('.yaml') && !f.endsWith('.yml')) return false;
      if (f.includes('k8s') || f.includes('helm') || f.endsWith('Chart.yaml')) return true;
      const content = safeReadText(path.join(resolved, f), 8192);
      return content.includes('apiVersion:') && /kind:\s*(Deployment|Service|StatefulSet|Ingress)/i.test(content);
    });
    if (k8sFile) {
      addTech('Kubernetes', 'devops', 'YAML', 0.94, k8sFile);
    }

    const serviceDirs = topEntries.filter((e) => e.isDirectory() && (e.name === 'services' || e.name === 'microservices'));
    if (serviceDirs.length > 0) {
      addTech('Microservices', 'backend', 'Multi-Language', 0.85, serviceDirs[0]!.name);
    }

    const technologies = Array.from(techMap.values());
    const categories = Array.from(new Set(technologies.map((t) => t.category)));

    const supportedAnalyzers: string[] = ['static_pattern_scanner', 'manifest_dependency_audit', 'architecture_mapper'];
    if (languages.has('TypeScript') || languages.has('JavaScript')) {
      supportedAnalyzers.push('js_ts_endpoint_and_security_analyzer');
    }
    if (languages.has('Python')) {
      supportedAnalyzers.push('python_framework_and_security_analyzer');
    }
    if (languages.has('Java') || languages.has('Kotlin') || languages.has('Go') || languages.has('Rust') || languages.has('PHP') || languages.has('C#') || languages.has('Dart') || languages.has('Swift')) {
      supportedAnalyzers.push('polyglot_manifest_and_source_inspector');
    }

    const unsupportedNotes: string[] = [];
    if (languages.has('Swift') && process.platform !== 'darwin') {
      unsupportedNotes.push('Native iOS/Xcode builds require macOS host; static inspection remains available.');
    }

    return {
      technologies,
      languages: Array.from(languages),
      frameworks: Array.from(frameworks),
      categories,
      packageManagers: Array.from(packageManagers),
      supportedAnalyzers,
      unsupportedNotes
    };
  }
}

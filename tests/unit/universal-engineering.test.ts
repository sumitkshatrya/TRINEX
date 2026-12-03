import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import express from 'express';
import {
  ProjectDiscoveryEngine,
  SafeAutonomousExecutor,
  UniversalAnalysisEngine,
  UniversalIDEDiscovery,
  UniversalPromptGenerator,
  UniversalTechnologyDetector,
  isUnsafeRootScanPath
} from '@deskpilot/developer-agent';
import { PersistenceManager } from '../../apps/api/src/persistence.js';
import { TenantManager } from '../../apps/api/src/services/tenant-manager.js';
import { DeviceRelayManager } from '../../apps/api/src/services/device-relay.js';
import { authenticateRequest } from '../../apps/api/src/middleware/auth.js';
import { createProjectsRouter } from '../../apps/api/src/routes/projects.js';
import { AppState } from '../../apps/api/src/state.js';
import { MissionPlanner } from '../../apps/api/src/planner.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFileTree(baseDir: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(baseDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
}

describe('Universal Global Autonomous Software Engineering Engine', () => {
  test('1. UniversalTechnologyDetector detects polyglot stacks cleanly from evidence', async () => {
    const tmp = makeTempDir('trinex-tech-');
    try {
      const nextApp = path.join(tmp, 'next-express-docker');
      writeFileTree(nextApp, {
        'package.json': JSON.stringify({
          name: 'billing-portal',
          dependencies: { next: '15.0.0', react: '19.0.0', express: '4.21.0' }
        }),
        'Dockerfile': 'FROM node:22-alpine\nCMD ["node", "server.js"]\n',
        'k8s/deployment.yaml': 'apiVersion: apps/v1\nkind: Deployment\n'
      });

      const pyApp = path.join(tmp, 'fastapi-ml');
      writeFileTree(pyApp, {
        'requirements.txt': 'fastapi==0.115.0\ntorch==2.5.0\npandas==2.2.0\n',
        'main.py': 'from fastapi import FastAPI\napp = FastAPI()\n'
      });

      const goApp = path.join(tmp, 'go-cli');
      writeFileTree(goApp, {
        'go.mod': 'module example.com/svc\n\ngo 1.23\n',
        'cmd/cli/main.go': 'package main\nfunc main() {}\n'
      });

      const rustApp = path.join(tmp, 'rust-worker');
      writeFileTree(rustApp, {
        'Cargo.toml': '[package]\nname = "worker"\nversion = "0.1.0"\n',
        'src/main.rs': 'fn main() {}\n'
      });

      const javaApp = path.join(tmp, 'spring-orders');
      writeFileTree(javaApp, {
        'pom.xml': '<project><dependencies><dependency><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>'
      });

      const flutterApp = path.join(tmp, 'flutter-mobile');
      writeFileTree(flutterApp, {
        'pubspec.yaml': 'name: field_app\ndependencies:\n  flutter:\n    sdk: flutter\n'
      });

      const detector = new UniversalTechnologyDetector();

      const nextSummary = await detector.detect(nextApp);
      const nextNames = nextSummary.technologies.map((t) => t.name);
      assert.ok(nextNames.includes('Next.js'));
      assert.ok(nextNames.includes('React'));
      assert.ok(nextNames.includes('Express'));
      assert.ok(nextNames.includes('Docker'));
      assert.ok(nextNames.includes('Kubernetes'));

      const pySummary = await detector.detect(pyApp);
      const pyNames = pySummary.technologies.map((t) => t.name);
      assert.ok(pyNames.includes('Python'));
      assert.ok(pyNames.includes('FastAPI'));
      assert.ok(pyNames.includes('AI/ML'));
      assert.ok(pyNames.includes('Data Engineering'));

      const goSummary = await detector.detect(goApp);
      const goNames = goSummary.technologies.map((t) => t.name);
      assert.ok(goNames.includes('Go'));
      assert.ok(goNames.includes('CLI Tool'));

      const rustSummary = await detector.detect(rustApp);
      assert.ok(rustSummary.technologies.some((t) => t.name === 'Rust'));

      const javaSummary = await detector.detect(javaApp);
      assert.ok(javaSummary.technologies.some((t) => t.name === 'Java/JVM' || t.language === 'Java'));
      assert.ok(javaSummary.technologies.some((t) => t.name === 'Spring Boot'));

      const flutterSummary = await detector.detect(flutterApp);
      assert.ok(flutterSummary.technologies.some((t) => t.name === 'Flutter'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('2. ProjectDiscoveryEngine respects workspace boundaries and resolves identical project names with clarification', async () => {
    const tmp = makeTempDir('trinex-discovery-');
    try {
      // Never allow bare filesystem root scans
      const fsRoot = path.parse(tmp).root;
      assert.strictEqual(isUnsafeRootScanPath(fsRoot), true);
      assert.strictEqual(isUnsafeRootScanPath(tmp), false);

      const ws1 = path.join(tmp, 'work');
      const ws2 = path.join(tmp, 'personal');

      writeFileTree(path.join(ws1, 'api-service'), {
        'package.json': JSON.stringify({ name: 'api-service', dependencies: { express: '4.19.0' } })
      });
      writeFileTree(path.join(ws2, 'api-service'), {
        'pyproject.toml': '[project]\nname = "api-service"\ndependencies = ["fastapi"]\n'
      });
      writeFileTree(path.join(ws2, 'payments-go'), {
        'go.mod': 'module payments\n'
      });

      const discovery = new ProjectDiscoveryEngine();
      const projects = await discovery.discoverInAuthorizedWorkspaces('user_alice', [
        {
          id: 'ws_1',
          userId: 'user_alice',
          path: ws1,
          label: 'Work',
          authorized: true,
          isExternalDrive: false,
          platform: process.platform,
          addedAt: new Date().toISOString()
        },
        {
          id: 'ws_2',
          userId: 'user_alice',
          path: ws2,
          label: 'Personal',
          authorized: true,
          isExternalDrive: false,
          platform: process.platform,
          addedAt: new Date().toISOString()
        }
      ]);

      assert.strictEqual(projects.length, 3);

      const ambiguous = discovery.resolveProject(projects, 'api-service');
      assert.strictEqual(ambiguous.status, 'ambiguous');
      assert.strictEqual(ambiguous.candidates.length, 2);
      assert.ok(ambiguous.clarificationPrompt?.includes('Multiple projects'));

      const unique = discovery.resolveProject(projects, 'payments-go');
      assert.strictEqual(unique.status, 'resolved');
      assert.strictEqual(unique.project?.name, 'payments-go');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('3. UniversalIDEDiscovery discovers editors safely and blocks command-injection paths', async () => {
    const ideDiscovery = new UniversalIDEDiscovery();
    const ides = await ideDiscovery.discoverInstalledIDEs(true);
    assert.ok(Array.isArray(ides));
    assert.ok(ides.some((i) => i.id === 'vscode' && i.name === 'Visual Studio Code'));
    assert.ok(ides.some((i) => i.id === 'pycharm' && i.name === 'PyCharm'));
    assert.ok(ides.some((i) => i.id === 'intellij' && i.name === 'IntelliJ IDEA'));

    const matched = await ideDiscovery.resolveIDE('Open in PyCharm');
    assert.strictEqual(matched?.id, 'pycharm');

    const badLaunch = await ideDiscovery.openProjectInIDE('C:\\temp\\bad&calc.exe', 'vscode');
    assert.strictEqual(badLaunch.success, false);
    assert.ok(/illegal|not found|does not exist/i.test(badLaunch.error || ''));
  });

  test('4. UniversalAnalysisEngine & UniversalPromptGenerator inspect real code and write project-specific prompts', async () => {
    const tmp = makeTempDir('trinex-analyze-');
    try {
      const projDir = path.join(tmp, 'shop-api');
      writeFileTree(projDir, {
        'package.json': JSON.stringify({
          name: 'shop-api',
          scripts: { test: 'node --test' },
          dependencies: {
            express: '4.19.0',
            jsonwebtoken: '9.0.2',
            zod: '3.23.0',
            prisma: '5.19.0'
          }
        }),
        'src/routes/orders.ts': [
          'import express from "express";',
          'const router = express.Router();',
          'const HARDCODED_API = "sk-live-secret-token-1234567890abcdef";',
          'router.get("/api/orders/:id", async (req, res) => {',
          '  const q = `SELECT * FROM orders WHERE id = ${req.params.id}`;',
          '  res.json({ q });',
          '});',
          'export default router;'
        ].join('\n'),
        'tests/orders.test.ts': 'import assert from "node:assert"; assert.ok(true);\n',
        'Dockerfile': 'FROM node:22-alpine\n'
      });

      const discovery = new ProjectDiscoveryEngine();
      const project = await discovery.buildProjectRecord({
        userId: 'user_bob',
        rootPath: projDir,
        source: 'manual'
      });

      const analyzer = new UniversalAnalysisEngine();
      const report = await analyzer.analyzeProject(project);

      assert.ok(report.technologies.some((t) => t.name === 'Express'));
      assert.ok(report.architecture.apiEndpoints.some((e) => e.includes('/api/orders/:id')));
      assert.ok(report.architecture.databaseIntegrations.some((d) => /ORM|Prisma|SQL/i.test(d)));
      assert.ok(report.findings.some((f) => f.severity === 'security_risk' && f.filePath.includes('orders.ts')));
      assert.ok(report.findings.some((f) => f.category === 'SQL Injection' || /SQL/i.test(f.title)));

      const promptGen = new UniversalPromptGenerator();
      const generated = promptGen.generatePrompt(project, report, {
        saveToProject: true,
        goalHint: 'Fix SQL injection and leaked secrets'
      });

      assert.ok(generated.savedPath && fs.existsSync(generated.savedPath));
      assert.ok(generated.markdown.includes('shop-api'));
      assert.ok(generated.markdown.includes('orders.ts'));
      assert.ok(generated.markdown.includes('String-interpolated SQL query detected'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('5. SafeAutonomousExecutor enforces approval, destructive gate, Git checkpointing, and allowlisted tests', async () => {
    const tmp = makeTempDir('trinex-exec-');
    try {
      const projDir = path.join(tmp, 'calc-node');
      writeFileTree(projDir, {
        'package.json': JSON.stringify({
          name: 'calc-node',
          type: 'module',
          scripts: { test: 'node --test test.mjs' }
        }),
        'index.mjs': 'export function add(a, b) { return a + b; }\n',
        'notes.txt': 'unrelated user note v1\n',
        'test.mjs': 'import test from "node:test"; import assert from "node:assert"; import { add } from "./index.mjs"; test("add", () => assert.strictEqual(add(2, 3), 5));\n'
      });

      // Initialize git repo and make unrelated dirty change to ensure it is preserved
      execFileSync('git', ['init'], { cwd: projDir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.email', 'ci@trinex.local'], { cwd: projDir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.name', 'TRINEX CI'], { cwd: projDir, stdio: 'ignore' });
      execFileSync('git', ['add', '.'], { cwd: projDir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'init'], { cwd: projDir, stdio: 'ignore' });
      fs.writeFileSync(path.join(projDir, 'notes.txt'), 'unrelated dirty change\n', 'utf8');

      const discovery = new ProjectDiscoveryEngine();
      const project = await discovery.buildProjectRecord({
        userId: 'user_exec',
        rootPath: projDir,
        source: 'manual'
      });

      const executor = new SafeAutonomousExecutor();

      // Must reject without approval
      await assert.rejects(
        executor.executeApprovedPlan({
          project,
          userId: 'user_exec',
          approved: false,
          edits: [{ relativePath: 'index.mjs', action: 'update', content: 'export const x = 1;', reason: 'test' }]
        }),
        /Explicit user approval is required/
      );

      // Must reject manifest/destructive edit without destructiveApproved
      await assert.rejects(
        executor.executeApprovedPlan({
          project,
          userId: 'user_exec',
          approved: true,
          destructiveApproved: false,
          edits: [{ relativePath: 'package.json', action: 'update', content: '{}', reason: 'update deps' }]
        }),
        /Additional explicit approval required/
      );

      // Must succeed when approved, preserve dirty unrelated edit, create git checkpoint, and pass tests
      const checkpoint = await executor.executeApprovedPlan({
        project,
        userId: 'user_exec',
        approved: true,
        edits: [
          {
            relativePath: 'index.mjs',
            action: 'update',
            content: 'export function add(a, b) { return Number(a) + Number(b); }\n',
            reason: 'Coerce inputs cleanly'
          }
        ],
        runTests: true,
        runBuildAndLint: false
      });

      assert.strictEqual(checkpoint.gitCheckpointCreated, true);
      assert.strictEqual(checkpoint.preservedUnrelatedChanges, true);
      assert.deepStrictEqual(checkpoint.modifiedFiles, ['index.mjs']);
      assert.strictEqual(fs.readFileSync(path.join(projDir, 'notes.txt'), 'utf8'), 'unrelated dirty change\n');
      assert.strictEqual(checkpoint.testResult.ran, true);
      assert.strictEqual(checkpoint.testResult.passed, true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('6. Multi-tenant isolation across TenantManager, DeviceRelayManager, and HTTP /api/v1/projects routes', async () => {
    const tmp = makeTempDir('trinex-tenant-');
    let server: http.Server | null = null;
    try {
      const storeDir = path.join(tmp, 'store');
      const aliceDir = path.join(tmp, 'alice-proj');
      writeFileTree(aliceDir, {
        'package.json': JSON.stringify({ name: 'alice-secret-crm', dependencies: { react: '19.0.0' } }),
        'src/App.tsx': 'export const App = () => null;\n'
      });

      const state = new AppState();
      state.persistence = new PersistenceManager(storeDir);
      state.tenantManager = new TenantManager(state.persistence);
      state.deviceRelayManager = new DeviceRelayManager();

      const app = express();
      app.use(express.json());
      app.use('/api/v1', authenticateRequest(), createProjectsRouter(state));

      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

      // Register Alice & Bob
      const regA = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice_eng', password: 'password123', role: 'operator' })
      });
      const jsonA = (await regA.json()) as any;
      assert.strictEqual(regA.status, 201);
      assert.ok(jsonA.token.startsWith('trinex_sess.'));

      const regB = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'bob_eng', password: 'password123', role: 'operator' })
      });
      const jsonB = (await regB.json()) as any;
      assert.strictEqual(regB.status, 201);

      // Alice registers a manual project
      const createProj = await fetch(`${baseUrl}/projects/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jsonA.token}`
        },
        body: JSON.stringify({ rootPath: aliceDir })
      });
      const projRes = (await createProj.json()) as any;
      assert.strictEqual(createProj.status, 201);
      const aliceProjectId = projRes.project.id;

      // Bob cannot see Alice's projects in list or access Alice's project analysis
      const bobList = await fetch(`${baseUrl}/projects`, {
        headers: { Authorization: `Bearer ${jsonB.token}` }
      });
      const bobListJson = (await bobList.json()) as any;
      assert.strictEqual(bobListJson.projects.length, 0);

      const bobAnalyzeAlice = await fetch(`${baseUrl}/projects/${aliceProjectId}/analyze`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jsonB.token}` }
      });
      assert.strictEqual(bobAnalyzeAlice.status, 404);

      // Device relay enforces tenant ownership on RPC responses
      const mockSocketAlice: any = {
        readyState: 1,
        sent: [] as string[],
        send(msg: string) {
          this.sent.push(msg);
        }
      };
      state.deviceRelayManager.registerConnection(jsonA.user.userId, 'dev_alice', mockSocketAlice);
      const rpcPromise = state.deviceRelayManager.dispatchToDevice(
        jsonA.user.userId,
        'dev_alice',
        'analyze_project',
        { projectId: aliceProjectId },
        2000
      );
      const sentPayload = JSON.parse(mockSocketAlice.sent[0]);
      const reqId = sentPayload.payload?.requestId;
      assert.ok(typeof reqId === 'string' && reqId.length > 0);
      // Bob attempting to settle Alice's RPC (even without spoofing userId) must be ignored
      const spoofed = state.deviceRelayManager.handleDeviceResponse(jsonB.user.userId, {
        type: 'device.rpc_response',
        requestId: reqId,
        success: true,
        result: { spoofed: true }
      });
      assert.strictEqual(spoofed, false);

      const legitimate = state.deviceRelayManager.handleDeviceResponse(jsonA.user.userId, {
        type: 'device.rpc_response',
        requestId: reqId,
        success: true,
        result: { ok: true }
      });
      assert.strictEqual(legitimate, true);
      assert.deepStrictEqual(await rpcPromise, { ok: true });
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('7. MissionPlanner handles universal English, Hindi & Hinglish engineering voice commands', async () => {
    const tmp = makeTempDir('trinex-plan-');
    try {
      const storeDir = path.join(tmp, 'store');
      const customProj = path.join(tmp, 'billing-fastapi');
      writeFileTree(customProj, {
        'requirements.txt': 'fastapi==0.115.0\n'
      });

      const state = new AppState();
      state.persistence = new PersistenceManager(storeDir);
      state.tenantManager = new TenantManager(state.persistence);
      const alice = state.tenantManager.registerUser('voice_user', 'secret123', 'operator');
      await state.tenantManager.registerManualProject(alice.user.userId, customProj);

      const planner = new MissionPlanner(state);

      const openPyCharm = await planner.plan('Open my billing-fastapi project in PyCharm', alice.user.userId);
      assert.strictEqual(openPyCharm.steps[0]?.toolId, 'developer.open_project_in_ide');
      assert.strictEqual(openPyCharm.steps[0]?.parameters.ideQuery, 'PyCharm');

      const findBugs = await planner.plan('Find all bugs in my billing-fastapi project', alice.user.userId);
      assert.strictEqual(findBugs.steps[0]?.toolId, 'developer.analyze_project');

      const genPrompt = await planner.plan('Generate a fixing prompt for billing-fastapi', alice.user.userId);
      assert.strictEqual(genPrompt.steps[0]?.toolId, 'developer.generate_fixing_prompt');

      const execPrompt = await planner.plan('Execute the approved fixing prompt', alice.user.userId);
      assert.strictEqual(execPrompt.steps[0]?.toolId, 'developer.execute_approved_prompt');
      assert.strictEqual(execPrompt.overallRiskLevel, 'HIGH');
      assert.strictEqual(execPrompt.steps[0]?.requiresConfirmation, true);

      const runTests = await planner.plan('billing-fastapi ke saare tests chalao', alice.user.userId);
      assert.strictEqual(runTests.steps[0]?.toolId, 'developer.run_project_tests');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

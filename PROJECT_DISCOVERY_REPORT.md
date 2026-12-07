# PROJECT DISCOVERY REPORT — TRINEX AI

**Generated:** 2026-12-07
**Workspace Root:** `d:\TRINEX`
**Git Branch / Baseline:** `main` (Checkpoint branch created: `audit-checkpoint-pre-fixes`)

---

## 1. Executive Summary

**TRINEX** (monorepo package name `deskpilot-ai@0.1.0`) is a voice-first, multi-tenant AI automation platform and universal autonomous software engineering agent targeting **Windows 10/11**, **macOS**, **Linux**, and **Browser/Cloud** environments. It combines:
- An **Express + WebSocket** backend orchestration API (`@deskpilot/api`)
- A **React 18 + Vite 6 + Tailwind CSS 3** web Command Center (`@deskpilot/web`)
- An **Electron 34** desktop shell (`@deskpilot/desktop`) with isolated preload IPC and local API process supervision
- Five specialized agent packages (`windows-agent`, `developer-agent`, `browser-agent`, `architect-agent`, `researcher-agent`)
- Seven shared core packages (`shared-types`, `permission-engine`, `tool-registry`, `secret-manager`, `context-graph`, `mission-engine`, `voice-engine`)

---

## 2. Technology Stack & Versions

| Layer | Technology / Package | Version / Target | Source |
|---|---|---|---|
| Runtime | Node.js ESM (`"type": "module"`) | Node 22+ (`Dockerfile`: `node:22-alpine`) | `package.json`, `Dockerfile` |
| Language | TypeScript | `^5.7.3` (`ES2022` / `NodeNext`, `strict: true`) | `tsconfig.base.json`, `package.json` |
| Backend API | Express, `ws`, `cors`, `dotenv`, `zod` | `express ^4.21.2`, `ws ^8.18.0`, `zod ^3.24.2` | `apps/api/package.json` |
| Frontend Web | React, React DOM, Vite, Tailwind CSS, Lucide | `react ^18.3.1`, `vite ^6.1.0`, `tailwindcss ^3.4.17`, `lucide-react ^0.475.0` | `apps/web/package.json` |
| Desktop Shell | Electron | `^34.2.0` (`ELECTRON_RUN_AS_NODE=1` API supervision) | `apps/desktop/package.json` |
| Persistence | Atomic JSON file store (`PersistenceManager`) | `deskpilot-store.json` (temp-file + rename) | `apps/api/src/persistence.ts` |
| Testing | Node built-in test runner (`node:test`) + `tsx` | `tsx ^4.19.2` (`unit/*.test.ts`, `acceptance/*.test.ts`) | `tests/package.json` |
| Deployment | Docker, Docker Compose, Render, Netlify | `Dockerfile`, `apps/web/Dockerfile`, `render.yaml`, `netlify.toml` | Root & `apps/web/` |

---

## 3. Monorepo Architecture & Modules

### 3.1 Applications (`apps/`)
1. **`apps/api` (`@deskpilot/api`)**
   - Entry point: `apps/api/src/index.ts` (loads `env.ts`, initializes `globalState`, `WebSocketManager`, HTTP server on `PORT || 4000`, `/api/v1` router, graceful shutdown).
   - Core state & orchestration: `state.ts`, `persistence.ts`, `planner.ts`, `websocket.ts`.
   - Middleware: `auth.ts`, `rate-limiter.ts`, `request-telemetry.ts`, `security-headers.ts`, `validation.ts`.
   - Services: `command-orchestrator.ts`, `device-relay.ts`, `tenant-manager.ts`, `voice-session-manager.ts`.
   - Voice providers:
     - STT (`src/voice/stt/`): `STTOrchestrator.ts`, `OpenRouterSTTProvider.ts`, `OpenAIWhisperProvider.ts`, `GeminiSTTProvider.ts`.
     - TTS (`src/voice/tts/`): `WindowsSAPIProvider.ts`, `OpenAITTSProvider.ts`, `ElevenLabsTTSProvider.ts`, `PlatformTTSStubs.ts`.
   - API Routes (`src/routes/`): `health.ts`, `commands.ts`, `apps.ts`, `missions.ts`, `tools.ts`, `permissions.ts`, `resources.ts`, `memory.ts`, `audit.ts`, `voice.ts`, `skills.ts`, `advisor.ts`, `projects.ts`.

2. **`apps/web` (`@deskpilot/web`)**
   - Entry point: `apps/web/src/main.tsx` -> `ErrorBoundary` -> `App.tsx`.
   - Components: `AiOrb.tsx`, `ErrorBoundary.tsx`, `Sidebar.tsx`, `TopHeader.tsx`, `VoiceStudioPanel.tsx`.
   - Hooks & Services: `hooks/useGlobalVoiceAgent.ts`, `services/AudioPlaybackManager.ts`, `services/VoiceCapabilities.ts`.
   - Views: `CommandCenter.tsx`, `MissionControl.tsx`, `DigitalWorldExplorer.tsx`, `SkillForge.tsx`, `PersonalBrain.tsx`, `MissionHistory.tsx`, `ProofOfWork.tsx`, `IntegrationsHub.tsx`, `Marketplace.tsx`, `SecurityCenter.tsx`, `Settings.tsx`.

3. **`apps/desktop` (`@deskpilot/desktop`)**
   - Entry point: `apps/desktop/src/main.ts`, `preload.ts`, `backend-launcher.ts`.
   - Features: Context-isolated `BrowserWindow`, `sandbox: true`, `nodeIntegration: false`, media origin permission gating, and `ELECTRON_RUN_AS_NODE=1` API lifecycle management with bounded auto-restart.

### 3.2 Agents (`agents/`)
- **`@deskpilot/windows-agent`**: `scanner.ts`, `launcher.ts`, `process-manager.ts`, `tools.ts` (app discovery, safe launch, process enumeration/focus/close, folder opening).
- **`@deskpilot/developer-agent`**: `tech-detector.ts`, `project-discovery.ts`, `ide-discovery.ts`, `analysis-engine.ts`, `prompt-generator.ts`, `execution-engine.ts`, `index.ts` (polyglot stack detection, workspace-bounded project discovery, IDE launch, static code/security analysis, prompt generation, Git-checkpointed execution).
- **`@deskpilot/browser-agent`**: `browser-controller.ts`, `job-applicator.ts`, `tools.ts`, `index.ts` (CDP + native shell URL navigation, DOM interaction, job search & auto-apply).
- **`@deskpilot/architect-agent`**: `market-analyzer.ts`, `code-evolver.ts`, `tools.ts`, `index.ts` (market readiness benchmarking and safe codebase evolution logging).
- **`@deskpilot/researcher-agent`**: `researcher.ts`, `tools.ts`, `index.ts` (topic/competitor research helpers).

### 3.3 Core Packages (`packages/`)
- **`@deskpilot/shared-types`**: Zod schemas & TypeScript contracts (`app-discovery`, `audit`, `command`, `context-graph`, `engineering`, `events`, `memory`, `mission`, `permission`, `secret`, `skill`, `tool`, `voice`).
- **`@deskpilot/permission-engine`**: Risk evaluation (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`), pre-authorized scopes, approval request tracking, Emergency STOP circuit breaker.
- **`@deskpilot/tool-registry`**: Schema-validated tool catalog with permission checks and bounded timeout execution.
- **`@deskpilot/secret-manager`**: Cryptographic random secret generation (`crypto.randomBytes`), atomic `.env` persistence (`0o600`), `.gitignore` verification, recursive log/object redaction.
- **`@deskpilot/context-graph`**: In-memory graph of nodes (apps, files, etc.) and edges with stale marking and search.
- **`@deskpilot/mission-engine`**: DAG mission planner/executor with step dependencies, parallel batching, approval pauses, and cancellation.
- **`@deskpilot/voice-engine`**: Multilingual English/Hindi/Hinglish command parser, intent normalizer, IANA timezone/greeting engine, URL validator, voice state machine, audio MIME normalization.

---

## 4. Environment Variables Referenced (No Secret Values Exposed)

- **Server & CORS:** `PORT`, `HOST`, `NODE_ENV`, `API_HOST`, `ALLOWED_ORIGINS`, `DATA_DIR`
- **Auth & Rate Limiting:** `AUTH_REQUIRED`, `TRINEX_API_TOKEN`, `TRINEX_OPERATOR_TOKEN`, `TRINEX_VIEWER_TOKEN`, `LOCAL_AGENT_AUTH_TOKEN`, `JWT_SECRET`, `SESSION_SECRET`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`, `RATE_LIMIT_DISABLED`, `ALLOW_LOAD_TEST_BYPASS`, `REDIS_REST_URL`, `REDIS_REST_TOKEN`
- **AI / STT / TTS:** `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_AUDIO_MODEL`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_STT_MODEL`, `GEMINI_API_KEY`, `GEMINI_STT_MODEL`, `ELEVENLABS_API_KEY`, `ELEVENLABS_TRINEX_VOICE_ID`, `ELEVENLABS_FEMALE_VOICE_ID`, `TRINEX_VOICE_ID`, `FEMALE_VOICE_ID`, `OPENAI_TTS_TRINEX_VOICE`, `OPENAI_TTS_FEMALE_VOICE`, `DESKPILOT_TTS_PROVIDER`
- **Frontend / Desktop:** `VITE_API_BASE`, `VITE_DEV_SERVER_URL`, `TRINEX_TRUSTED_APP_ORIGINS`, `TRINEX_PROJECT_DIR`, `DESKPILOT_PROJECT_DIR`

---

## 5. Baseline Verification Snapshot (Pre-Audit Edits)

- `npm run build`: **PASSED** (all 7 packages, 5 agents, `api`, `desktop`, `web` built cleanly; `apps/web` produced single `417.31 kB` JS bundle).
- `npm run lint` (`tsc -p tests/tsconfig.json --noEmit`): **PASSED**.
- `npm test`: **PASSED** (`88/88` tests across `19` suites in `@deskpilot/tests`; `@deskpilot/api` reported `0` tests).
- `npm audit --omit=dev`: **1 high severity vulnerability** (`zod <4.6.6`, GHSA-mrhx-c7xc-m3w5; fix requires major upgrade to `zod@4.x`). Dev dependencies also report `electron` / `extract-zip` advisories (`electron@34.2.0`).


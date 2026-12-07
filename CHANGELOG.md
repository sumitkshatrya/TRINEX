# Changelog

All notable changes to **TRINEX** (formerly DeskPilot AI) will be documented in this file.

## [0.3.0] - 2026-12-07 — End-to-End Technical Audit, Security Hardening, Performance & DevOps Fixes

### Security Fixes
- **Admin Privilege Escalation Prevention (`apps/api/src/routes/projects.ts`):** `POST /api/v1/auth/register` now rejects requests for `role: 'admin'` with HTTP `403` unless authenticated as an existing `admin`.
- **Least-Privilege Local Agent Token (`apps/api/src/middleware/auth.ts`):** Separated `LOCAL_AGENT_AUTH_TOKEN` from `TRINEX_API_TOKEN`; `LOCAL_AGENT_AUTH_TOKEN` now resolves to `role: 'operator'` (`method: 'device_token'`, `userId: 'local_agent'`) instead of `admin`.
- **Auth Route Reachability (`apps/api/src/middleware/auth.ts`, `apps/api/src/index.ts`):** Added `allowPublicAuth: true` default option to `authenticateRequest` so `/api/v1/auth/login` and `/api/v1/auth/register` remain accessible when `AUTH_REQUIRED=true`, while still parsing any supplied `Authorization` header for admin registration.
- **Prompt Approval Bypass Fix (`apps/api/src/routes/projects.ts`):** `POST /api/v1/projects/:id/execute` now returns `404` when a supplied `promptId` does not belong to the caller's project or does not exist, and `403` if unapproved.
- **Multi-Tenant Isolation (`apps/api/src/routes/commands.ts`, `voice.ts`, `websocket.ts`, `command-orchestrator.ts`):** Scoped `/commands/history`, `/commands/memory`, `/commands/:commandId/verify-client`, `/voice/*` routes, and targeted `WebSocketManager` broadcasts to the authenticated non-admin `userId`; enforced `requireRole('operator')` on state-mutating voice and device heartbeat endpoints.
- **Native Shell Injection Hardening (`agents/windows-agent/src/launcher.ts`, `process-manager.ts`, `agents/browser-agent/src/browser-controller.ts`, `apps/api/src/routes/apps.ts`):** Replaced string-interpolated `cmd.exe` `exec(...)` invocations with `execFileAsync('powershell.exe', [..., '-EncodedCommand', ...])` and `execFileAsync('tasklist.exe', ...)`, hardened `resolveSafeWebUrl`, and validated `args` against control characters in `POST /api/v1/apps/launch`.

### Performance, Persistence & Stability
- **Frontend Route Code-Splitting (`apps/web/src/App.tsx`):** Converted secondary views (`MissionControl`, `DigitalWorldExplorer`, `SkillForge`, `PersonalBrain`, `MissionHistory`, `ProofOfWork`, `IntegrationsHub`, `Marketplace`, `SecurityCenter`, `Settings`) to `React.lazy` + `<Suspense>` and removed a duplicate `fetchResources()` call on initial mount, reducing initial entry JS bundle size from `417.31 kB` (`112.12 kB` gzip) to `318.80 kB` (`93.15 kB` gzip).
- **HTTP TCP Backlog & Persistence (`apps/api/src/index.ts`, `persistence.ts`):** Configured `backlog: 2048`, `keepAliveTimeout: 65000`, and `headersTimeout: 66000` on `http.Server`; updated `PersistenceManager` to honor `process.env.DATA_DIR` and serialize compact JSON in production (`NODE_ENV=production`).
- **Bounded In-Memory Collections (`command-orchestrator.ts`, `packages/mission-engine/src/index.ts`, `packages/permission-engine/src/index.ts`):** Added cleanup pruning for expiring dedupe/URL navigation maps and capped retained completed missions and approval history at 500 entries.

### UI & DevOps Fixes
- **Frontend Deduplication & Bug Fixes (`DigitalWorldExplorer.tsx`, `MissionControl.tsx`):** Removed duplicate `explorerFetch` helper in favor of shared `apiFetch`, added `{}` JSON body to `POST /api/v1/projects/discover`, and hid the `Cancel Mission` button on already `failed` missions.
- **Container & Compose Fixes (`Dockerfile`, `apps/web/Dockerfile`, `docker-compose.yml`):** Added workspace package pre-build in `apps/web/Dockerfile`, `VITE_API_BASE` build argument wiring in `docker-compose.yml`, and `DATA_DIR=/app/apps/api/data` across container definitions.

### Verification & Documentation
- Added `tests/unit/security-and-isolation-regression.test.ts` (4 suites/tests), bringing total suite execution to 92 passing tests across 20 suites (`0` failed, `0` skipped).
- Added comprehensive audit deliverables (`COMPLETE_AUDIT_REPORT.md`, `BUG_TRACKER.md`, `SECURITY_AUDIT_REPORT.md`, `PERFORMANCE_REPORT.md`, `TESTING_REPORT.md`, `DEPLOYMENT_GUIDE.md`, `FINAL_PRODUCTION_READINESS_REPORT.md`).

## [0.2.0] - 2026-11-27 — TRINEX Rebranding & Intelligent Timezone Voice Agent

### Added & Changed
- **Complete Brand Identity Transformation:** Rebranded to **TRINEX** ("TRINEX is an intelligent AI-powered voice-first personal assistant and automation platform") across web UI, PWA manifest, favicon/icon, Electron desktop shell, API health metadata, and documentation while preserving backward-compatible internal `@deskpilot/*` package scopes and store schema.
- **Automatic Timezone Detection & Time-Based Greetings:** Browser IANA timezone detection (`Intl.DateTimeFormat`) with DST awareness, automatic/manual timezone override, configurable morning/afternoon/evening/night boundaries, and idempotent per-session greeting playback.
- **Voice & Personalization Settings:** Added speech speed, speech volume, voice output toggle, greeting toggles, and timezone override controls.

## [0.1.0] - 2026-11-18 — Foundation & Release 1 Vertical Slice

### Added
- **Monorepo Architecture:** npm workspaces with `@deskpilot/shared-types`, `@deskpilot/permission-engine`, `@deskpilot/tool-registry`, `@deskpilot/secret-manager`, `@deskpilot/context-graph`, `@deskpilot/mission-engine`, `@deskpilot/voice-engine`, `@deskpilot/windows-agent`, `@deskpilot/developer-agent`.
- **Windows Application Discovery:** Scanning Windows Start Menu shortcuts, Registry Uninstall keys, and PATH executables.
- **Windows Application Launcher:** Safe process spawning with window handle verification and PID confirmation.
- **Goal-to-Outcome Engine:** Multi-step mission planner with dependency resolution, retry policies, and cancellation.
- **Hinglish/Hindi Intent Interpreter:** Support for natural requests like "VS Code open karo" and "JWT secret generate karke env file mein save karo".
- **Signature AI Orb:** 11 visual states connected directly to real execution events.
- **Security Center:** Pre-authorization policies, emergency STOP button, and immutable audit logs.
- **Verifiable Proof of Work:** Execution evidence, tool calls tracking, and secret redaction filter.
- **Complete Test Suites:** Unit tests and acceptance scenarios AT-01 to AT-20.

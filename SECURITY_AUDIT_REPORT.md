# Security Audit Report (OWASP Review) — TRINEX (`deskpilot-ai`)

**Audit Date:** 2026-12-07  
**Scope:** Backend API (`apps/api`), Web UI (`apps/web`), Electron Desktop Shell (`apps/desktop`), Local Agents (`agents/*`), Core Packages (`packages/*`), Dependencies (`npm audit`).

---

## 1. Confirmed Security Vulnerabilities Fixed

| Finding | OWASP Category | Previous State | Implemented Remediation |
| :--- | :--- | :--- | :--- |
| **Unrestricted Admin Registration** (`apps/api/src/routes/projects.ts`) | A01 Broken Access Control | `POST /api/v1/auth/register` allowed any caller to register `role: 'admin'`. | Requests with `role === 'admin'` now return HTTP `403` unless `req.auth?.authenticated && req.auth.role === 'admin'`. |
| **`LOCAL_AGENT_AUTH_TOKEN` Over-Privilege** (`apps/api/src/middleware/auth.ts`) | A01 Broken Access Control | `LOCAL_AGENT_AUTH_TOKEN` could resolve as `admin`. | Separated cleanly from `TRINEX_API_TOKEN`; maps strictly to `role: 'operator'`, `userId: 'local_agent'`, `method: 'device_token'`. |
| **Auth Route Deadlock under `AUTH_REQUIRED=true`** (`apps/api/src/middleware/auth.ts`, `index.ts`) | A07 Identification & Authentication Failures | Enabling `AUTH_REQUIRED=true` blocked `POST /auth/login` and `POST /auth/register` with `401`. | Added `allowPublicAuth: true` (default) to `authenticateRequest` while validating any provided token header so admin provisioning still succeeds. |
| **Prompt Execution Approval Bypass** (`apps/api/src/routes/projects.ts`) | A04 Insecure Design / A01 | `POST /api/v1/projects/:id/execute` ignored unknown or cross-tenant `promptId` values if `approved: true` was set in the body. | Unknown or non-matching `promptId` returns `404`; unapproved `promptId` returns `403`. |
| **Cross-Tenant Data Access & Mutations** (`commands.ts`, `voice.ts`, `websocket.ts`, `command-orchestrator.ts`) | A01 Broken Access Control | Authenticated non-admin users could query other users' command history/memory, verify another user's command, alter another user's voice config, or receive targeted voice WebSocket broadcasts. | Enforced `req.auth.userId` scoping for non-admin callers on HTTP routes, `CommandOrchestrator`, and `WebSocketManager.broadcast`; added `requireRole('operator')` on `POST /devices/:id/heartbeat`, `PUT /voice/config`, `POST /voice/select`, `POST /voice/stop`, `POST /voice/speak`, and `POST /voice/transcribe-audio`. |
| **Shell Interpolation in OS Helpers** (`windows-agent/src/launcher.ts`, `process-manager.ts`, `browser-agent/src/browser-controller.ts`, `apps.ts`) | A03 Injection | PowerShell and `tasklist` calls used string-interpolated `cmd.exe` `exec(...)`; `POST /apps/launch` `args` lacked control-char checks. | Switched to `execFileAsync('powershell.exe', [..., '-EncodedCommand', ...])` and `execFileAsync('tasklist.exe', ...)`; hardened `resolveSafeWebUrl` against whitespace/quotes/control characters; added regex rejection for control chars in `args`. |
| **Silent Unauthenticated Production Startup** (`apps/api/src/index.ts`) | A05 Security Misconfiguration | API started cleanly in `NODE_ENV=production` even when `isAuthEnforced()` was `false`. | Emits explicit startup `[TRINEX Security Warning]` log if `NODE_ENV === 'production' && !isAuthEnforced()`. |

---

## 2. OWASP Control Checklist

| Control Area | Verification Result | Implementation Reference |
| :--- | :--- | :--- |
| **Token Verification** | Constant-time comparison (`crypto.timingSafeEqual`) + HMAC-SHA256 signed session/device tokens | `apps/api/src/middleware/auth.ts`, `apps/api/src/services/tenant-manager.ts` |
| **Password Hashing** | Per-user random salt with `crypto.scryptSync` and timing-safe verification | `apps/api/src/services/tenant-manager.ts` |
| **Security Headers** | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, restrictive CSP on API JSON responses | `apps/api/src/middleware/security-headers.ts` |
| **CORS** | Origin allowlist parsed from `ALLOWED_ORIGINS` (plus safe localhost fallback patterns) | `apps/api/src/index.ts` |
| **Rate Limiting** | Sliding window IP/route limiters (`X-Load-Test` header bypass blocked in `NODE_ENV=production`) | `apps/api/src/middleware/rate-limiter.ts` |
| **Input Validation** | Strict Zod schemas rejecting unknown fields (`validateBody`, `validateParams`) & regex ID checks | `apps/api/src/middleware/validation.ts`, routes |
| **Secret Redaction** | Automatic redaction in `SecretManager` and structured 500 handler masking stack traces in production | `packages/secret-manager/src/index.ts`, `apps/api/src/index.ts` |
| **Desktop Sandbox** | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, trusted media origin filter | `apps/desktop/src/main.ts` |

---

## 3. Dependency Vulnerability Scan (`npm audit`)

Executed `npm audit --json` across all workspace dependencies (`398` total packages: `120` prod, `279` dev, `98` optional):

- **Critical / Moderate / Low:** `0`
- **High:** `3` total (`1` production runtime dependency, `2` dev/desktop binary chain)
  1. **`zod` (`<4.6.6`, installed `3.24.2`)** — [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) (CVSS `7.5`, CWE-770: memory exhaustion when validating oversized constrained collections). Fix available: `zod@4.6.7` (**major breaking upgrade** `3.x -> 4.x`). Existing API routes already cap request body sizes (`10MB` max / smaller route limits) and explicit Zod `.max()` bounds; upgrading to `zod v4` requires dedicated schema compatibility migration.
  2. **`electron` (`<=42.11.15 || 43.0.0-alpha.1 - 43.0.0-beta.8`)** — Fix available: `electron@45.6.1` (major upgrade; dev/desktop shell only, excluded from Docker API/Web containers via `ELECTRON_SKIP_BINARY_DOWNLOAD=1`).
  3. **`extract-zip` (`<=2.0.1`)** — Transitive dependency of `electron` (GHSA-jmr9-qjv8-65gv, GHSA-7pqw-9j4j-h8q3, desktop dev packaging chain only).

---

## 4. Production Deployment Recommendations

- Set `AUTH_REQUIRED=true`, strong `TRINEX_API_TOKEN`, `SESSION_SECRET`, `JWT_SECRET`, and least-privilege `LOCAL_AGENT_AUTH_TOKEN` in Render/Docker production environments before public exposure.
- Plan a dedicated sprint for `zod` `3.x -> 4.6.7+` and `electron` `-> 45.6.1+` major dependency upgrades with full regression testing.

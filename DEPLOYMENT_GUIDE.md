# Deployment & DevOps Guide — TRINEX (`deskpilot-ai`)

---

## 1. Deployment Topologies

1. **Docker Compose (Self-Hosted / VPS):** Root `docker-compose.yml` builds `Dockerfile` (`@deskpilot/api` on port `4000`) and `apps/web/Dockerfile` (`@deskpilot/web` Nginx SPA on port `3000`).
2. **Cloud PaaS (Render API + Netlify Web):**
   - Backend API: `render.yaml` (`runtime: docker`, `./Dockerfile`, healthcheck `/api/v1/health/liveness`).
   - Frontend SPA: `netlify.toml` (`publish = "apps/web/dist"`, SPA catch-all rewrite `/* -> /index.html`).
3. **Desktop Application (Electron):** `@deskpilot/desktop` builds TypeScript in `apps/desktop/dist/` and spawns the local API inside Electron Node runtime (`ELECTRON_RUN_AS_NODE=1`).

---

## 2. Production Environment Variables Checklist

Refer to `.env.production.example` for full key names. Never commit real credentials or `.env` files.

### Mandatory Security & Persistence Variables (`@deskpilot/api`)
- `NODE_ENV=production`
- `PORT=4000` (or platform-injected `PORT`)
- `HOST=0.0.0.0`
- `DATA_DIR=/app/apps/api/data` (required in containers so `PersistenceManager` stores `deskpilot-store.json` inside the mounted persistent volume)
- `AUTH_REQUIRED=true` *(Critical: `render.yaml` does not enforce `AUTH_REQUIRED=true` by default; enable it in Render environment settings alongside `TRINEX_API_TOKEN` before exposing publicly)*
- `TRINEX_API_TOKEN` — strong high-entropy admin bearer token
- `LOCAL_AGENT_AUTH_TOKEN` — separate high-entropy token for paired local device relays (`operator` role only)
- `JWT_SECRET` & `SESSION_SECRET` — dedicated HMAC signing keys
- `ALLOWED_ORIGINS` — exact comma-separated frontend origins (e.g., `https://your-site.netlify.app,http://localhost:3000`)

### Build-Time Frontend Variable (`@deskpilot/web`)
- `VITE_API_BASE` — API origin URL baked at Vite build time (`netlify.toml` sets it in `[build].environment`; `docker-compose.yml` passes it via `build.args.VITE_API_BASE`). Do not pass it only as a container runtime env var for static Nginx images.

---

## 3. Container & Health Check Notes

- **API Container (`Dockerfile`):** Runs as non-root `node` user, installs only API/package workspaces (`ELECTRON_SKIP_BINARY_DOWNLOAD=1`), sets `ENV DATA_DIR=/app/apps/api/data`, mounts `/app/apps/api/data`, and checks `/api/v1/health/liveness` every `15s`.
- **Web Container (`apps/web/Dockerfile`):** Pre-builds `@deskpilot/shared-types` and `@deskpilot/voice-engine` before `npm --workspace=@deskpilot/web run build`, serving static gzip-ready assets via `nginx:alpine` on port `3000` with SPA fallback (`try_files $uri $uri/ /index.html`).
- **Render Persistent Disk Note:** `render.yaml` specifies `plan: free`, which has ephemeral container storage across redeploys unless attached to a Render Disk mounted at `/app/apps/api/data` with `DATA_DIR=/app/apps/api/data`.

---

## 4. Verification Before Release

```bash
# Build all packages, agents, API, desktop, and web bundle
npm run build

# Verify TypeScript checks across test suite
npm run lint

# Run all 92 tests across 20 suites
npm test
```

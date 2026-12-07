# TRINEX — Voice-First AI Platform & Universal Autonomous Engineering Agent

> **TRINEX** is a cross-platform, voice-first AI platform and universal software engineering agent built for **Windows 10/11**, **macOS**, **Linux**, and **Browser/Cloud** workflows.

**TRINEX** turns natural-language goals in **English**, **Hindi**, and **Hinglish** into verified, outcome-driven execution—combining hands-free desktop automation, multilingual speech interaction, multi-tenant cloud-to-local orchestration, and language-agnostic software engineering on any user-authorized codebase.

Instead of stopping at passive chat responses, TRINEX:
1. **Detects your local timezone** and delivers contextual session greetings automatically.
2. **Understands multilingual voice and text commands** (English, Hindi, Hinglish) with adaptive Voice Activity Detection (VAD) and resilient multi-provider STT/TTS fallbacks.
3. **Discovers authorized workspaces, projects, applications, and installed IDEs** dynamically without hardcoded project paths.
4. **Plans dependency-aware missions** with transparent risk levels and verifiable outcomes.
5. **Inspects polyglot codebases & generates grounded engineering prompts** backed by exact file paths and evidence.
6. **Enforces explicit human approval & Git checkpoints** before applying incremental edits or running build/test verification.
7. **Maintains immutable Proof-of-Work audit logs** with automated secret redaction and strict tenant isolation.

---

## Key Capabilities

- **Voice-First Multimodal Control:** Continuous hands-free microphone capture across desktop and mobile browsers, echo-safe playback lifecycle, Female and TRINEX voice profiles, and a 11-state interactive **AI Orb** (`Idle`, `Listening`, `Transcribing`, `Understanding`, `Planning`, `Awaiting Approval`, `Executing`, `Verifying`, `Completed`, `Failed`, `Offline`).
- **Universal Project & Stack Discovery:** Scans strictly user-authorized directories (including secondary and mounted drives), disambiguates identically named projects, and detects Frontend (`React`, `Next.js`, `Vue`, `Angular`, `Svelte`, `HTML/CSS/JS`), Backend (`Node.js`, `Express`, `NestJS`, `Python`, `Django`, `Flask`, `FastAPI`, `Java`, `Spring Boot`, `PHP`, `Laravel`, `Go`, `Rust`, `.NET`), Mobile (`Flutter`, `React Native`, `Android`, `iOS`), and Infrastructure/AI (`Docker`, `Kubernetes`, `AI/ML`, `Data Engineering`, `CLI`).
- **Universal IDE Integration:** Detects installed editors across platforms (`Visual Studio Code`, `Cursor`, `Visual Studio`, `IntelliJ IDEA`, `PyCharm`, `WebStorm`, `Android Studio`, and custom editors) and launches projects into your requested IDE safely.
- **Language-Aware Analysis & Grounded Fixing Prompts:** Inspects project architecture, API endpoints, authentication/authorization, database integrations, middleware, validation, error handling, tests, and static security issues, saving structured prompts under `.trinex/prompts/`.
- **Approval-Gated Autonomous Execution:** Creates non-destructive Git checkpoints preserving unrelated local changes, requires secondary confirmation for deletions, dependency manifests, migrations, or deployment configs, validates modified files, and runs allowlisted test/build/lint commands.
- **Multi-Tenant Cloud-to-Local Relay:** Isolates user accounts, workspaces, project registries, analysis reports, and authenticated local WebSocket device agents per user.
- **Skill Forge & Emergency STOP:** Converts verified workflows into reusable versioned skills and provides an instant **Emergency STOP** circuit-breaker that halts active execution immediately.

---

## Architecture & Monorepo Structure

```text
TRINEX/
│
├── apps/
│   ├── api/                 # Express + WebSocket backend, tenant/device relay, planner & voice API
│   ├── web/                 # React + Vite + Tailwind CSS Command Center & Digital World Explorer
│   └── desktop/             # Electron desktop shell with isolated preload IPC & local backend supervision
│
├── agents/
│   ├── windows-agent/       # Cross-platform app discovery, safe launcher & process controls
│   ├── developer-agent/     # Universal project/tech/IDE discovery, analyzer, prompt generator & safe executor
│   ├── browser-agent/       # URL validation & controlled browser automation tools
│   ├── architect-agent/     # System evolution & code inspection helpers
│   └── researcher-agent/    # Structured documentation & web research helpers
│
├── packages/
│   ├── shared-types/        # Zod schemas & TypeScript contracts for missions, engineering & permissions
│   ├── permission-engine/   # Risk evaluator (LOW / MEDIUM / HIGH / CRITICAL) & Emergency STOP
│   ├── tool-registry/       # Schema-validated tool catalog & bounded timeout runner
│   ├── secret-manager/      # Cryptographic secret generator, atomic .env updates & log redaction
│   ├── context-graph/       # Digital Context Graph model for apps, workspaces, processes & services
│   ├── mission-engine/      # Goal-to-Outcome planner, step state machine & dependency resolver
│   └── voice-engine/        # English, Hindi & Hinglish intent normalization and voice command parser
│
├── tests/
│   ├── unit/                # Unit & integration test suites (security, voice, planner, universal engineering)
│   └── acceptance/          # End-to-end acceptance scenarios (AT-01 to AT-20)
│
└── docs/                    # Architecture, API, security, setup, performance & audit specifications
```

---

## Getting Started

### Prerequisites
- **Node.js:** v20+
- **npm:** v10+
- **Supported Platforms:** Windows 10/11, macOS, Linux, or modern Chromium/Safari browsers for cloud dashboard access

### Installation
```bash
# Clone the TRINEX repository
git clone https://github.com/sumitkshatrya/TRINEX.git
cd TRINEX

# Install workspace dependencies
npm install

# Build all packages, agents, backend API, desktop shell, and web frontend
npm run build
```

### Running Locally
```bash
# 1. Start the Backend API (http://localhost:4000)
npm run start:api

# 2. Start the Web Dashboard (http://localhost:5173)
npm run start:web

# 3. Launch the Electron Desktop App
npm run start:desktop
```

---

## Verification & Testing
```bash
# Typecheck test suite
npm run lint

# Run all unit, integration, regression, and acceptance test suites (92 tests across 20 suites)
npm test

# Run local HTTP load benchmark (requires compiled API build)
npm run build && npx tsx scripts/load-test.ts
```

---

## Production Configuration & Security Hardening

Before exposing `@deskpilot/api` beyond localhost:
1. Set `AUTH_REQUIRED=true` and configure a high-entropy `TRINEX_API_TOKEN` (and optionally `LOCAL_AGENT_AUTH_TOKEN`, which grants least-privilege `operator` device scope rather than `admin`).
2. Set `DATA_DIR` (e.g., `/app/apps/api/data` in Docker) so `PersistenceManager` stores `deskpilot-store.json` on your mounted persistent volume.
3. Configure strict `ALLOWED_ORIGINS` for your frontend origin(s) and set `NODE_ENV=production`.
4. See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) and [SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md) for container, Render/Netlify, and scaling details.

---

## Security & Privacy Guarantees
- **Tenant & Workspace Isolation:** Users only access their own accounts, registered local devices, authorized workspace directories, analysis reports, and fixing prompts. Bare filesystem roots (`/`, `C:\`) are blocked from scanning.
- **No Unsolicited Source Upload:** Local repository inspection and prompt generation run locally; cloud operations remain scoped to explicit user requests.
- **Zero Raw Secrets in Logs:** Secrets are generated locally with high-entropy randomness, written atomically, and stripped from logs and error messages via automated redaction.
- **Approval Gates & Safe Execution:** Arbitrary shell execution is disallowed; tools validate parameters with Zod schemas, reject shell meta-characters and path-traversal escapes, and require human confirmation for high-risk or destructive changes.

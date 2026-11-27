# TRINEX — Intelligent Voice-First AI Assistant & Automation Platform

> **TRINEX is an intelligent AI-powered voice-first personal assistant and automation platform for Windows 11, Web & Cross-Device.**

**TRINEX AI** acts as a voice-first AI personal assistant, digital environment navigator, and autonomous execution platform.

Instead of answering user questions with passive chat messages, TRINEX:
1. **Automatically detects your local timezone** and greets you contextually (morning, afternoon, evening, night) once per session.
2. **Understands natural-language goals** in Hindi, Hinglish, and English via continuous hands-free voice or text.
3. **Discovers your digital environment** dynamically (Windows applications, processes, files, projects, repositories, services).
4. **Prepares dependency-aware execution plans** with verifiable outcomes.
5. **Enforces risk-based permissions** and interactive confirmation for sensitive operations.
6. **Executes authorized tools safely** and **verifies actual real-world outcomes**.
7. **Produces immutable Proof-of-Work evidence** and converts successful workflows into reusable skills.

*(Note: Internal workspace packages remain scoped under `@deskpilot/*` and local persistence uses `data/deskpilot-store.json` for seamless backward compatibility with existing installations.)*

---

## 🌟 Key Differentiators

- **Digital Context Graph:** Permission-aware, structured model of installed applications, running processes, Git workspaces, and services.
- **Goal-to-Outcome Engine:** Turns goals into multi-step missions with dependencies, pause/resume, retry policies, and emergency cancellation.
- **Skill Forge:** Dynamic workflow creator from plain language with risk assessment, sandboxed test execution, and versioning.
- **Verifiable Proof of Work:** Transparent action logs, tool invocations, and window handle detection with automated secret redaction.
- **Emergency STOP:** Instant hardware-level software circuit-breaker that immediately intercepts and aborts all agent actions.
- **Signature AI Orb:** 11 distinct real visual system states (Idle, Listening, Transcribing, Understanding, Planning, Awaiting Approval, Executing, Verifying, Completed, Failed, Offline).

---

## 🏗️ Architecture & Monorepo Structure

```
deskpilot-ai/
│
├── apps/
│   ├── api/          # Express + WebSockets + Zod API backend & Intent Orchestrator
│   ├── web/          # React + Vite + Tailwind CSS + Lucide frontend dashboard
│   └── desktop/      # Electron desktop shell with secure IPC context isolation
│
├── agents/
│   ├── windows-agent/   # Windows UI Automation, application scanner, process manager, launcher
│   └── developer-agent/ # Safe project inspection, extension verification, secret tools
│
├── packages/
│   ├── shared-types/      # Zod schemas & TypeScript types for missions, tools, permissions
│   ├── permission-engine/ # Risk evaluator (LOW/MED/HIGH/CRITICAL) & emergency circuit-breaker
│   ├── tool-registry/     # Typed tool catalog, parameter validator & timeout runner
│   ├── secret-manager/    # Crypto entropy generator (crypto.randomBytes), atomic .env writes, redaction
│   ├── context-graph/     # Digital Context Graph nodes, edges, search & staleness tracking
│   ├── mission-engine/    # Goal-to-Outcome planner, step pipeline, dependency resolver
│   └── voice-engine/      # Multilingual speech engine (Hindi, Hinglish, English)
│
├── tests/
│   ├── unit/         # Unit test suites for permissions, secrets, context, planner
│   └── acceptance/   # Mandatory acceptance tests (AT-01 to AT-20)
│
└── docs/             # Complete system architecture, security, API & testing specifications
```

---

## 🚀 Getting Started

### Prerequisites
- **Node.js:** v20+ (tested on Node.js v24.15.0)
- **npm:** v10+ (tested on npm 11.12.1)
- **OS:** Windows 10/11 (64-bit)
- **Visual Studio Code:** (Optional, auto-discovered for developer workflows)

### Installation
```bash
# Clone the repository
git clone https://github.com/skumar/deskpilot-ai.git
cd deskpilot-ai

# Install all workspace dependencies
npm install

# Build all packages
npm run build
```

### Running Locally
```bash
# 1. Start the Backend API (Port 4000)
npm run start:api

# 2. Start the Web Dashboard (Port 5173)
npm run start:web

# 3. (Optional) Launch the Electron Desktop Shell
npm run start:desktop
```

---

## 🧪 Automated Testing
```bash
# Run unit & acceptance test suites
npm --workspace=@deskpilot/tests run test:native
```

---

## 🛡️ Security Guarantees
- **Least Privilege:** Applications never run with unnecessary Administrator privileges.
- **Zero Raw Secrets in LLM Context:** Cryptographic secrets are generated locally and written atomically; logs and outputs are scrubbed by an automated redaction filter.
- **No Blind Shells:** Arbitrary shell execution is forbidden; all operations execute through typed schemas in the Tool Registry.
- **Path Traversal & Injection Defense:** Executable paths are strictly sanitized against shell meta-characters.

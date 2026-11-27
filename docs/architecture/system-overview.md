# TRINEX AI — System Architecture Overview

TRINEX (formerly DeskPilot AI) is built as a modular monorepo that separates UI, API orchestration, specialized agents, and domain engines.

## High-Level Component Topology

```mermaid
graph TD
    User["User (Voice / Text)"] --> Web["Web Dashboard (React + Vite)"]
    User --> Electron["Desktop Shell (Electron)"]
    Web & Electron --> API["TRINEX API Server (Node.js + Express)"]
    API --> Intent["Intent Interpreter (Hinglish / English / Hindi)"]
    Intent --> Planner["Mission Planner"]
    Planner --> MissionEngine["Mission Engine"]
    MissionEngine --> PermEngine["Permission Engine & Risk Evaluator"]
    PermEngine --> ToolRegistry["Typed Tool Registry"]
    ToolRegistry --> WinAgent["Windows Agent (Local Automation)"]
    ToolRegistry --> DevAgent["Developer Agent"]
    ToolRegistry --> SecManager["Secret Manager (Crypto + Redaction)"]
    WinAgent --> OS["Windows 11 OS (Process / Window Handles)"]
    API --> ContextGraph["Digital Context Graph"]
```

## Core Subsystems
1. **Frontend (`apps/web`):** Minimalist, futuristic UI with Apple-inspired ergonomics, Tailwind CSS, Lucide icons, and the animated 11-state AI Orb.
2. **Desktop Shell (`apps/desktop`):** Electron container with `contextIsolation: true`, `nodeIntegration: false`, and restricted IPC.
3. **API Orchestrator (`apps/api`):** Versioned REST routes (`/api/v1/*`) and WebSockets (`/ws`) for real-time mission timeline streaming.
4. **Specialist Agents (`agents/*`):** Modular agents with strict responsibility boundaries (Windows local execution, Developer studio).
5. **Security & Shared Engines (`packages/*`):** Zero-leakage secret management, Digital Context Graph, typed tools, and permission enforcement.

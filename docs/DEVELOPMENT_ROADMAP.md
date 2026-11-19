# DeskPilot AI (TRINEX) — Continuous Development Roadmap

**Status:** Active Implementation  
**Lead:** Autonomous Senior Software Architect  
**Branded AI Agent:** **TRINEX**

---

## Priority 0 (P0): Critical Core Infrastructure & Bug Fixes [COMPLETED]

- [x] **Eliminate Electron Chromium Upload Error:**
  - Resolved `[ERROR:chunked_data_pipe_upload_data_stream.cc(217)] OnSizeReceived failed with Error: -2`.
  - Replaced browser `webkitSpeechRecognition` inside Electron with local `MediaRecorder` + backend OpenRouter audio transcription.
- [x] **Voice Engine Natural Language Integration:**
  - Integrated OpenRouter Gemini 2.5 Flash audio transcription (`google/gemini-2.5-flash`).
  - Added real-time Voice Activity Detection (VAD) with silence detection (~1.8s) for hands-free speech input.
  - Implemented automatic execution trigger upon speech completion.
- [x] **Voice Agent Identity (TRINEX):**
  - Standardized unique wake word & agent identity **TRINEX** across voice engine, intent normalizer, prompt planner, and UI badges.
- [x] **Mission History Management:**
  - Added `DELETE /api/v1/missions/:id` and `DELETE /api/v1/missions` API endpoints.
  - Implemented `missions.delete_mission` and `missions.clear_all` tools in `ToolRegistry`.
  - Added individual and bulk delete buttons in `MissionControl.tsx`, `MissionHistory.tsx`, and `CommandCenter.tsx`.

---

## Priority 1 (P1): Skills Engine, Persistence & View Wiring [IN PROGRESS]

- [x] **Audit & Documentation:**
  - Create `docs/AUTONOMOUS_AUDIT.md`.
  - Create `docs/DEVELOPMENT_ROADMAP.md`.
  - Create `docs/IMPLEMENTATION_PROGRESS.md`.
- [ ] **Backend Skills Orchestration API:**
  - Create `apps/api/src/routes/skills.ts` with REST endpoints:
    - `GET /api/v1/skills`: Enumerate active, system, and user-crafted composite skills.
    - `POST /api/v1/skills`: Validate and save new skill definitions.
    - `POST /api/v1/skills/:id/run`: Trigger execution of a composite skill via `MissionEngine`.
    - `DELETE /api/v1/skills/:id`: Delete a user-crafted skill.
  - Register composite skills dynamically into `ToolRegistry` as executable tools (`skill.<id>`).
  - Enable TRINEX to execute custom skills via voice commands (e.g., *"Trinex, run bootstrap skill"*).
- [ ] **SkillForge Frontend Evolution:**
  - Connect `SkillForge.tsx` to the live backend API.
  - Replace mock `setTimeout` skill generation with real backend generation & storage.
  - Add "Run Skill" interactive button that triggers execution and displays mission execution status.
  - Add "Delete Skill" capability.
- [ ] **Persistent Storage Layer for Missions, Memories & Skills:**
  - Implement file-backed JSON/SQLite database storage (`data/store.json` / `data/deskpilot.sqlite`).
  - Automatically hydrate `MissionEngine`, `MemoryEntries`, and `Skills` upon API startup.
  - Persist updates on mission creation, completion, deletion, and memory curation.
- [ ] **Marketplace & Integrations Hub Wiring:**
  - Connect `Marketplace.tsx` "Install Skill" button to save skills to backend library.
  - Wire `IntegrationsHub.tsx` with live health-check probes for local Windows tools, VS Code, and Git.
- [ ] **Windows 11 App Execution Alias Resiliency:**
  - Update `WindowsLauncher` and `WindowsProcessManager` to handle packaged Windows Store apps (Notepad, Calculator, Windows Terminal) with process name aliases and decoupled window verification.

---

## Priority 2 (P2): Advanced Automation & Context Intelligence

- [ ] **Context Graph Real-Time Expansion:**
  - Dynamically attach open window handles, recent files, and git branch state to the context graph.
  - Provide TRINEX with real-time awareness of active IDE files and error outputs.
- [ ] **Multi-Agent Collaboration Protocols:**
  - Allow `WindowsAgent` and `DeveloperAgent` to exchange diagnostic artifacts during automated debugging sessions.
- [ ] **Voice Synthesis (TTS) Response Audio:**
  - Return synthesized voice responses from TRINEX upon mission completion using ElevenLabs or OpenRouter TTS.

---

## Priority 3 (P3): Enterprise Readiness & Distribution

- [ ] **Production Electron Packaging:**
  - Configure `electron-builder` with Windows code signing, auto-updates, and MSIX installer bundles.
- [ ] **Role-Based Access Control (RBAC):**
  - Implement enterprise admin profiles with immutable security policy locks.

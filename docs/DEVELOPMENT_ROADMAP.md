# DeskPilot AI — Strategic Development Roadmap

**Target Standard:** Commercial Frontier Autonomous AI Operating System (2026)  
**Priority Hierarchy:** P0 (Critical/Blocker) → P1 (Core Functionality) → P2 (Enhancements) → P3 (Future Frontier)

---

## P0: Critical Infrastructure, Hands-Free Voice & System Navigation (Completed)

- [x] **Continuous Hands-Free Voice Engine (TRINEX):**
  - Implement resilient auto-reconnecting `SpeechRecognition` loop handling silence drops.
  - Multi-gesture audio context unlock (`click`, `keydown`, `mousemove`, `touchstart`).
  - Graceful audio slice transcription fallback preventing HTTP 400 exceptions.
- [x] **Direct Windows Folder Explorer Launch:**
  - Create dedicated `windows.open_folder` tool in `@deskpilot/windows-agent`.
  - Natural language parsing for *"mera es project ka folder open karo"*, *"is project ka folder kholo"*, *"folder open karo"* (defaults to `D:\DESKPILOT AI` in Windows File Explorer).
- [x] **Zero-Leakage Security Boundary:**
  - Mask secrets in logs, terminal output, and audit trails.
  - Reject shell injection meta-characters on all execution paths.

---

## P1: Multi-Agent Swarm, Web Autofill & Market Intelligence (Completed)

- [x] **Specialist Agent Expansion:**
  - `@deskpilot/browser-agent`: Native Chrome DevTools Protocol (CDP) WebSocket automation, job search on Wellfound, LinkedIn, Indeed, and universal web clicking/typing.
  - `@deskpilot/architect-agent`: Full codebase inspection, 2026 market demand benchmarking, and autonomous code evolution.
  - `@deskpilot/researcher-agent`: Market trend queries, competitor benchmarks, and tech intelligence.
- [x] **Advisor & Market Demand API:**
  - `GET /api/v1/advisor/analyze`: Real-time market benchmark and gap analysis against Devin, Claude Code, Cursor, Adept, and MultiOn.
  - `POST /api/v1/advisor/evolve`: Autonomous implementation and registration of high-demand capabilities.
  - Natural language planning for *"pura project read karo aur market demand batao"* and *"project me market demand features add karo"*.
- [x] **Interactive Command Center Quick Chips:**
  - Instant one-click triggers for Project Folder, Market Demand Analysis, Job Searching, and VS Code.

---

## P2: Local-First Privacy & Multi-Modal Screen Vision (In Progress)

- [ ] **Native Local LLM Integration (Ollama / vLLM):**
  - Add `http://localhost:11434` Ollama provider endpoint into `MissionPlanner` for complete zero-cost offline planning.
- [ ] **On-Device Whisper STT (Sherpa-ONNX / Whisper.cpp):**
  - Embed small quantized Whisper model locally in desktop runtime for zero-cloud latency speech recognition.
- [ ] **Multimodal Visual Screen Grounder (OmniParser / Florence-2):**
  - Screen coordinate detection allowing TRINEX to click and operate desktop software without accessibility APIs.

---

## P3: Autonomous Proactive Workflows & Background Daemon (Future)

- [ ] **Background Scheduled Automation:**
  - Recurring scheduled cron tasks (e.g. morning inbox/calendar summarization, nightly test runs).
- [ ] **Distributed Agent Board (Swarm Pub/Sub):**
  - Inter-agent real-time messaging bus with token budgeting and shared memory cache.
- [ ] **Cross-Platform macOS & Linux Support:**
  - Abstract Windows launcher into pluggable OS adapter for Linux (xdg-open, systemd) and macOS (open, AppleScript).

# Changelog

All notable changes to **TRINEX** (formerly DeskPilot AI) will be documented in this file.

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

# Changelog

All notable changes to **DeskPilot AI** will be documented in this file.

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

# Acceptance Test Matrix (AT-01 to AT-20)

| ID | Description | Automated Suite | Status | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **AT-01** | Application discovery from Windows Start Menu, Registry, and PATH | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | Discovered installed apps with names, paths, and sources |
| **AT-02** | Real application launch (VS Code) with process verification | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | Process spawned, window handle verified, PID returned |
| **AT-03** | Hinglish/Hindi natural language intent understanding | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | "VS Code open karo" parsed to `{ action: 'launch', target: 'vs code' }` |
| **AT-04** | Multi-step mission planning with dependencies | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | Decomposed into discover & launch steps with prerequisite checks |
| **AT-05** | Approval flow pauses execution on high-risk actions | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | High-risk step halted at `awaiting_approval` until human confirmation |
| **AT-06** | Read-only project inspection without modification | `tests/unit/developer-agent.test.ts` | **PASSED** | Workspace parsed without file mutation |
| **AT-08** | VS Code extension publisher verification before install | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | Verified publisher identity (`dbaeumer`) vs community unverified |
| **AT-09** | Cryptographic secret generation and safe atomic storage | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | 256-bit entropy generated, raw secret never leaked to logs |
| **AT-14** | Simulated tool failure diagnosis and recovery | `tests/unit/mission-engine.test.ts` | **PASSED** | Error boundary captures failure stack and returns sanitized report |
| **AT-15** | Active mission cancellation | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | Execution halted, status marked `cancelled` |
| **AT-16** | Personal Brain user memory controls (CRUD) | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | Memory entries added, inspected, filtered, and deleted |
| **AT-19** | Security boundary enforcement | `tests/acceptance/acceptance-scenarios.test.ts` | **PASSED** | Command injection operators blocked in executable launcher |

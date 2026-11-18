# DeskPilot AI — REST API Reference

Base URL: `http://localhost:4000/api/v1`

## Health & Diagnostics
- `GET /health`: Returns server status, uptime, emergency stop state, and tool count.

## Applications & Processes
- `GET /apps`: Discovers installed Windows applications across Start Menu, Registry, and PATH.
- `GET /apps/search?q={query}`: Searches discovered applications.
- `GET /apps/processes`: Lists running processes with memory and window titles.
- `POST /apps/launch`: Safely launches verified application and verifies outcome.
  - Body: `{ "appNameOrPath": "Visual Studio Code", "args": [] }`

## Missions (Goal-to-Outcome)
- `GET /missions`: Lists all active and past missions.
- `POST /missions`: Creates a new mission from natural language prompt.
  - Body: `{ "prompt": "VS Code open karo", "autoStart": true }`
- `GET /missions/:id`: Retrieves mission state, steps, and verification details.
- `POST /missions/:id/run`: Starts or resumes execution of a planned mission.
- `POST /missions/:id/cancel`: Cancels an active mission.
- `POST /missions/:id/approve`: Approves a pending step paused by risk control.
  - Body: `{ "stepId": "step_id" }`
- `GET /missions/:id/evidence`: Returns sanitized proof-of-work evidence.

## Tools & Execution
- `GET /tools`: Lists all registered tools and their schemas.
- `POST /tools/:id/execute`: Directly executes a tool with permission evaluation.

## Security & Permissions
- `GET /permissions`: Retrieves pre-authorized scopes and emergency stop status.
- `POST /permissions/emergency-stop`: Instantly halts all agent actions.
- `POST /permissions/emergency-stop/reset`: Resets emergency stop circuit breaker.
- `POST /permissions/pre-authorize`: Toggles pre-authorization for a scope.

## Memory & Personal Brain
- `GET /memory`: Lists user-approved memories.
- `POST /memory`: Adds a new approved memory entry.
- `DELETE /memory/:id`: Deletes a memory entry.

## Audit Trail
- `GET /audit`: Returns immutable security audit logs with redacted secrets.

# DeskPilot AI — Security Model

DeskPilot AI is built upon zero-trust local boundaries and defense-in-depth principles.

## 1. Least Privilege
- The backend and local agent execute with standard user privileges.
- High-risk operations (e.g., file deletion, database drops) are never pre-authorized.

## 2. Hardened Tool Registry
- Arbitrary command execution is impossible. Every operation is encapsulated in a registered tool with typed parameters.
- Tools enforce execution timeouts (default 30s) and error boundaries.

## 3. Cryptographic Secret Isolation
- High-entropy secrets are generated using `crypto.randomBytes`.
- Raw secrets are never sent to the LLM or stored in graph metadata.
- All logs, WebSocket broadcasts, and outputs pass through an automated redaction filter.

## 4. Emergency Circuit Breaker
- An instantaneous hardware/software circuit breaker halts all queued and running actions.

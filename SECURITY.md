# Security Policy

## Core Security Tenets

1. **Least Privilege by Default:** DeskPilot AI never runs with elevated Administrator privileges unless explicitly required for a specific, audited system diagnostic.
2. **Typed Tool Registry Enforcement:** The LLM or Intent Interpreter has zero access to raw shell execution. Every action must map to a registered tool with strict Zod parameter validation.
3. **Risk-Based Human-in-the-Loop:** High and Critical risk actions (e.g. data deletion, system modifications, secret writes) pause execution and demand explicit confirmation.
4. **Secret Protection & Redaction:** All cryptographic keys generated via `SecretManager` use `crypto.randomBytes`. Raw secrets are never reflected in LLM prompts, WebSocket events, or audit logs.
5. **Circuit-Breaker Emergency STOP:** Users can halt all agent operations with a single click, instantly terminating active processes and refusing queued tool invocations.

## Reporting a Vulnerability

If you discover a security vulnerability in DeskPilot AI, please email the security team directly at `security@deskpilot.local`. Do not create public issues for unpatched vulnerabilities.

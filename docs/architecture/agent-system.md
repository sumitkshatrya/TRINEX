# DeskPilot AI — Multi-Agent Architecture

DeskPilot uses specialized agents to prevent monolithic fragility and enforce clear responsibility boundaries.

## Registered Specialist Agents

1. **Windows Local Agent (`agents/windows-agent`):**
   - Application Discovery (Start Menu shortcuts, Registry Uninstall keys, PATH commands)
   - Process Table Inspection & Window Handle Focus
   - Safe Application Launch with Process Verification Loop

2. **Developer Agent (`agents/developer-agent`):**
   - Safe, read-only project workspace analysis
   - VS Code extension publisher reputation verification (AT-08)
   - Cryptographic secret generation and `.env` atomic persistence

3. **Security & Redaction Engine (`packages/secret-manager`):**
   - High-entropy cryptographic generation (`crypto.randomBytes`)
   - Automatic log redaction (JWTs, MongoDB URIs, Bearer tokens, secrets)
   - GitIgnore verification to prevent committed secrets

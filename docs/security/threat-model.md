# DeskPilot AI — Threat Model

## 1. Prompt Injection & Untrusted Instructions
- **Threat:** External text (e.g. from a website or untrusted README) tries to instruct the agent to run malicious shell commands.
- **Mitigation:** The system never allows prompt outputs to directly invoke shell strings. Tool execution is constrained to registered tools, whose schemas reject unvalidated inputs. High-risk actions demand interactive confirmation.

## 2. Command & Path Traversal Injection
- **Threat:** Malicious inputs like `calc.exe & whoami` or `../../windows/system32/cmd.exe`.
- **Mitigation:** The Windows launcher strictly sanitizes paths, forbids shell meta-characters (`&`, `|`, `;`, `>`, `<`, `$`), validates that the file exists on disk, and enforces authorized extensions (`.exe`, `.cmd`, `.bat`, `.lnk`).

## 3. Secret Leakage
- **Threat:** Generated JWTs, API tokens, or MongoDB passwords leaking into logs or LLM context.
- **Mitigation:** Generated secrets are stored in a redaction lookup set. All logs, exceptions, and UI messages pass through `SecretManager.redact()`.

## 4. Compromised Imported Skills
- **Threat:** A community skill attempts to perform unauthorized file deletion.
- **Mitigation:** All imported skills start in `draft` mode and are subjected to static risk analysis and permission audits before activation.

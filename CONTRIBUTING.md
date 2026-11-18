# Contributing to DeskPilot AI

Thank you for contributing to DeskPilot AI!

## Engineering Guidelines

1. **Strict TypeScript:** Always compile in strict mode with no implicit `any`.
2. **Typed Tools Only:** Never invoke raw shell commands from UI components or LLM outputs. Every capability must be registered as a typed tool in `@deskpilot/tool-registry`.
3. **Redact Secrets:** Never log raw credentials, JWTs, or passwords. Always pass strings through `SecretManager.redact()`.
4. **Verified Outcomes:** Every tool execution must return verification details (`verified: boolean`).
5. **Run Tests:** Ensure all unit and acceptance tests pass (`npm --workspace=@deskpilot/tests run test:native`) before submitting pull requests.

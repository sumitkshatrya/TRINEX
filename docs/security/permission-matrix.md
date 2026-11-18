# Risk & Permission Matrix

| Risk Level | Description | Example Tools | Pre-Authorization Allowed? | Interactive Confirmation Required? |
| :--- | :--- | :--- | :--- | :--- |
| **LOW** | Read-only inspection, diagnostics, application launch | `windows.discover_apps`, `windows.launch_app`, `developer.inspect_project`, `windows.list_processes` | Yes (Default enabled) | No (if pre-authorized) |
| **MEDIUM** | Project file modification, secret generation, process close | `security.generate_secret`, `windows.close_app`, `skills:create` | Yes (User configurable) | Yes (if not pre-authorized) |
| **HIGH** | File deletion, system command, publishing, sending messages | `files:delete`, `system:command`, `secrets:write` | No | **Strictly Mandatory** |
| **CRITICAL** | Financial transactions, irreversible credential destructions | Destructive database drops | No | **Strictly Mandatory + Dual Check** |

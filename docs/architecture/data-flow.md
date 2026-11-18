# DeskPilot AI — Execution Data Flow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Web as Web Dashboard / Electron
    participant API as DeskPilot API (/api/v1)
    participant Planner as Intent & Mission Planner
    participant Engine as Mission Engine
    participant Perm as Permission Engine
    participant Registry as Tool Registry
    participant Agent as Windows / Developer Agent
    participant OS as Windows 11 OS

    User->>Web: "VS Code open karo"
    Web->>API: POST /api/v1/missions
    API->>Planner: Interpret Intent & Language
    Planner->>Engine: Create Mission (Discover -> Launch)
    Engine->>Web: WebSocket: mission.created
    Engine->>Perm: Evaluate Step 1 (apps:discover)
    Perm-->>Engine: Granted (Pre-Authorized LOW Risk)
    Engine->>Registry: Execute 'windows.discover_apps'
    Registry->>Agent: Scan Start Menu & Registry
    Agent->>OS: Query shortcuts & uninstall keys
    OS-->>Agent: Discovered Apps
    Agent-->>Registry: Output & Evidence
    Registry-->>Engine: Step 1 Complete (Found VS Code)

    Engine->>Perm: Evaluate Step 2 (apps:launch)
    Perm-->>Engine: Granted (Pre-Authorized LOW Risk)
    Engine->>Registry: Execute 'windows.launch_app'
    Registry->>Agent: Launch "Visual Studio Code"
    Agent->>OS: spawn("Code.exe")
    Agent->>OS: Poll isProcessRunning("Code")
    OS-->>Agent: Process Alive (PID, Window Detected)
    Agent-->>Registry: Verified: true, Evidence: { spawnTimeMs, PID }
    Registry-->>Engine: Step 2 Complete & Verified
    Engine->>Web: WebSocket: mission.completed (Evidence)
    Web-->>User: Visual Update & Completed Orb State
```

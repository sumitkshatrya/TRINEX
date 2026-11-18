# Goal-to-Outcome Mission Engine

The Mission Engine converts high-level natural language user intentions into structured, dependency-aware executable workflows.

## Mission State Machine

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Planning: Goal Received
    Planning --> AwaitingApproval: High Risk Step Detected
    AwaitingApproval --> Executing: User Approves
    AwaitingApproval --> Cancelled: User Rejects
    Planning --> Executing: Pre-Authorized / Low Risk
    Executing --> Verifying: Tool Dispatched
    Verifying --> Executing: Next Step
    Verifying --> Completed: All Steps Verified
    Executing --> Failed: Tool Error / Timeout
    Executing --> Cancelled: User Cancellation / Emergency STOP
    Completed --> [*]
    Failed --> [*]
    Cancelled --> [*]
```

## Step Definition Schema
Each mission step enforces:
- `id`: Unique step identifier (e.g., `step_launch`)
- `order`: Sequential execution position
- `toolId`: Strict reference to registered tool in `@deskpilot/tool-registry`
- `parameters`: Typed input arguments validated against Zod schemas
- `riskLevel`: LOW, MEDIUM, HIGH, or CRITICAL
- `dependencies`: Prerequisite step IDs that must complete successfully first
- `status`: Pending, Running, Awaiting Approval, Completed, Failed, Skipped
- `evidence`: Verification proof returned by the executing tool

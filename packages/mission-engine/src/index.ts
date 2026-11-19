import {
  Mission,
  MissionStep,
  MissionStatus,
  StepStatus,
  RiskLevel,
  ToolExecutionResult,
  ToolExecutionContext
} from '@deskpilot/shared-types';
import { PermissionEngine } from '@deskpilot/permission-engine';
import { ToolRegistry } from '@deskpilot/tool-registry';

export type MissionEventCallback = (event: string, mission: Mission, step?: MissionStep) => void;

export class MissionEngine {
  private missions: Map<string, Mission> = new Map();
  private listeners: MissionEventCallback[] = [];

  constructor(
    private toolRegistry: ToolRegistry,
    private permissionEngine: PermissionEngine
  ) {}

  public onEvent(callback: MissionEventCallback): () => void {
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== callback);
    };
  }

  private emit(event: string, mission: Mission, step?: MissionStep): void {
    for (const listener of this.listeners) {
      try {
        listener(event, mission, step);
      } catch (err) {
        console.error(`Error in mission listener:`, err);
      }
    }
  }

  public createMission(
    userPrompt: string,
    interpretedIntent: string,
    expectedOutcome: string,
    stepsData: Array<
      Omit<MissionStep, 'status' | 'order' | 'requiresConfirmation'> & {
        order?: number;
        requiresConfirmation?: boolean;
      }
    >,
    overallRiskLevel: RiskLevel = 'LOW'
  ): Mission {
    const id = `mission_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    const steps: MissionStep[] = stepsData.map((s, index) => ({
      ...s,
      order: s.order ?? index + 1,
      status: 'pending',
      dependencies: s.dependencies ?? [],
      requiresConfirmation: s.requiresConfirmation ?? (s.riskLevel === 'HIGH' || s.riskLevel === 'CRITICAL')
    }));

    // Calculate overall risk
    let calculatedRisk: RiskLevel = overallRiskLevel;
    if (steps.some((s) => s.riskLevel === 'CRITICAL')) {
      calculatedRisk = 'CRITICAL';
    } else if (steps.some((s) => s.riskLevel === 'HIGH')) {
      calculatedRisk = 'HIGH';
    } else if (steps.some((s) => s.riskLevel === 'MEDIUM')) {
      calculatedRisk = 'MEDIUM';
    }

    const mission: Mission = {
      id,
      userPrompt,
      interpretedIntent,
      expectedOutcome,
      status: 'planning',
      overallRiskLevel: calculatedRisk,
      steps,
      currentStepIndex: 0,
      evidence: {
        actionLog: [`Mission created for intent: "${interpretedIntent}"`],
        toolsCalled: [],
        artifactsCreated: [],
        verificationDetails: {},
        redacted: true
      },
      createdAt: now,
      updatedAt: now
    };

    this.missions.set(id, mission);
    this.emit('mission.created', mission);
    return mission;
  }

  public getMission(id: string): Mission | undefined {
    return this.missions.get(id);
  }

  public deleteMission(id: string): boolean {
    const mission = this.missions.get(id);
    if (!mission) return false;
    this.missions.delete(id);
    this.emit('mission.deleted', mission);
    return true;
  }

  public clearAllMissions(): number {
    const count = this.missions.size;
    this.missions.clear();
    this.emit('mission.cleared', {} as any);
    return count;
  }

  public hydrateMissions(missions: Mission[]): void {
    for (const m of missions) {
      if (m && m.id) {
        this.missions.set(m.id, m);
      }
    }
  }

  public listMissions(): Mission[] {
    return Array.from(this.missions.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  public cancelMission(id: string, reason = 'Cancelled by user'): Mission | null {
    const mission = this.missions.get(id);
    if (!mission) return null;

    if (mission.status === 'completed' || mission.status === 'failed') {
      return mission;
    }

    mission.status = 'cancelled';
    mission.cancellationReason = reason;
    mission.updatedAt = new Date().toISOString();
    mission.completedAt = new Date().toISOString();

    if (mission.evidence) {
      mission.evidence.actionLog.push(`Mission cancelled: ${reason}`);
    }

    // Cancel current running step
    for (const step of mission.steps) {
      if (step.status === 'running' || step.status === 'awaiting_approval') {
        step.status = 'skipped';
      }
    }

    this.emit('mission.cancelled', mission);
    return mission;
  }

  public async runMission(missionId: string, caller = 'user'): Promise<Mission> {
    const mission = this.missions.get(missionId);
    if (!mission) throw new Error(`Mission ${missionId} not found`);

    if (mission.status === 'cancelled' || mission.status === 'completed') {
      return mission;
    }

    mission.status = 'executing';
    mission.updatedAt = new Date().toISOString();
    this.emit('mission.updated', mission);

    for (let i = 0; i < mission.steps.length; i++) {
      mission.currentStepIndex = i;
      const step = mission.steps[i]!;

      // Skip if already done
      if (step.status === 'completed' || step.status === 'skipped') {
        continue;
      }

      // Check dependencies
      if (step.dependencies.length > 0) {
        const depsMet = step.dependencies.every((depId: string) => {
          const depStep = mission.steps.find((s: MissionStep) => s.id === depId);
          return depStep && depStep.status === 'completed';
        });

        if (!depsMet) {
          step.status = 'failed';
          step.error = `Unsatisfied dependencies: ${step.dependencies.join(', ')}`;
          mission.status = 'failed';
          this.emit('mission.failed', mission, step);
          return mission;
        }
      }

      // Check tool definition
      const tool = this.toolRegistry.get(step.toolId);
      if (!tool) {
        step.status = 'failed';
        step.error = `Tool '${step.toolId}' is not registered`;
        mission.status = 'failed';
        this.emit('mission.failed', mission, step);
        return mission;
      }

      // Permission check
      const context: ToolExecutionContext = {
        missionId: mission.id,
        stepId: step.id,
        caller,
        confirmedByHuman: false
      };

      const permEval = this.permissionEngine.evaluate(tool.definition, context);

      if (!permEval.granted) {
        if (permEval.requiresApproval) {
          step.status = 'awaiting_approval';
          mission.status = 'awaiting_approval';

          const approvalReq = this.permissionEngine.createApprovalRequest(
            mission.id,
            step.id,
            tool.definition,
            step.parameters,
            `Execute ${step.title}: ${step.description}`
          );

          mission.activeApprovalRequestId = approvalReq.id;
          mission.updatedAt = new Date().toISOString();
          this.emit('mission.approval_required', mission, step);
          return mission; // Pauses until user approves via approveStepAndResume
        } else {
          // Blocked outright (e.g. Emergency stop)
          step.status = 'failed';
          step.error = permEval.reason;
          mission.status = 'failed';
          this.emit('mission.failed', mission, step);
          return mission;
        }
      }

      // Execute Step
      const execResult = await this.executeStep(mission, step, context);
      if (!execResult.success) {
        mission.status = 'failed';
        mission.updatedAt = new Date().toISOString();
        this.emit('mission.failed', mission, step);
        return mission;
      }
    }

    // All steps completed!
    mission.status = 'completed';
    mission.completedAt = new Date().toISOString();
    mission.updatedAt = new Date().toISOString();
    if (mission.evidence) {
      mission.evidence.actionLog.push('All steps executed and verified successfully.');
    }
    this.emit('mission.completed', mission);
    return mission;
  }

  public async approveStepAndResume(
    missionId: string,
    stepId: string,
    user = 'user'
  ): Promise<Mission> {
    const mission = this.missions.get(missionId);
    if (!mission) throw new Error(`Mission ${missionId} not found`);

    const step = mission.steps.find((s: MissionStep) => s.id === stepId);
    if (!step) throw new Error(`Step ${stepId} not found`);

    if (mission.activeApprovalRequestId) {
      this.permissionEngine.resolveApproval(mission.activeApprovalRequestId, true, user);
      mission.activeApprovalRequestId = undefined;
    }

    // Execute with confirmedByHuman: true
    const context: ToolExecutionContext = {
      missionId: mission.id,
      stepId: step.id,
      caller: user,
      confirmedByHuman: true
    };

    mission.status = 'executing';
    mission.updatedAt = new Date().toISOString();
    this.emit('mission.progress', mission, step);

    const execResult = await this.executeStep(mission, step, context);
    if (!execResult.success) {
      mission.status = 'failed';
      mission.updatedAt = new Date().toISOString();
      this.emit('mission.failed', mission, step);
      return mission;
    }

    // Resume remaining steps
    return this.runMission(missionId, user);
  }

  public rejectStep(missionId: string, stepId: string, reason = 'Rejected by user'): Mission {
    const mission = this.missions.get(missionId);
    if (!mission) throw new Error(`Mission ${missionId} not found`);

    const step = mission.steps.find((s: MissionStep) => s.id === stepId);
    if (step) {
      step.status = 'skipped';
      step.error = `Action rejected: ${reason}`;
    }

    if (mission.activeApprovalRequestId) {
      this.permissionEngine.resolveApproval(mission.activeApprovalRequestId, false);
      mission.activeApprovalRequestId = undefined;
    }

    return this.cancelMission(missionId, `Step '${step?.title}' was rejected by user: ${reason}`)!;
  }

  private async executeStep(
    mission: Mission,
    step: MissionStep,
    context: ToolExecutionContext
  ): Promise<ToolExecutionResult> {
    step.status = 'running';
    step.startedAt = new Date().toISOString();
    mission.updatedAt = new Date().toISOString();
    this.emit('mission.progress', mission, step);

    const res = await this.toolRegistry.execute(
      step.toolId,
      step.parameters,
      context,
      this.permissionEngine
    );

    step.completedAt = new Date().toISOString();
    step.result = res;

    if (res.success) {
      step.status = 'completed';
      step.evidence = res.evidence;
      if (mission.evidence) {
        mission.evidence.actionLog.push(`Step '${step.title}' completed in ${res.executionTimeMs}ms.`);
        mission.evidence.toolsCalled.push(step.toolId);
        if (res.evidence) {
          mission.evidence.verificationDetails[step.id] = res.evidence;
        }
      }
    } else {
      step.status = 'failed';
      step.error = res.error;
      if (mission.evidence) {
        mission.evidence.actionLog.push(`Step '${step.title}' failed: ${res.error}`);
      }
    }

    mission.updatedAt = new Date().toISOString();
    return res;
  }
}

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
  private runningMissions: Set<string> = new Set();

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
    if (this.missions.size > 500) {
      for (const [oldId, oldMission] of this.missions.entries()) {
        if (this.missions.size <= 500) break;
        if (
          oldMission.status === 'completed' ||
          oldMission.status === 'failed' ||
          oldMission.status === 'cancelled'
        ) {
          this.missions.delete(oldId);
        }
      }
    }
    this.emit('mission.created', mission);
    return mission;
  }

  public getMission(id: string): Mission | undefined {
    return this.missions.get(id);
  }

  public deleteMission(id: string): boolean {
    const mission = this.missions.get(id);
    if (!mission) return false;
    this.runningMissions.delete(id);
    this.missions.delete(id);
    this.permissionEngine.clearApprovalsForMission(id);
    this.emit('mission.deleted', mission);
    return true;
  }

  public clearAllMissions(): number {
    const count = this.missions.size;
    this.runningMissions.clear();
    this.missions.clear();
    this.permissionEngine.clearAllPendingApprovals();
    this.emit('mission.cleared', { status: 'idle' } as any);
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

    if (mission.activeApprovalRequestId) {
      this.permissionEngine.resolveApproval(mission.activeApprovalRequestId, false, 'cancelled');
      mission.activeApprovalRequestId = undefined;
    }
    this.permissionEngine.clearApprovalsForMission(id);

    this.emit('mission.cancelled', mission);
    return mission;
  }

  public async runMission(missionId: string, caller = 'user'): Promise<Mission> {
    const mission = this.missions.get(missionId);
    if (!mission) throw new Error(`Mission ${missionId} not found`);

    if (mission.status === 'cancelled' || mission.status === 'completed') {
      return mission;
    }

    if (this.runningMissions.has(missionId)) {
      return mission;
    }

    this.runningMissions.add(missionId);
    try {
      mission.status = 'executing';
      mission.updatedAt = new Date().toISOString();
      this.emit('mission.updated', mission);

      while (true) {
        if ((mission.status as MissionStatus) === 'cancelled') {
          return mission;
        }

        const pendingSteps = mission.steps.filter(
          (s) => s.status !== 'completed' && s.status !== 'skipped'
        );
        if (pendingSteps.length === 0) {
          break;
        }

        const readySteps = pendingSteps.filter((step) =>
          step.dependencies.every((depId: string) => {
            const depStep = mission.steps.find((s: MissionStep) => s.id === depId);
            return depStep && depStep.status === 'completed';
          })
        );

        if (readySteps.length === 0) {
          const blockedStep = pendingSteps[0]!;
          blockedStep.status = 'failed';
          blockedStep.error = `Unsatisfied dependencies: ${blockedStep.dependencies.join(', ')}`;
          mission.status = 'failed';
          this.emit('mission.failed', mission, blockedStep);
          return mission;
        }

        // Fast parallel execution when multiple independent steps are all registered & pre-authorized
        if (readySteps.length > 1) {
          const batchChecks = readySteps.map((step) => {
            const tool = this.toolRegistry.get(step.toolId);
            if (!tool) return { step, canRunNow: false };
            const ctx: ToolExecutionContext = {
              missionId: mission.id,
              stepId: step.id,
              caller,
              confirmedByHuman: false
            };
            const permEval = this.permissionEngine.evaluate(tool.definition, ctx);
            return { step, canRunNow: permEval.granted, ctx };
          });

          if (batchChecks.every((c) => c.canRunNow)) {
            const results = await Promise.all(
              batchChecks.map(({ step, ctx }) => this.executeStep(mission, step, ctx!))
            );
            if ((mission.status as MissionStatus) === 'cancelled') {
              return mission;
            }
            const failedIdx = results.findIndex((r) => !r.success);
            if (failedIdx >= 0) {
              mission.status = 'failed';
              mission.updatedAt = new Date().toISOString();
              this.emit('mission.failed', mission, batchChecks[failedIdx]!.step);
              return mission;
            }
            if (!this.missions.has(missionId)) {
              mission.status = 'completed';
              mission.completedAt = new Date().toISOString();
              mission.updatedAt = mission.completedAt;
              return mission;
            }
            continue;
          }
        }

        const step = readySteps[0]!;
        mission.currentStepIndex = mission.steps.indexOf(step);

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
        if ((mission.status as MissionStatus) === 'cancelled') {
          return mission;
        }
        if (!execResult.success) {
          mission.status = 'failed';
          mission.updatedAt = new Date().toISOString();
          this.emit('mission.failed', mission, step);
          return mission;
        }
        // If step deleted this mission itself (e.g. missions.clear_all), exit cleanly
        if (!this.missions.has(missionId)) {
          mission.status = 'completed';
          mission.completedAt = new Date().toISOString();
          mission.updatedAt = mission.completedAt;
          return mission;
        }
      }

      if ((mission.status as MissionStatus) === 'cancelled') {
        return mission;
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
    } finally {
      this.runningMissions.delete(missionId);
    }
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

    if ((mission.status as MissionStatus) === 'cancelled') {
      return mission;
    }

    // Prevent concurrent double-execution of the same approved step
    if (this.runningMissions.has(missionId) || step.status !== 'awaiting_approval') {
      return mission;
    }

    this.runningMissions.add(missionId);
    let approvedSucceeded = false;
    try {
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
      if ((mission.status as MissionStatus) === 'cancelled') {
        return mission;
      }
      if (!execResult.success) {
        mission.status = 'failed';
        mission.updatedAt = new Date().toISOString();
        this.emit('mission.failed', mission, step);
        return mission;
      }
      // If approved step deleted this mission itself (e.g. missions.clear_all), complete cleanly without 500
      if (!this.missions.has(missionId)) {
        mission.status = 'completed';
        mission.completedAt = new Date().toISOString();
        mission.updatedAt = mission.completedAt;
        return mission;
      }
      approvedSucceeded = true;
    } finally {
      this.runningMissions.delete(missionId);
    }

    if (!approvedSucceeded || (mission.status as MissionStatus) === 'cancelled' || !this.missions.has(missionId)) {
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

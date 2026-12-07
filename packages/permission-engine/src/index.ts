import {
  RiskLevel,
  ToolDefinition,
  ToolExecutionContext,
  PermissionScope,
  ApprovalRequest
} from '@deskpilot/shared-types';

export interface PermissionEvaluationResult {
  granted: boolean;
  requiresApproval: boolean;
  reason: string;
  riskLevel: RiskLevel;
}

export class PermissionEngine {
  private emergencyStop = false;
  private emergencyStopReason: string | null = null;
  private preAuthorizedScopes: Set<string> = new Set([
    'apps:discover',
    'apps:launch',
    'files:read',
    'system:diagnostics',
    'memory:read'
  ]);
  private pendingApprovals: Map<string, ApprovalRequest> = new Map();
  private approvalHistory: ApprovalRequest[] = [];

  constructor(initialPreAuthorizedScopes?: string[]) {
    if (initialPreAuthorizedScopes) {
      this.preAuthorizedScopes = new Set(initialPreAuthorizedScopes);
    }
  }

  public isEmergencyStopActive(): boolean {
    return this.emergencyStop;
  }

  public getEmergencyStopReason(): string | null {
    return this.emergencyStopReason;
  }

  public triggerEmergencyStop(reason = 'Emergency STOP invoked by user'): void {
    this.emergencyStop = true;
    this.emergencyStopReason = reason;
  }

  public resetEmergencyStop(): void {
    this.emergencyStop = false;
    this.emergencyStopReason = null;
  }

  public grantPreAuthorization(scope: PermissionScope | string): void {
    this.preAuthorizedScopes.add(scope);
  }

  public revokePreAuthorization(scope: PermissionScope | string): void {
    this.preAuthorizedScopes.delete(scope);
  }

  public getPreAuthorizedScopes(): string[] {
    return Array.from(this.preAuthorizedScopes);
  }

  public evaluate(
    tool: ToolDefinition,
    context: ToolExecutionContext
  ): PermissionEvaluationResult {
    // 1. Emergency Stop Check
    if (this.emergencyStop) {
      return {
        granted: false,
        requiresApproval: false,
        reason: `Action blocked: Emergency STOP is active (${this.emergencyStopReason})`,
        riskLevel: tool.riskLevel
      };
    }

    // 2. If already confirmed by human explicitly in this execution context
    if (context.confirmedByHuman) {
      return {
        granted: true,
        requiresApproval: false,
        reason: 'Confirmed directly by user',
        riskLevel: tool.riskLevel
      };
    }

    // 3. High or Critical Risk ALWAYS requires explicit human confirmation
    if (tool.riskLevel === 'CRITICAL' || tool.riskLevel === 'HIGH') {
      return {
        granted: false,
        requiresApproval: true,
        reason: `Tool '${tool.name}' has ${tool.riskLevel} risk level and strictly requires explicit approval`,
        riskLevel: tool.riskLevel
      };
    }

    // 4. Medium Risk requires approval unless all required permissions are pre-authorized
    if (tool.riskLevel === 'MEDIUM') {
      const hasAllScopes = tool.requiredPermissions.every((perm: string) =>
        this.preAuthorizedScopes.has(perm)
      );

      if (hasAllScopes) {
        return {
          granted: true,
          requiresApproval: false,
          reason: 'Pre-authorized for medium risk execution',
          riskLevel: tool.riskLevel
        };
      } else {
        return {
          granted: false,
          requiresApproval: true,
          reason: `Tool '${tool.name}' requires elevated permissions: ${tool.requiredPermissions.join(', ')}`,
          riskLevel: tool.riskLevel
        };
      }
    }

    // 5. Low Risk executes if permissions are granted or pre-authorized
    const lowRiskAllowed = tool.requiredPermissions.every((perm: string) =>
      this.preAuthorizedScopes.has(perm)
    );

    if (lowRiskAllowed) {
      return {
        granted: true,
        requiresApproval: false,
        reason: 'Low-risk tool within pre-authorized scope',
        riskLevel: tool.riskLevel
      };
    }

    return {
      granted: false,
      requiresApproval: true,
      reason: `Tool requires missing permissions: ${tool.requiredPermissions.join(', ')}`,
      riskLevel: tool.riskLevel
    };
  }

  public createApprovalRequest(
    missionId: string,
    stepId: string,
    tool: ToolDefinition,
    proposedParameters: Record<string, any>,
    actionSummary: string
  ): ApprovalRequest {
    const id = `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const request: ApprovalRequest = {
      id,
      missionId,
      stepId,
      toolId: tool.id,
      actionSummary,
      riskLevel: tool.riskLevel,
      requiredPermissions: tool.requiredPermissions,
      proposedParameters,
      status: 'pending',
      requestedAt: new Date().toISOString()
    };

    this.pendingApprovals.set(id, request);
    return request;
  }

  public getApprovalRequest(id: string): ApprovalRequest | undefined {
    return this.pendingApprovals.get(id);
  }

  public listPendingApprovals(): ApprovalRequest[] {
    return Array.from(this.pendingApprovals.values()).filter(
      (req) => req.status === 'pending'
    );
  }

  public resolveApproval(
    id: string,
    approved: boolean,
    user = 'user'
  ): ApprovalRequest | null {
    const request = this.pendingApprovals.get(id);
    if (!request) return null;

    request.status = approved ? 'approved' : 'rejected';
    request.respondedAt = new Date().toISOString();
    request.respondedBy = user;

    this.pendingApprovals.delete(id);
    this.approvalHistory.push(request);
    if (this.approvalHistory.length > 500) {
      this.approvalHistory.splice(0, this.approvalHistory.length - 500);
    }
    return request;
  }

  public clearApprovalsForMission(missionId: string): number {
    let cleared = 0;
    for (const [id, req] of this.pendingApprovals.entries()) {
      if (req.missionId === missionId) {
        this.pendingApprovals.delete(id);
        cleared++;
      }
    }
    return cleared;
  }

  public clearAllPendingApprovals(): number {
    const count = this.pendingApprovals.size;
    this.pendingApprovals.clear();
    return count;
  }
}

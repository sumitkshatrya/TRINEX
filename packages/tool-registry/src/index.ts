import {
  ToolDefinition,
  ToolExecutionContext,
  ToolExecutionResult,
  ToolCategory
} from '@deskpilot/shared-types';
import { PermissionEngine } from '@deskpilot/permission-engine';

export type ToolHandler = (
  parameters: Record<string, any>,
  context: ToolExecutionContext
) => Promise<{
  output: any;
  evidence?: Record<string, any>;
  verified?: boolean;
}>;

export interface RegisteredTool {
  definition: ToolDefinition;
  handler: ToolHandler;
}

export class ToolRegistry {
  private tools: Map<string, RegisteredTool> = new Map();

  public register(definition: ToolDefinition, handler: ToolHandler): void {
    if (this.tools.has(definition.id)) {
      throw new Error(`Tool with ID '${definition.id}' is already registered`);
    }
    this.tools.set(definition.id, { definition, handler });
  }

  public registerOrUpdate(definition: ToolDefinition, handler: ToolHandler): void {
    this.tools.set(definition.id, { definition, handler });
  }

  public unregister(id: string): boolean {
    return this.tools.delete(id);
  }

  public get(id: string): RegisteredTool | undefined {
    return this.tools.get(id);
  }

  public has(id: string): boolean {
    return this.tools.has(id);
  }

  public list(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((t) => t.definition);
  }

  public listByCategory(category: ToolCategory): ToolDefinition[] {
    return Array.from(this.tools.values())
      .map((t) => t.definition)
      .filter((def) => def.category === category);
  }

  public validateParameters(
    toolId: string,
    parameters: Record<string, any>
  ): { valid: boolean; errors: string[] } {
    const registered = this.tools.get(toolId);
    if (!registered) {
      return { valid: false, errors: [`Tool '${toolId}' not found`] };
    }

    const errors: string[] = [];
    const schema = registered.definition.parameters;
    const requiredNames = registered.definition.requiredParameterNames || [];

    // Check required fields
    for (const req of requiredNames) {
      if (parameters[req] === undefined || parameters[req] === null || parameters[req] === '') {
        errors.push(`Missing required parameter: '${req}'`);
      }
    }

    // Type check provided fields
    for (const [key, value] of Object.entries(parameters)) {
      const propDef = schema[key];
      if (!propDef) {
        continue; // Permissive for extra keys or could flag
      }

      if (value !== undefined && value !== null) {
        if (propDef.type === 'string' && typeof value !== 'string') {
          errors.push(`Parameter '${key}' must be a string, got ${typeof value}`);
        } else if (propDef.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
          errors.push(`Parameter '${key}' must be a finite number, got ${typeof value === 'number' ? value : typeof value}`);
        } else if (propDef.type === 'boolean' && typeof value !== 'boolean') {
          errors.push(`Parameter '${key}' must be a boolean, got ${typeof value}`);
        } else if (propDef.type === 'array' && !Array.isArray(value)) {
          errors.push(`Parameter '${key}' must be an array`);
        } else if (
          propDef.type === 'object' &&
          (typeof value !== 'object' || Array.isArray(value))
        ) {
          errors.push(`Parameter '${key}' must be an object`);
        }

        if (propDef.enum && !propDef.enum.includes(String(value))) {
          errors.push(
            `Parameter '${key}' must be one of [${propDef.enum.join(', ')}], got '${value}'`
          );
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  public async execute(
    toolId: string,
    parameters: Record<string, any>,
    context: ToolExecutionContext,
    permissionEngine: PermissionEngine
  ): Promise<ToolExecutionResult> {
    const startTime = Date.now();
    const registered = this.tools.get(toolId);

    if (!registered) {
      return {
        success: false,
        output: null,
        error: `Tool '${toolId}' not found in registry`,
        executionTimeMs: Date.now() - startTime,
        verified: false
      };
    }

    // 1. Permission Evaluation
    const permEval = permissionEngine.evaluate(registered.definition, context);
    if (!permEval.granted) {
      return {
        success: false,
        output: null,
        error: permEval.reason,
        evidence: {
          requiresApproval: permEval.requiresApproval,
          riskLevel: permEval.riskLevel
        },
        executionTimeMs: Date.now() - startTime,
        verified: false
      };
    }

    // 2. Parameter Validation
    const validation = this.validateParameters(toolId, parameters);
    if (!validation.valid) {
      return {
        success: false,
        output: null,
        error: `Invalid parameters for '${toolId}': ${validation.errors.join('; ')}`,
        executionTimeMs: Date.now() - startTime,
        verified: false
      };
    }

    // 3. Timed Execution with Error Boundary
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeoutMs = registered.definition.timeoutMs || 30000;
      const timeoutPromise = new Promise<{ output: any; evidence?: any; verified?: boolean }>(
        (_, reject) => {
          timeoutHandle = setTimeout(
            () => reject(new Error(`Tool execution timed out after ${timeoutMs}ms`)),
            timeoutMs
          );
          if (typeof (timeoutHandle as any)?.unref === 'function') {
            (timeoutHandle as any).unref();
          }
        }
      );

      const executionPromise = registered.handler(parameters, context);
      const res = await Promise.race([executionPromise, timeoutPromise]);

      return {
        success: true,
        output: res.output,
        evidence: res.evidence,
        executionTimeMs: Date.now() - startTime,
        verified: res.verified ?? true
      };
    } catch (err: any) {
      return {
        success: false,
        output: null,
        error: err.message || 'Unknown tool execution error occurred',
        evidence: { errorType: err?.name || 'Error' },
        executionTimeMs: Date.now() - startTime,
        verified: false
      };
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
    }
  }
}

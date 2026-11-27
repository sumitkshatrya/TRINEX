import { ToolRegistry } from '@deskpilot/tool-registry';
import { MarketAnalyzer } from './market-analyzer.js';
import { CodeEvolver } from './code-evolver.js';

export function registerArchitectAgentTools(
  registry: ToolRegistry,
  analyzer = new MarketAnalyzer(),
  evolver = new CodeEvolver()
): void {
  // 1. Analyze Market Demand & Benchmark
  registry.register(
    {
      id: 'architect.analyze_market_demand',
      name: 'Analyze International Market Demand',
      category: 'system',
      description: 'Reads entire codebase, benchmarks against 2026 global commercial standards (Devin, Claude Code, Cursor, Adept), and produces structured gap analysis and feature proposals',
      riskLevel: 'LOW',
      requiredPermissions: ['system:diagnostics'],
      parameters: {
        focusArea: {
          type: 'string',
          description: 'Optional focus area: all, voice_os, multi_agent, browser_automation, security',
          required: false
        }
      },
      requiredParameterNames: [],
      timeoutMs: 15000,
      isIdempotent: true,
      requiresVerification: false
    },
    async (params) => {
      const benchmark = await analyzer.analyze();
      return {
        output: {
          overallScore: benchmark.overallScore,
          marketMaturity: benchmark.marketMaturity,
          analyzedAt: benchmark.analyzedAt,
          pillars: benchmark.pillars,
          marketDemands: benchmark.marketDemands,
          actionableRoadmap: benchmark.actionableRoadmap
        },
        evidence: {
          analyzedRoot: benchmark.projectRoot,
          demandsCount: benchmark.marketDemands.length,
          timestamp: benchmark.analyzedAt
        },
        verified: true
      };
    }
  );

  // 2. Autonomous Project Evolution
  registry.register(
    {
      id: 'architect.evolve_project',
      name: 'Evolve Project Codebase',
      category: 'system',
      description: 'Autonomously applies requested market demand features, scaffolds new modules, and updates project roadmap',
      riskLevel: 'MEDIUM',
      requiredPermissions: ['system:admin'],
      parameters: {
        featureName: {
          type: 'string',
          description: 'Name of the feature or capability to add/upgrade',
          required: true
        },
        description: {
          type: 'string',
          description: 'Detailed description of the architectural upgrade',
          required: true
        },
        targetFiles: {
          type: 'array',
          description: 'List of target files to modify or create',
          required: false
        }
      },
      requiredParameterNames: ['featureName', 'description'],
      timeoutMs: 25000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => {
      const result = await evolver.evolve({
        featureName: String(params.featureName),
        description: String(params.description),
        category: 'MarketEvolution',
        targetFiles: Array.isArray(params.targetFiles) ? params.targetFiles : [],
        expectedImpact: 'Commercial standard upgrade'
      });

      return {
        output: result,
        evidence: {
          featureName: result.featureName,
          appliedChanges: result.appliedChanges,
          status: result.testStatus
        },
        verified: result.success
      };
    }
  );

  // 3. Inspect Codebase Files
  registry.register(
    {
      id: 'architect.inspect_codebase',
      name: 'Inspect Codebase Directory or File',
      category: 'system',
      description: 'Safely reads directory contents or file contents across the monorepo',
      riskLevel: 'LOW',
      requiredPermissions: ['system:diagnostics'],
      parameters: {
        path: {
          type: 'string',
          description: 'Relative path inside project workspace',
          required: false
        }
      },
      requiredParameterNames: [],
      timeoutMs: 10000,
      isIdempotent: true,
      requiresVerification: false
    },
    async (params) => {
      const subPath = typeof params.path === 'string' ? params.path.trim() : '';
      const listing = await evolver.inspectDirectory(subPath);
      return {
        output: {
          path: subPath || '.',
          directories: listing.directories,
          files: listing.files
        },
        evidence: {
          timestamp: new Date().toISOString()
        },
        verified: true
      };
    }
  );
}

import { ToolRegistry } from '@deskpilot/tool-registry';
import { WebResearcher } from './researcher.js';

export function registerResearcherAgentTools(
  registry: ToolRegistry,
  researcher = new WebResearcher()
): void {
  // 1. Query Topic & Market Intelligence
  registry.register(
    {
      id: 'researcher.query',
      name: 'Research Market Trends & Capabilities',
      category: 'system',
      description: 'Queries market intelligence, competitor agent capabilities, API patterns, and state-of-the-art benchmarks',
      riskLevel: 'LOW',
      requiredPermissions: ['system:diagnostics'],
      parameters: {
        query: {
          type: 'string',
          description: 'Topic, framework, competitor, or technology to research',
          required: true
        }
      },
      requiredParameterNames: ['query'],
      timeoutMs: 10000,
      isIdempotent: true,
      requiresVerification: false
    },
    async (params) => {
      const topic = await researcher.queryTopic(String(params.query));
      return {
        output: topic,
        evidence: {
          queriedAt: new Date().toISOString(),
          topic: topic.topic
        },
        verified: true
      };
    }
  );
}

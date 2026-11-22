import { ToolRegistry } from '@deskpilot/tool-registry';
import { BrowserController } from './browser-controller.js';
import { JobApplicator } from './job-applicator.js';

export function registerBrowserAgentTools(
  registry: ToolRegistry,
  browserController = new BrowserController(),
  jobApplicator = new JobApplicator(browserController)
): void {
  // 1. Browser Navigate
  registry.register(
    {
      id: 'browser.navigate',
      name: 'Navigate to Web Page',
      category: 'browser',
      description: 'Navigates to any target URL in an automated or interactive Google Chrome session',
      riskLevel: 'LOW',
      requiredPermissions: ['browser:navigate'],
      parameters: {
        url: {
          type: 'string',
          description: 'Full web URL (e.g. https://wellfound.com, https://linkedin.com)',
          required: true
        }
      },
      requiredParameterNames: ['url'],
      timeoutMs: 15000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params) => {
      const url = String(params.url).trim();
      const result = await browserController.navigate(url);
      return {
        output: result,
        evidence: {
          navigatedUrl: url,
          timestamp: result.timestamp,
          mode: result.data?.mode || 'browser'
        },
        verified: result.success
      };
    }
  );

  // 2. Search Jobs on Platforms
  registry.register(
    {
      id: 'browser.search_jobs',
      name: 'Search Jobs on Web Platforms',
      category: 'browser',
      description: 'Searches for job listings on Wellfound, LinkedIn, Indeed, Internshala, or Google Jobs',
      riskLevel: 'LOW',
      requiredPermissions: ['browser:navigate', 'browser:interact'],
      parameters: {
        platform: {
          type: 'string',
          description: 'Platform name (e.g. wellfound, linkedin, indeed, internshala)',
          required: false
        },
        roleQuery: {
          type: 'string',
          description: 'Job title or role (e.g. Frontend Developer, React Developer, AI Engineer)',
          required: true
        },
        location: {
          type: 'string',
          description: 'Job location or Remote (default: Remote)',
          required: false
        }
      },
      requiredParameterNames: ['roleQuery'],
      timeoutMs: 25000,
      isIdempotent: true,
      requiresVerification: true
    },
    async (params) => {
      const platform = String(params.platform || 'wellfound');
      const roleQuery = String(params.roleQuery);
      const location = String(params.location || 'Remote');

      const result = await jobApplicator.searchJobs(platform, roleQuery, location);
      return {
        output: {
          message: `Found ${result.jobs.length} jobs for '${roleQuery}' on ${platform}`,
          url: result.url,
          platform: result.platform,
          roleQuery: result.query,
          jobs: result.jobs
        },
        evidence: {
          platform,
          roleQuery,
          jobsCount: result.jobs.length,
          topJob: result.jobs[0]?.title
        },
        verified: true
      };
    }
  );

  // 3. Auto-Apply to Job Opening
  registry.register(
    {
      id: 'browser.auto_apply_job',
      name: 'Auto Apply to Job Opening',
      category: 'browser',
      description: 'Autonomously applies to a specified job opening or active application modal using candidate profile details',
      riskLevel: 'HIGH',
      requiredPermissions: ['browser:interact'],
      parameters: {
        platform: {
          type: 'string',
          description: 'Platform (e.g. wellfound, linkedin, indeed)',
          required: false
        },
        jobTitleOrUrl: {
          type: 'string',
          description: 'Job title, position name, or direct job posting URL',
          required: true
        },
        candidateProfile: {
          type: 'object',
          description: 'Optional candidate information (fullName, email, phone, skills, experience)',
          required: false
        }
      },
      requiredParameterNames: ['jobTitleOrUrl'],
      timeoutMs: 30000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => {
      const platform = String(params.platform || 'wellfound');
      const jobTitleOrUrl = String(params.jobTitleOrUrl);
      const profile = (params.candidateProfile as any) || {};

      const applyResult = await jobApplicator.autoApply(platform, jobTitleOrUrl, profile);
      return {
        output: applyResult,
        evidence: {
          platform,
          targetJob: jobTitleOrUrl,
          appliedAt: applyResult.timestamp,
          status: applyResult.data?.status
        },
        verified: applyResult.success
      };
    }
  );

  // 4. Universal In-Page Web Interaction
  registry.register(
    {
      id: 'browser.interact',
      name: 'Interact with Active Web Page',
      category: 'browser',
      description: 'Executes universal web page actions: clicking buttons/links, typing into search/input fields, or evaluating scripts on any website',
      riskLevel: 'LOW',
      requiredPermissions: ['browser:interact'],
      parameters: {
        action: {
          type: 'string',
          description: 'Action type: "click", "type", "navigate"',
          required: true
        },
        target: {
          type: 'string',
          description: 'CSS selector, button text, or URL depending on action',
          required: true
        },
        value: {
          type: 'string',
          description: 'Text value to type if action is "type"',
          required: false
        }
      },
      requiredParameterNames: ['action', 'target'],
      timeoutMs: 15000,
      isIdempotent: false,
      requiresVerification: true
    },
    async (params) => {
      const action = String(params.action).toLowerCase();
      const target = String(params.target);
      const value = params.value ? String(params.value) : '';

      if (action === 'navigate') {
        const res = await browserController.navigate(target);
        return { output: res, verified: res.success };
      } else if (action === 'click') {
        const res = await browserController.clickElement(target);
        return { output: res, verified: res.success };
      } else if (action === 'type') {
        const res = await browserController.fillInput(target, value);
        return { output: res, verified: res.success };
      } else {
        throw new Error(`Unsupported browser action '${action}'. Supported: click, type, navigate`);
      }
    }
  );
}

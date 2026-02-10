import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as z from 'zod/v4';
import type { AutoDevConfig } from './config.js';
import type { LogRepository } from './storage/repository.js';
import type { TestSessionRegistry } from './test-session-registry.js';
import { fixFailuresStub, generateTestsStub, runCliTests } from './tools/cli-tools.js';
import {
  browserAssert,
  browserClose,
  browserGetConsole,
  browserGetErrors,
  browserGetNetwork,
  browserInteract,
  browserNavigate,
  browserOpen,
  browserScreenshot
} from './tools/browser-tools.js';
import { checkCompactPolicy } from './tools/compact-tools.js';
import { commitFeatureWithPolicy, summarizeGitStatus } from './tools/git-tools.js';
import { compareSessions, getSessionLogs, runPipeline } from './tools/orchestrator-tools.js';
import { proposeRequirements } from './tools/requirement-tools.js';

interface ServerContext {
  config: AutoDevConfig;
  repository: LogRepository;
  registry: TestSessionRegistry;
}

function toToolResult(payload: unknown) {
  const structuredContent =
    payload !== null && typeof payload === 'object' ? (payload as { [key: string]: unknown }) : { value: payload };

  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent
  };
}

export function createAutoDevServer(context: ServerContext): McpServer {
  const { config, repository, registry } = context;
  const server = new McpServer({
    name: 'autodev-mcp',
    version: '0.1.0'
  });

  server.registerTool(
    'run_tests',
    {
      description: 'Run original CLI test track and persist logs',
      inputSchema: {
        command: z.string().optional(),
        project: z.string().optional(),
        metadata: z.record(z.string(), z.unknown()).optional()
      }
    },
    async (input) => {
      const result = await runCliTests(repository, config, input);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'generate_tests',
    {
      description: 'Stub for test generation (logs request for future extension)',
      inputSchema: {
        project: z.string().optional(),
        goal: z.string().describe('What should be covered by generated tests')
      }
    },
    async ({ project, goal }) => {
      const result = generateTestsStub(repository, project ?? config.projectRoot, goal);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'fix_failures',
    {
      description: 'Stub for automated failure fixing (kept for pipeline compatibility)',
      inputSchema: {
        project: z.string().optional(),
        sourceSessionId: z.string().describe('Failing session to analyze')
      }
    },
    async ({ project, sourceSessionId }) => {
      const result = fixFailuresStub(repository, project ?? config.projectRoot, sourceSessionId);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'browser_open',
    {
      description: 'Open browser test session (extra track, does not replace CLI tests)',
      inputSchema: {
        url: z.string().url().optional(),
        project: z.string().optional(),
        headless: z.boolean().optional(),
        viewport: z
          .object({
            width: z.number().int().positive(),
            height: z.number().int().positive()
          })
          .optional(),
        metadata: z.record(z.string(), z.unknown()).optional()
      }
    },
    async (input) => {
      const result = await browserOpen(repository, registry, config, input);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'browser_navigate',
    {
      description: 'Navigate active browser session to target URL',
      inputSchema: {
        sessionId: z.string(),
        url: z.string().url()
      }
    },
    async (input) => {
      const result = await browserNavigate(repository, registry, config, input);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'browser_interact',
    {
      description: 'Perform click/type/fill/press/select interactions in browser session',
      inputSchema: {
        sessionId: z.string(),
        action: z.enum(['click', 'type', 'fill', 'press', 'select']),
        selector: z.string(),
        value: z.string().optional()
      }
    },
    async (input) => {
      const result = await browserInteract(repository, registry, input);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'browser_assert',
    {
      description: 'Run browser assertions and persist pass/fail logs',
      inputSchema: {
        sessionId: z.string(),
        selector: z.string().optional(),
        textIncludes: z.string().optional(),
        exists: z.boolean().optional(),
        timeoutMs: z.number().int().nonnegative().optional()
      }
    },
    async (input) => {
      const result = await browserAssert(repository, registry, input);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'browser_screenshot',
    {
      description: 'Capture screenshot in browser session and persist path',
      inputSchema: {
        sessionId: z.string(),
        label: z.string().optional(),
        fullPage: z.boolean().optional()
      }
    },
    async (input) => {
      const result = await browserScreenshot(repository, registry, config, input);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'browser_get_console',
    {
      description: 'Fetch persisted console logs for a browser session',
      inputSchema: {
        sessionId: z.string()
      }
    },
    async ({ sessionId }) => {
      const result = await browserGetConsole(repository, sessionId);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'browser_get_errors',
    {
      description: 'Fetch persisted runtime error logs for a browser session',
      inputSchema: {
        sessionId: z.string()
      }
    },
    async ({ sessionId }) => {
      const result = await browserGetErrors(repository, sessionId);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'browser_get_network',
    {
      description: 'Fetch persisted network logs for a browser session',
      inputSchema: {
        sessionId: z.string()
      }
    },
    async ({ sessionId }) => {
      const result = await browserGetNetwork(repository, sessionId);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'browser_close',
    {
      description: 'Close browser session and finalize persisted summary',
      inputSchema: {
        sessionId: z.string()
      }
    },
    async ({ sessionId }) => {
      const result = await browserClose(repository, registry, sessionId);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'run_pipeline',
    {
      description: 'Run dual-track pipeline: CLI tests first, then optional browser tests',
      inputSchema: {
        project: z.string().optional(),
        cliCommand: z.string().optional(),
        featureName: z.string().optional(),
        gitCommit: z
          .object({
            enabled: z.boolean().optional(),
            commitMessage: z.string().optional(),
            addPaths: z.array(z.string()).optional()
          })
          .optional(),
        compactCheck: z
          .object({
            contextText: z.string().optional(),
            contextChars: z.number().int().nonnegative().optional(),
            warningThreshold: z.number().positive().optional(),
            compactThreshold: z.number().positive().optional(),
            estimatedMaxChars: z.number().int().positive().optional()
          })
          .optional(),
        browser: z
          .object({
            enabled: z.boolean(),
            startUrl: z.string().url(),
            interactions: z
              .array(
                z.object({
                  action: z.enum(['click', 'type', 'fill', 'press', 'select']),
                  selector: z.string(),
                  value: z.string().optional()
                })
              )
              .optional(),
            assertions: z
              .array(
                z.object({
                  selector: z.string().optional(),
                  textIncludes: z.string().optional(),
                  exists: z.boolean().optional(),
                  timeoutMs: z.number().int().nonnegative().optional()
                })
              )
              .optional()
          })
          .optional(),
        maxIterations: z.number().int().positive().max(10).optional()
      }
    },
    async (input) => {
      const result = await runPipeline(repository, registry, config, input);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'git_commit_feature',
    {
      description:
        'When a complete small feature is done and tests pass, create a git commit according to configured policy.',
      inputSchema: {
        featureName: z.string().optional(),
        commitMessage: z.string().optional(),
        addPaths: z.array(z.string()).optional(),
        enabled: z.boolean().optional()
      }
    },
    async ({ featureName, commitMessage, addPaths, enabled }) => {
      const result = await commitFeatureWithPolicy(config, {
        projectRoot: config.projectRoot,
        featureName,
        commitMessage,
        addPaths,
        autoCommit: enabled
      });
      return toToolResult(result);
    }
  );

  server.registerTool(
    'git_status_summary',
    {
      description: 'Get current git status summary (changed/staged/unstaged files) for commit decision.',
      inputSchema: {}
    },
    async () => {
      const result = await summarizeGitStatus(config.projectRoot);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'check_compact',
    {
      description:
        'Check context usage ratio and decide whether to compact: none / warn / compact. Default policy: warn at 80%, compact at 100%.',
      inputSchema: {
        contextText: z.string().optional(),
        contextChars: z.number().int().nonnegative().optional(),
        warningThreshold: z.number().positive().optional(),
        compactThreshold: z.number().positive().optional(),
        estimatedMaxChars: z.number().int().positive().optional()
      }
    },
    async ({ contextText, contextChars, warningThreshold, compactThreshold, estimatedMaxChars }) => {
      const result = checkCompactPolicy(config, {
        contextText,
        contextChars,
        warningThreshold,
        compactThreshold,
        estimatedMaxChars
      });
      return toToolResult(result);
    }
  );

  server.registerTool(
    'propose_requirements',
    {
      description:
        'Generate exactly 10 requirement/optimization directions from test evidence (CLI + browser logs/summaries).',
      inputSchema: {
        sessionIds: z.array(z.string()).optional(),
        recentSessions: z.number().int().positive().max(50).optional()
      }
    },
    async ({ sessionIds, recentSessions }) => {
      const result = proposeRequirements(repository, {
        sessionIds,
        recentSessions
      });
      return toToolResult(result);
    }
  );

  server.registerTool(
    'test_get_session_logs',
    {
      description: 'Get persisted logs + screenshots + summary for any test session',
      inputSchema: {
        sessionId: z.string()
      }
    },
    async ({ sessionId }) => {
      const result = getSessionLogs(repository, sessionId);
      return toToolResult(result);
    }
  );

  server.registerTool(
    'test_compare_sessions',
    {
      description: 'Compare two persisted test sessions',
      inputSchema: {
        sessionA: z.string(),
        sessionB: z.string()
      }
    },
    async ({ sessionA, sessionB }) => {
      const result = compareSessions(repository, sessionA, sessionB);
      return toToolResult(result);
    }
  );

  return server;
}

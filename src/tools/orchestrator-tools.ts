import type { AutoDevConfig } from '../config.js';
import type { LogRepository } from '../storage/repository.js';
import type { TestSessionRegistry } from '../test-session-registry.js';
import { runCliTests } from './cli-tools.js';
import { checkCompactPolicy, type CheckCompactInput } from './compact-tools.js';
import { commitFeatureWithPolicy } from './git-tools.js';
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
} from './browser-tools.js';
import { proposeRequirements } from './requirement-tools.js';

export interface PipelineInput {
  project?: string;
  cliCommand?: string;
  compactCheck?: CheckCompactInput;
  featureName?: string;
  gitCommit?: {
    enabled?: boolean;
    commitMessage?: string;
    addPaths?: string[];
  };
  browser?: {
    enabled: boolean;
    startUrl: string;
    interactions?: Array<{
      action: 'click' | 'type' | 'fill' | 'press' | 'select';
      selector: string;
      value?: string;
    }>;
    assertions?: Array<{
      selector?: string;
      textIncludes?: string;
      exists?: boolean;
      timeoutMs?: number;
    }>;
  };
  maxIterations?: number;
}

export async function runPipeline(
  repository: LogRepository,
  registry: TestSessionRegistry,
  config: AutoDevConfig,
  input: PipelineInput
): Promise<{
  status: 'passed' | 'failed';
  cli: { sessionId: string; status: string; exitCode: number };
  browser?: {
    sessionId: string;
    status: string;
    summary: Record<string, unknown>;
  };
  suggestedRequirements: ReturnType<typeof proposeRequirements>;
  compactSuggestion: ReturnType<typeof checkCompactPolicy>;
  gitCommit: Awaited<ReturnType<typeof commitFeatureWithPolicy>>;
}> {
  const iterations = Math.max(1, Math.min(input.maxIterations ?? config.pipelineMaxIterations, 10));

  let lastCliResult: Awaited<ReturnType<typeof runCliTests>> | null = null;
  let browserResult: { sessionId: string; status: string; summary: Record<string, unknown> } | undefined;

  const makeCommitResult = async (pipelineStatus: 'passed' | 'failed') => {
    if (pipelineStatus !== 'passed') {
      return {
        attempted: false,
        committed: false,
        skipped: true,
        repoDetected: false,
        reason: '流水线未通过，跳过自动提交。'
      };
    }

    return commitFeatureWithPolicy(config, {
      projectRoot: config.projectRoot,
      featureName: input.featureName,
      commitMessage: input.gitCommit?.commitMessage,
      addPaths: input.gitCommit?.addPaths,
      autoCommit: input.gitCommit?.enabled
    });
  };

  for (let i = 1; i <= iterations; i += 1) {
    lastCliResult = await runCliTests(repository, config, {
      command: input.cliCommand,
      project: input.project,
      metadata: { pipelineIteration: i }
    });

    if (lastCliResult.status !== 'passed') {
      const suggestedRequirements = proposeRequirements(repository, { recentSessions: 8 });
      const compactSuggestion = checkCompactPolicy(config, input.compactCheck);
      const gitCommit = await makeCommitResult('failed');
      return {
        status: 'failed',
        cli: {
          sessionId: lastCliResult.sessionId,
          status: lastCliResult.status,
          exitCode: lastCliResult.exitCode
        },
        suggestedRequirements,
        compactSuggestion,
        gitCommit
      };
    }

    if (!input.browser?.enabled) {
      const suggestedRequirements = proposeRequirements(repository, { recentSessions: 8 });
      const compactSuggestion = checkCompactPolicy(config, input.compactCheck);
      const gitCommit = await makeCommitResult('passed');
      return {
        status: 'passed',
        cli: {
          sessionId: lastCliResult.sessionId,
          status: lastCliResult.status,
          exitCode: lastCliResult.exitCode
        },
        suggestedRequirements,
        compactSuggestion,
        gitCommit
      };
    }

    const browserSession = await browserOpen(repository, registry, config, {
      url: input.browser.startUrl,
      project: input.project,
      metadata: { pipelineIteration: i }
    });

    try {
      await browserNavigate(repository, registry, config, {
        sessionId: browserSession.sessionId,
        url: input.browser.startUrl
      });

      for (const step of input.browser.interactions ?? []) {
        await browserInteract(repository, registry, {
          sessionId: browserSession.sessionId,
          action: step.action,
          selector: step.selector,
          value: step.value
        });
      }

      for (const assertion of input.browser.assertions ?? []) {
        const result = await browserAssert(repository, registry, {
          sessionId: browserSession.sessionId,
          ...assertion
        });

        if (!result.pass) {
          await browserScreenshot(repository, registry, config, {
            sessionId: browserSession.sessionId,
            label: 'assertion-failure'
          });
        }
      }

      const closed = await browserClose(repository, registry, browserSession.sessionId);
      browserResult = {
        sessionId: browserSession.sessionId,
        status: closed.status,
        summary: closed.summary
      };

      if (browserResult.status === 'passed') {
        const suggestedRequirements = proposeRequirements(repository, { recentSessions: 8 });
        const compactSuggestion = checkCompactPolicy(config, input.compactCheck);
        const gitCommit = await makeCommitResult('passed');
        return {
          status: 'passed',
          cli: {
            sessionId: lastCliResult.sessionId,
            status: lastCliResult.status,
            exitCode: lastCliResult.exitCode
          },
          browser: browserResult,
          suggestedRequirements,
          compactSuggestion,
          gitCommit
        };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      repository.appendLog({
        sessionId: browserSession.sessionId,
        track: 'browser',
        type: 'error',
        level: 'error',
        content: `Pipeline browser stage error: ${message}`
      });

      const closed = await browserClose(repository, registry, browserSession.sessionId);
      browserResult = {
        sessionId: browserSession.sessionId,
        status: closed.status,
        summary: closed.summary
      };
    }
  }

  const suggestedRequirements = proposeRequirements(repository, { recentSessions: 8 });
  const compactSuggestion = checkCompactPolicy(config, input.compactCheck);
  const gitCommit = await makeCommitResult('failed');
  return {
    status: 'failed',
    cli: {
      sessionId: lastCliResult?.sessionId ?? 'unknown',
      status: lastCliResult?.status ?? 'error',
      exitCode: lastCliResult?.exitCode ?? -1
    },
    browser: browserResult,
    suggestedRequirements,
    compactSuggestion,
    gitCommit
  };
}

export function getSessionLogs(repository: LogRepository, sessionId: string): {
  session: ReturnType<LogRepository['getSession']>;
  logs: ReturnType<LogRepository['getSessionLogs']>;
  screenshots: ReturnType<LogRepository['getSessionScreenshots']>;
  summary: ReturnType<LogRepository['summarizeSession']>;
  browser: {
    console: Awaited<ReturnType<typeof browserGetConsole>>;
    errors: Awaited<ReturnType<typeof browserGetErrors>>;
    network: Awaited<ReturnType<typeof browserGetNetwork>>;
  };
} {
  const session = repository.getSession(sessionId);
  const logs = repository.getSessionLogs(sessionId);
  const screenshots = repository.getSessionScreenshots(sessionId);
  const summary = repository.summarizeSession(sessionId);

  const consoleLogs = {
    logs: logs
      .filter((log) => log.type === 'console')
      .map((log) => ({ timestamp: log.timestamp, level: log.level, content: log.content }))
  };

  const errors = {
    errors: logs
      .filter((log) => log.type === 'error')
      .map((log) => ({ timestamp: log.timestamp, content: log.content, source: log.source }))
  };

  const network = {
    requests: logs
      .filter((log) => log.type === 'network')
      .map((log) => ({ timestamp: log.timestamp, url: log.source, status: log.content }))
  };

  return {
    session,
    logs,
    screenshots,
    summary,
    browser: {
      console: consoleLogs,
      errors,
      network
    }
  };
}

export function compareSessions(repository: LogRepository, sessionA: string, sessionB: string): {
  sessionA: string;
  sessionB: string;
  summaryA: ReturnType<LogRepository['summarizeSession']>;
  summaryB: ReturnType<LogRepository['summarizeSession']>;
  delta: {
    totalLogs: number;
    failedAssertions: number;
    errors: number;
    warnings: number;
  };
} {
  const summaryA = repository.summarizeSession(sessionA);
  const summaryB = repository.summarizeSession(sessionB);

  return {
    sessionA,
    sessionB,
    summaryA,
    summaryB,
    delta: {
      totalLogs: summaryB.totalLogs - summaryA.totalLogs,
      failedAssertions: summaryB.failedAssertions - summaryA.failedAssertions,
      errors: summaryB.errors - summaryA.errors,
      warnings: summaryB.warnings - summaryA.warnings
    }
  };
}

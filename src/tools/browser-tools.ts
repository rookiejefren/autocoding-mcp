import { chromium, type BrowserContextOptions, type CDPSession, type Page } from 'playwright';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cwd } from 'node:process';
import type { AutoDevConfig } from '../config.js';
import type { LogRepository } from '../storage/repository.js';
import type { TestSessionRegistry } from '../test-session-registry.js';
import { ensureDir } from '../utils/fs.js';

export interface BrowserOpenInput {
  url?: string;
  project?: string;
  headless?: boolean;
  viewport?: {
    width: number;
    height: number;
  };
  metadata?: Record<string, unknown>;
}

export interface BrowserNavigateInput {
  sessionId: string;
  url: string;
}

export interface BrowserInteractInput {
  sessionId: string;
  action: 'click' | 'type' | 'fill' | 'press' | 'select';
  selector: string;
  value?: string;
}

export interface BrowserAssertInput {
  sessionId: string;
  selector?: string;
  textIncludes?: string;
  exists?: boolean;
  timeoutMs?: number;
}

export interface BrowserScreenshotInput {
  sessionId: string;
  label?: string;
  fullPage?: boolean;
}

function screenshotPath(config: AutoDevConfig, sessionId: string, label: string): string {
  const timestamp = new Date().toISOString().replaceAll(':', '-');
  return join(config.screenshotsDir, `${sessionId}-${label}-${timestamp}.png`);
}

async function attachCdpListeners(sessionId: string, cdp: CDPSession, repository: LogRepository): Promise<void> {
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');

  cdp.on('Runtime.consoleAPICalled', (event) => {
    const args = event.args.map((arg) => arg.value ?? arg.description ?? '').join(' ');
    repository.appendLog({
      sessionId,
      track: 'browser',
      type: 'console',
      level: event.type === 'error' ? 'error' : event.type === 'warning' ? 'warn' : 'info',
      content: args,
      metadata: {
        consoleType: event.type,
        executionContextId: event.executionContextId
      }
    });
  });

  cdp.on('Runtime.exceptionThrown', (event) => {
    repository.appendLog({
      sessionId,
      track: 'browser',
      type: 'error',
      level: 'error',
      content: event.exceptionDetails.text,
      metadata: {
        exception: event.exceptionDetails.exception?.description,
        stackTrace: event.exceptionDetails.stackTrace
      }
    });
  });

  cdp.on('Network.responseReceived', (event) => {
    repository.appendLog({
      sessionId,
      track: 'browser',
      type: 'network',
      level: event.response.status >= 400 ? 'error' : 'info',
      source: event.response.url,
      content: `${event.response.status} ${event.response.statusText}`,
      metadata: {
        requestId: event.requestId,
        mimeType: event.response.mimeType,
        headers: event.response.headers
      }
    });
  });
}

export async function browserOpen(
  repository: LogRepository,
  registry: TestSessionRegistry,
  config: AutoDevConfig,
  input: BrowserOpenInput
): Promise<{ sessionId: string; activeUrl: string | null }> {
  const project = input.project ?? cwd();
  const session = repository.createSession({
    project,
    track: 'browser',
    url: input.url,
    metadata: {
      headless: input.headless ?? config.browserHeadless,
      ...(input.metadata ?? {})
    }
  });

  const contextOptions: BrowserContextOptions = {
    viewport: input.viewport ?? { width: 1440, height: 900 }
  };

  const browser = await chromium.launch({ headless: input.headless ?? config.browserHeadless });
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const cdpSession = await context.newCDPSession(page);

  await attachCdpListeners(session.id, cdpSession, repository);

  page.on('pageerror', (error) => {
    repository.appendLog({
      sessionId: session.id,
      track: 'browser',
      type: 'error',
      level: 'error',
      content: error.message,
      metadata: {
        name: error.name,
        stack: error.stack
      }
    });
  });

  if (input.url) {
    await page.goto(input.url, { timeout: config.browserTimeoutMs, waitUntil: 'domcontentloaded' });
  }

  registry.setBrowserRuntime({
    sessionId: session.id,
    browser,
    context,
    page,
    cdpSession
  });

  repository.appendLog({
    sessionId: session.id,
    track: 'browser',
    type: 'action',
    level: 'info',
    content: `Browser session opened${input.url ? ` and navigated to ${input.url}` : ''}`
  });

  return {
    sessionId: session.id,
    activeUrl: page.url() || null
  };
}

export async function browserNavigate(
  repository: LogRepository,
  registry: TestSessionRegistry,
  config: AutoDevConfig,
  input: BrowserNavigateInput
): Promise<{ url: string }> {
  const runtime = registry.getBrowserRuntime(input.sessionId);
  await runtime.page.goto(input.url, { timeout: config.browserTimeoutMs, waitUntil: 'domcontentloaded' });

  repository.appendLog({
    sessionId: input.sessionId,
    track: 'browser',
    type: 'action',
    level: 'info',
    content: `Navigated to ${input.url}`,
    metadata: { url: input.url }
  });

  return { url: runtime.page.url() };
}

export async function browserInteract(
  repository: LogRepository,
  registry: TestSessionRegistry,
  input: BrowserInteractInput
): Promise<{ message: string }> {
  const runtime = registry.getBrowserRuntime(input.sessionId);
  const page = runtime.page;

  if (input.action === 'click') {
    await page.click(input.selector);
  } else if (input.action === 'type') {
    await page.type(input.selector, input.value ?? '');
  } else if (input.action === 'fill') {
    await page.fill(input.selector, input.value ?? '');
  } else if (input.action === 'press') {
    await page.press(input.selector, input.value ?? 'Enter');
  } else if (input.action === 'select') {
    await page.selectOption(input.selector, input.value ?? '');
  }

  repository.appendLog({
    sessionId: input.sessionId,
    track: 'browser',
    type: 'action',
    level: 'info',
    content: `${input.action} on ${input.selector}`,
    metadata: {
      action: input.action,
      selector: input.selector,
      value: input.value
    }
  });

  return {
    message: `Performed ${input.action} on ${input.selector}`
  };
}

export async function browserAssert(
  repository: LogRepository,
  registry: TestSessionRegistry,
  input: BrowserAssertInput
): Promise<{ pass: boolean; details: string }> {
  const runtime = registry.getBrowserRuntime(input.sessionId);
  const page = runtime.page;
  let pass = true;
  let details = 'Assertion passed';

  try {
    if (input.selector && input.exists !== undefined) {
      const locator = page.locator(input.selector);
      const count = await locator.count();
      const actualExists = count > 0;

      if (actualExists !== input.exists) {
        pass = false;
        details = `Expected selector ${input.selector} exists=${input.exists}, got ${actualExists}`;
      }
    }

    if (pass && input.textIncludes) {
      await page.waitForTimeout(input.timeoutMs ?? 0);
      const bodyText = (await page.textContent('body')) ?? '';
      if (!bodyText.includes(input.textIncludes)) {
        pass = false;
        details = `Expected page text to include: ${input.textIncludes}`;
      }
    }
  } catch (error) {
    pass = false;
    details = error instanceof Error ? error.message : String(error);
  }

  repository.appendLog({
    sessionId: input.sessionId,
    track: 'browser',
    type: 'assertion',
    level: pass ? 'pass' : 'fail',
    content: details,
    metadata: {
      selector: input.selector,
      textIncludes: input.textIncludes,
      exists: input.exists,
      timeoutMs: input.timeoutMs
    }
  });

  return { pass, details };
}

export async function browserScreenshot(
  repository: LogRepository,
  registry: TestSessionRegistry,
  config: AutoDevConfig,
  input: BrowserScreenshotInput
): Promise<{ filePath: string }> {
  const runtime = registry.getBrowserRuntime(input.sessionId);
  ensureDir(config.screenshotsDir);
  const label = input.label ?? randomUUID().slice(0, 8);
  const filePath = screenshotPath(config, input.sessionId, label);
  await runtime.page.screenshot({ path: filePath, fullPage: input.fullPage ?? true });

  const logId = repository.appendLog({
    sessionId: input.sessionId,
    track: 'browser',
    type: 'screenshot',
    level: 'info',
    content: `Screenshot captured: ${filePath}`,
    metadata: {
      label,
      fullPage: input.fullPage ?? true
    }
  });

  repository.addScreenshot({
    sessionId: input.sessionId,
    filePath,
    label,
    logId
  });

  return { filePath };
}

export async function browserGetConsole(
  repository: LogRepository,
  sessionId: string
): Promise<{ logs: Array<{ timestamp: string; level: string; content: string }> }> {
  const logs = repository
    .getSessionLogs(sessionId)
    .filter((log) => log.type === 'console')
    .map((log) => ({
      timestamp: log.timestamp,
      level: log.level,
      content: log.content
    }));

  return { logs };
}

export async function browserGetErrors(
  repository: LogRepository,
  sessionId: string
): Promise<{ errors: Array<{ timestamp: string; content: string; source: string | null }> }> {
  const errors = repository
    .getSessionLogs(sessionId)
    .filter((log) => log.type === 'error')
    .map((log) => ({
      timestamp: log.timestamp,
      content: log.content,
      source: log.source
    }));

  return { errors };
}

export async function browserGetNetwork(
  repository: LogRepository,
  sessionId: string
): Promise<{ requests: Array<{ timestamp: string; url: string | null; status: string }> }> {
  const requests = repository
    .getSessionLogs(sessionId)
    .filter((log) => log.type === 'network')
    .map((log) => ({
      timestamp: log.timestamp,
      url: log.source,
      status: log.content
    }));

  return { requests };
}

export async function browserClose(
  repository: LogRepository,
  registry: TestSessionRegistry,
  sessionId: string
): Promise<{ status: string; summary: Record<string, unknown> }> {
  const runtime = registry.getBrowserRuntime(sessionId);
  await runtime.context.close();
  await runtime.browser.close();
  registry.removeBrowserRuntime(sessionId);

  const summary = repository.summarizeSession(sessionId);
  const status = summary.failedAssertions > 0 || summary.errors > 0 ? 'failed' : 'passed';
  const summaryRecord: Record<string, unknown> = {
    totalLogs: summary.totalLogs,
    passedAssertions: summary.passedAssertions,
    failedAssertions: summary.failedAssertions,
    errors: summary.errors,
    warnings: summary.warnings,
    byType: summary.byType
  };
  repository.completeSession(sessionId, status, summaryRecord);

  return {
    status,
    summary: summaryRecord
  };
}

export async function forceCloseAllBrowserSessions(
  repository: LogRepository,
  registry: TestSessionRegistry
): Promise<void> {
  for (const sessionId of registry.listActiveBrowserSessions()) {
    try {
      await browserClose(repository, registry, sessionId);
    } catch {
      registry.removeBrowserRuntime(sessionId);
    }
  }
}

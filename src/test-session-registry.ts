import type { Browser, BrowserContext, CDPSession, Page } from 'playwright';

export interface BrowserRuntime {
  sessionId: string;
  browser: Browser;
  context: BrowserContext;
  page: Page;
  cdpSession: CDPSession;
}

export class TestSessionRegistry {
  private readonly browserRuntimes = new Map<string, BrowserRuntime>();

  setBrowserRuntime(runtime: BrowserRuntime): void {
    this.browserRuntimes.set(runtime.sessionId, runtime);
  }

  getBrowserRuntime(sessionId: string): BrowserRuntime {
    const runtime = this.browserRuntimes.get(sessionId);
    if (!runtime) {
      throw new Error(`No active browser runtime found for session: ${sessionId}`);
    }

    return runtime;
  }

  removeBrowserRuntime(sessionId: string): void {
    this.browserRuntimes.delete(sessionId);
  }

  listActiveBrowserSessions(): string[] {
    return [...this.browserRuntimes.keys()];
  }
}

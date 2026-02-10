import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { createAutoDevServer } from './server.js';
import { createDatabase } from './storage/database.js';
import { LogRepository } from './storage/repository.js';
import { TestSessionRegistry } from './test-session-registry.js';
import { forceCloseAllBrowserSessions } from './tools/browser-tools.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDatabase(config.databasePath);
  const repository = new LogRepository(db);
  const registry = new TestSessionRegistry();
  const server = createAutoDevServer({ config, repository, registry });
  const transport = new StdioServerTransport();

  const shutdown = async () => {
    await forceCloseAllBrowserSessions(repository, registry);
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });

  process.on('SIGTERM', () => {
    void shutdown();
  });

  await server.connect(transport);
}

void main();

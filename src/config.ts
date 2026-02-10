import { join } from 'node:path';
import { cwd } from 'node:process';
import { toAbsolutePath, readJsonFile } from './utils/fs.js';

export interface AutoDevConfig {
  projectRoot: string;
  databasePath: string;
  screenshotsDir: string;
  defaultCliTestCommand: string;
  browserHeadless: boolean;
  browserTimeoutMs: number;
  pipelineMaxIterations: number;
  compactPolicy: {
    enabled: boolean;
    warningThreshold: number;
    compactThreshold: number;
    estimatedMaxChars: number;
  };
  gitPolicy: {
    enabled: boolean;
    autoCommitOnFeatureComplete: boolean;
    defaultCommitPrefix: string;
    protectSensitiveFiles: boolean;
    sensitiveFilePatterns: string[];
  };
}

interface ConfigFileShape {
  projectRoot?: string;
  storage?: {
    databasePath?: string;
    screenshotsDir?: string;
  };
  commands?: {
    test?: string;
  };
  browser?: {
    headless?: boolean;
    timeoutMs?: number;
  };
  pipeline?: {
    maxIterations?: number;
  };
  compact?: {
    enabled?: boolean;
    warningThreshold?: number;
    compactThreshold?: number;
    estimatedMaxChars?: number;
  };
  git?: {
    enabled?: boolean;
    autoCommitOnFeatureComplete?: boolean;
    defaultCommitPrefix?: string;
    protectSensitiveFiles?: boolean;
    sensitiveFilePatterns?: string[];
  };
}

const DEFAULT_DB_PATH = '.autodev/logs/autodev.db';
const DEFAULT_SCREENSHOT_PATH = '.autodev/logs/screenshots';
const DEFAULT_TEST_COMMAND = 'npm test';

export function loadConfig(): AutoDevConfig {
  const workdir = cwd();
  const configPath = join(workdir, 'autodev.config.json');
  const fromFile = readJsonFile<ConfigFileShape>(configPath);

  const projectRoot = toAbsolutePath(fromFile?.projectRoot ?? '.', workdir);
  const databasePath = toAbsolutePath(fromFile?.storage?.databasePath ?? DEFAULT_DB_PATH, projectRoot);
  const screenshotsDir = toAbsolutePath(fromFile?.storage?.screenshotsDir ?? DEFAULT_SCREENSHOT_PATH, projectRoot);

  return {
    projectRoot,
    databasePath,
    screenshotsDir,
    defaultCliTestCommand: fromFile?.commands?.test ?? DEFAULT_TEST_COMMAND,
    browserHeadless: fromFile?.browser?.headless ?? true,
    browserTimeoutMs: fromFile?.browser?.timeoutMs ?? 15000,
    pipelineMaxIterations: fromFile?.pipeline?.maxIterations ?? 3,
    compactPolicy: {
      enabled: fromFile?.compact?.enabled ?? true,
      warningThreshold: fromFile?.compact?.warningThreshold ?? 0.8,
      compactThreshold: fromFile?.compact?.compactThreshold ?? 1,
      estimatedMaxChars: fromFile?.compact?.estimatedMaxChars ?? 120000
    },
    gitPolicy: {
      enabled: fromFile?.git?.enabled ?? true,
      autoCommitOnFeatureComplete: fromFile?.git?.autoCommitOnFeatureComplete ?? true,
      defaultCommitPrefix: fromFile?.git?.defaultCommitPrefix ?? 'feat',
      protectSensitiveFiles: fromFile?.git?.protectSensitiveFiles ?? true,
      sensitiveFilePatterns: fromFile?.git?.sensitiveFilePatterns ?? [
        '(^|/)\\.env(\\..*)?$',
        '(^|/)credentials\\.json$',
        '(^|/)secret(s)?(\\.|$)',
        '(^|/).+\\.pem$',
        '(^|/).+\\.key$'
      ]
    }
  };
}

export type Track = 'cli' | 'browser';

export type TestSessionStatus = 'running' | 'passed' | 'failed' | 'error';

export type LogType =
  | 'test_result'
  | 'console'
  | 'error'
  | 'network'
  | 'screenshot'
  | 'assertion'
  | 'action';

export type LogLevel = 'info' | 'warn' | 'error' | 'debug' | 'pass' | 'fail';

export interface TestSession {
  id: string;
  project: string;
  track: Track;
  url: string | null;
  startedAt: string;
  finishedAt: string | null;
  status: TestSessionStatus;
  summary: unknown | null;
  metadata: unknown | null;
}

export interface TestLog {
  id: number;
  sessionId: string;
  track: Track;
  timestamp: string;
  type: LogType;
  level: LogLevel;
  source: string | null;
  content: string;
  metadata: unknown | null;
}

export interface ScreenshotRecord {
  id: number;
  sessionId: string;
  logId: number | null;
  filePath: string;
  label: string;
  takenAt: string;
}

export interface SessionSummary {
  totalLogs: number;
  passedAssertions: number;
  failedAssertions: number;
  errors: number;
  warnings: number;
  byType: Record<string, number>;
}

export type RequirementCategory =
  | 'feature'
  | 'quality'
  | 'performance'
  | 'reliability'
  | 'security'
  | 'observability'
  | 'testing'
  | 'devex';

export interface RequirementDirection {
  id: string;
  title: string;
  direction: string;
  category: RequirementCategory;
  categoryLabel: string;
  rationale: string;
  evidence: string[];
  acceptanceCriteria: string[];
  estimatedEffort: 'S' | 'M' | 'L';
  estimatedEffortLabel: string;
  impact: number;
  confidence: number;
  effort: number;
  priorityScore: number;
  scoringFormula: string;
}

export interface CompactPolicy {
  enabled: boolean;
  warningThreshold: number;
  compactThreshold: number;
}

export interface CompactCheckResult {
  contextChars: number;
  estimatedMaxChars: number;
  usageRatio: number;
  usagePercent: number;
  action: 'none' | 'warn' | 'compact';
  policy: CompactPolicy;
  advice: string;
}

export interface GitStatusSummary {
  repoDetected: boolean;
  branch?: string;
  hasChanges: boolean;
  changedFiles: string[];
  stagedFiles: string[];
  unstagedFiles: string[];
}

export interface GitCommitResult {
  attempted: boolean;
  committed: boolean;
  skipped: boolean;
  repoDetected: boolean;
  reason?: string;
  message?: string;
  branch?: string;
  commitHash?: string;
  stagedFiles?: string[];
  blockedFiles?: string[];
  stdout?: string;
  stderr?: string;
}

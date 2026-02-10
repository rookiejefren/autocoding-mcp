import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  LogLevel,
  LogType,
  ScreenshotRecord,
  SessionSummary,
  TestLog,
  TestSession,
  TestSessionStatus,
  Track
} from '../types.js';

interface CreateSessionInput {
  project: string;
  track: Track;
  url?: string;
  metadata?: unknown;
}

interface AppendLogInput {
  sessionId: string;
  track: Track;
  type: LogType;
  level: LogLevel;
  source?: string;
  content: string;
  metadata?: unknown;
}

interface AddScreenshotInput {
  sessionId: string;
  filePath: string;
  label: string;
  logId?: number;
}

const toJson = (value: unknown): string | null => (value === undefined ? null : JSON.stringify(value));

const fromJson = <T>(value: string | null): T | null => {
  if (!value) {
    return null;
  }

  return JSON.parse(value) as T;
};

const nowIso = (): string => new Date().toISOString();

export class LogRepository {
  constructor(private readonly db: Database.Database) {}

  createSession(input: CreateSessionInput): TestSession {
    const id = randomUUID();
    const startedAt = nowIso();
    this.db
      .prepare(
        `
        INSERT INTO test_sessions (id, project, track, url, started_at, status, metadata)
        VALUES (@id, @project, @track, @url, @startedAt, @status, @metadata)
      `
      )
      .run({
        id,
        project: input.project,
        track: input.track,
        url: input.url ?? null,
        startedAt,
        status: 'running' satisfies TestSessionStatus,
        metadata: toJson(input.metadata)
      });

    return {
      id,
      project: input.project,
      track: input.track,
      url: input.url ?? null,
      startedAt,
      finishedAt: null,
      status: 'running',
      summary: null,
      metadata: input.metadata ?? null
    };
  }

  completeSession(sessionId: string, status: TestSessionStatus, summary?: unknown): void {
    this.db
      .prepare(
        `
        UPDATE test_sessions
        SET status = @status, finished_at = @finishedAt, summary = @summary
        WHERE id = @sessionId
      `
      )
      .run({
        sessionId,
        status,
        finishedAt: nowIso(),
        summary: toJson(summary)
      });
  }

  appendLog(input: AppendLogInput): number {
    const result = this.db
      .prepare(
        `
        INSERT INTO test_logs (session_id, track, timestamp, type, level, source, content, metadata)
        VALUES (@sessionId, @track, @timestamp, @type, @level, @source, @content, @metadata)
      `
      )
      .run({
        sessionId: input.sessionId,
        track: input.track,
        timestamp: nowIso(),
        type: input.type,
        level: input.level,
        source: input.source ?? null,
        content: input.content,
        metadata: toJson(input.metadata)
      });

    return Number(result.lastInsertRowid);
  }

  addScreenshot(input: AddScreenshotInput): number {
    const result = this.db
      .prepare(
        `
        INSERT INTO screenshots (session_id, log_id, file_path, label, taken_at)
        VALUES (@sessionId, @logId, @filePath, @label, @takenAt)
      `
      )
      .run({
        sessionId: input.sessionId,
        logId: input.logId ?? null,
        filePath: input.filePath,
        label: input.label,
        takenAt: nowIso()
      });

    return Number(result.lastInsertRowid);
  }

  getSession(sessionId: string): TestSession | null {
    const row = this.db
      .prepare(
        `
        SELECT id, project, track, url, started_at, finished_at, status, summary, metadata
        FROM test_sessions
        WHERE id = ?
      `
      )
      .get(sessionId) as
      | {
          id: string;
          project: string;
          track: Track;
          url: string | null;
          started_at: string;
          finished_at: string | null;
          status: TestSessionStatus;
          summary: string | null;
          metadata: string | null;
        }
      | undefined;

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      project: row.project,
      track: row.track,
      url: row.url,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      status: row.status,
      summary: fromJson<unknown>(row.summary),
      metadata: fromJson<unknown>(row.metadata)
    };
  }

  listRecentSessions(limit = 20): TestSession[] {
    const rows = this.db
      .prepare(
        `
        SELECT id, project, track, url, started_at, finished_at, status, summary, metadata
        FROM test_sessions
        ORDER BY started_at DESC
        LIMIT ?
      `
      )
      .all(limit) as Array<{
      id: string;
      project: string;
      track: Track;
      url: string | null;
      started_at: string;
      finished_at: string | null;
      status: TestSessionStatus;
      summary: string | null;
      metadata: string | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      project: row.project,
      track: row.track,
      url: row.url,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      status: row.status,
      summary: fromJson<unknown>(row.summary),
      metadata: fromJson<unknown>(row.metadata)
    }));
  }

  getSessionLogs(sessionId: string): TestLog[] {
    const rows = this.db
      .prepare(
        `
        SELECT id, session_id, track, timestamp, type, level, source, content, metadata
        FROM test_logs
        WHERE session_id = ?
        ORDER BY id ASC
      `
      )
      .all(sessionId) as Array<{
      id: number;
      session_id: string;
      track: Track;
      timestamp: string;
      type: LogType;
      level: LogLevel;
      source: string | null;
      content: string;
      metadata: string | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      track: row.track,
      timestamp: row.timestamp,
      type: row.type,
      level: row.level,
      source: row.source,
      content: row.content,
      metadata: fromJson<unknown>(row.metadata)
    }));
  }

  getSessionScreenshots(sessionId: string): ScreenshotRecord[] {
    const rows = this.db
      .prepare(
        `
        SELECT id, session_id, log_id, file_path, label, taken_at
        FROM screenshots
        WHERE session_id = ?
        ORDER BY id ASC
      `
      )
      .all(sessionId) as Array<{
      id: number;
      session_id: string;
      log_id: number | null;
      file_path: string;
      label: string;
      taken_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      logId: row.log_id,
      filePath: row.file_path,
      label: row.label,
      takenAt: row.taken_at
    }));
  }

  summarizeSession(sessionId: string): SessionSummary {
    const logs = this.getSessionLogs(sessionId);
    const byType: Record<string, number> = {};

    for (const log of logs) {
      byType[log.type] = (byType[log.type] ?? 0) + 1;
    }

    return {
      totalLogs: logs.length,
      passedAssertions: logs.filter((log) => log.type === 'assertion' && log.level === 'pass').length,
      failedAssertions: logs.filter((log) => log.type === 'assertion' && log.level === 'fail').length,
      errors: logs.filter((log) => log.level === 'error').length,
      warnings: logs.filter((log) => log.level === 'warn').length,
      byType
    };
  }
}

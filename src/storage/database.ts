import Database from 'better-sqlite3';
import { ensureParentDir } from '../utils/fs.js';

export function createDatabase(dbPath: string): Database.Database {
  ensureParentDir(dbPath);
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS test_sessions (
      id TEXT PRIMARY KEY,
      project TEXT NOT NULL,
      track TEXT NOT NULL,
      url TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      status TEXT NOT NULL,
      summary TEXT,
      metadata TEXT
    );

    CREATE TABLE IF NOT EXISTS test_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      track TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      type TEXT NOT NULL,
      level TEXT NOT NULL,
      source TEXT,
      content TEXT NOT NULL,
      metadata TEXT,
      FOREIGN KEY (session_id) REFERENCES test_sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS screenshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      log_id INTEGER,
      file_path TEXT NOT NULL,
      label TEXT NOT NULL,
      taken_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES test_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (log_id) REFERENCES test_logs(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_test_logs_session_id ON test_logs(session_id);
    CREATE INDEX IF NOT EXISTS idx_test_logs_track ON test_logs(track);
    CREATE INDEX IF NOT EXISTS idx_test_logs_timestamp ON test_logs(timestamp);
    CREATE INDEX IF NOT EXISTS idx_sessions_track ON test_sessions(track);
  `);

  return db;
}

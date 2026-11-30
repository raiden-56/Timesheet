import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  emp_code      TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('employee','manager','admin')),
  manager_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  department    TEXT,
  designation   TEXT,
  join_date     TEXT,
  active        INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS projects (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name       TEXT NOT NULL,
  client     TEXT,
  billable   INTEGER NOT NULL DEFAULT 1,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS time_entries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  project_id  INTEGER NOT NULL REFERENCES projects(id),
  activity    TEXT NOT NULL,
  hours       REAL NOT NULL CHECK (hours > 0 AND hours <= 24),
  start_time  TEXT,
  end_time    TEXT,
  description TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_entries_user_date ON time_entries(user_id, date);

CREATE TABLE IF NOT EXISTS timesheet_weeks (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start   TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('submitted','approved','rejected')),
  total_hours  REAL NOT NULL DEFAULT 0,
  note         TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by  INTEGER REFERENCES users(id),
  reviewed_at  TEXT,
  review_comment TEXT,
  UNIQUE (user_id, week_start)
);

CREATE TABLE IF NOT EXISTS leave_types (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  annual_quota  REAL NOT NULL DEFAULT 0,
  paid          INTEGER NOT NULL DEFAULT 1,
  unlimited     INTEGER NOT NULL DEFAULT 0,
  color         TEXT NOT NULL DEFAULT '#2563eb',
  active        INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS leave_allocations (
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  leave_type_id INTEGER NOT NULL REFERENCES leave_types(id) ON DELETE CASCADE,
  year          INTEGER NOT NULL,
  allocated     REAL NOT NULL,
  PRIMARY KEY (user_id, leave_type_id, year)
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  leave_type_id  INTEGER NOT NULL REFERENCES leave_types(id),
  start_date     TEXT NOT NULL,
  end_date       TEXT NOT NULL,
  half_day       TEXT CHECK (half_day IN ('first','second')),
  days           REAL NOT NULL,
  reason         TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  applied_at     TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by    INTEGER REFERENCES users(id),
  reviewed_at    TEXT,
  review_comment TEXT
);
CREATE INDEX IF NOT EXISTS idx_leave_user ON leave_requests(user_id, start_date);

CREATE TABLE IF NOT EXISTS holidays (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  date     TEXT NOT NULL UNIQUE,
  name     TEXT NOT NULL,
  type     TEXT NOT NULL DEFAULT 'public' CHECK (type IN ('public','optional'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  body       TEXT,
  link       TEXT,
  read       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER,
  action     TEXT NOT NULL,
  entity     TEXT,
  entity_id  INTEGER,
  detail     TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export const DEFAULT_SETTINGS = {
  company_name: 'Your Company',
  daily_target_hours: '8',
  max_daily_hours: '16',
  allow_future_entries: 'false',
  lock_after_days: '30',
};

let db;

export function openDb(file = config.dbFile) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v);
  return db;
}

export function getDb() {
  if (!db) openDb();
  return db;
}

// Small helpers so route code stays readable.
export const all = (sql, ...p) => getDb().prepare(sql).all(...p.map(norm));
export const get = (sql, ...p) => getDb().prepare(sql).get(...p.map(norm));
export const run = (sql, ...p) => {
  const r = getDb().prepare(sql).run(...p.map(norm));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
};

// node:sqlite rejects undefined/boolean; map them to SQLite-friendly values.
function norm(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

export function tx(fn) {
  const d = getDb();
  d.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    d.exec('COMMIT');
    return out;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}

export function getSettings() {
  const rows = all('SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return {
    company_name: s.company_name,
    daily_target_hours: Number(s.daily_target_hours),
    max_daily_hours: Number(s.max_daily_hours),
    allow_future_entries: s.allow_future_entries === 'true',
    lock_after_days: Number(s.lock_after_days),
  };
}

export function audit(userId, action, entity, entityId, detail) {
  run(
    'INSERT INTO audit_log (user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?)',
    userId, action, entity, entityId, detail ? JSON.stringify(detail) : null,
  );
}

export function notify(userId, title, body, link) {
  if (!userId) return;
  run('INSERT INTO notifications (user_id, title, body, link) VALUES (?,?,?,?)', userId, title, body, link);
}

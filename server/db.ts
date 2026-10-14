// SQLite (node:sqlite) store for API keys, render jobs and the usage ledger.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Db = DatabaseSync;

export function openDb(dataDir: string): Db {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, "studio.db"));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      prefix TEXT NOT NULL,
      monthly_render_limit INTEGER,
      created_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE TABLE IF NOT EXISTS renders (
      id TEXT PRIMARY KEY,
      key_id TEXT NOT NULL REFERENCES api_keys(id),
      template TEXT NOT NULL,
      input_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
      stage TEXT,
      progress REAL NOT NULL DEFAULT 0,
      error TEXT,
      result_json TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS renders_by_key ON renders (key_id, created_at);
    CREATE INDEX IF NOT EXISTS renders_by_status ON renders (status, created_at);
    CREATE TABLE IF NOT EXISTS usage_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_id TEXT NOT NULL REFERENCES api_keys(id),
      render_id TEXT,
      kind TEXT NOT NULL CHECK (kind IN ('render', 'preview')),
      template TEXT NOT NULL,
      seconds REAL NOT NULL DEFAULT 0,
      frames INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS usage_by_key ON usage_events (key_id, created_at);
  `);
  // Added after the first release: a reel spends one unit per chapter.
  const columns = db.prepare("PRAGMA table_info(renders)").all() as { name: string }[];
  if (!columns.some((c) => c.name === "units")) db.exec("ALTER TABLE renders ADD COLUMN units INTEGER NOT NULL DEFAULT 1");
  // Self-serve accounts: a trial (a few watermarked renders) until a Stripe subscription is active.
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      stripe_customer_id TEXT UNIQUE,
      stripe_subscription_id TEXT,
      subscription_status TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS signups (ip TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS signups_by_ip ON signups (ip, created_at);
    CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, type TEXT NOT NULL, received_at TEXT NOT NULL);
  `);
  const keyColumns = db.prepare("PRAGMA table_info(api_keys)").all() as { name: string }[];
  if (!keyColumns.some((c) => c.name === "account_id")) db.exec("ALTER TABLE api_keys ADD COLUMN account_id TEXT REFERENCES accounts(id)");
  if (!columns.some((c) => c.name === "watermark")) db.exec("ALTER TABLE renders ADD COLUMN watermark INTEGER NOT NULL DEFAULT 0");
  // Edited versions point at the render they were made from.
  if (!columns.some((c) => c.name === "parent_id")) db.exec("ALTER TABLE renders ADD COLUMN parent_id TEXT");
  return db;
}

export const now = () => new Date().toISOString();
/** First instant of the current UTC month, as an ISO string. */
export const monthStart = (at = new Date()) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1)).toISOString();

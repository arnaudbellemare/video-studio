// The rights statement a customer accepts before their pictures and songs are uploaded or
// sent to a video model. Each acceptance is recorded per key with the statement's version
// and SHA-256, so a changed statement is asked again. A record proves consent was given,
// not that the customer really holds the rights.
import { createHash } from "node:crypto";
import { type Db, now } from "./db.ts";
import type { ApiKey } from "./keys.ts";

import { RECAST_CONSENT_TEXT, RECAST_CONSENT_VERSION, RIGHTS_TEXT, RIGHTS_VERSION } from "./statements.ts";
export { RECAST_CONSENT_TEXT, RECAST_CONSENT_VERSION, RIGHTS_TEXT, RIGHTS_VERSION } from "./statements.ts";
export const RIGHTS_SHA256 = createHash("sha256").update(`${RIGHTS_VERSION}\n${RIGHTS_TEXT}`).digest("hex");

export function ensureRights(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rights_acceptances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_id TEXT NOT NULL REFERENCES api_keys(id),
      version TEXT NOT NULL,
      statement_sha256 TEXT NOT NULL,
      ip TEXT,
      accepted_at TEXT NOT NULL,
      UNIQUE (key_id, version)
    );
  `);
}

export function rightsAccepted(db: Db, key: ApiKey): boolean {
  return Boolean(db.prepare("SELECT 1 FROM rights_acceptances WHERE key_id = ? AND version = ? AND statement_sha256 = ?").get(key.id, RIGHTS_VERSION, RIGHTS_SHA256));
}

export function acceptRights(db: Db, key: ApiKey, version: string, ip: string): void {
  db.prepare("INSERT OR IGNORE INTO rights_acceptances (key_id, version, statement_sha256, ip, accepted_at) VALUES (?, ?, ?, ?, ?)").run(key.id, version, RIGHTS_SHA256, ip, now());
}

// Recasting puts new people in place of the people in a real video, so it asks for its own consent,
// per video: a person ticks it on the studio page (no agent, model or API-only client can give it).
export const RECAST_CONSENT_SHA256 = createHash("sha256").update(`${RECAST_CONSENT_VERSION}\n${RECAST_CONSENT_TEXT}`).digest("hex");

export function ensureRecastConsent(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS recast_consents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_id TEXT NOT NULL REFERENCES api_keys(id),
      media_id TEXT NOT NULL,
      version TEXT NOT NULL,
      statement_sha256 TEXT NOT NULL,
      ip TEXT,
      accepted_at TEXT NOT NULL,
      UNIQUE (key_id, media_id, version)
    );
  `);
}

export function recastConsented(db: Db, key: ApiKey, mediaId: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM recast_consents WHERE key_id = ? AND media_id = ? AND version = ? AND statement_sha256 = ?").get(key.id, mediaId, RECAST_CONSENT_VERSION, RECAST_CONSENT_SHA256));
}

export function consentToRecast(db: Db, key: ApiKey, mediaId: string, ip: string): void {
  db.prepare("INSERT OR IGNORE INTO recast_consents (key_id, media_id, version, statement_sha256, ip, accepted_at) VALUES (?, ?, ?, ?, ?, ?)").run(key.id, mediaId, RECAST_CONSENT_VERSION, RECAST_CONSENT_SHA256, ip, now());
}

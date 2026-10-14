// The rights statement a customer accepts before their pictures and songs are uploaded or
// sent to a video model. Each acceptance is recorded per key with the statement's version
// and SHA-256, so a changed statement is asked again. A record proves consent was given,
// not that the customer really holds the rights.
import { createHash } from "node:crypto";
import { type Db, now } from "./db.ts";
import type { ApiKey } from "./keys.ts";

export const RIGHTS_VERSION = "rights-2026-10-14-v1";
export const RIGHTS_TEXT = [
  "I own, or have permission to use, every picture and song I add here, including the faces, voices and music in them.",
  "Everyone recognisable in my pictures has agreed to appear in a video like this. I will not use anyone's likeness to embarrass, sexualise, deceive or impersonate them, and I will not add pictures of children in any sexual or harmful way.",
  "I understand Video Studio sends my files to its video model provider to make my videos, and that I am responsible for what I upload and for how I use what I make.",
].join("\n\n");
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

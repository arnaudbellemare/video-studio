// API keys: shown once at creation, stored only as a SHA-256 hash.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { type Db, now } from "./db.ts";

/** accountId is null for operator keys made with `studio keys create` (no trial or billing); set for self-serve accounts. */
export type ApiKey = { id: string; name: string; prefix: string; monthlyRenderLimit: number | null; createdAt: string; revokedAt: string | null; accountId: string | null };

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const row = (r: Record<string, unknown>): ApiKey => ({
  id: String(r.id), name: String(r.name), prefix: String(r.prefix),
  monthlyRenderLimit: r.monthly_render_limit == null ? null : Number(r.monthly_render_limit),
  createdAt: String(r.created_at), revokedAt: r.revoked_at == null ? null : String(r.revoked_at),
  accountId: r.account_id == null ? null : String(r.account_id),
});

export function createKey(db: Db, name: string, monthlyRenderLimit: number | null, accountId: string | null = null): { key: ApiKey; secret: string } {
  const secret = `vs_${randomBytes(24).toString("base64url")}`;
  const id = randomUUID();
  db.prepare("INSERT INTO api_keys (id, name, key_hash, prefix, monthly_render_limit, created_at, account_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, name, hash(secret), secret.slice(0, 10), monthlyRenderLimit, now(), accountId);
  return { key: getKey(db, id) as ApiKey, secret };
}

export function getKey(db: Db, id: string): ApiKey | null {
  const r = db.prepare("SELECT * FROM api_keys WHERE id = ?").get(id);
  return r ? row(r) : null;
}

/** The active key for a bearer secret, or null. */
export function authenticate(db: Db, secret: string | undefined): ApiKey | null {
  if (!secret || !secret.startsWith("vs_")) return null;
  const r = db.prepare("SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL").get(hash(secret));
  return r ? row(r) : null;
}

export function listKeys(db: Db): ApiKey[] {
  return db.prepare("SELECT * FROM api_keys ORDER BY created_at").all().map(row);
}

export function revokeKey(db: Db, idOrPrefix: string): boolean {
  const result = db.prepare("UPDATE api_keys SET revoked_at = ? WHERE (id = ? OR prefix = ?) AND revoked_at IS NULL").run(now(), idOrPrefix, idOrPrefix);
  return Number(result.changes) > 0;
}

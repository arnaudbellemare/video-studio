// Accounts, API keys (stored hashed), signup limits and the rights statement, on D1.
import { RIGHTS_TEXT, RIGHTS_VERSION } from "../../server/statements.ts";
import { type Env, HttpError, newId, now, sha256Hex } from "./env.ts";

export type Key = { id: string; accountId: string | null };

const SIGNUPS_PER_IP_PER_HOUR = 5;

/** The key behind `Authorization: Bearer vs_…`, or a 401. */
export async function authenticate(env: Env, request: Request): Promise<Key> {
  const header = request.headers.get("authorization") ?? "";
  const token = /^Bearer (vs_[A-Za-z0-9_-]{20,80})$/.exec(header)?.[1];
  if (!token) throw new HttpError(401, "unauthorized", "send Authorization: Bearer <your key>");
  const row = await env.DB.prepare("SELECT id, account_id FROM api_keys WHERE hash = ?").bind(await sha256Hex(token)).first<{ id: string; account_id: string | null }>();
  if (!row) throw new HttpError(401, "unauthorized", "unknown key");
  return { id: row.id, accountId: row.account_id };
}

/** A new account and its key (shown once), limited per address so signups cannot be farmed. */
export async function signup(env: Env, email: unknown, ip: string): Promise<{ apiKey: string; account: { id: string; email: string } }> {
  const address = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/.test(address)) throw new HttpError(400, "invalid_email", "give a valid email address");
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM signups WHERE ip = ? AND at > ?").bind(ip, hourAgo).first<{ n: number }>();
  if ((recent?.n ?? 0) >= SIGNUPS_PER_IP_PER_HOUR) throw new HttpError(429, "too_many_signups", "too many signups from this address; try again in an hour");
  if (await env.DB.prepare("SELECT 1 FROM accounts WHERE email = ?").bind(address).first()) throw new HttpError(409, "email_taken", "this email already has an account; use its key");
  const accountId = newId("acct");
  const keyId = newId("key");
  const apiKey = `vs_${[...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  const at = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, email, created_at) VALUES (?, ?, ?)").bind(accountId, address, at),
    env.DB.prepare("INSERT INTO api_keys (id, account_id, hash, created_at) VALUES (?, ?, ?, ?)").bind(keyId, accountId, await sha256Hex(apiKey), at),
    env.DB.prepare("INSERT INTO signups (ip, at) VALUES (?, ?)").bind(ip, at),
  ]);
  return { apiKey, account: { id: accountId, email: address } };
}

export async function rightsStatement(env: Env, key: Key) {
  const sha = await sha256Hex(`${RIGHTS_VERSION}\n${RIGHTS_TEXT}`);
  const row = await env.DB.prepare("SELECT 1 FROM rights_acceptances WHERE key_id = ? AND version = ? AND statement_sha256 = ?").bind(key.id, RIGHTS_VERSION, sha).first();
  return { version: RIGHTS_VERSION, text: RIGHTS_TEXT, accepted: Boolean(row) };
}

export async function acceptRights(env: Env, key: Key, version: unknown) {
  if (version !== RIGHTS_VERSION) throw new HttpError(409, "rights_changed", "the rights statement changed; read the current one and accept it", { version: RIGHTS_VERSION });
  const sha = await sha256Hex(`${RIGHTS_VERSION}\n${RIGHTS_TEXT}`);
  await env.DB.prepare("INSERT OR IGNORE INTO rights_acceptances (key_id, version, statement_sha256, accepted_at) VALUES (?, ?, ?, ?)").bind(key.id, RIGHTS_VERSION, sha, now()).run();
  return rightsStatement(env, key);
}

/** Uploads and spending wait until the key has accepted the current rights statement. */
export async function requireRights(env: Env, key: Key) {
  if (!(await rightsStatement(env, key)).accepted) throw new HttpError(428, "rights_required", "accept the rights statement before adding pictures or songs, or making a video", { version: RIGHTS_VERSION });
}

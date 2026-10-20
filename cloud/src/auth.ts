// Accounts, API keys (stored hashed), sign-in by emailed code, and the rights statement, on D1.
import { RIGHTS_TEXT, RIGHTS_VERSION } from "../../server/statements.ts";
import { type Env, HttpError, networkOf, newId, now, sha256Hex } from "./env.ts";
import { grant } from "./credits.ts";
import { sendMail } from "./mail.ts";
import { checkTurnstile } from "./turnstile.ts";

/**
 * Who a request acts as. `id` is the account's home key (its first key): every key of an account works as it, so
 * pictures, references, reels and consents are the account's, on every device and every sign-in (emailed code or
 * Google). `keyId` is the key actually sent, for anything about that one key.
 */
export type Key = { id: string; accountId: string | null; keyId?: string };

const SIGNUPS_PER_IP_PER_HOUR = 5;

/** The key behind `Authorization: Bearer vs_…`, or a 401. */
export async function authenticate(env: Env, request: Request): Promise<Key> {
  const header = request.headers.get("authorization") ?? "";
  const token = /^Bearer (vs_[A-Za-z0-9_-]{20,80})$/.exec(header)?.[1];
  if (!token) throw new HttpError(401, "unauthorized", "send Authorization: Bearer <your key>");
  const row = await env.DB.prepare(
    `SELECT k.id, k.account_id,
       COALESCE((SELECT h.id FROM api_keys h WHERE h.account_id = k.account_id ORDER BY h.created_at, h.id LIMIT 1), k.id) AS home
     FROM api_keys k WHERE k.hash = ?`,
  ).bind(await sha256Hex(token)).first<{ id: string; account_id: string | null; home: string }>();
  if (!row) throw new HttpError(401, "unauthorized", "unknown key");
  return { id: row.home, accountId: row.account_id, keyId: row.id };
}

const CODE_MINUTES = 15;
const CODE_ATTEMPTS = 5;
const CODES_PER_EMAIL_PER_HOUR = 3;
const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

const normalEmail = (email: unknown) => {
  const address = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!EMAIL_PATTERN.test(address)) throw new HttpError(400, "invalid_email", "give a valid email address");
  return address;
};

const codeHash = (env: Env, email: string, code: string) => sha256Hex(`${env.SIGNING_SECRET}|login|${email}|${code}`);

/**
 * Sends a six-digit sign-in code to an email, after the bot check. The answer is the same whether or not the
 * email has an account, and every request counts against the address and the email, so the route neither
 * reveals accounts nor sends mail in bulk.
 */
export async function requestCode(env: Env, input: { email?: unknown; turnstile?: unknown }, ip: string): Promise<{ sent: true; minutes: number }> {
  const email = normalEmail(input?.email);
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const network = networkOf(ip);
  // A failed bot check counts against the network that sent it, never against the email it names, so nobody can
  // lock someone else's inbox out of sign-in with bad requests.
  const tries = await env.DB.prepare("SELECT COUNT(*) AS n FROM code_requests WHERE ip = ? AND at > ?").bind(network, hourAgo).first<{ n: number }>();
  if ((tries?.n ?? 0) >= SIGNUPS_PER_IP_PER_HOUR) throw new HttpError(429, "too_many_codes", "too many sign-in codes asked for; try again in an hour");
  try {
    await checkTurnstile(env, input?.turnstile, ip);
  } catch (error) {
    await env.DB.prepare("INSERT INTO code_requests (ip, email, at) VALUES (?, '', ?)").bind(network, now()).run();
    throw error;
  }
  // Counted and limited in one statement, so codes asked for all at once cannot pass the limits.
  const counted = await env.DB.prepare(
    `INSERT INTO code_requests (ip, email, at) SELECT ?1, ?2, ?3
     WHERE (SELECT COUNT(*) FROM code_requests WHERE ip = ?1 AND at > ?4) < ?5 AND (SELECT COUNT(*) FROM code_requests WHERE email = ?2 AND at > ?4) < ?6`,
  ).bind(network, email, now(), hourAgo, SIGNUPS_PER_IP_PER_HOUR, CODES_PER_EMAIL_PER_HOUR).run();
  if (counted.meta.changes !== 1) throw new HttpError(429, "too_many_codes", "too many sign-in codes asked for; try again in an hour");
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
  await env.DB.prepare("INSERT INTO login_codes (email, code_hash, attempts, expires_at, created_at) VALUES (?, ?, 0, ?, ?) ON CONFLICT (email) DO UPDATE SET code_hash = excluded.code_hash, attempts = 0, expires_at = excluded.expires_at, created_at = excluded.created_at")
    .bind(email, await codeHash(env, email, code), new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(), now()).run();
  await sendMail(env, {
    to: email,
    subject: `${code} is your slopacc code`,
    text: `Your slopacc sign-in code is ${code}. It works for ${CODE_MINUTES} minutes.\n\nIf you did not ask for it, ignore this email.`,
    html: `<p>Your slopacc sign-in code is</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p><p>It works for ${CODE_MINUTES} minutes. If you did not ask for it, ignore this email.</p>`,
  });
  return { sent: true, minutes: CODE_MINUTES };
}

/**
 * Trades a correct code for a new key (shown once). The first correct code for an email creates its account,
 * so an account always belongs to whoever reads that inbox. A code works once and allows a few guesses.
 */
export async function verifyCode(env: Env, input: { email?: unknown; code?: unknown }, ip = "unknown"): Promise<{ apiKey: string; account: { id: string; email: string }; created: boolean }> {
  const email = normalEmail(input?.email);
  const code = typeof input?.code === "string" ? input.code.trim() : "";
  const wrong = new HttpError(400, "invalid_code", "that code is wrong or expired; ask for a new one");
  if (!/^\d{6}$/.test(code)) throw wrong;
  // Count the guess first (atomically), so parallel guesses cannot exceed the limit.
  const guess = await env.DB.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE email = ? AND attempts < ? AND expires_at > ?").bind(email, CODE_ATTEMPTS, now()).run();
  if (guess.meta.changes !== 1) throw wrong;
  const row = await env.DB.prepare("SELECT code_hash FROM login_codes WHERE email = ?").bind(email).first<{ code_hash: string }>();
  const given = await codeHash(env, email, code);
  const match = row ? crypto.subtle.timingSafeEqual(new TextEncoder().encode(given), new TextEncoder().encode(row.code_hash)) : false;
  if (!match) throw wrong;
  // Spend the code: only one caller deletes it, and only that caller gets a key.
  const spent = await env.DB.prepare("DELETE FROM login_codes WHERE email = ? AND code_hash = ?").bind(email, given).run();
  if (spent.meta.changes !== 1) throw wrong;
  return issueKey(env, email, ip);
}

/** Welcome credits from one network address in a day, at most. */
export const WELCOME_PER_IP_PER_DAY = 3;

/**
 * The inbox an address delivers to, for the welcome credits: the +tag dropped (most mail providers deliver
 * name+anything to name), and for Gmail the dots too and googlemail.com as gmail.com.
 */
export function inboxOf(email: string): string {
  const at = email.lastIndexOf("@");
  let local = email.slice(0, at).split("+")[0];
  let domain = email.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

/** Welcome credits the whole studio gives in a day, at most (WELCOME_PER_DAY): what farming could ever cost. */
export const welcomePerDay = (env: Env) => {
  const n = Number(env.WELCOME_PER_DAY);
  return env.WELCOME_PER_DAY !== undefined && env.WELCOME_PER_DAY.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 300;
};

/**
 * An account's one-time credits, given only on a Google sign-in (a Google account takes a phone and a bot check to
 * make, so it cannot be made by the hundred the way inboxes on one's own domain or throwaway mail can). Claimed by
 * its inbox (once ever), its network (a few a day) and the studio's day (WELCOME_PER_DAY) in one statement, so
 * neither aliases nor parallel sign-ups get more; the grant's ref keeps it once per account too.
 */
async function welcome(env: Env, accountId: string, email: string, ip: string, credits: number): Promise<void> {
  const since = new Date(Date.now() - 86400_000).toISOString();
  const claimed = await env.DB.prepare(
    `INSERT OR IGNORE INTO welcome_grants (inbox, account_id, ip, created_at)
     SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM welcome_grants WHERE ip = ?3 AND created_at > ?5) < ?6
       AND (SELECT COUNT(*) FROM welcome_grants WHERE created_at > ?5) < ?7
       AND NOT EXISTS (SELECT 1 FROM welcome_grants WHERE account_id = ?2)`,
  ).bind(inboxOf(email), accountId, networkOf(ip), now(), since, WELCOME_PER_IP_PER_DAY, welcomePerDay(env)).run();
  if (claimed.meta.changes === 1) await grant(env, accountId, credits, `signup:${accountId}`);
}

/** A new key (shown once) for an email whose owner is proven, creating its account the first time. */
export async function issueKey(env: Env, address: unknown, ip = "unknown", via: "code" | "google" = "code"): Promise<{ apiKey: string; account: { id: string; email: string }; created: boolean }> {
  const email = normalEmail(address);
  const existing = await env.DB.prepare("SELECT id FROM accounts WHERE email = ?").bind(email).first<{ id: string }>();
  const accountId = existing?.id ?? newId("acct");
  const keyId = newId("key");
  const apiKey = `vs_${[...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  const at = now();
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO accounts (id, email, created_at) VALUES (?, ?, ?)").bind(accountId, email, at),
    env.DB.prepare("INSERT INTO api_keys (id, account_id, hash, created_at) VALUES (?, (SELECT id FROM accounts WHERE email = ?), ?, ?)").bind(keyId, email, await sha256Hex(apiKey), at),
  ]);
  const account = await env.DB.prepare("SELECT id FROM accounts WHERE email = ?").bind(email).first<{ id: string }>();
  // The one-time credits to try the studio (SIGNUP_CREDITS, 0 by default) come with a Google sign-in only: a new
  // account's, or an emailed-code account's first time with Google. Once per account and per inbox, ever.
  const credits = Math.floor(Number(env.SIGNUP_CREDITS) || 0);
  if (via === "google" && account && credits > 0 && credits <= 1000) await welcome(env, account.id, email, ip, credits);
  return { apiKey, account: { id: account?.id as string, email }, created: !existing };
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

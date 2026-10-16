// The admin page's API, for the studio's operators signed in on the site (OPERATOR_EMAILS): who has an account,
// how they signed in and when, what they bought and hold, and credits given to an account with a written reason.
import { balance } from "./credits.ts";
import { type Env, HttpError, now } from "./env.ts";
import type { Key } from "./auth.ts";
import { isOperatorAccount } from "./templates.ts";

/** The most an operator can give in one grant, so a typo cannot hand out a fortune. */
export const MAX_OPERATOR_GRANT = 5000;
/** The most one operator can give in a day, all grants together. */
export const OPERATOR_DAILY_GRANTS = 20000;
const PAGE = 50;

async function operatorOnly(env: Env, key: Key): Promise<string> {
  if (!key.accountId || !(await isOperatorAccount(env, key))) throw new HttpError(403, "operator_only", "only the studio's operators see this");
  return key.accountId;
}

type AccountRow = {
  id: string; email: string; created_at: string; last_sign_in: string | null; last_active: string | null;
  google: number; balance: number; paid_cents: number; purchases: number; videos: number;
};

const ACCOUNT_COLUMNS = `a.id, a.email, a.created_at,
  (SELECT MAX(k.created_at) FROM api_keys k WHERE k.account_id = a.id) AS last_sign_in,
  (SELECT MAX(at) FROM (SELECT MAX(c.created_at) AS at FROM credit_events c WHERE c.account_id = a.id
    UNION ALL SELECT MAX(r.created_at) FROM reels r WHERE r.account_id = a.id)) AS last_active,
  EXISTS (SELECT 1 FROM identities i WHERE i.account_id = a.id AND i.provider = 'google') AS google,
  COALESCE((SELECT SUM(c.delta) FROM credit_events c WHERE c.account_id = a.id), 0) AS balance,
  COALESCE((SELECT SUM(p.cents) FROM purchases p WHERE p.account_id = a.id AND p.status = 'paid'), 0) AS paid_cents,
  (SELECT COUNT(*) FROM purchases p WHERE p.account_id = a.id AND p.status = 'paid') AS purchases,
  (SELECT COUNT(*) FROM reels r WHERE r.account_id = a.id AND r.status = 'succeeded') AS videos`;

const view = (r: AccountRow) => ({
  id: r.id, email: r.email, joined: r.created_at, lastSignIn: r.last_sign_in, lastActive: r.last_active ?? r.last_sign_in,
  via: r.google ? "google" : "email", balance: Number(r.balance), paidCents: Number(r.paid_cents), purchases: Number(r.purchases), videos: Number(r.videos),
});

/** Accounts, newest first, optionally those whose email contains `q`; `before` (a join time) pages back. */
export async function listAccounts(env: Env, key: Key, url: URL) {
  await operatorOnly(env, key);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 100);
  const before = url.searchParams.get("before") ?? "";
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = (await env.DB.prepare(
    `SELECT ${ACCOUNT_COLUMNS} FROM accounts a
     WHERE (?1 = '' OR a.email LIKE ?2 ESCAPE '\\') AND (?3 = '' OR a.created_at < ?3)
     ORDER BY a.created_at DESC, a.id DESC LIMIT ?4`,
  ).bind(q, like, before, PAGE + 1).all<AccountRow>()).results;
  const day = new Date(Date.now() - 86400_000).toISOString(), week = new Date(Date.now() - 7 * 86400_000).toISOString();
  const totals = await env.DB.prepare(
    `SELECT COUNT(*) AS accounts, SUM(created_at >= ?1) AS today, SUM(created_at >= ?2) AS week,
       (SELECT COUNT(DISTINCT account_id) FROM purchases WHERE status = 'paid') AS paying,
       (SELECT COALESCE(SUM(cents), 0) FROM purchases WHERE status = 'paid') AS paid_cents
     FROM accounts`,
  ).bind(day, week).first<{ accounts: number; today: number | null; week: number | null; paying: number; paid_cents: number }>();
  const more = rows.length > PAGE;
  const page = rows.slice(0, PAGE).map(view);
  return {
    accounts: page,
    next: more ? page[page.length - 1].joined : null,
    totals: { accounts: Number(totals?.accounts ?? 0), today: Number(totals?.today ?? 0), week: Number(totals?.week ?? 0), paying: Number(totals?.paying ?? 0), paidCents: Number(totals?.paid_cents ?? 0) },
    maxGrant: MAX_OPERATOR_GRANT,
  };
}

/** One account: its summary, its latest credit history, purchases and the grants operators gave it. */
export async function accountDetail(env: Env, key: Key, id: string) {
  await operatorOnly(env, key);
  const row = await env.DB.prepare(`SELECT ${ACCOUNT_COLUMNS} FROM accounts a WHERE a.id = ?`).bind(id).first<AccountRow>();
  if (!row) throw new HttpError(404, "not_found", `no account ${id}`);
  const [events, purchases, grants] = await Promise.all([
    env.DB.prepare("SELECT delta, reason, ref, created_at AS at FROM credit_events WHERE account_id = ? ORDER BY id DESC LIMIT 50").bind(id).all(),
    env.DB.prepare("SELECT pack, credits, cents, currency, status, clawed_credits AS clawed, created_at AS at, paid_at AS paidAt FROM purchases WHERE account_id = ? ORDER BY created_at DESC LIMIT 20").bind(id).all(),
    env.DB.prepare("SELECT g.credits, g.note, g.created_at AS at, b.email AS byEmail FROM operator_grants g JOIN accounts b ON b.id = g.by_account WHERE g.account_id = ? ORDER BY g.created_at DESC LIMIT 50").bind(id).all(),
  ]);
  return { account: view(row), events: events.results, purchases: purchases.results, grants: grants.results };
}

/**
 * Gives an account credits, with the operator's reason. `nonce` is made once by the page for this grant: sending
 * it again (a double-click, a retry) adds nothing, and it can never land on a different account.
 */
export async function giveCredits(env: Env, key: Key, id: string, input: unknown) {
  const by = await operatorOnly(env, key);
  const body = (input ?? {}) as { credits?: unknown; note?: unknown; nonce?: unknown };
  const credits = body.credits;
  if (typeof credits !== "number" || !Number.isInteger(credits) || credits < 1 || credits > MAX_OPERATOR_GRANT) throw new HttpError(400, "invalid_credits", `credits must be a whole number from 1 to ${MAX_OPERATOR_GRANT}`);
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (!note || note.length > 200) throw new HttpError(400, "invalid_note", "say why, in 200 characters or fewer");
  if (typeof body.nonce !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(body.nonce)) throw new HttpError(400, "invalid_nonce", "the grant needs a fresh nonce");
  const account = await env.DB.prepare("SELECT id FROM accounts WHERE id = ?").bind(id).first<{ id: string }>();
  if (!account) throw new HttpError(404, "not_found", `no account ${id}`);
  // The day's total is checked in the same statement that records the grant, so parallel grants cannot pass it.
  const since = new Date(Date.now() - 86400_000).toISOString();
  const [, credited] = await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO operator_grants (id, account_id, credits, note, by_account, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE COALESCE((SELECT SUM(credits) FROM operator_grants WHERE by_account = ?5 AND created_at > ?7), 0) + ?3 <= ?8`,
    ).bind(body.nonce, id, credits, note, by, now(), since, OPERATOR_DAILY_GRANTS),
    env.DB.prepare(
      `INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at)
       SELECT account_id, credits, 'grant', 'operator:' || id, created_at FROM operator_grants WHERE id = ? AND account_id = ?`,
    ).bind(body.nonce, id),
  ]);
  if (credited.meta.changes !== 1 && !(await env.DB.prepare("SELECT 1 FROM operator_grants WHERE id = ?").bind(body.nonce).first())) {
    throw new HttpError(429, "daily_grant_limit", `an operator can give at most ${OPERATOR_DAILY_GRANTS} credits a day`);
  }
  return { added: credited.meta.changes === 1, balance: await balance(env, id) };
}

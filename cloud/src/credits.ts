// The prepaid credit ledger on D1: append-only events, a balance is their sum. A spend is one statement that
// only inserts when the balance covers it, so two approvals can never overdraw an account.
import { type Env, HttpError, now } from "./env.ts";

export async function balance(env: Env, accountId: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COALESCE(SUM(delta), 0) AS n FROM credit_events WHERE account_id = ?").bind(accountId).first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/** The statement that spends `credits` under `ref` only if the balance covers it (0 rows when it does not). */
export function spendStatement(env: Env, accountId: string, credits: number, ref: string): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO credit_events (account_id, delta, reason, ref, created_at)
     SELECT ?1, ?2, 'spend', ?3, ?4 WHERE (SELECT COALESCE(SUM(delta), 0) FROM credit_events WHERE account_id = ?1) >= ?5`,
  ).bind(accountId, -credits, ref, now(), credits);
}

/**
 * The statement that refunds a scene's share under `ref`, only while that scene's take stands failed. Run in
 * the same batch as the change that failed it, so a refund never lands without the failure (or twice: the
 * reference is unique).
 */
export function refundStatement(env: Env, accountId: string, credits: number, ref: string, take: { reelId: string; scene: number; take: number }): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at)
     SELECT ?1, ?2, 'refund', ?3, ?4 WHERE ?2 > 0 AND EXISTS (SELECT 1 FROM takes WHERE reel_id = ?5 AND scene = ?6 AND take = ?7 AND status = 'failed')`,
  ).bind(accountId, credits, ref, now(), take.reelId, take.scene, take.take);
}

/** The most one grant or purchase adds (far above the biggest pack): a typo or a giant number never mints a fortune. */
export const MAX_GRANT = 100_000;

/** Credit added by the operator or a purchase, once per reference. */
export async function grant(env: Env, accountId: string, credits: number, ref: string, reason: "grant" | "purchase" = "grant"): Promise<boolean> {
  if (!Number.isInteger(credits) || credits <= 0 || credits > MAX_GRANT) throw new HttpError(400, "invalid_credits", `credits must be a whole number from 1 to ${MAX_GRANT}`);
  const result = await env.DB.prepare("INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?)").bind(accountId, credits, reason, ref, now()).run();
  return result.meta.changes === 1;
}

/** Credits for a cost in US dollars: cost times the multiplier, rounded up to a whole credit. */
export function creditsForUsd(env: Env, usd: number): number {
  if (!(usd > 0)) return 0;
  return Math.ceil((usd * Number(env.PRICE_MULTIPLIER) * 100) / Number(env.CENTS_PER_CREDIT) - 1e-9);
}

export type CreditEvent = { delta: number; reason: string; ref: string; at: string };

/** The account's latest ledger events, newest first (the studio's "recent credit activity"). */
export async function recentEvents(env: Env, accountId: string, limit = 10): Promise<CreditEvent[]> {
  const rows = (await env.DB.prepare("SELECT delta, reason, ref, created_at FROM credit_events WHERE account_id = ? ORDER BY id DESC LIMIT ?").bind(accountId, limit).all<{ delta: number; reason: string; ref: string; created_at: string }>()).results;
  return rows.map((r) => ({ delta: Number(r.delta), reason: r.reason, ref: r.ref, at: r.created_at }));
}

/**
 * Credit added and spent per UTC day over the last `days` days, oldest first. Added is purchases and grants
 * less clawbacks; spent is spends less refunds (a director message that held more than it cost counts only
 * what it cost).
 */
export async function activity(env: Env, accountId: string, days = 14, at = new Date()): Promise<{ day: string; added: number; spent: number }[]> {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() - (days - 1)));
  const rows = (await env.DB.prepare("SELECT substr(created_at, 1, 10) AS day, reason, SUM(delta) AS n FROM credit_events WHERE account_id = ? AND created_at >= ? GROUP BY day, reason")
    .bind(accountId, start.toISOString()).all<{ day: string; reason: string; n: number }>()).results;
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    const of = (reason: string) => Number(rows.find((r) => r.day === day && r.reason === reason)?.n ?? 0);
    return { day, added: Math.max(0, of("purchase") + of("grant") + of("clawback")), spent: Math.max(0, -of("spend") - of("refund")) };
  });
}

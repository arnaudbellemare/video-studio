// Prepaid credit: an append-only ledger per account. Packs are bought through Stripe
// Checkout (one-time payments); generated video spends credit only when a person
// approves a quote, and the unused part of a failed job is refunded.
//   STUDIO_CREDIT_PACKS   JSON [{ "id", "credits", "priceCents", "label" }]
//   STUDIO_CREDITS_PER_SECOND  credit per second of generated video
//   STUDIO_CENTS_PER_CREDIT    what one credit is worth to the customer
//   STUDIO_PRICE_MULTIPLIER    what customers pay over the model's own price (default 1.5)
import { type Db, now } from "./db.ts";

export type CreditPack = { id: string; credits: number; priceCents: number; label: string };
/** `perSecond`: the flat rate used only when the video provider publishes no prices. */
export type CreditConfig = { packs: CreditPack[]; perSecond: number; centsPerCredit: number; multiplier: number };
export type CreditEvent = { delta: number; reason: "purchase" | "spend" | "refund"; ref: string; at: string };

// Defaults are placeholders for the operator to set: 1 credit = 1 cent, 25 credits per second of video.
const DEFAULT_PACKS: CreditPack[] = [
  { id: "1000", credits: 1000, priceCents: 1000, label: "$10" },
  { id: "2500", credits: 2500, priceCents: 2500, label: "$25" },
  { id: "5000", credits: 5000, priceCents: 5000, label: "$50" },
];

export function creditsFromEnv(): CreditConfig {
  let packs = DEFAULT_PACKS;
  if (process.env.STUDIO_CREDIT_PACKS) {
    const parsed = JSON.parse(process.env.STUDIO_CREDIT_PACKS) as CreditPack[];
    if (!Array.isArray(parsed) || !parsed.every((p) => typeof p.id === "string" && Number.isInteger(p.credits) && p.credits > 0 && Number.isInteger(p.priceCents) && p.priceCents >= 50 && typeof p.label === "string")) {
      throw new Error("STUDIO_CREDIT_PACKS must be a JSON array of { id, credits, priceCents (>= 50), label }");
    }
    packs = parsed;
  }
  const multiplier = Number(process.env.STUDIO_PRICE_MULTIPLIER ?? 1.5);
  if (!(multiplier >= 1)) throw new Error("STUDIO_PRICE_MULTIPLIER must be at least 1 (customers never pay less than the model costs)");
  return { packs, perSecond: Number(process.env.STUDIO_CREDITS_PER_SECOND ?? 25), centsPerCredit: Number(process.env.STUDIO_CENTS_PER_CREDIT ?? 1), multiplier };
}

/** Credits for a cost in US dollars: the cost times the multiplier, rounded up to a whole credit. */
export function creditsForUsd(usd: number, config: CreditConfig): number {
  if (!(usd > 0)) return 0;
  return Math.ceil((usd * config.multiplier * 100) / config.centsPerCredit - 1e-9);
}

export class CreditError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function ensureCredits(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS credit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      delta INTEGER NOT NULL,
      reason TEXT NOT NULL CHECK (reason IN ('purchase', 'spend', 'refund')),
      ref TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (reason, ref)
    );
    CREATE INDEX IF NOT EXISTS credit_events_by_account ON credit_events (account_id, created_at);
  `);
}

export function balance(db: Db, accountId: string): number {
  return Number((db.prepare("SELECT COALESCE(SUM(delta), 0) AS n FROM credit_events WHERE account_id = ?").get(accountId) as { n: number }).n);
}

/** Adds bought credit once per payment reference (a Checkout session id); a replay is a no-op. */
export function grant(db: Db, accountId: string, credits: number, ref: string): boolean {
  if (!Number.isInteger(credits) || credits <= 0) throw new CreditError(400, "invalid_credits", "a grant must be a positive whole number of credits");
  const result = db.prepare("INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at) VALUES (?, ?, 'purchase', ?, ?)").run(accountId, credits, ref, now());
  return Number(result.changes) === 1;
}

/** Takes credit for one job, all or nothing: the balance check and the debit happen in one transaction. */
export function spend(db: Db, accountId: string, credits: number, ref: string): number {
  db.exec("BEGIN IMMEDIATE");
  try {
    const have = balance(db, accountId);
    if (have < credits) throw new CreditError(402, "insufficient_credits", `this needs ${credits} credits and the balance is ${have}`, { balance: have, needed: credits });
    db.prepare("INSERT INTO credit_events (account_id, delta, reason, ref, created_at) VALUES (?, ?, 'spend', ?, ?)").run(accountId, -credits, ref, now());
    db.exec("COMMIT");
    return have - credits;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Charges up to `credits` for usage already incurred (a director reply), never below a zero balance. Returns what was taken. */
export function charge(db: Db, accountId: string, credits: number, ref: string): number {
  if (credits <= 0) return 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    const take = Math.min(credits, Math.max(0, balance(db, accountId)));
    if (take > 0) db.prepare("INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at) VALUES (?, ?, 'spend', ?, ?)").run(accountId, -take, ref, now());
    db.exec("COMMIT");
    return take;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Gives back unused credit for a job, once. */
export function refund(db: Db, accountId: string, credits: number, ref: string): boolean {
  if (credits <= 0) return false;
  const result = db.prepare("INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at) VALUES (?, ?, 'refund', ?, ?)").run(accountId, credits, ref, now());
  return Number(result.changes) === 1;
}

export function recentEvents(db: Db, accountId: string, limit = 10): CreditEvent[] {
  return (db.prepare("SELECT delta, reason, ref, created_at FROM credit_events WHERE account_id = ? ORDER BY id DESC LIMIT ?").all(accountId, limit) as Record<string, unknown>[])
    .map((r) => ({ delta: Number(r.delta), reason: r.reason as CreditEvent["reason"], ref: String(r.ref), at: String(r.created_at) }));
}

/** Credit added and spent per UTC day over the last `days` days, oldest first (refunds count against spend). */
export function activity(db: Db, accountId: string, days = 14, at = new Date()): { day: string; added: number; spent: number }[] {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() - (days - 1)));
  const rows = db.prepare("SELECT substr(created_at, 1, 10) AS day, reason, SUM(delta) AS n FROM credit_events WHERE account_id = ? AND created_at >= ? GROUP BY day, reason").all(accountId, start.toISOString()) as { day: string; reason: string; n: number }[];
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    const of = (reason: string) => Number(rows.find((r) => r.day === day && r.reason === reason)?.n ?? 0);
    return { day, added: of("purchase"), spent: Math.max(0, -of("spend") - of("refund")) };
  });
}

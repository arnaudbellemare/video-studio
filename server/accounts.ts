// Self-serve accounts: sign up with an email, get an API key with a free trial
// (a few watermarked renders), then a Stripe subscription unlocks clean renders
// with a monthly allowance. Operator keys (no account) keep their own limits.
import { randomUUID } from "node:crypto";
import { type Db, monthStart, now } from "./db.ts";
import { createKey, type ApiKey } from "./keys.ts";

export type Account = {
  id: string;
  email: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  subscriptionStatus: string | null;
  createdAt: string;
};

export type Plans = {
  /** Renders an account may make before subscribing (lifetime, watermarked). */
  trialRenders: number;
  /** Renders per calendar month on the paid plan. */
  proMonthlyRenders: number;
  /** Sign-ups allowed per IP address per hour. */
  signupsPerIpPerHour: number;
};

export const plansFromEnv = (): Plans => ({
  trialRenders: Number(process.env.STUDIO_TRIAL_RENDERS ?? 2),
  proMonthlyRenders: Number(process.env.STUDIO_PRO_MONTHLY_RENDERS ?? 50),
  signupsPerIpPerHour: Number(process.env.STUDIO_SIGNUPS_PER_IP_PER_HOUR ?? 5),
});

/** What a key may do right now. */
export type Entitlement =
  | { plan: "operator"; watermark: false; limit: number | null; used: number; period: "month" }
  | { plan: "trial"; watermark: true; limit: number; used: number; period: "lifetime" }
  | { plan: "pro"; watermark: false; limit: number; used: number; period: "month" };

/** Subscription states that count as paid (Stripe's `active` and `trialing`). */
const PAID = new Set(["active", "trialing"]);

const row = (r: Record<string, unknown>): Account => ({
  id: String(r.id),
  email: String(r.email),
  stripeCustomerId: r.stripe_customer_id == null ? null : String(r.stripe_customer_id),
  stripeSubscriptionId: r.stripe_subscription_id == null ? null : String(r.stripe_subscription_id),
  subscriptionStatus: r.subscription_status == null ? null : String(r.subscription_status),
  createdAt: String(r.created_at),
});

export class AccountError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A new account with a trial key. The secret is shown once; one account per email. */
export function signup(db: Db, plans: Plans, email: string, ip: string): { account: Account; secret: string; key: ApiKey } {
  const normalized = String(email ?? "").trim().toLowerCase();
  if (normalized.length > 254 || !EMAIL.test(normalized)) throw new AccountError(400, "invalid_email", "give a valid email address");
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = Number((db.prepare("SELECT COUNT(*) AS n FROM signups WHERE ip = ? AND created_at >= ?").get(ip, since) as { n: number }).n);
  if (recent >= plans.signupsPerIpPerHour) throw new AccountError(429, "signup_limit_reached", "too many sign-ups from this address; try again in an hour");
  if (db.prepare("SELECT 1 FROM accounts WHERE email = ?").get(normalized)) throw new AccountError(409, "account_exists", "an account already exists for this email; use its API key");
  const id = `acct_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const at = now();
  db.prepare("INSERT INTO accounts (id, email, created_at, updated_at) VALUES (?, ?, ?, ?)").run(id, normalized, at, at);
  db.prepare("INSERT INTO signups (ip, created_at) VALUES (?, ?)").run(ip, at);
  const { key, secret } = createKey(db, "default", null, id);
  return { account: getAccount(db, id) as Account, secret, key };
}

/** The account of a local install (no sign-up limits): the trial until a licence is activated. */
export function createLocalAccount(db: Db, email: string): { account: Account; secret: string; key: ApiKey } {
  const normalized = String(email ?? "").trim().toLowerCase();
  if (normalized.length > 254 || !EMAIL.test(normalized)) throw new AccountError(400, "invalid_email", "give a valid email address");
  const existing = db.prepare("SELECT id FROM accounts WHERE email = ?").get(normalized) as { id: string } | undefined;
  const id = existing?.id ?? `acct_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  if (!existing) {
    const at = now();
    db.prepare("INSERT INTO accounts (id, email, created_at, updated_at) VALUES (?, ?, ?, ?)").run(id, normalized, at, at);
  }
  const { key, secret } = createKey(db, "local", null, id);
  return { account: getAccount(db, id) as Account, secret, key };
}

export function getAccount(db: Db, id: string): Account | null {
  const r = db.prepare("SELECT * FROM accounts WHERE id = ?").get(id);
  return r ? row(r as Record<string, unknown>) : null;
}

export function findAccountByCustomer(db: Db, customerId: string): Account | null {
  const r = db.prepare("SELECT * FROM accounts WHERE stripe_customer_id = ?").get(customerId);
  return r ? row(r as Record<string, unknown>) : null;
}

export function updateSubscription(db: Db, accountId: string, fields: { customerId?: string | null; subscriptionId?: string | null; status?: string | null }) {
  const account = getAccount(db, accountId);
  if (!account) return;
  db.prepare("UPDATE accounts SET stripe_customer_id = ?, stripe_subscription_id = ?, subscription_status = ?, updated_at = ? WHERE id = ?").run(
    fields.customerId !== undefined ? fields.customerId : account.stripeCustomerId,
    fields.subscriptionId !== undefined ? fields.subscriptionId : account.stripeSubscriptionId,
    fields.status !== undefined ? fields.status : account.subscriptionStatus,
    now(),
    accountId,
  );
}

const unitsUsed = (db: Db, accountId: string, since: string | null) =>
  Number((db.prepare(
    `SELECT COALESCE(SUM(r.units), 0) AS n FROM renders r JOIN api_keys k ON k.id = r.key_id
     WHERE k.account_id = ? AND r.status != 'failed'${since ? " AND r.created_at >= ?" : ""}`,
  ).get(...(since ? [accountId, since] : [accountId])) as { n: number }).n);

/** The plan behind a key and how much of it is used (failed renders do not count). `licensed`: a local install holds a valid licence. */
export function entitlement(db: Db, plans: Plans, key: ApiKey, licensed = false): Entitlement {
  if (!key.accountId) {
    const used = Number((db.prepare("SELECT COALESCE(SUM(units), 0) AS n FROM renders WHERE key_id = ? AND created_at >= ? AND status != 'failed'").get(key.id, monthStart()) as { n: number }).n);
    return { plan: "operator", watermark: false, limit: key.monthlyRenderLimit, used, period: "month" };
  }
  const account = getAccount(db, key.accountId);
  if (account && (licensed || PAID.has(account.subscriptionStatus ?? ""))) return { plan: "pro", watermark: false, limit: plans.proMonthlyRenders, used: unitsUsed(db, account.id, monthStart()), period: "month" };
  return { plan: "trial", watermark: true, limit: plans.trialRenders, used: unitsUsed(db, key.accountId, null), period: "lifetime" };
}

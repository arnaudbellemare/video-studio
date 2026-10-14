// Stripe billing over its REST API (no SDK): Checkout for the subscription, the
// customer portal for changes and cancellation, and signed webhooks that keep an
// account's subscription status current.
//   STRIPE_SECRET_KEY  STRIPE_PRICE_ID  STRIPE_WEBHOOK_SECRET
import { createHmac, timingSafeEqual } from "node:crypto";
import { type Account, findAccountByCustomer, getAccount, updateSubscription } from "./accounts.ts";
import { type CreditPack, grant } from "./credits.ts";
import { type Db, now } from "./db.ts";

export type BillingConfig = { secretKey: string | null; priceId: string | null; webhookSecret: string | null; publicUrl: string };

export const billingFromEnv = (publicUrl: string): BillingConfig => ({
  secretKey: process.env.STRIPE_SECRET_KEY ?? null,
  priceId: process.env.STRIPE_PRICE_ID ?? null,
  webhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? null,
  publicUrl,
});

export class BillingError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Stripe takes form-encoded bodies; nested keys use brackets. */
function form(fields: Record<string, string | number | undefined | null>): string {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) if (value !== undefined && value !== null) body.append(key, String(value));
  return body.toString();
}

async function stripe<T>(config: BillingConfig, route: string, fields: Record<string, string | number | undefined | null>, fetcher: typeof fetch = fetch): Promise<T> {
  if (!config.secretKey) throw new BillingError(503, "billing_unavailable", "billing is not configured on this server");
  const response = await fetcher(`https://api.stripe.com${route}`, {
    method: "POST",
    headers: { authorization: `Bearer ${config.secretKey}`, "content-type": "application/x-www-form-urlencoded" },
    body: form(fields),
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!response.ok) throw new BillingError(502, "stripe_error", body.error?.message ?? `Stripe answered ${response.status}`);
  return body;
}

/** A Checkout page for the subscription; the account is carried in client_reference_id and metadata. */
export async function checkoutUrl(config: BillingConfig, account: Account, fetcher?: typeof fetch): Promise<string> {
  if (!config.priceId) throw new BillingError(503, "billing_unavailable", "billing is not configured on this server");
  const session = await stripe<{ url: string }>(config, "/v1/checkout/sessions", {
    mode: "subscription",
    "line_items[0][price]": config.priceId,
    "line_items[0][quantity]": 1,
    success_url: `${config.publicUrl}/billing/success`,
    cancel_url: `${config.publicUrl}/billing/cancel`,
    client_reference_id: account.id,
    "metadata[account_id]": account.id,
    "subscription_data[metadata][account_id]": account.id,
    ...(account.stripeCustomerId ? { customer: account.stripeCustomerId } : { customer_email: account.email }),
  }, fetcher);
  return session.url;
}

/** A one-time Checkout payment for a credit pack; the webhook adds the credit once Stripe reports it paid. */
export async function creditCheckoutUrl(config: BillingConfig, account: Account, pack: CreditPack, fetcher?: typeof fetch): Promise<string> {
  const session = await stripe<{ url: string }>(config, "/v1/checkout/sessions", {
    mode: "payment",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": pack.priceCents,
    "line_items[0][price_data][product_data][name]": `${pack.credits.toLocaleString("en-US")} Video Studio credits`,
    "line_items[0][quantity]": 1,
    success_url: `${config.publicUrl}/studio?credits=success`,
    cancel_url: `${config.publicUrl}/studio?credits=cancel`,
    client_reference_id: account.id,
    "metadata[account_id]": account.id,
    "metadata[kind]": "credits",
    "metadata[pack]": pack.id,
    "metadata[credits]": pack.credits,
    ...(account.stripeCustomerId ? { customer: account.stripeCustomerId } : { customer_email: account.email }),
  }, fetcher);
  return session.url;
}

/** The customer portal (change card, cancel); needs a customer, i.e. a past checkout. */
export async function portalUrl(config: BillingConfig, account: Account, fetcher?: typeof fetch): Promise<string> {
  if (!account.stripeCustomerId) throw new BillingError(409, "no_subscription", "this account has no subscription yet; start one with checkout");
  const session = await stripe<{ url: string }>(config, "/v1/billing_portal/sessions", { customer: account.stripeCustomerId, return_url: `${config.publicUrl}/billing/success` }, fetcher);
  return session.url;
}

/**
 * Verifies a Stripe-Signature header (t=<unix>,v1=<hex>[,v1=...]): HMAC-SHA256 of
 * "<t>.<raw body>" with the endpoint secret, compared in constant time, and the
 * timestamp within `toleranceSeconds` (Stripe's libraries default to 300).
 */
export function verifySignature(rawBody: Buffer, header: string | undefined, secret: string, toleranceSeconds = 300, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!header) return false;
  const parts = header.split(",").map((part) => part.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!t || !/^\d+$/.test(t) || !signatures.length) return false;
  if (Math.abs(nowSeconds - Number(t)) > toleranceSeconds) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.`).update(rawBody).digest("hex"));
  return signatures.some((sig) => {
    const got = Buffer.from(sig);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

type StripeEvent = { id: string; type: string; data: { object: Record<string, unknown> } };

/** Applies one verified event; each event id is applied once. Returns what it did, for logs and tests. */
export function applyEvent(db: Db, event: StripeEvent): string {
  if (db.prepare("SELECT 1 FROM stripe_events WHERE id = ?").get(event.id)) return "duplicate";
  const object = event.data.object;
  const str = (value: unknown) => (typeof value === "string" ? value : null);
  const metaAccount = (value: unknown) => str((value as { account_id?: unknown } | undefined)?.account_id);
  let outcome = "ignored";
  const meta = (object.metadata ?? {}) as { kind?: unknown; credits?: unknown };
  if ((event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") && meta.kind === "credits") {
    // A credit purchase never touches the subscription. Delayed payment methods complete
    // unpaid and settle later with async_payment_succeeded; the session id makes the grant once-only.
    const accountId = str(object.client_reference_id) ?? metaAccount(object.metadata);
    const credits = Number(meta.credits);
    if (object.payment_status === "paid" && accountId && getAccount(db, accountId) && Number.isInteger(credits) && credits > 0) {
      outcome = grant(db, accountId, credits, `stripe:${str(object.id) ?? event.id}`) ? `credits:+${credits}` : "credits:duplicate";
    } else {
      outcome = "credits:unpaid";
    }
  } else if (event.type === "checkout.session.completed") {
    const accountId = str(object.client_reference_id) ?? metaAccount(object.metadata);
    if (accountId && getAccount(db, accountId)) {
      // Checkout completion means the first payment went through; later states arrive as subscription events.
      updateSubscription(db, accountId, { customerId: str(object.customer), subscriptionId: str(object.subscription), status: "active" });
      outcome = "activated";
    }
  } else if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const customer = str(object.customer);
    const account = (metaAccount(object.metadata) && getAccount(db, metaAccount(object.metadata) as string)) || (customer ? findAccountByCustomer(db, customer) : null);
    if (account) {
      const status = event.type === "customer.subscription.deleted" ? "canceled" : str(object.status);
      updateSubscription(db, account.id, { customerId: customer ?? account.stripeCustomerId, subscriptionId: str(object.id), status });
      outcome = `status:${status}`;
    }
  }
  db.prepare("INSERT INTO stripe_events (id, type, received_at) VALUES (?, ?, ?)").run(event.id, event.type, now());
  return outcome;
}

// Credit packs through Stripe Checkout, over Stripe's HTTP API (no SDK). A checkout writes a pending purchase
// row; Stripe's signed webhook pays it out once (the row's credits, never what the event says), and refunds or
// disputes take the refunded share back. Every effect is idempotent, because Stripe delivers events at least
// once, out of order and sometimes concurrently.
import type { Key } from "./auth.ts";
import { balance } from "./credits.ts";
import { type Env, HttpError, now, readText } from "./env.ts";

/** Packs on sale, priced in US cents. One credit is CENTS_PER_CREDIT cents. */
export const PACKS = [
  { id: "starter", name: "Starter", cents: 1000 },
  { id: "creator", name: "Creator", cents: 2500 },
  { id: "studio", name: "Studio", cents: 5000 },
  { id: "label", name: "Label", cents: 10000 },
] as const;

const SIGNATURE_TOLERANCE_SECONDS = 300;

/** A pack's bonus in percent, from PACK_BONUSES ("creator:5,studio:10"); 0 when not set. */
export function packBonus(env: Env, id: string): number {
  for (const part of (env.PACK_BONUSES ?? "").split(",")) {
    const [name, value] = part.split(":").map((x) => x.trim());
    const n = Number(value);
    if (name === id && Number.isFinite(n) && n > 0 && n <= 100) return n;
  }
  return 0;
}
export const packCredits = (env: Env, cents: number, id = "") => Math.floor((cents / Number(env.CENTS_PER_CREDIT)) * (1 + packBonus(env, id) / 100));
export const billingReady = (env: Env) => Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);

export function packList(env: Env) {
  return PACKS.map((pack) => ({ id: pack.id, name: pack.name, priceCents: pack.cents, currency: "usd", credits: packCredits(env, pack.cents, pack.id), bonusPercent: packBonus(env, pack.id) }));
}

async function stripe(env: Env, method: "GET" | "POST", path: string, form?: Record<string, string>, idempotencyKey?: string): Promise<Record<string, any>> {
  const response = await fetch(`${env.STRIPE_BASE}${path}`, {
    method,
    headers: {
      authorization: `Basic ${btoa(`${env.STRIPE_SECRET_KEY}:`)}`,
      ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => null)) as Record<string, any> | null;
  if (!response.ok || !body) {
    console.error(JSON.stringify({ message: "stripe call failed", path, status: response.status, error: body?.error?.message }));
    throw new HttpError(502, "payment_error", "the payment page could not be opened; try again");
  }
  return body;
}

/** Payment pages one account can open in an hour. */
export const CHECKOUTS_PER_HOUR = 10;

/** Opens a Stripe Checkout page for one pack and records the pending purchase it will pay out. */
export async function startCheckout(env: Env, key: Key, input: unknown, origin: string) {
  if (!billingReady(env)) throw new HttpError(503, "payments_unavailable", "buying credits is not open yet");
  if (!key.accountId) throw new HttpError(403, "no_account", "this key has no credit account");
  const pack = PACKS.find((p) => p.id === (input as { pack?: unknown })?.pack);
  if (!pack) throw new HttpError(400, "invalid_pack", `choose one of: ${PACKS.map((p) => p.id).join(", ")}`);
  const credits = packCredits(env, pack.cents, pack.id);
  // Each payment page is a Stripe API call and a pending row; a person opens a few, a script opens thousands.
  const opened = await env.DB.prepare("SELECT COUNT(*) AS n FROM purchases WHERE account_id = ? AND created_at > ?").bind(key.accountId, new Date(Date.now() - 3600_000).toISOString()).first<{ n: number }>();
  if ((opened?.n ?? 0) >= CHECKOUTS_PER_HOUR) throw new HttpError(429, "too_many_checkouts", "too many payment pages opened in the last hour; finish or close one, or try again later");
  const account = await env.DB.prepare("SELECT email FROM accounts WHERE id = ?").bind(key.accountId).first<{ email: string }>();
  const session = await stripe(env, "POST", "/v1/checkout/sessions", {
    ...checkoutExtras(env, pack.id, key.accountId),
    ...(account?.email ? { customer_email: account.email } : {}),
    mode: "payment",
    success_url: `${origin}/?credits=success`,
    cancel_url: `${origin}/?credits=cancel`,
    client_reference_id: key.accountId,
    "metadata[account]": key.accountId,
    "metadata[pack]": pack.id,
    "payment_intent_data[metadata][account]": key.accountId,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(pack.cents),
    "line_items[0][price_data][product_data][name]": `slopacc ${pack.name}: ${credits} credits`,
  }, crypto.randomUUID());
  if (typeof session.id !== "string" || typeof session.url !== "string") throw new HttpError(502, "payment_error", "the payment page could not be opened; try again");
  await env.DB.prepare("INSERT INTO purchases (session_id, account_id, pack, credits, cents, currency, status, created_at) VALUES (?, ?, ?, ?, ?, 'usd', 'pending', ?)")
    .bind(session.id, key.accountId, pack.id, credits, pack.cents, now()).run();
  return { url: session.url, session: session.id };
}

/**
 * Stripe Tax and invoices for a pack's Checkout (not needed while Managed Payments is on: Stripe then is the merchant of
 * record and handles tax, receipts and invoices itself), each switched on by the owner once set up in the Dashboard
 * (docs.stripe.com/tax/checkout/page.md, /receipts.md); both off by default, so checkout works before then.
 * - STRIPE_TAX=on: automatic tax on the address Checkout collects, at STRIPE_TAX_BEHAVIOR ("exclusive", tax added on
 *   top, by default; or "inclusive") and STRIPE_TAX_CODE (default txcd_10000000, electronically supplied services);
 *   business buyers can give a tax ID. Needs Tax activated with an origin address and registrations; where there
 *   is no registration the tax is 0.
 * - STRIPE_INVOICES=on: a paid invoice (PDF, emailed with the receipt) for each purchase; Stripe charges 0.4%
 *   (at most $2) per invoice.
 */
export function checkoutExtras(env: Env, pack: string, accountId: string): Record<string, string> {
  const on = (v: string | undefined) => (v ?? "").trim().toLowerCase() === "on";
  // Every pack carries a product tax code: Stripe Managed Payments (merchant of record, on by default for the live
  // account) refuses a Checkout line without one, and Stripe Tax uses it too. txcd_10000000 (electronically
  // supplied services) is on Managed Payments' eligible list (docs.stripe.com/payments/managed-payments/eligibility.md).
  const taxCode = /^txcd_\d{8}$/.test(env.STRIPE_TAX_CODE?.trim() ?? "") ? (env.STRIPE_TAX_CODE as string).trim() : "txcd_10000000";
  const extras: Record<string, string> = { locale: "auto", "line_items[0][price_data][product_data][tax_code]": taxCode };
  if (on(env.STRIPE_TAX)) {
    Object.assign(extras, {
      "automatic_tax[enabled]": "true",
      billing_address_collection: "auto",
      "tax_id_collection[enabled]": "true",
      "line_items[0][price_data][tax_behavior]": env.STRIPE_TAX_BEHAVIOR?.trim() === "inclusive" ? "inclusive" : "exclusive",
    });
  }
  if (on(env.STRIPE_INVOICES)) {
    Object.assign(extras, {
      "invoice_creation[enabled]": "true",
      "invoice_creation[invoice_data][description]": "slopacc credits",
      "invoice_creation[invoice_data][metadata][account]": accountId,
      "invoice_creation[invoice_data][metadata][pack]": pack,
    });
  }
  return extras;
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Checks Stripe's `Stripe-Signature` (t=…,v1=…) over `t.body` with the endpoint secret, within 5 minutes. */
export async function verifyStripeSignature(secret: string, header: string, body: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<boolean> {
  const fields = header.split(",").map((part) => part.trim().split("=") as [string, string]);
  const t = Number(fields.find(([k]) => k === "t")?.[1]);
  const signatures = fields.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isInteger(t) || !signatures.length || Math.abs(nowSeconds - t) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = new TextEncoder().encode(hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`))));
  return signatures.some((signature) => {
    const given = new TextEncoder().encode(signature);
    return given.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(given, expected);
  });
}

/**
 * The purchase row for a paid session whose row was never written (the Worker stopped between opening Checkout
 * and saving it): rebuilt from the session's own metadata, only when the amount paid is exactly that pack's price.
 */
async function recoverPurchase(env: Env, session: Record<string, any>): Promise<void> {
  if (await env.DB.prepare("SELECT 1 FROM purchases WHERE session_id = ?").bind(session.id).first()) return;
  const pack = PACKS.find((p) => p.id === session.metadata?.pack);
  const accountId = typeof session.metadata?.account === "string" ? session.metadata.account : null;
  if (!pack || !accountId) return; // Not one of this studio's checkouts.
  if (session.amount_total !== pack.cents || session.currency !== "usd" || !(await env.DB.prepare("SELECT 1 FROM accounts WHERE id = ?").bind(accountId).first())) {
    console.error(JSON.stringify({ message: "paid checkout does not match its pack; not credited", session: session.id, pack: pack.id, amount: session.amount_total, currency: session.currency }));
    return;
  }
  console.error(JSON.stringify({ message: "paid checkout had no purchase row; rebuilt from its metadata", session: session.id }));
  await env.DB.prepare("INSERT OR IGNORE INTO purchases (session_id, account_id, pack, credits, cents, currency, status, created_at) VALUES (?, ?, ?, ?, ?, 'usd', 'pending', ?)")
    .bind(session.id, accountId, pack.id, packCredits(env, pack.cents, pack.id), pack.cents, now()).run();
}

/** Pays out a paid checkout once: the purchase turns paid and its credits land in one transaction. */
async function payOut(env: Env, session: Record<string, any>): Promise<void> {
  // Only a real Checkout session (its id a string) is paid out; anything else is acknowledged and changes nothing.
  if (session.payment_status !== "paid" || typeof session.id !== "string" || !session.id) return;
  await recoverPurchase(env, session);
  await env.DB.batch([
    env.DB.prepare("UPDATE purchases SET status = 'paid', payment_intent = ?, paid_at = ? WHERE session_id = ? AND status = 'pending'").bind(typeof session.payment_intent === "string" ? session.payment_intent : null, now(), session.id),
    env.DB.prepare(
      `INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at)
       SELECT account_id, credits, 'purchase', 'stripe:' || session_id, ? FROM purchases WHERE session_id = ? AND status = 'paid'`,
    ).bind(now(), session.id),
  ]);
  // A refund or dispute that arrived first is applied now (clawBack is idempotent, so a replay changes nothing).
  if (typeof session.payment_intent === "string") {
    const waiting = (await env.DB.prepare("SELECT why, share FROM pending_clawbacks WHERE payment_intent = ?").bind(session.payment_intent).all<{ why: "refund" | "dispute"; share: number }>()).results;
    for (const early of waiting) await clawBack(env, session.payment_intent, early.share, early.why);
  }
}

/**
 * Takes back the credits a refund or dispute covers: `refundedShare` (0 to 1) of the pack, minus what was
 * already taken back. The clawback is one event per new total, so a replayed event changes nothing.
 */
async function clawBack(env: Env, paymentIntent: string, refundedShare: number, why: "refund" | "dispute"): Promise<void> {
  const purchase = await env.DB.prepare("SELECT session_id, account_id, credits FROM purchases WHERE payment_intent = ? AND status = 'paid'").bind(paymentIntent).first<{ session_id: string; account_id: string; credits: number }>();
  if (!purchase) {
    // Its payout has not arrived yet (or it is not ours): kept, at the largest share seen, for payOut to apply.
    const share = Math.min(1, Math.max(0, refundedShare));
    await env.DB.prepare("INSERT INTO pending_clawbacks (payment_intent, why, share, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (payment_intent, why) DO UPDATE SET share = MAX(share, excluded.share)")
      .bind(paymentIntent, why, share, now()).run();
    return;
  }
  const target = Math.min(purchase.credits, Math.ceil(purchase.credits * Math.min(1, Math.max(0, refundedShare))));
  // What was already taken back is read from the ledger in the same statement, so events applied in any
  // order (or at once) never take back more than the largest share refunded.
  const prefix = `stripe:${purchase.session_id}:`;
  const already = "COALESCE((SELECT -SUM(delta) FROM credit_events WHERE reason = 'clawback' AND substr(ref, 1, length(?5)) = ?5), 0)";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at)
       SELECT ?1, -(?2 - ${already}), 'clawback', ?3, ?4 WHERE ?2 > ${already}`,
    ).bind(purchase.account_id, target, `${prefix}${why}:${target}`, now(), prefix),
    env.DB.prepare(`UPDATE purchases SET clawed_credits = COALESCE((SELECT -SUM(delta) FROM credit_events WHERE reason = 'clawback' AND substr(ref, 1, length(?1)) = ?1), 0) WHERE session_id = ?2`).bind(prefix, purchase.session_id),
  ]);
}

/**
 * A dispute decided for the studio: the clawbacks of this purchase are brought back down to its refunded share
 * (read from the charge), as one positive clawback under the dispute's id, so a replay gives nothing more and a
 * later refund still takes its share. A dispute won before its payout arrived simply drops the waiting clawback.
 */
async function reinstate(env: Env, chargeId: string, disputeId: string): Promise<void> {
  const charge = await stripe(env, "GET", `/v1/charges/${encodeURIComponent(chargeId)}`);
  const intent = typeof charge.payment_intent === "string" ? charge.payment_intent : null;
  if (!intent) return;
  const refunded = Number(charge.amount) > 0 ? Math.min(1, Math.max(0, Number(charge.amount_refunded ?? 0) / Number(charge.amount))) : 0;
  const purchase = await env.DB.prepare("SELECT session_id, account_id, credits FROM purchases WHERE payment_intent = ? AND status = 'paid'").bind(intent).first<{ session_id: string; account_id: string; credits: number }>();
  if (!purchase) {
    await env.DB.prepare("DELETE FROM pending_clawbacks WHERE payment_intent = ? AND why = 'dispute'").bind(intent).run();
    return;
  }
  const target = Math.min(purchase.credits, Math.ceil(purchase.credits * refunded));
  const prefix = `stripe:${purchase.session_id}:`;
  const already = "COALESCE((SELECT -SUM(delta) FROM credit_events WHERE reason = 'clawback' AND substr(ref, 1, length(?5)) = ?5), 0)";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at)
       SELECT ?1, ${already} - ?2, 'clawback', ?3, ?4 WHERE ${already} > ?2`,
    ).bind(purchase.account_id, target, `${prefix}won:${disputeId}`, now(), prefix),
    env.DB.prepare(`UPDATE purchases SET clawed_credits = COALESCE((SELECT -SUM(delta) FROM credit_events WHERE reason = 'clawback' AND substr(ref, 1, length(?1)) = ?1), 0) WHERE session_id = ?2`).bind(prefix, purchase.session_id),
  ]);
}

/** Stripe's webhook: verified, then each event applied idempotently. Unknown events are acknowledged. */
export async function stripeWebhook(env: Env, request: Request): Promise<{ received: true }> {
  if (!env.STRIPE_WEBHOOK_SECRET) throw new HttpError(503, "payments_unavailable", "payments are not set up");
  // Stripe's events are a few kilobytes; the body is bounded before it is read (it is read before it is verified).
  const body = await readText(request, 1024 * 1024);
  if (!(await verifyStripeSignature(env.STRIPE_WEBHOOK_SECRET, request.headers.get("stripe-signature") ?? "", body))) throw new HttpError(400, "bad_signature", "invalid Stripe signature");
  let event: { id: string; type: string; data: { object: Record<string, any> } };
  try { event = JSON.parse(body); } catch { throw new HttpError(400, "invalid_json", "the event must be JSON"); }
  if (!event || typeof event !== "object" || typeof event.type !== "string") throw new HttpError(400, "invalid_event", "not a Stripe event");
  const object = event.data?.object && typeof event.data.object === "object" ? event.data.object : {};
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await payOut(env, object);
      break;
    case "charge.refunded":
      if (typeof object.payment_intent === "string" && object.amount > 0) await clawBack(env, object.payment_intent, object.amount_refunded / object.amount, "refund");
      break;
    case "charge.dispute.closed":
      // Won: the payment stands, so what the dispute took back comes back (all but any share refunded).
      if (object.status === "won" && typeof object.charge === "string") await reinstate(env, object.charge, typeof object.id === "string" ? object.id : object.charge);
      break;
    case "charge.dispute.created": {
      // A dispute holds the whole payment: take back everything until it is settled.
      const intent = typeof object.payment_intent === "string" ? object.payment_intent : typeof object.charge === "string" ? (await stripe(env, "GET", `/v1/charges/${encodeURIComponent(object.charge)}`)).payment_intent : null;
      if (typeof intent === "string") await clawBack(env, intent, 1, "dispute");
      break;
    }
  }
  return { received: true };
}

/** What the account bought, newest first, and its balance. */
export async function purchases(env: Env, key: Key) {
  if (!key.accountId) return { purchases: [], balance: 0 };
  const rows = (await env.DB.prepare("SELECT session_id, pack, credits, cents, currency, status, clawed_credits, created_at, paid_at FROM purchases WHERE account_id = ? ORDER BY created_at DESC LIMIT 50").bind(key.accountId).all()).results;
  return { purchases: rows, balance: await balance(env, key.accountId) };
}

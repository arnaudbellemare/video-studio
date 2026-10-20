// Buying credits: a checkout records what the pack is worth, Stripe's signed webhook pays it out exactly once,
// forged or stale events change nothing, and refunds and disputes take the refunded share back once.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";

const sessions: URLSearchParams[] = [];
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  // The fake Stripe API: checkout sessions, and a charge lookup for disputes that name only the charge.
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.hostname !== "stripe.test") return new Response("unexpected", { status: 500 });
    if (request.headers.get("authorization") !== `Basic ${btoa("sk_test_fake:")}`) return Response.json({ error: { message: "bad key" } }, { status: 401 });
    if (url.pathname === "/v1/checkout/sessions" && request.method === "POST") {
      sessions.push(new URLSearchParams(await request.text()));
      const id = `cs_test_${sessions.length}`;
      return Response.json({ id, url: `https://checkout.stripe.test/${id}`, payment_status: "unpaid" });
    }
    const charge = /^\/v1\/charges\/(ch_\w+)$/.exec(url.pathname);
    if (charge) return Response.json({ id: charge[1], payment_intent: `pi_for_${charge[1]}`, amount: 1000, amount_refunded: refundedCents });
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

const sign = (body: string, t = Math.floor(Date.now() / 1000), secret = "whsec_test") => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
let events = 0;
/** What the fake charge lookup says was refunded, in cents of its 1000. */
let refundedCents = 0;
const deliver = (type: string, object: Record<string, unknown>, signature?: (body: string) => string) => {
  const body = JSON.stringify({ id: `evt_${++events}`, type, data: { object } });
  return w.call("POST", "/v1/billing/webhook", null, undefined, body, { "content-type": "application/json", "stripe-signature": (signature ?? sign)(body) });
};
const balance = async (key: string) => (await w.call("GET", "/v1/billing", key)).body.balance as number;

let buyers = 0;
async function checkout(pack = "starter") {
  const key = await w.signIn(`buyer${++buyers}@example.com`);
  const opened = await w.call("POST", "/v1/billing/checkout", key, { pack });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  return { key, session: opened.body.session as string, form: sessions.at(-1) as URLSearchParams };
}

test("a checkout charges the pack's price and remembers what it is worth", async () => {
  const { key, session, form } = await checkout("creator");
  assert.deepEqual([form.get("mode"), form.get("line_items[0][price_data][unit_amount]"), form.get("line_items[0][price_data][currency]")], ["payment", "2500", "usd"]);
  assert.equal(form.get("client_reference_id"), (await w.call("GET", "/v1/studio", key)).body.account.id);
  assert.match(form.get("success_url") ?? "", /\/\?credits=success$/, "back to the studio page, which shows the credit arriving");
  const listed = (await w.call("GET", "/v1/billing", key)).body;
  assert.deepEqual([listed.purchases[0].session_id, listed.purchases[0].credits, listed.purchases[0].status, listed.balance], [session, 2500, "pending", 0]);
  assert.equal((await w.call("POST", "/v1/billing/checkout", key, { pack: "free-money" })).status, 400);
  assert.equal((await w.call("GET", "/v1/studio", key)).body.billing.packs.length, 4);
});

test("a paid checkout pays out once, however often Stripe repeats it", async () => {
  const { key, session } = await checkout();
  const paid = { id: session, payment_status: "paid", payment_intent: "pi_once", metadata: { pack: "studio" } };
  const answers = await Promise.all([1, 2, 3, 4].map(() => deliver("checkout.session.completed", paid)));
  assert.ok(answers.every((a) => a.status === 200));
  await deliver("checkout.session.async_payment_succeeded", paid);
  assert.equal(await balance(key), 1000, "the row's 1000 credits, once, whatever the event's metadata says");
});

test("an unpaid checkout pays nothing until its payment succeeds", async () => {
  const { key, session } = await checkout();
  await deliver("checkout.session.completed", { id: session, payment_status: "unpaid", payment_intent: "pi_later" });
  assert.equal(await balance(key), 0);
  await deliver("checkout.session.async_payment_succeeded", { id: session, payment_status: "paid", payment_intent: "pi_later" });
  assert.equal(await balance(key), 1000);
});

test("forged, stale and unknown events change nothing", async () => {
  const { key, session } = await checkout();
  const paid = { id: session, payment_status: "paid", payment_intent: "pi_forged" };
  assert.equal((await deliver("checkout.session.completed", paid, (body) => sign(body, undefined, "whsec_guess"))).status, 400);
  assert.equal((await deliver("checkout.session.completed", paid, (body) => sign(body, Math.floor(Date.now() / 1000) - 600))).status, 400, "replayed after 5 minutes");
  assert.equal((await deliver("checkout.session.completed", paid, () => "t=1,v1=00")).status, 400);
  assert.equal((await deliver("checkout.session.completed", { id: "cs_never_created", payment_status: "paid" })).status, 200, "acknowledged");
  assert.equal(await balance(key), 0);
});

test("refunds take back the refunded share once, in any order", async () => {
  const { key, session } = await checkout();
  await deliver("checkout.session.completed", { id: session, payment_status: "paid", payment_intent: "pi_refund" });
  assert.equal(await balance(key), 1000);
  const full = { payment_intent: "pi_refund", amount: 1000, amount_refunded: 1000 };
  const half = { payment_intent: "pi_refund", amount: 1000, amount_refunded: 500 };
  // The full refund arrives before the partial one, twice, and alongside it.
  await Promise.all([deliver("charge.refunded", full), deliver("charge.refunded", half)]);
  await deliver("charge.refunded", full);
  await deliver("charge.refunded", half);
  assert.equal(await balance(key), 0, "never more than the pack");
});

test("a partial refund takes back its share, and a dispute the rest", async () => {
  const { key, session } = await checkout();
  await deliver("checkout.session.completed", { id: session, payment_status: "paid", payment_intent: "pi_for_ch_disputed" });
  await deliver("charge.refunded", { payment_intent: "pi_for_ch_disputed", amount: 1000, amount_refunded: 200 });
  assert.equal(await balance(key), 800);
  await deliver("charge.dispute.created", { charge: "ch_disputed" });
  assert.equal(await balance(key), 0);
});

test("a dispute decided for the studio gives back what it took, once, and a refund still takes its share", async () => {
  const { key, session } = await checkout();
  await deliver("checkout.session.completed", { id: session, payment_status: "paid", payment_intent: "pi_for_ch_won" });
  await deliver("charge.dispute.created", { charge: "ch_won" });
  assert.equal(await balance(key), 0);
  await deliver("charge.dispute.closed", { id: "dp_lost", charge: "ch_won", status: "lost" });
  assert.equal(await balance(key), 0, "a lost dispute gives nothing back");
  await deliver("charge.dispute.closed", { id: "dp_won", charge: "ch_won", status: "won" });
  await deliver("charge.dispute.closed", { id: "dp_won", charge: "ch_won", status: "won" });
  assert.equal(await balance(key), 1000, "back once, however often Stripe sends it");
  refundedCents = 300;
  await deliver("charge.refunded", { payment_intent: "pi_for_ch_won", amount: 1000, amount_refunded: 300 });
  assert.equal(await balance(key), 700);
  refundedCents = 0;
});

test("buying is closed until Stripe is set up", async () => {
  const closed = await startWorker(() => new Response(null, { status: 500 }), { STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "" });
  try {
    const key = await closed.signIn("closed@example.com");
    assert.equal((await closed.call("POST", "/v1/billing/checkout", key, { pack: "starter" })).status, 503);
    assert.equal((await closed.call("POST", "/v1/billing/webhook", null, undefined, "{}", { "stripe-signature": "t=1,v1=0" })).status, 503);
    assert.equal((await closed.call("GET", "/v1/studio", key)).body.billing.available, false);
  } finally {
    await closed.mf.dispose();
  }
});

test("a refund or dispute Stripe delivers before the payout is kept and applied when the payout lands", async () => {
  const refunded = await checkout();
  assert.equal((await deliver("charge.refunded", { payment_intent: "pi_early_refund", amount: 1000, amount_refunded: 1000 })).status, 200);
  await deliver("checkout.session.completed", { id: refunded.session, payment_status: "paid", payment_intent: "pi_early_refund" });
  assert.equal(await balance(refunded.key), 0, "paid out and taken straight back");
  await deliver("checkout.session.completed", { id: refunded.session, payment_status: "paid", payment_intent: "pi_early_refund" });
  assert.equal(await balance(refunded.key), 0, "a repeated payout changes nothing");

  const half = await checkout();
  await deliver("charge.refunded", { payment_intent: "pi_early_half", amount: 1000, amount_refunded: 500 });
  await deliver("checkout.session.completed", { id: half.session, payment_status: "paid", payment_intent: "pi_early_half" });
  assert.equal(await balance(half.key), 500, "a partial refund takes back its share only");

  const disputed = await checkout();
  await deliver("charge.dispute.created", { payment_intent: "pi_early_dispute" });
  await deliver("checkout.session.completed", { id: disputed.session, payment_status: "paid", payment_intent: "pi_early_dispute" });
  assert.equal(await balance(disputed.key), 0);
});

test("a paid checkout whose purchase row was never saved is credited from its own metadata, at the pack's price only", async () => {
  const key = await w.signIn(`buyer${++buyers}@example.com`);
  const account = (await w.call("GET", "/v1/studio", key)).body.account.id as string;
  const lost = { id: "cs_lost_row", payment_status: "paid", payment_intent: "pi_lost_row", amount_total: 1000, currency: "usd", metadata: { pack: "starter", account } };
  assert.equal((await deliver("checkout.session.completed", lost)).status, 200);
  await deliver("checkout.session.completed", lost);
  assert.equal(await balance(key), 1000, "credited once");
  await deliver("checkout.session.completed", { ...lost, id: "cs_lost_cheap", payment_intent: "pi_lost_cheap", amount_total: 100 });
  await deliver("checkout.session.completed", { ...lost, id: "cs_lost_other", payment_intent: "pi_lost_other", metadata: { pack: "starter", account: "acct_nobody" } });
  assert.equal(await balance(key), 1000, "a price that is not the pack's, or an unknown account, credits nothing");
});

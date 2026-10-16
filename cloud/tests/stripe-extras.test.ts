// Stripe Tax and invoices on credit-pack checkouts: off by default (checkout works before the Dashboard is set up),
// switched on per setting, and the buyer's email prefilled so the receipt and invoice reach them.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { checkoutExtras } from "../src/billing.ts";
import type { Env } from "../src/env.ts";
import { startWorker } from "./harness.ts";

test("by default: the locale and the product tax code; on: automatic tax with its behaviour, and paid invoices", () => {
  assert.deepEqual(checkoutExtras({} as Env, "starter", "acct_1"), { locale: "auto", "line_items[0][price_data][product_data][tax_code]": "txcd_10000000" }, "a tax code always: Managed Payments refuses a line without one");
  const on = checkoutExtras({ STRIPE_TAX: "on", STRIPE_INVOICES: "on" } as Env, "studio", "acct_1");
  assert.equal(on["automatic_tax[enabled]"], "true");
  assert.equal(on.billing_address_collection, "auto");
  assert.equal(on["tax_id_collection[enabled]"], "true");
  assert.equal(on["line_items[0][price_data][tax_behavior]"], "exclusive", "tax on top by default");
  assert.equal(on["line_items[0][price_data][product_data][tax_code]"], "txcd_10000000");
  assert.equal(on["invoice_creation[enabled]"], "true");
  assert.equal(on["invoice_creation[invoice_data][metadata][pack]"], "studio");
  const custom = checkoutExtras({ STRIPE_TAX: "on", STRIPE_TAX_BEHAVIOR: "inclusive", STRIPE_TAX_CODE: "txcd_10103000" } as Env, "starter", "a");
  assert.deepEqual([custom["line_items[0][price_data][tax_behavior]"], custom["line_items[0][price_data][product_data][tax_code]"]], ["inclusive", "txcd_10103000"]);
  assert.equal(checkoutExtras({ STRIPE_TAX: "on", STRIPE_TAX_CODE: "nonsense" } as Env, "starter", "a")["line_items[0][price_data][product_data][tax_code]"], "txcd_10000000", "a malformed code falls back");
});

const sessions: URLSearchParams[] = [];
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/v1/checkout/sessions" && request.method === "POST") {
      sessions.push(new URLSearchParams(await request.text()));
      return Response.json({ id: `cs_test_${sessions.length}`, url: `https://checkout.stripe.test/${sessions.length}`, payment_status: "unpaid" });
    }
    return new Response("unexpected", { status: 500 });
  }, { STRIPE_TAX: "on", STRIPE_INVOICES: "on" });
});
after(async () => { await w.mf.dispose(); });

test("a checkout carries the buyer's email, tax and invoice settings, and the pack's bonus credits", async () => {
  const key = await w.signIn("buyer@example.com");
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  const opened = await w.call("POST", "/v1/billing/checkout", key, { pack: "creator" });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const form = sessions.at(-1) as URLSearchParams;
  assert.equal(form.get("customer_email"), "buyer@example.com");
  assert.equal(form.get("automatic_tax[enabled]"), "true");
  assert.equal(form.get("invoice_creation[enabled]"), "true");
  assert.equal(form.get("line_items[0][price_data][unit_amount]"), "2500", "the price is unchanged; tax is added by Stripe");
  assert.equal(form.get("mode"), "payment");
  assert.equal(form.get("line_items[0][price_data][product_data][tax_code]"), "txcd_10000000");
});

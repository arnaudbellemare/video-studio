// Self-serve accounts, the free trial and Stripe billing through the public HTTP
// seam (real server, real SQLite). Replaced seams: the render pipeline (needs
// Chrome and Kokoro) and Stripe's HTTP API (external).
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createHandler } from "../server/api.ts";
import { openDb } from "../server/db.ts";
import { Studio } from "../server/service.ts";
import { template as voicedExplainer } from "../templates/voiced-explainer.ts";

const WEBHOOK_SECRET = "whsec_test_secret";
let dataDir: string;
let server: Server;
let base: string;
let studio: Studio;
/** Watermark option each render received, by render directory. */
const watermarks = new Map<string, string | null>();
const stripeCalls: { route: string; body: URLSearchParams }[] = [];

const runner = async (_template: string, _input: unknown, outDir: string, _progress?: unknown, options?: { watermark?: string | null }) => {
  watermarks.set(path.basename(outDir), options?.watermark ?? null);
  await mkdir(outDir, { recursive: true });
  for (const name of ["video.mp4", "video-quicktime.mp4", "poster.jpg", "manifest.json"]) await writeFile(path.join(outDir, name), "fake");
  const at = (name: string) => path.join(outDir, name);
  return { outputs: { video: at("video.mp4"), quicktime: at("video-quicktime.mp4"), poster: at("poster.jpg"), captionsSrt: null, captionsVtt: null, manifest: at("manifest.json") }, durationInFrames: 300, fps: 30, seconds: 10, wordTiming: null };
};

const fetcher = (async (url: string | URL, init?: RequestInit) => {
  const route = new URL(String(url)).pathname;
  stripeCalls.push({ route, body: new URLSearchParams(String(init?.body ?? "")) });
  const reply = route === "/v1/checkout/sessions" ? { url: "https://checkout.stripe.test/c/pay_123" } : { url: "https://billing.stripe.test/p/session_123" };
  return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

before(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "studio-accounts-"));
  server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  studio = new Studio(openDb(dataDir), {
    dataDir, publicUrl: base, previewsPerHour: 5, urlTtlSeconds: 600, runner, fetcher,
    plans: { trialRenders: 2, proMonthlyRenders: 3, signupsPerIpPerHour: 6 },
    billing: { secretKey: "sk_test_x", priceId: "price_test_x", webhookSecret: WEBHOOK_SECRET, publicUrl: base },
  });
  server.on("request", createHandler(studio));
});

after(async () => {
  await studio.whenIdle();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dataDir, { recursive: true, force: true });
});

const api = (secret: string | null, method: string, route: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${route}`, {
    method,
    headers: { ...(secret ? { authorization: `Bearer ${secret}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

const signupAs = async (email: string) => {
  const response = await api(null, "POST", "/v1/signup", { email });
  assert.equal(response.status, 201, `sign-up for ${email} should succeed`);
  return (await response.json()) as { apiKey: string; account: { id: string } };
};

const render = (secret: string) => api(secret, "POST", "/v1/renders", { template: "voiced-explainer", input: voicedExplainer.example });

/** A webhook delivery signed the way Stripe signs it. */
const deliver = (event: unknown, { secret = WEBHOOK_SECRET, at = Math.floor(Date.now() / 1000) } = {}) => {
  const body = JSON.stringify(event);
  const signature = createHmac("sha256", secret).update(`${at}.${body}`).digest("hex");
  return api(null, "POST", "/v1/billing/webhook", body, { "stripe-signature": `t=${at},v1=${signature}`, "content-type": "application/json" });
};

test("a trial account gets two watermarked renders, then must subscribe", async () => {
  const { apiKey } = await signupAs("trial@example.com");
  for (let i = 0; i < 2; i += 1) {
    const response = await render(apiKey);
    assert.equal(response.status, 202, `trial render ${i + 1} should be accepted`);
    await studio.whenIdle();
    const { id } = (await response.json()) as { id: string };
    assert.match(watermarks.get(id) ?? "", /free trial/, `trial render ${i + 1} must carry the watermark`);
  }
  const third = await render(apiKey);
  assert.equal(third.status, 402, "the third render needs a subscription");
  assert.equal(((await third.json()) as { error: { code: string } }).error.code, "trial_used");
  const account = (await (await api(apiKey, "GET", "/v1/account")).json()) as { plan: string; renders: { remaining: number }; watermarked: boolean };
  assert.deepEqual([account.plan, account.renders.remaining, account.watermarked], ["trial", 0, true]);
});

test("checkout returns Stripe's page for this account", async () => {
  const { apiKey, account } = await signupAs("buyer@example.com");
  const response = await api(apiKey, "POST", "/v1/billing/checkout");
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { url: string }).url, "https://checkout.stripe.test/c/pay_123");
  const call = stripeCalls.at(-1)!;
  assert.equal(call.route, "/v1/checkout/sessions");
  assert.deepEqual([call.body.get("mode"), call.body.get("client_reference_id"), call.body.get("line_items[0][price]"), call.body.get("customer_email")], ["subscription", account.id, "price_test_x", "buyer@example.com"]);
});

test("a completed checkout unlocks clean renders; cancelling locks them again", async () => {
  const { apiKey, account } = await signupAs("pro@example.com");
  await render(apiKey);
  await render(apiKey);
  await studio.whenIdle();
  assert.equal((await render(apiKey)).status, 402, "trial used before paying");

  const paid = await deliver({ id: "evt_paid", type: "checkout.session.completed", data: { object: { client_reference_id: account.id, customer: "cus_1", subscription: "sub_1" } } });
  assert.equal(paid.status, 200);
  assert.equal(((await paid.json()) as { outcome: string }).outcome, "activated");

  const clean = await render(apiKey);
  assert.equal(clean.status, 202, "a paid account renders again");
  await studio.whenIdle();
  assert.equal(watermarks.get(((await clean.json()) as { id: string }).id), null, "paid renders carry no watermark");

  const cancelled = await deliver({ id: "evt_cancel", type: "customer.subscription.deleted", data: { object: { id: "sub_1", customer: "cus_1", status: "canceled", metadata: {} } } });
  assert.equal(((await cancelled.json()) as { outcome: string }).outcome, "status:canceled");
  assert.equal((await render(apiKey)).status, 402, "after cancelling the account is back to its used-up trial");
});

test("webhooks that are unsigned, wrongly signed, stale or replayed change nothing", async () => {
  const { apiKey, account } = await signupAs("guard@example.com");
  const event = { id: "evt_guard", type: "checkout.session.completed", data: { object: { client_reference_id: account.id, customer: "cus_g", subscription: "sub_g" } } };
  assert.equal((await api(null, "POST", "/v1/billing/webhook", JSON.stringify(event))).status, 400, "no signature");
  assert.equal((await deliver(event, { secret: "whsec_wrong" })).status, 400, "wrong secret");
  assert.equal((await deliver(event, { at: Math.floor(Date.now() / 1000) - 3600 })).status, 400, "an hour-old timestamp");
  assert.equal(((await (await api(apiKey, "GET", "/v1/account")).json()) as { plan: string }).plan, "trial", "still on the trial");

  assert.equal(((await (await deliver(event)).json()) as { outcome: string }).outcome, "activated");
  assert.equal(((await (await deliver(event)).json()) as { outcome: string }).outcome, "duplicate", "the same event id is applied once");
});

test("one account per email, and sign-ups are limited per address", async () => {
  await signupAs("once@example.com");
  const again = await api(null, "POST", "/v1/signup", { email: "ONCE@example.com " });
  assert.equal(again.status, 409, "the same email (any case) cannot sign up twice");
  assert.equal((await api(null, "POST", "/v1/signup", { email: "not-an-email" })).status, 400);
  // The limit is 6 per hour per address; the tests above already signed up 5 times from 127.0.0.1.
  let limited = false;
  for (let i = 0; i < 6 && !limited; i += 1) limited = (await api(null, "POST", "/v1/signup", { email: `flood${i}@example.com` })).status === 429;
  assert.ok(limited, "a burst of sign-ups from one address is refused");
});

test("operator keys keep their own limits and never get a watermark", async () => {
  const { createKey } = await import("../server/keys.ts");
  const secret = createKey(studio.db, "ops", null).secret;
  const response = await render(secret);
  assert.equal(response.status, 202);
  await studio.whenIdle();
  assert.equal(watermarks.get(((await response.json()) as { id: string }).id), null);
  assert.equal(((await (await api(secret, "GET", "/v1/account")).json()) as { plan: string }).plan, "operator");
});

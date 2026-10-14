// Local installs and the paywall, through the public HTTP seams of two real studios:
// a hosted one (accounts, Stripe, licences) and a local one that renders on the
// user's machine and buys through the hosted one. Replaced seams: the render
// pipeline (needs Chrome and Kokoro) and Stripe's HTTP API (external).
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createHandler } from "../server/api.ts";
import { createLocalAccount } from "../server/accounts.ts";
import { openDb } from "../server/db.ts";
import { issueLicence, verifyLicence } from "../server/licence.ts";
import { Studio } from "../server/service.ts";
import { template as voicedExplainer } from "../templates/voiced-explainer.ts";

const WEBHOOK_SECRET = "whsec_licence_test";
const dirs: string[] = [];
const servers: Server[] = [];
const watermarks = new Map<string, string | null>();
let hosted: { base: string; studio: Studio };
let publicKey: string;

const runner = async (_template: string, _input: unknown, outDir: string, _progress?: unknown, options?: { watermark?: string | null }) => {
  watermarks.set(path.basename(outDir), options?.watermark ?? null);
  await mkdir(outDir, { recursive: true });
  const at = (name: string) => path.join(outDir, name);
  for (const name of ["video.mp4", "video-quicktime.mp4", "poster.jpg", "manifest.json"]) await writeFile(at(name), "fake");
  return { outputs: { video: at("video.mp4"), quicktime: at("video-quicktime.mp4"), poster: at("poster.jpg"), captionsSrt: null, captionsVtt: null, manifest: at("manifest.json") }, durationInFrames: 300, fps: 30, seconds: 10, wordTiming: null };
};

const stripe = (async (url: string | URL) => {
  const route = new URL(String(url)).pathname;
  return new Response(JSON.stringify({ url: route === "/v1/checkout/sessions" ? "https://checkout.stripe.test/c/pay_local" : "https://billing.stripe.test/p/x" }), { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

async function start(options: (dataDir: string, base: string) => ConstructorParameters<typeof Studio>[1]) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "studio-licence-"));
  dirs.push(dataDir);
  const server = createServer();
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  const studio = new Studio(openDb(dataDir), options(dataDir, base));
  server.on("request", createHandler(studio));
  return { base, studio, dataDir };
}

/** A local studio for a customer whose hosted account key is `upstreamKey`; returns its local key. */
async function localStudio(upstreamKey: string | null, pinned = publicKey) {
  const local = await start((dataDir, base) => ({
    dataDir, publicUrl: base, previewsPerHour: 5, urlTtlSeconds: 600, runner, local: true,
    plans: { trialRenders: 2, proMonthlyRenders: 5, signupsPerIpPerHour: 5 },
    licencePublicKey: pinned, upstream: upstreamKey ? { url: hosted.base, key: upstreamKey } : null,
  }));
  return { ...local, secret: createLocalAccount(local.studio.db, "maker@example.com").secret };
}

before(async () => {
  hosted = await start((dataDir, base) => ({
    dataDir, publicUrl: base, previewsPerHour: 5, urlTtlSeconds: 600, runner, fetcher: stripe,
    plans: { trialRenders: 2, proMonthlyRenders: 5, signupsPerIpPerHour: 20 },
    billing: { secretKey: "sk_test_x", priceId: "price_x", webhookSecret: WEBHOOK_SECRET, publicUrl: base },
  }));
  publicKey = ((await (await fetch(`${hosted.base}/v1/licence/public-key`)).json()) as { publicKey: string }).publicKey;
});

after(async () => {
  for (const server of servers) await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

const call = (base: string, secret: string, method: string, route: string, body?: unknown) =>
  fetch(`${base}${route}`, { method, headers: { authorization: `Bearer ${secret}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
const render = (base: string, secret: string) => call(base, secret, "POST", "/v1/renders", { template: "voiced-explainer", input: voicedExplainer.example });

async function hostedAccount(email: string) {
  const response = await fetch(`${hosted.base}/v1/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
  return (await response.json()) as { apiKey: string; account: { id: string } };
}

async function pay(accountId: string, n: number) {
  const body = JSON.stringify({ id: `evt_${n}`, type: "checkout.session.completed", data: { object: { client_reference_id: accountId, customer: `cus_${n}`, subscription: `sub_${n}` } } });
  const at = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", WEBHOOK_SECRET).update(`${at}.${body}`).digest("hex");
  const response = await fetch(`${hosted.base}/v1/billing/webhook`, { method: "POST", headers: { "stripe-signature": `t=${at},v1=${signature}`, "content-type": "application/json" }, body });
  assert.equal(response.status, 200);
}

test("a local install: two watermarked tries, upgrade through the hosted checkout, then clean renders", async () => {
  const { apiKey, account } = await hostedAccount("maker@example.com");
  const local = await localStudio(apiKey);
  for (let i = 0; i < 2; i += 1) {
    const response = await render(local.base, local.secret);
    assert.equal(response.status, 202);
    await local.studio.whenIdle();
    assert.match(watermarks.get(((await response.json()) as { id: string }).id) ?? "", /free trial/, `local try ${i + 1} is watermarked`);
  }
  assert.equal((await render(local.base, local.secret)).status, 402, "the third local render needs a subscription");

  const upgrade = await call(local.base, local.secret, "POST", "/v1/billing/checkout");
  assert.equal(((await upgrade.json()) as { url: string }).url, "https://checkout.stripe.test/c/pay_local", "the local upgrade is the hosted Stripe checkout");

  await pay(account.id, 1);
  const clean = await render(local.base, local.secret);
  assert.equal(clean.status, 202, "right after paying, the local studio renders again");
  await local.studio.whenIdle();
  assert.equal(watermarks.get(((await clean.json()) as { id: string }).id), null, "and without the watermark");
  const view = (await (await call(local.base, local.secret, "GET", "/v1/account")).json()) as { plan: string; licence: { expiresAt: string } | null };
  assert.equal(view.plan, "pro");
  assert.ok(view.licence && Date.parse(view.licence.expiresAt) > Date.now() + 6 * 86_400_000, "a licence for about a week, renewed while subscribed");
});

test("the hosted studio signs licences only for paying accounts", async () => {
  const { apiKey } = await hostedAccount("unpaid@example.com");
  const response = await call(hosted.base, apiKey, "POST", "/v1/licence");
  assert.equal(response.status, 402);
  assert.equal(((await response.json()) as { error: { code: string } }).error.code, "not_subscribed");
});

test("a licence signed by another key, or expired, unlocks nothing", async () => {
  const forger = generateKeyPairSync("ed25519").privateKey;
  const forged = issueLicence(forger, { id: "acct_x", email: "x@example.com" }).token;
  assert.equal(verifyLicence(publicKey, forged), null, "wrong signer");
  const { apiKey, account } = await hostedAccount("expiry@example.com");
  await pay(account.id, 2);
  const { token, expiresAt } = (await (await call(hosted.base, apiKey, "POST", "/v1/licence")).json()) as { token: string; expiresAt: string };
  assert.ok(verifyLicence(publicKey, token), "a genuine licence verifies");
  assert.equal(verifyLicence(publicKey, token, new Date(Date.parse(expiresAt) + 1000)), null, "and stops at its expiry");
  const tampered = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString()), expiresAt: "2099-01-01T00:00:00.000Z" })).toString("base64url")}.${token.split(".")[1]}`;
  assert.equal(verifyLicence(publicKey, tampered), null, "an edited expiry breaks the signature");

  // A local studio that starts with a forged licence on disk stays on the trial.
  const local = await localStudio(null);
  await writeFile(path.join(local.dataDir, "licence.json"), JSON.stringify({ token: forged }));
  const restarted = new Studio(local.studio.db, { ...local.studio.options });
  assert.equal(restarted.account((await import("../server/keys.ts")).authenticate(local.studio.db, local.secret)!).plan, "trial");
});

test("without a hosted account, the local upgrade explains how to create one", async () => {
  const local = await localStudio(null);
  const response = await call(local.base, local.secret, "POST", "/v1/billing/checkout");
  assert.equal(response.status, 400);
  assert.match(((await response.json()) as { error: { message: string } }).error.message, /video-studio setup/);
});

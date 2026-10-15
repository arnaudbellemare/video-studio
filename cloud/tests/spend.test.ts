// The spend ledger on the Worker, through the HTTP seam: each paid video call is recorded at the listed price before
// it is submitted and settled once with what OpenRouter reported (unknown stays unknown); failures settle at 0; a
// refused submit is its own row; only the operator sees it, and the reconcile sets it beside the key's own usage.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mp4, png, startWorker } from "./harness.ts";

const CLIP = mp4(6000);
const jobs = new Map<string, { status: string; error?: string; usage?: { cost: number } }>();
let submits = 0;
let refuseNextSubmit = false;
let keyAsked = 0;

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.pathname === "/api/v1/key") {
      keyAsked += 1;
      assert.equal(request.headers.get("authorization"), "Bearer sk-or-test", "the key goes to OpenRouter only");
      return Response.json({ data: { usage: 12.5, limit: 100, limit_remaining: 87.5 } });
    }
    if (url.pathname === "/api/v1/videos" && request.method === "POST") {
      if (refuseNextSubmit) {
        refuseNextSubmit = false;
        return Response.json({ error: { message: "InputImageSensitiveContentDetected.PrivacyInformation" } }, { status: 400 });
      }
      submits += 1;
      jobs.set(`gen-${submits}`, { status: "in_progress" });
      return Response.json({ id: `gen-${submits}`, polling_url: `/api/v1/videos/gen-${submits}`, status: "pending" }, { status: 202 });
    }
    const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
    if (job?.[2]) return new Response(CLIP, { headers: { "content-type": "video/mp4", "content-length": String(CLIP.length) } });
    if (job) return Response.json({ id: job[1], ...jobs.get(job[1]) });
    return new Response("unexpected", { status: 500 });
  }, { STUDIO_LADDER_AUTO: "none" });
});
after(async () => { await w.mf.dispose(); });

let accounts = 0;
/** A key with credit, one picture and an approved reel of 5 s scenes (100 credits each). */
async function approved(scenes = 2) {
  const email = `spend${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  const image = (await w.upload(key, "muse.png", png())).body.ref as string;
  const plan = { title: "Spend test", aspect: "9:16", scenes: Array.from({ length: scenes }, () => ({ image, prompt: "a slow push-in", seconds: 5 })) };
  const reel = (await w.call("POST", "/v1/reels/quote", key, { plan })).body.reel;
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, key, { credits: reel.credits })).status, 202);
  return { key, image, reel: reel.id as string };
}

type Spend = { calls: { scene: number; take: number; status: string; estUsd: number | null; actualUsd: number | null; jobId: string | null; drift: boolean; priceSource: string | null }[]; totals: { calls: number; estimatedUsd: number | null; actualUsd: number | null; actualKnownFor: string; open: number; drifted: number } };
const spend = async (reel: string) => (await w.operator("GET", `/v1/admin/reels/${reel}/spend`)).body as Spend;

test("each paid call is recorded at its listed price and settled once with what OpenRouter reported", async () => {
  const { key, image, reel } = await approved(2);
  for (const n of [1, 2]) assert.equal((await w.call("POST", `/v1/reels/${reel}/scenes/${n}/start`, key, { images: [image] })).status, 202);
  const open = await spend(reel);
  assert.deepEqual(open.calls.map((c) => [c.scene, c.status, c.estUsd, c.priceSource]), [[1, "submitted", 0.65, "openrouter listed prices"], [2, "submitted", 0.65, "openrouter listed prices"]], "5 s at $0.13 a second, before the job runs");
  assert.ok(open.calls.every((c) => c.jobId?.startsWith("gen-")), "each row knows its job");
  assert.equal(open.totals.open, 2);
  const [first, second] = open.calls.map((c) => c.jobId as string);
  jobs.set(first, { status: "completed", usage: { cost: 0.61 } });
  jobs.set(second, { status: "completed" });
  for (const n of [1, 2]) await Promise.all([1, 2, 3].map(() => w.call("POST", `/v1/reels/${reel}/scenes/${n}/poll`, key)));
  const done = await spend(reel);
  assert.deepEqual(done.calls.map((c) => [c.status, c.actualUsd]), [["succeeded", 0.61], ["succeeded", null]], "an unreported cost stays unknown, never 0");
  assert.deepEqual([done.totals.estimatedUsd, done.totals.actualUsd, done.totals.actualKnownFor, done.totals.open, done.totals.drifted], [1.3, 0.61, "1 of 2 calls", 0, 0]);
});

test("a failed job settles at 0 with its refund, and a refused submit is its own row", async () => {
  const { key, image, reel } = await approved(1);
  refuseNextSubmit = true;
  assert.equal((await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] })).status, 502);
  assert.equal((await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] })).status, 202, "the scene can start again");
  const rows = await spend(reel);
  assert.deepEqual(rows.calls.map((c) => [c.take, c.status, c.actualUsd]), [[1, "declined", 0], [1, "submitted", null]], "two paid calls, two rows");
  jobs.set(rows.calls[1].jobId as string, { status: "failed", error: "upstream timeout" });
  const before = (await w.call("GET", "/v1/studio", key)).body.credits.balance as number;
  await w.call("POST", `/v1/reels/${reel}/scenes/1/poll`, key);
  assert.deepEqual((await spend(reel)).calls.map((c) => [c.status, c.actualUsd]), [["declined", 0], ["failed", 0]]);
  assert.equal((await w.call("GET", "/v1/studio", key)).body.credits.balance, before + 100, "the scene was refunded once, as before");
});

test("a scene whose price rose since its quote is refused before anything is paid, and refunded", async () => {
  const { key, image, reel } = await approved(1);
  // As if the quote were older and cheaper: 50 credits ($0.50) for a scene the model now lists at $0.65.
  await w.db.prepare("UPDATE reels SET scene_credits_json = ? WHERE id = ?").bind(JSON.stringify([50]), reel).run();
  const before = (await w.call("GET", "/v1/studio", key)).body.credits.balance as number;
  const sent = submits;
  const refused = await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] });
  assert.deepEqual([refused.status, refused.body.error.code], [409, "price_rose"]);
  assert.match(refused.body.error.message, /price rose to \$0\.65, more than the 50 credits approved/);
  assert.equal(submits, sent, "nothing went to the video model");
  const take = (await w.call("GET", `/v1/reels/${reel}`, key)).body.reel.scenes[0].take;
  assert.deepEqual([take.status, take.error], ["failed", refused.body.error.message]);
  assert.equal((await w.call("GET", "/v1/studio", key)).body.credits.balance, before + 50, "its credits came back");
  assert.equal((await spend(reel)).calls.length, 0, "no paid call, no ledger row");
});

test("only the operator sees spend, and the reconcile sets it beside the key's own usage", async () => {
  const { key, reel } = await approved(1);
  assert.equal((await w.call("GET", `/v1/admin/reels/${reel}/spend`, key)).status, 401, "a customer key is not the operator");
  const asked = keyAsked;
  const report = (await w.operator("GET", "/v1/admin/spend")).body as { video: { calls: number; actualUsd: number | null }; knownUsd: number; provider: { usageUsd: number; limitUsd: number; remainingUsd: number } | null; gapUsd: number | null };
  assert.equal(keyAsked, asked + 1, "OpenRouter was asked once");
  assert.deepEqual(report.provider, { usageUsd: 12.5, limitUsd: 100, remainingUsd: 87.5 });
  assert.ok(report.video.calls >= 3, "the ledger so far");
  assert.equal(report.gapUsd, Math.round((12.5 - report.knownUsd) * 10000) / 10000);
});

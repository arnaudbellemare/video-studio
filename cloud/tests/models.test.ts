// The video model picker: the default Hailuo plus a fixed list of other OpenRouter models, priced from the public
// listing through the same per-scene formula; a picked model is kept on the quote, reels are fitted to what it can
// make, and a model without reference pictures gets a first-frame request.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { png, startWorker } from "./harness.ts";

const LISTING = [
  { id: "minimax/hailuo-3", created: 5, supported_resolutions: ["2K"], supported_frame_images: ["first_frame", "last_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } },
  { id: "kwaivgi/kling-v3.0-pro", created: 4, supported_resolutions: ["720p"], supported_frame_images: ["first_frame", "last_frame"], supported_aspect_ratios: ["16:9", "9:16", "1:1"], supported_durations: [3, 4, 5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.112", image_to_video_duration_seconds_720p: "0.112" } },
  { id: "google/veo-3.1-fast", created: 3, supported_resolutions: ["720p", "1080p", "4K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["16:9", "9:16"], supported_durations: [4, 6, 8], pricing_skus: { duration_seconds_without_audio: "0.10", duration_seconds_without_audio_720p: "0.08" } },
  { id: "google/veo-3.1", created: 3, supported_resolutions: ["720p", "1080p", "4K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["16:9", "9:16"], supported_durations: [4, 6, 8], pricing_skus: { duration_seconds_without_audio: "0.20" } },
  { id: "runway/gen-4.5", created: 2, supported_resolutions: ["720p"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["16:9", "9:16"], supported_durations: [5, 10], pricing_skus: { cents_per_second_output: "12" } },
  { id: "bytedance/seedance-2.5", created: 1, supported_resolutions: ["480p", "720p"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 10], pricing_skus: { video_tokens: "0.0000107" } },
];

const submitted: Record<string, unknown>[] = [];
let jobs = 0;
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: LISTING });
    if (url.pathname === "/api/v1/videos" && request.method === "POST") {
      submitted.push((await request.json()) as Record<string, unknown>);
      return Response.json({ id: `gen-${++jobs}`, polling_url: `/api/v1/videos/gen-${jobs}`, status: "pending" }, { status: 202 });
    }
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

let accounts = 0;
async function person() {
  const email = `models${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  return { key, face: (await w.upload(key, "me.png", png())).body.ref as string };
}
type Model = { id: string; default: boolean; references: boolean; resolution: string; aspects: string[]; durations: number[] | null; creditsPerSecond: number };
type Scene = { prompt: string; seconds: number; cut?: number; with?: string[] };

test("the picker lists the default first, then the other listed models with their per-second price; nothing it cannot price", async () => {
  const a = await person();
  const { models } = (await w.call("GET", "/v1/models", a.key)).body as { models: Model[] };
  assert.deepEqual(models.map((m) => m.id), ["minimax/hailuo-3", "kwaivgi/kling-v3.0-pro", "google/veo-3.1", "google/veo-3.1-fast", "runway/gen-4.5"], "Seedance's per-token price cannot be read per second, so it is not offered");
  assert.deepEqual([models[0].default, models[0].references, models[1].references], [true, true, false]);
  assert.equal(models[2].resolution, "1080p", "the best resolution up to 1080p");
  assert.deepEqual(models.map((m) => m.creditsPerSecond), [20, 20, 26, 20, 20], "the flat 20 credits a second, or the cost floor (Veo 3.1 at $0.20 × 1.3)");
  assert.equal((await w.call("GET", "/v1/models", null)).status, 401);
});

test("a template tried on a picked model keeps it on the quote; clip lengths are fitted and priced as generated", async () => {
  const a = await person();
  const kling = await w.call("POST", "/v1/templates/rave-celebration/try", a.key, { inputs: { character: a.face }, model: "kwaivgi/kling-v3.0-pro" });
  assert.equal(kling.status, 201, JSON.stringify(kling.body));
  assert.equal(kling.body.reel.credits, 300);
  const row = await w.db.prepare("SELECT model_json FROM reels WHERE id = ?").bind(kling.body.reel.id).first<{ model_json: string }>();
  assert.deepEqual(JSON.parse(row?.model_json ?? "{}"), { id: "kwaivgi/kling-v3.0-pro", resolution: "720p", references: false, name: "Kling 3 Pro" });

  const veo = await w.call("POST", "/v1/templates/rave-celebration/try", a.key, { inputs: { character: a.face }, model: "google/veo-3.1-fast" });
  assert.equal(veo.status, 201, JSON.stringify(veo.body));
  const scenes = veo.body.reel.scenes as Scene[];
  assert.ok(scenes.every((s) => s.seconds === 6 && s.cut === 5), "Veo makes 4, 6 or 8 s: a 5 s scene is made at 6 s and cut back to 5");
  assert.equal(veo.body.reel.credits, 360, "priced at the 6 s generated");

  const square = await w.call("POST", "/v1/reels/quote", a.key, { model: "google/veo-3.1-fast", plan: { title: "Sq", aspect: "1:1", scenes: [{ prompt: "a cat", seconds: 6, image: a.face }] } });
  assert.equal(square.status, 400);
  assert.match(square.body.error.message, /does not make 1:1/);
  const unknown = await w.call("POST", "/v1/reels/quote", a.key, { model: "bytedance/seedance-2.5", plan: { title: "X", aspect: "9:16", scenes: [{ prompt: "a cat", seconds: 5, image: a.face }] } });
  assert.deepEqual([unknown.status, unknown.body.error.code], [400, "invalid_model"]);
  const forced = await w.call("POST", "/v1/reels/quote", a.key, { model: "minimax/hailuo-3", plan: { title: "Hailuo", aspect: "9:16", scenes: [{ prompt: "a cat", seconds: 5, image: a.face }] } });
  const def = await w.db.prepare("SELECT model_json FROM reels WHERE id = ?").bind(forced.body.reel.id).first<{ model_json: string }>();
  assert.deepEqual(JSON.parse(def?.model_json ?? "{}"), { id: "minimax/hailuo-3", resolution: "2K", name: "Hailuo (default)" }, "picking Hailuo makes every scene on it");
});

test("on a model without references a cast scene opens on its picture and the prompt drops the names; the spend guard knows its price", async () => {
  const a = await person();
  const reel = (await w.call("POST", "/v1/templates/rave-celebration/try", a.key, { inputs: { character: a.face }, model: "kwaivgi/kling-v3.0-pro" })).body.reel as { id: string; credits: number };
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, a.key, { credits: reel.credits })).status, 202);
  const before = submitted.length;
  const started = await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [a.face] });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const body = submitted[before] as { model: string; prompt: string; frame_images?: { frame_type: string }[]; input_references?: unknown };
  assert.equal(body.model, "kwaivgi/kling-v3.0-pro");
  assert.equal(body.input_references, undefined, "no reference pictures");
  assert.equal(body.frame_images?.[0].frame_type, "first_frame");
  assert.ok(!body.prompt.includes("STAR") && body.prompt.includes("the character"), body.prompt);
  const spend = await w.db.prepare("SELECT est_usd, price_source FROM spend_ledger WHERE reel_id = ?").bind(reel.id).first<{ est_usd: number; price_source: string | null }>();
  assert.deepEqual([spend?.est_usd, spend?.price_source], [0.56, "openrouter listed prices"], "5 s at Kling's listed $0.112");
});

test("auto: a cast scene stays on Hailuo, a scene from its own picture goes to the cheapest model that fits; picking or switching it off overrides", async () => {
  const a = await person();
  const plan = (aspect: string) => ({ title: "Mixed", aspect, cast: [{ name: "STAR", image: a.face }], scenes: [
    { prompt: "STAR dances in the rain", seconds: 5, with: ["STAR"] },
    { prompt: "a neon city at night, slow drone shot", seconds: 5, image: a.face },
  ] });
  const auto = await w.call("POST", "/v1/reels/quote", a.key, { plan: plan("9:16") });
  assert.equal(auto.status, 201, JSON.stringify(auto.body));
  const scenes = auto.body.reel.scenes as { seconds: number; cut?: number; model: { id: string; name: string | null } }[];
  assert.deepEqual(scenes.map((s) => s.model.id), ["minimax/hailuo-3", "kwaivgi/kling-v3.0-pro"], "Veo Fast costs us less but would bill 6 s for a 5 s scene; Kling makes 5 s at the same 100 credits");
  assert.deepEqual([scenes[1].seconds, scenes[1].cut, (auto.body.reel.scenes[1] as { credits: number }).credits], [5, undefined, 100], "never dearer for the person than Hailuo");
  const stored = JSON.parse((await w.db.prepare("SELECT model_json FROM reels WHERE id = ?").bind(auto.body.reel.id).first<{ model_json: string }>())?.model_json ?? "{}");
  assert.deepEqual(stored.scenes.map((m: { id: string }) => m.id), ["minimax/hailuo-3", "kwaivgi/kling-v3.0-pro"]);

  const square = (await w.call("POST", "/v1/reels/quote", a.key, { plan: plan("1:1") })).body.reel.scenes as { model: { id: string } }[];
  assert.equal(square[1].model.id, "kwaivgi/kling-v3.0-pro", "1:1 too");

  assert.equal((await w.call("POST", `/v1/reels/${auto.body.reel.id}/approve`, a.key, { credits: auto.body.reel.credits })).status, 202);
  const n = submitted.length;
  assert.equal((await w.call("POST", `/v1/reels/${auto.body.reel.id}/scenes/2/start`, a.key, { images: [a.face] })).status, 202);
  assert.equal(submitted[n].model, "kwaivgi/kling-v3.0-pro", "each scene runs on its own model");
  assert.equal((await w.call("POST", `/v1/reels/${auto.body.reel.id}/scenes/1/start`, a.key, { images: [a.face] })).status, 202);
  assert.equal(submitted[n + 1].model, "minimax/hailuo-3");
});

test("auto, with adaptive prices: the 6 s Veo clip is now the cheapest for the person, so it wins; MODEL_ROUTER=off keeps Hailuo", async () => {
  const outbound = async (request: Request) => new URL(request.url).pathname === "/api/v1/videos/models" ? Response.json({ data: LISTING }) : new Response("unexpected", { status: 500 });
  for (const [bindings, want] of [[{ PRICE_MODE: "adaptive", PRICE_MARKUP: "1.8" }, "google/veo-3.1-fast"], [{ MODEL_ROUTER: "off" }, "minimax/hailuo-3"]] as const) {
    const v = await startWorker(outbound, bindings);
    try {
      const key = await v.signIn("router@example.com");
      const { version } = (await v.call("GET", "/v1/rights", key)).body;
      await v.call("POST", "/v1/rights", key, { version });
      const face = (await v.upload(key, "me.png", png())).body.ref as string;
      const q = await v.call("POST", "/v1/reels/quote", key, { plan: { title: "B-roll", aspect: "9:16", scenes: [{ prompt: "a neon city at night", seconds: 5, image: face }] } });
      assert.equal(q.status, 201, JSON.stringify(q.body));
      assert.equal(q.body.reel.scenes[0].model.id, want, JSON.stringify(bindings));
    } finally { await v.mf.dispose(); }
  }
});

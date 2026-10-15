// The Worker through its HTTP seam, in Miniflare (Cloudflare's local runtime) with real D1 and R2 and a fake
// OpenRouter: signup, the rights gate, multipart uploads checked by their bytes, quotes priced from the model
// listing, approval as the only spend, scenes submitted with signed https links and polled until their clip
// is copied into R2, a failed scene refunded, and signed links that refuse tampering.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { Miniflare } from "miniflare";

const root = path.resolve(import.meta.dirname, "..");
const submitted: Record<string, unknown>[] = [];
const polls = new Map<string, number>();
const CLIP = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypisom"), ...new Uint8Array(4000).fill(7)]);

let mf: Miniflare;
before(async () => {
  mf = new Miniflare({
    modules: true,
    scriptPath: path.join(root, "dist/worker.js"),
    // Miniflare 4's runtime (2026-07-30) refuses later dates; nothing here depends on newer behaviour.
    compatibilityDate: "2026-07-01",
    d1Databases: { DB: "test-db" },
    r2Buckets: { MEDIA: "test-media" },
    bindings: { SIGNING_SECRET: "test-secret", OPENROUTER_API_KEY: "sk-or-test", OPENROUTER_BASE: "https://openrouter.test", SIGNUPS_OPEN: "true", PRICE_MULTIPLIER: "1.5", CENTS_PER_CREDIT: "1", OPERATOR_KEY: "op-test" },
    // The fake OpenRouter: a listing with Hailuo 3, jobs that finish on the second check, and one that fails.
    outboundService: async (request: Request) => {
      const url = new URL(request.url);
      if (url.hostname !== "openrouter.test") return new Response("unexpected outbound fetch", { status: 500 });
      if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
      if (request.headers.get("authorization") !== "Bearer sk-or-test") return Response.json({ error: { message: "bad key" } }, { status: 401 });
      if (url.pathname === "/api/v1/videos" && request.method === "POST") {
        submitted.push((await request.json()) as Record<string, unknown>);
        const id = `gen-${submitted.length}`;
        return Response.json({ id, polling_url: `/api/v1/videos/${id}`, status: "pending" }, { status: 202 });
      }
      const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
      if (job && job[2]) return new Response(CLIP, { headers: { "content-type": "video/mp4", "content-length": String(CLIP.length) } });
      if (job) {
        const n = (polls.get(job[1]) ?? 0) + 1;
        polls.set(job[1], n);
        if (n === 1) return Response.json({ id: job[1], status: "in_progress" });
        // The second job is refused by moderation.
        if (job[1] === "gen-2") return Response.json({ id: job[1], status: "failed", error: "Request Moderated" });
        return Response.json({ id: job[1], status: "completed", usage: { cost: 0.69 } });
      }
      return new Response("unexpected path", { status: 500 });
    },
  });
  const db = await mf.getD1Database("DB");
  for (const statement of readFileSync(path.join(root, "migrations/0001_init.sql"), "utf8").replace(/--[^\n]*\n/g, "\n").split(";").map((s) => s.trim()).filter(Boolean)) {
    await db.prepare(statement).run();
  }
});
after(async () => { await mf.dispose(); });

const call = async (method: string, route: string, key: string | null, body?: unknown, raw?: BodyInit) => {
  const response = await mf.dispatchFetch(`http://localhost${route}`, {
    method,
    headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  return { status: response.status, body: (await response.json()) as Record<string, any> };
};

/** Uploads `bytes` as one file through the multipart routes and returns the finished media item. */
async function upload(key: string, name: string, bytes: Uint8Array) {
  const started = await call("POST", "/v1/media/uploads", key, { name, bytes: bytes.length });
  assert.equal(started.status, 201, JSON.stringify(started.body));
  const parts = [];
  for (let n = 1; n <= started.body.parts; n += 1) {
    const chunk = bytes.slice((n - 1) * started.body.partBytes, n * started.body.partBytes);
    const part = await call("PUT", `/v1/media/uploads/${started.body.id}/parts/${n}`, key, undefined, chunk);
    assert.equal(part.status, 200, JSON.stringify(part.body));
    parts.push(part.body);
  }
  return call("POST", `/v1/media/uploads/${started.body.id}/complete`, key, { parts });
}

const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Uint8Array(500).fill(1)]);
const wav = (size: number) => { const b = new Uint8Array(size); b.set(new TextEncoder().encode("RIFF\0\0\0\0WAVEfmt "), 0); return b; };

test("a reel goes from signup to a quote, an approval, scenes at the model and clips in R2", async () => {
  const signedUp = await call("POST", "/v1/signup", null, { email: "maya@example.com" });
  assert.equal(signedUp.status, 201);
  const key = signedUp.body.apiKey as string;
  assert.match(key, /^vs_[0-9a-f]{48}$/);
  assert.equal((await call("POST", "/v1/signup", null, { email: "MAYA@example.com" })).status, 409, "one account per email");
  assert.equal((await call("GET", "/v1/studio", "vs_not-a-real-key-at-all-000000")).status, 401);

  // Nothing is uploaded before the rights statement is accepted.
  assert.equal((await call("POST", "/v1/media/uploads", key, { name: "x.png", bytes: 10 })).status, 428);
  const { version } = (await call("GET", "/v1/rights", key)).body;
  assert.equal((await call("POST", "/v1/rights", key, { version })).body.accepted, true);

  const muse = await upload(key, "muse.png", png());
  assert.deepEqual([muse.status, muse.body.kind, muse.body.ref.startsWith("media:med_")], [201, "image", true]);
  const refused = await upload(key, "notes.txt", new TextEncoder().encode("just some text, not media"));
  assert.equal(refused.status, 415, "the kind comes from the bytes, not the name");
  // A file over one 10 MB part goes up in two parts.
  const song = await upload(key, "song.wav", wav(10 * 1024 * 1024 + 2048));
  assert.deepEqual([song.status, song.body.kind], [201, "audio"]);
  const bed = await upload(key, "scene1-bed.wav", wav(4096));

  // Quote: a cast scene and a picture scene, in a style. Hailuo 3 lists $0.13/s and $0.04 per reference picture.
  const plan = {
    title: "Muse test", aspect: "9:16", song: song.body.ref, songStart: 8.2, style: "claymation",
    cast: [{ name: "MUSE", image: muse.body.ref }],
    scenes: [{ with: ["MUSE"], prompt: "MUSE waves at the camera", seconds: 5, cut: 4 }, { image: muse.body.ref, prompt: "a slow push-in", seconds: 5, cut: 4 }],
  };
  const quoted = await call("POST", "/v1/reels/quote", key, { plan });
  assert.equal(quoted.status, 201, JSON.stringify(quoted.body));
  const reel = quoted.body.reel;
  // (5 × 0.13 + 0.04) × 1.5 = 103.5 → 104; 5 × 0.13 × 1.5 = 97.5 → 98.
  assert.deepEqual(reel.scenes.map((s: { credits: number }) => s.credits), [104, 98]);
  assert.equal(reel.credits, 202);
  assert.equal(reel.style.name, "Claymation");
  assert.equal((await call("POST", "/v1/reels/quote", key, { plan: { ...plan, style: "no-such-look" } })).status, 400);

  // Approval is the only spend, for exactly the quote, atomically with the balance.
  assert.equal((await call("POST", `/v1/reels/${reel.id}/approve`, key, { credits: 202 })).status, 402, "no credit yet");
  assert.equal((await mf.dispatchFetch("http://localhost/v1/admin/grant", { method: "POST", headers: { authorization: "Bearer op-test", "content-type": "application/json" }, body: JSON.stringify({ email: "maya@example.com", credits: 1000, ref: "test-grant" }) })).status, 200);
  assert.equal((await call("POST", `/v1/reels/${reel.id}/approve`, key, { credits: 201 })).status, 409, "only the exact quote");
  const approved = await call("POST", `/v1/reels/${reel.id}/approve`, key, { credits: 202 });
  assert.deepEqual([approved.status, approved.body.balance, approved.body.reel.status], [202, 798, "approved"]);
  assert.equal((await call("POST", `/v1/reels/${reel.id}/approve`, key, { credits: 202 })).status, 409, "never twice");

  // Scene 1 (cast): its picture and its song slice go to the model as signed links, with the compiled prompt.
  const started = await call("POST", `/v1/reels/${reel.id}/scenes/1/start`, key, { images: [muse.body.ref], audio: bed.body.ref });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const first = submitted[0] as { model: string; duration: number; aspect_ratio: string; prompt: string; input_references: { type: string; image_url?: { url: string }; audio_url?: { url: string } }[] };
  assert.deepEqual([first.model, first.duration, first.aspect_ratio], ["minimax/hailuo-3", 5, "9:16"]);
  assert.match(first.input_references[0].image_url?.url ?? "", /^http:\/\/localhost\/v1\/files\/med_[0-9a-f]{16}\.png\?exp=\d+&sig=/);
  assert.match(first.input_references[1].audio_url?.url ?? "", /\.wav\?exp=/, "MiniMax checks the extension");
  assert.match(first.prompt, /Scene 1 of 2, song 00:08\.200-00:12\.200/);
  assert.match(first.prompt, /Image 1 is MUSE, the character shown in reference image 1/);
  assert.match(first.prompt, /Look \(the reel's style, for every shot\):\nStop-motion claymation/);
  assert.match(first.prompt, /Nobody sings, speaks or lip-syncs/, "the slice is a bed: no singing");
  assert.equal((await call("POST", `/v1/reels/${reel.id}/scenes/1/start`, key, { images: [muse.body.ref] })).status, 409, "one take per scene");
  const model = await mf.dispatchFetch(first.input_references[0].image_url?.url as string);
  assert.equal(model.status, 200, "the model can fetch the picture without a key");

  // Scene 2 (picture): a first frame and a Look line.
  await call("POST", `/v1/reels/${reel.id}/scenes/2/start`, key, { images: [muse.body.ref] });
  const second = submitted[1] as { prompt: string; frame_images: { frame_type: string }[] };
  assert.equal(second.frame_images[0].frame_type, "first_frame");
  assert.match(second.prompt, /^a slow push-in\nLook: Stop-motion claymation/);

  // Polling: in progress, then done (clip copied into R2) or failed (that scene's credit back).
  assert.equal((await call("POST", `/v1/reels/${reel.id}/scenes/1/poll`, key)).body.reel.scenes[0].take.status, "running");
  const done = await call("POST", `/v1/reels/${reel.id}/scenes/1/poll`, key);
  const clipLink = done.body.reel.scenes[0].take.clip as string;
  assert.equal(done.body.reel.scenes[0].take.status, "succeeded");
  const clip = await mf.dispatchFetch(clipLink);
  assert.deepEqual(new Uint8Array(await clip.arrayBuffer()), CLIP, "the clip is served from R2 as delivered");
  const part = await mf.dispatchFetch(clipLink, { headers: { range: "bytes=0-11" } });
  assert.deepEqual([part.status, part.headers.get("content-range")], [206, `bytes 0-11/${CLIP.length}`], "videos can seek");
  assert.equal((await mf.dispatchFetch(clipLink.replace(/sig=[^&]+/, "sig=forged"))).status, 403);
  assert.equal((await mf.dispatchFetch(clipLink.replace(".mp4?", ".wav?"))).status, 403, "the extension is part of what is signed");

  await call("POST", `/v1/reels/${reel.id}/scenes/2/poll`, key);
  const failed = await call("POST", `/v1/reels/${reel.id}/scenes/2/poll`, key);
  assert.deepEqual([failed.body.reel.scenes[1].take.status, failed.body.reel.scenes[1].take.error], ["failed", "Request Moderated"]);
  assert.equal((await call("GET", "/v1/studio", key)).body.credits.balance, 798 + 98, "the failed scene's share comes back");
  assert.equal((await call("POST", `/v1/reels/${reel.id}/finish`, key, { video: muse.body.ref })).status, 400, "a reel is a video");
});

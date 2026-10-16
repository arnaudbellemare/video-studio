// Recasting on slopacc: the person's own video with someone else in it, through FLUX Video Edit. Never without
// their own consent for that video; priced at the flat credits per second for the length read from the file; the
// new person from a description or a photo (described in words, public figures refused); the clip is the video.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mp4, png, startWorker } from "./harness.ts";

/** A minimal MP4: ftyp, a moov whose mvhd says `seconds`, then media data. */
function movie(seconds: number, version: 0 | 1 = 0): Uint8Array {
  const box = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(8 + body.length);
    new DataView(out.buffer).setUint32(0, out.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(body, 8);
    return out;
  };
  const ftyp = box("ftyp", new Uint8Array([...new TextEncoder().encode("isom"), 0, 0, 2, 0, ...new TextEncoder().encode("isommp41")]));
  const mvhd = new Uint8Array(version === 1 ? 112 : 100);
  const v = new DataView(mvhd.buffer);
  mvhd[0] = version;
  if (version === 1) { v.setUint32(20, 600); v.setUint32(24, 0); v.setUint32(28, seconds * 600); }
  else { v.setUint32(12, 1000); v.setUint32(16, seconds * 1000); }
  const moov = box("moov", box("mvhd", mvhd));
  const mdat = box("mdat", new Uint8Array(5000).fill(9));
  return new Uint8Array([...ftyp, ...mdat, ...moov]);
}

const submitted: Record<string, unknown>[] = [];
const described: unknown[] = [];
let famous = false;
let jobs = 0;
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [
      { id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } },
      { id: "black-forest-labs/flux-video-edit", created: 1, pricing_skus: { cents_per_second_output: "3" } },
    ] });
    if (url.pathname === "/api/v1/chat/completions") {
      described.push(await request.json());
      return Response.json({ choices: [{ message: { content: famous ? "PUBLIC_FIGURE" : "a tall woman in her thirties with short silver hair, freckles and a yellow raincoat." } }] });
    }
    if (url.pathname === "/api/v1/videos" && request.method === "POST") {
      submitted.push((await request.json()) as Record<string, unknown>);
      return Response.json({ id: `gen-${++jobs}`, polling_url: `/api/v1/videos/gen-${jobs}`, status: "pending" }, { status: 202 });
    }
    const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
    if (job?.[2]) return new Response(mp4(3000), { headers: { "content-type": "video/mp4", "content-length": String(mp4(3000).length) } });
    if (job) return Response.json({ id: job[1], status: "completed", usage: { cost: 0.24 } });
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

let accounts = 0;
async function person() {
  const email = `recast${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  return { key, clip: (await w.upload(key, "dance.mp4", movie(8))).body.ref as string, face: (await w.upload(key, "me.png", png())).body.ref as string };
}
const consent = async (key: string, video: string) => {
  const { version } = (await w.call("GET", `/v1/recast/consent?video=${encodeURIComponent(video)}`, key)).body;
  return w.call("POST", "/v1/recast/consent", key, { video, version });
};

test("nothing is recast without the person's own consent for that video", async () => {
  const a = await person();
  const b = await person();
  const before = await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip, description: "a pirate" });
  assert.deepEqual([before.status, before.body.error.code], [428, "recast_consent_required"]);
  assert.match(before.body.error.details.text, /everyone shown in it agreed to be replaced/);
  assert.equal((await w.call("GET", `/v1/recast/consent?video=${encodeURIComponent(a.clip)}`, a.key)).body.consented, false);
  assert.equal((await w.call("POST", "/v1/recast/consent", a.key, { video: a.clip, version: "old" })).status, 409, "only the current wording");
  assert.equal((await w.call("POST", "/v1/recast/consent", b.key, { video: a.clip, version: (await w.call("GET", `/v1/recast/consent?video=${encodeURIComponent(b.clip)}`, b.key)).body.version })).status, 400, "not someone else's video");
  assert.equal((await consent(a.key, a.clip)).body.consented, true);
  assert.equal((await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip, description: "a pirate" })).status, 201);
  assert.equal((await w.call("POST", "/v1/recast/quote", b.key, { video: a.clip, description: "a pirate" })).status, 400, "another person's consent never counts");
  const injected = await w.call("POST", "/v1/reels/quote", a.key, { plan: { title: "X", aspect: "9:16", scenes: [{ prompt: "x", seconds: 5, image: a.face }], recast: { video: a.clip } } });
  assert.equal(injected.status, 400, "a recast cannot be slipped into an ordinary plan");
});

test("priced at 20 credits a second for the length read from the file; up to 15 s; a photo is described in words, public figures refused", async () => {
  const a = await person();
  await consent(a.key, a.clip);
  const quoted = await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip, description: "a cowboy in a white hat" });
  assert.equal(quoted.status, 201, JSON.stringify(quoted.body));
  const reel = quoted.body.reel as { id: string; credits: number; scenes: { prompt: string; seconds: number }[] };
  assert.deepEqual([reel.credits, reel.scenes[0].seconds], [160, 8]);
  assert.match(reel.scenes[0].prompt, /^Replace the person in this video with a cowboy in a white hat\. Keep their exact body motion/);
  const row = await w.db.prepare("SELECT model_json FROM reels WHERE id = ?").bind(reel.id).first<{ model_json: string }>();
  assert.deepEqual(JSON.parse(row?.model_json ?? "{}"), { id: "black-forest-labs/flux-video-edit", resolution: "720p", recast: true });

  const long = (await w.upload(a.key, "long.mov", movie(20, 1))).body.ref as string;
  await consent(a.key, long);
  const tooLong = await w.call("POST", "/v1/recast/quote", a.key, { video: long, description: "a pirate" });
  assert.deepEqual([tooLong.status, tooLong.body.error.code], [400, "video_too_long"], "a version-1 header is read too");

  const fromPhoto = await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip, photo: a.face });
  assert.equal(fromPhoto.status, 201, JSON.stringify(fromPhoto.body));
  assert.match((fromPhoto.body.reel.scenes[0].prompt as string), /silver hair, freckles and a yellow raincoat/);
  assert.ok(JSON.stringify(described.at(-1)).includes("/v1/files/med_"), "the photo went to the chat model by link");
  famous = true;
  const refused = await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip, photo: a.face });
  famous = false;
  assert.deepEqual([refused.status, refused.body.error.code], [400, "photo_refused"]);
  assert.equal((await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip })).status, 400, "someone has to go in");
});

test("approved, the video goes to FLUX by link, the spend is logged as a recast, and the finished clip is the reel's video", async () => {
  const a = await person();
  await consent(a.key, a.clip);
  const reel = (await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip, description: "a knight in armour" })).body.reel as { id: string; credits: number };
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, a.key, { credits: reel.credits })).status, 202);
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [a.face] })).status, 400, "a recast takes no pictures");
  const n = submitted.length;
  const started = await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [], audio: null });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const body = submitted[n] as { model: string; prompt: string; input_references: { type: string; video_url: { url: string } }[]; frame_images?: unknown };
  assert.equal(body.model, "black-forest-labs/flux-video-edit");
  assert.equal(body.input_references[0].type, "video_url");
  assert.match(body.input_references[0].video_url.url, /^http:\/\/localhost\/v1\/files\/med_[0-9a-f]{16}\.mp4\?exp=/);
  const spend = await w.db.prepare("SELECT kind, est_usd FROM spend_ledger WHERE reel_id = ?").bind(reel.id).first<{ kind: string; est_usd: number }>();
  assert.deepEqual([spend?.kind, spend?.est_usd], ["recast", 0.24], "8 s at FLUX's listed 3 cents");
  const polled = (await w.call("POST", `/v1/reels/${reel.id}/scenes/1/poll`, a.key)).body.reel as { status: string; video: string | null; scenes: { take: { clip: string } }[] };
  assert.equal(polled.status, "succeeded");
  assert.equal(polled.video, polled.scenes[0].take.clip, "the edited clip, with the source's sound, is the video");
});

test("restyle: the person's own video in another look, no recast consent needed (nobody is replaced), same price per second", async () => {
  const a = await person();
  const b = await person();
  const quoted = await w.call("POST", "/v1/restyle/quote", a.key, { video: a.clip, style: "anime" });
  assert.equal(quoted.status, 201, JSON.stringify(quoted.body));
  const reel = quoted.body.reel as { id: string; credits: number; edit: string; scenes: { prompt: string; seconds: number }[] };
  assert.deepEqual([reel.credits, reel.scenes[0].seconds, reel.edit], [160, 8, "restyle"]);
  assert.match(reel.scenes[0].prompt, /^Restyle this whole video as .*anime/i);
  assert.match(reel.scenes[0].prompt, /keep each person recognisable/);
  assert.equal((await w.call("POST", "/v1/restyle/quote", a.key, { video: a.clip })).status, 400, "it needs a look");
  assert.equal((await w.call("POST", "/v1/restyle/quote", a.key, { video: a.clip, style: "nope" })).status, 400);
  assert.equal((await w.call("POST", "/v1/restyle/quote", b.key, { video: a.clip, look: "oil painting" })).status, 400, "only your own videos");
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, a.key, { credits: reel.credits })).status, 202);
  const n = submitted.length;
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [] })).status, 202, "starts without a recast consent");
  assert.equal((submitted[n] as { model: string; input_references: { type: string }[] }).input_references[0].type, "video_url");
});

test("continue: the person's video plays first, its length read from the file; only the new scenes are priced", async () => {
  const a = await person();
  const b = await person();
  const plan = (continues: string, image?: string) => ({ title: "Next", aspect: "9:16", continues, scenes: [{ prompt: "the dancer jumps into a pool", seconds: 5, ...(image ? { image } : {}) }] });
  const quoted = await w.call("POST", "/v1/reels/quote", a.key, { plan: plan(a.clip, a.face) });
  assert.equal(quoted.status, 201, JSON.stringify(quoted.body));
  assert.deepEqual([quoted.body.reel.continues, quoted.body.reel.continuesSeconds, quoted.body.reel.credits], [a.clip, 8, 100], "8 s of their video plays first, free; 5 new seconds at 20");
  const castOnly = { ...plan(a.clip), cast: [{ name: "STAR", image: a.face }], scenes: [{ prompt: "STAR jumps into a pool", seconds: 5, with: ["STAR"] }] };
  const noFrame = await w.call("POST", "/v1/reels/quote", a.key, { plan: castOnly });
  assert.equal(noFrame.status, 400, "a continuation opens on the last frame, even with a cast");
  assert.match(noFrame.body.error.message, /last frame/);
  assert.equal((await w.call("POST", "/v1/reels/quote", b.key, { plan: plan(a.clip, b.face) })).status, 400, "only your own videos");
  assert.equal((await w.call("POST", "/v1/reels/quote", a.key, { plan: plan(a.face, a.face) })).status, 400, "a picture is not a video");
});

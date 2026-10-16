// Talking avatars on the default engine: the proven singing path. The voice is the reel's song (said, not sung), the
// photo its one cast member, the voice split into shots of at most 10 s; the avatar consent rides along and is
// checked at the quote and at every start.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { png, startWorker } from "./harness.ts";

function wavOf(seconds: number, rate = 16_000): Uint8Array {
  const pcm = Math.round(seconds * rate) * 2;
  const out = new Uint8Array(44 + pcm);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => out.set(new TextEncoder().encode(s), at);
  tag(0, "RIFF"); v.setUint32(4, 36 + pcm, true); tag(8, "WAVE"); tag(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); tag(36, "data"); v.setUint32(40, pcm, true);
  return out;
}

const submitted: Record<string, any>[] = [];
let jobs = 0;
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.pathname === "/api/v1/chat/completions") return Response.json({ choices: [{ message: { content: "a woman with a bob haircut in a denim jacket." } }] });
    if (url.pathname === "/api/v1/videos" && request.method === "POST") {
      submitted.push((await request.json()) as Record<string, any>);
      return Response.json({ id: `gen-${++jobs}`, polling_url: `/api/v1/videos/gen-${jobs}`, status: "pending" }, { status: 202 });
    }
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

let accounts = 0;
async function person() {
  const email = `talk${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  const face = (await w.upload(key, "me.png", png())).body.ref as string;
  const { version: v } = (await w.call("GET", `/v1/avatar/consent?photo=${encodeURIComponent(face)}`, key)).body;
  return { key, face, consent: () => w.call("POST", "/v1/avatar/consent", key, { photo: face, version: v }) };
}

test("the voice becomes a reel the singing path can make: one speaker, said not sung, shots of at most 10 s cut to the voice", async () => {
  const a = await person();
  const voice = (await w.upload(a.key, "pitch.wav", wavOf(23))).body.ref as string;
  assert.equal((await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice })).status, 428, "the consent first");
  await a.consent();
  const quoted = await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice, motion: "holds up the bottle" });
  assert.equal(quoted.status, 201, JSON.stringify(quoted.body));
  const reel = quoted.body.reel as { song: string; spoken: boolean; songUrl: string; cast: { name: string; image: string }[]; credits: number; scenes: { seconds: number; cut: number; with: string[]; lipSync: boolean; singer: string; prompt: string; model: { id: string } }[] };
  assert.deepEqual([reel.song, reel.spoken, reel.cast.map((c) => [c.name, c.image])], [voice, true, [["SPEAKER", a.face]]]);
  assert.match(reel.songUrl, /^\/v1\/files\/med_[0-9a-f]{16}\.wav\?exp=/, "the page can find the voice even if it is no longer listed");
  assert.deepEqual(reel.scenes.map((s) => [s.seconds, s.cut]), [[8, 7.667], [8, 7.667], [8, 7.667]], "23 s in three equal shots, each made at 8 s");
  assert.ok(reel.scenes.every((s) => s.lipSync && s.singer === "SPEAKER" && s.with.join() === "SPEAKER" && s.model.id === "minimax/hailuo-3"));
  assert.match(reel.scenes[0].prompt, /holds up the bottle/);
  assert.equal(reel.credits, 480, "24 s generated at 20 credits");
  const short = (await w.upload(a.key, "hi.wav", wavOf(3))).body.ref as string;
  assert.deepEqual((await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice: short })).body.reel.scenes.map((s: { seconds: number; cut: number }) => [s.seconds, s.cut]), [[5, 3]]);
});

test("each shot is said to camera with its slice of the voice, and the consent is checked again at every start", async () => {
  const a = await person();
  await a.consent();
  const voice = (await w.upload(a.key, "pitch.wav", wavOf(6))).body.ref as string;
  const slice = (await w.upload(a.key, "slice-1.wav", wavOf(6))).body.ref as string;
  const reel = (await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice })).body.reel as { id: string; credits: number };
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, a.key, { credits: reel.credits })).status, 202);
  await w.db.prepare("DELETE FROM recast_consents WHERE version LIKE 'avatar-%'").run();
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [a.face], audio: slice })).status, 428);
  await a.consent();
  const n = submitted.length;
  const started = await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [a.face], audio: slice });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const body = submitted[n];
  assert.equal(body.model, "minimax/hailuo-3");
  assert.deepEqual(body.input_references.map((r: { type: string }) => r.type), ["image_url", "audio_url"]);
  assert.match(body.prompt, /only speaker: SPEAKER says Audio 1 naturally/);
  assert.match(body.prompt, /Not singing/);
  assert.match(body.prompt, /add no music/);
  assert.doesNotMatch(body.prompt, /visibly sings/);
});

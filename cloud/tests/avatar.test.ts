// Talking avatars for UGC: a script read aloud (streamed PCM wrapped into a WAV, heard before paying), one photo
// with the person's own consent and no public figures, priced at the flat credits per second for the voice's real
// length, sent to HeyGen Avatar IV with the photo and the voice; the finished clip is the reel's video.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mp4, png, startWorker } from "./harness.ts";

/** A real 16-bit mono WAV of `seconds` at `rate`. */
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

const spoken: Record<string, any>[] = [];
const submitted: Record<string, any>[] = [];
let famous = false;
let jobs = 0;
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [
      { id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } },
      { id: "heygen/avatar-iv", created: 1, supported_resolutions: ["720p", "1080p"], supported_aspect_ratios: ["16:9", "9:16", "1:1"], pricing_skus: { duration_seconds: "0.05" } },
    ] });
    if (url.pathname === "/api/v1/chat/completions") {
      const body = (await request.json()) as Record<string, any>;
      if (body.stream) {
        spoken.push(body);
        // 2.5 s of 24 kHz 16-bit PCM in two base64 chunks, as OpenRouter streams audio.
        const half = btoa(String.fromCharCode(...new Uint8Array(60_000)));
        const line = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
        return new Response(": keep-alive\n\n" + line({ choices: [{ delta: { audio: { data: half, transcript: "Hey" } } }] }) + line({ choices: [{ delta: { audio: { data: half } } }] }) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
      }
      return Response.json({ choices: [{ message: { content: famous ? "PUBLIC_FIGURE" : "a young man with curly hair in a green hoodie." } }] });
    }
    if (url.pathname === "/api/v1/videos" && request.method === "POST") {
      submitted.push((await request.json()) as Record<string, any>);
      return Response.json({ id: `gen-${++jobs}`, polling_url: `/api/v1/videos/gen-${jobs}`, status: "pending" }, { status: 202 });
    }
    const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
    if (job?.[2]) return new Response(mp4(3000), { headers: { "content-type": "video/mp4", "content-length": String(mp4(3000).length) } });
    if (job) return Response.json({ id: job[1], status: "completed", usage: { cost: 0.15 } });
    return new Response("unexpected", { status: 500 });
  }, { AVATAR_ENGINE: "heygen" });
});
after(async () => { await w.mf.dispose(); });

let accounts = 0;
async function person() {
  const email = `avatar${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  return { key, face: (await w.upload(key, "me.png", png())).body.ref as string };
}
const consent = async (key: string, photo: string) => {
  const { version } = (await w.call("GET", `/v1/avatar/consent?photo=${encodeURIComponent(photo)}`, key)).body;
  return w.call("POST", "/v1/avatar/consent", key, { photo, version });
};

test("a script is read aloud in a chosen voice and saved as a WAV the person can hear", async () => {
  const a = await person();
  const made = await w.call("POST", "/v1/avatar/speak", a.key, { text: "This serum changed my skin in a week.", voice: "nova" });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.seconds, 2.5);
  assert.match(made.body.voice, /^media:med_/);
  const asked = spoken.at(-1) as { stream: boolean; modalities: string[]; audio: { voice: string; format: string }; messages: { role: string; content: string }[] };
  assert.deepEqual([asked.stream, asked.modalities, asked.audio], [true, ["text", "audio"], { voice: "nova", format: "pcm16" }]);
  assert.equal(asked.messages.at(-1)?.content, "This serum changed my skin in a week.", "the script, word for word");
  assert.equal((await w.call("POST", "/v1/avatar/speak", a.key, { text: "hi there", voice: "darth" })).status, 400, "only listed voices");
  assert.equal((await w.call("POST", "/v1/avatar/speak", a.key, { text: "x".repeat(901), voice: "nova" })).status, 400, "about a minute at most");
});

test("a talking video needs the person's consent for the photo, never a public figure, and is priced per second of voice", async () => {
  const a = await person();
  const b = await person();
  const voice = (await w.call("POST", "/v1/avatar/speak", a.key, { text: "Okay so I tried this and wow.", voice: "onyx" })).body.voice as string;
  const before = await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice });
  assert.deepEqual([before.status, before.body.error.code], [428, "avatar_consent_required"]);
  assert.match(before.body.error.details.text, /not a public figure/);
  assert.equal((await w.call("POST", "/v1/avatar/consent", a.key, { photo: a.face, version: "old" })).status, 409);
  assert.equal((await consent(a.key, a.face)).body.consented, true);
  const quoted = await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice, motion: "holds up a jar and smiles" });
  assert.equal(quoted.status, 201, JSON.stringify(quoted.body));
  assert.deepEqual([quoted.body.reel.credits, quoted.body.reel.scenes[0].seconds, quoted.body.reel.edit], [60, 3, "avatar"], "2.5 s of voice, to the nearest second, at 20 credits");
  assert.equal((await w.call("POST", "/v1/avatar/quote", b.key, { photo: a.face, voice })).status, 400, "not someone else's photo");

  const long = (await w.upload(a.key, "rant.wav", wavOf(61))).body.ref as string;
  assert.equal((await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice: long })).body.error.code, "voice_too_long");
  const own = (await w.upload(a.key, "me-talking.wav", wavOf(12))).body.ref as string;
  assert.equal((await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice: own })).body.reel.credits, 240, "their own 12 s recording");
  famous = true;
  const refused = await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice });
  famous = false;
  assert.deepEqual([refused.status, refused.body.error.code], [400, "photo_refused"]);
});

test("approved, the photo and voice go to Avatar IV by link, the spend is logged as lip sync, and the clip is the video", async () => {
  const a = await person();
  await consent(a.key, a.face);
  const voice = (await w.call("POST", "/v1/avatar/speak", a.key, { text: "Link in bio, trust me.", voice: "shimmer" })).body.voice as string;
  const reel = (await w.call("POST", "/v1/avatar/quote", a.key, { photo: a.face, voice, motion: "points at the camera" })).body.reel as { id: string; credits: number };
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, a.key, { credits: reel.credits })).status, 202);
  // The consent is checked again when the scene starts: gone from the record, nothing is made.
  await w.db.prepare("DELETE FROM recast_consents WHERE version LIKE 'avatar-%'").run();
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [] })).status, 428);
  await consent(a.key, a.face);
  const n = submitted.length;
  const started = await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [] });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const body = submitted[n];
  assert.equal(body.model, "heygen/avatar-iv");
  assert.deepEqual(body.input_references.map((r: { type: string }) => r.type), ["image_url", "audio_url"]);
  assert.match(body.input_references[1].audio_url.url, /\/v1\/files\/med_[0-9a-f]{16}\.wav\?exp=/);
  assert.equal(body.provider.options.heygen.parameters.motion_prompt, "points at the camera");
  const spend = await w.db.prepare("SELECT kind, est_usd FROM spend_ledger WHERE reel_id = ?").bind(reel.id).first<{ kind: string; est_usd: number }>();
  assert.deepEqual([spend?.kind, spend?.est_usd], ["lip_sync", 0.15], "3 s at Avatar IV's listed 5 cents");
  const polled = (await w.call("POST", `/v1/reels/${reel.id}/scenes/1/poll`, a.key)).body.reel as { status: string; video: string | null; scenes: { take: { clip: string } }[] };
  assert.deepEqual([polled.status, polled.video], ["succeeded", polled.scenes[0].take.clip]);
});

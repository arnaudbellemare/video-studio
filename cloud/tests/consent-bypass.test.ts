// The likeness rules hold on every route, not just the feature's own: a talking video quoted as a plain reel
// still needs the photo's avatar consent and the public-figure check; a scene starts only with its plan's own
// pictures; a recast's typed description cannot name a real person; and a photo is checked even beside a description.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { png, startWorker, wav } from "./harness.ts";

/** A minimal MP4 whose movie header says `seconds`. */
function movie(seconds: number): Uint8Array {
  const box = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(8 + body.length);
    new DataView(out.buffer).setUint32(0, out.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(body, 8);
    return out;
  };
  const mvhd = new Uint8Array(100);
  const v = new DataView(mvhd.buffer);
  v.setUint32(12, 1000); v.setUint32(16, seconds * 1000);
  return new Uint8Array([...box("ftyp", new TextEncoder().encode("isom\0\0\x02\0isommp41")), ...box("mdat", new Uint8Array(5000).fill(9)), ...box("moov", box("mvhd", mvhd))]);
}

let famousPhoto = false;
const asked: string[] = [];
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [
      { id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } },
      { id: "black-forest-labs/flux-video-edit", created: 1, pricing_skus: { cents_per_second_output: "3" } },
    ] });
    if (url.pathname === "/api/v1/chat/completions") {
      const body = (await request.json()) as { messages: { role: string; content: unknown }[] };
      const user = body.messages.find((m) => m.role === "user")?.content;
      if (typeof user === "string") { asked.push(user); return Response.json({ choices: [{ message: { content: /taylor swift/i.test(user) ? "PUBLIC_FIGURE" : "OK" } }] }); }
      return Response.json({ choices: [{ message: { content: famousPhoto ? "PUBLIC_FIGURE" : "a man with a beard in a green hoodie." } }] });
    }
    if (url.pathname === "/api/v1/videos" && request.method === "POST") return Response.json({ id: "gen-1", polling_url: "/api/v1/videos/gen-1", status: "pending" }, { status: 202 });
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

let n = 0;
async function person() {
  const email = `likeness${++n}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  const up = async (name: string, bytes: Uint8Array) => (await w.upload(key, name, bytes)).body.ref as string;
  return { key, face: await up("me.png", png()), other: await up("someone.png", png()), voice: await up("voice.wav", wav(4000)), clip: await up("dance.mp4", movie(8)) };
}
const avatarConsent = async (key: string, photo: string) => {
  const { version } = (await w.call("GET", `/v1/avatar/consent?photo=${encodeURIComponent(photo)}`, key)).body;
  return w.call("POST", "/v1/avatar/consent", key, { photo, version });
};
const talking = (photo: string, voice: string, extra: Record<string, unknown> = {}) => ({
  title: "Talking", aspect: "9:16", song: voice, songStart: 0, spoken: true,
  cast: [{ name: "SPEAKER", image: photo, kind: "character" }],
  scenes: [{ prompt: "SPEAKER talks to the camera.", seconds: 5, with: ["SPEAKER"], lipSync: true, singer: "SPEAKER" }],
  ...extra,
});

test("a talking video quoted as a plain reel needs the photo's consent and passes the public-figure check", async () => {
  const a = await person();
  const code = async (plan: unknown) => { const r = await w.call("POST", "/v1/reels/quote", a.key, { plan }); return [r.status, r.body.error?.code ?? null]; };
  assert.deepEqual(await code(talking(a.face, a.voice)), [400, "invalid_plan"], "no consentFor at all");
  assert.deepEqual(await code(talking(a.face, a.voice, { consentFor: a.face })), [428, "avatar_consent_required"], "consent not given");
  await avatarConsent(a.key, a.face);
  assert.deepEqual(await code(talking(a.other, a.voice, { consentFor: a.face })), [400, "invalid_plan"], "the consented photo, but someone else's face in the video");
  famousPhoto = true;
  assert.deepEqual(await code(talking(a.face, a.voice, { consentFor: a.face })), [400, "photo_refused"], "a public figure");
  famousPhoto = false;
  assert.deepEqual(await code(talking(a.face, a.voice, { consentFor: a.face })), [201, null], "with consent, an ordinary photo is quoted");
});

test("a scene starts only with its plan's own pictures, never others swapped in", async () => {
  const a = await person();
  const plan = { title: "Plain", aspect: "9:16", cast: [{ name: "ME", image: a.face }], scenes: [{ prompt: "ME waves at the camera.", seconds: 5, with: ["ME"] }] };
  const reel = (await w.call("POST", "/v1/reels/quote", a.key, { plan })).body.reel as { id: string; credits: number };
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, a.key, { credits: reel.credits })).status, 202);
  const swapped = await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [a.other] });
  assert.equal(swapped.status, 400, "another of their pictures in place of the plan's");
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [a.face] })).status, 202, "the plan's own picture starts");
});

test("a recast's typed description cannot name a real person, and a photo is checked even with a description", async () => {
  const a = await person();
  const { version } = (await w.call("GET", `/v1/recast/consent?video=${encodeURIComponent(a.clip)}`, a.key)).body;
  await w.call("POST", "/v1/recast/consent", a.key, { video: a.clip, version });
  const named = await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip, description: "Taylor Swift in a red dress" });
  assert.deepEqual([named.status, named.body.error?.code], [400, "description_refused"]);
  assert.equal((await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip, description: "a pirate with a parrot" })).status, 201, "an ordinary description is fine");
  famousPhoto = true;
  const both = await w.call("POST", "/v1/recast/quote", a.key, { video: a.clip, photo: a.face, description: "a pirate with a parrot" });
  famousPhoto = false;
  assert.deepEqual([both.status, both.body.error?.code], [400, "photo_refused"], "the description does not skip the photo check");
});

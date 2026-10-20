// QA on slopacc: /finish records a report from the plan, the song's stored beat grid and the browser's own
// measurements (flashes, file tags). Missing measurements and gates slopacc cannot measure yet fail with a reason;
// QA never stops a reel from finishing. Bad measurements are refused before anything changes.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mp4, png, startWorker, wav } from "./harness.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
let jobs = 0;
before(async () => {
  // The fake OpenRouter: every job is finished on its first check.
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.pathname === "/api/v1/videos" && request.method === "POST") return Response.json({ id: `gen-${++jobs}`, polling_url: `/api/v1/videos/gen-${jobs}`, status: "pending" }, { status: 202 });
    const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
    if (job?.[2]) return new Response(mp4(3000), { headers: { "content-type": "video/mp4", "content-length": String(mp4(3000).length) } });
    if (job) return Response.json({ id: job[1], status: "completed", usage: { cost: 0.65 } });
    // The public-figure check on a singing scene's face (a plain description: nobody famous).
    if (url.pathname === "/api/v1/chat/completions") { await request.text(); return Response.json({ choices: [{ message: { content: "a person with short dark hair in a denim jacket." } }] }); }
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

/** A beat grid at 120 BPM: a beat every 0.5 s. */
function profile(seconds = 60, bpm = 120) {
  const beat = 60 / bpm;
  const beats = Array.from({ length: Math.floor(seconds / beat) }, (_, i) => i * beat);
  const downbeats = beats.filter((_, i) => i % 4 === 0);
  const bars = downbeats.map((start) => ({ start, end: Math.min(seconds, start + 4 * beat), energy: 0.5, vocal: 0.1 }));
  return { grid: { bpm, beats, downbeats, duration: seconds, confidence: 0.6 }, bars, drop: null, duration: seconds };
}

let accounts = 0;
async function ready() {
  const email = `qa${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  const image = (await w.upload(key, "muse.png", png())).body.ref as string;
  const song = (await w.upload(key, "song.wav", wav(8000))).body.ref as string;
  assert.equal((await w.call("POST", `/v1/media/${song.slice(6)}/analysis`, key, { profile: profile() })).status, 201);
  return { key, image, song };
}

/** A reel of two 5 s picture scenes cut to 2 s each from `songStart`, made and ready to finish. */
async function madeReel(a: Awaited<ReturnType<typeof ready>>, songStart: number) {
  const plan = { title: "Checked", aspect: "9:16", song: a.song, songStart, scenes: [{ image: a.image, prompt: "a slow push-in", seconds: 5, cut: 2 }, { image: a.image, prompt: "a wide shot", seconds: 5, cut: 2 }] };
  const reel = (await w.call("POST", "/v1/reels/quote", a.key, { plan })).body.reel;
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, a.key, { credits: reel.credits })).status, 202);
  for (const n of [1, 2]) {
    assert.equal((await w.call("POST", `/v1/reels/${reel.id}/scenes/${n}/start`, a.key, { images: [a.image] })).status, 202);
    await w.call("POST", `/v1/reels/${reel.id}/scenes/${n}/poll`, a.key);
  }
  const video = (await w.upload(a.key, "reel.mp4", mp4(5000, "mp42"))).body.ref as string;
  return { id: reel.id as string, video };
}

const measured = {
  flash: { transitions: 0, flashes: [], worstPerSecond: 0, worstAt: null },
  tags: { video: true, primaries: "bt709", transfer: "bt709", matrix: "bt709", range: "tv", frames: 120, fps: 30, durationS: 4, audio: true },
};
type Gate = { id: string; status: string; reason: string | null };

test("finish records QA: cuts checked against the stored beat grid, the browser's flash and tag measurements", async () => {
  const a = await ready();
  const reel = await madeReel(a, 0);
  const done = await w.call("POST", `/v1/reels/${reel.id}/finish`, a.key, { video: reel.video, qa: measured });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.deepEqual([done.body.reel.status, done.body.reel.qa.pass, done.body.reel.qa.failing], ["succeeded", false, ["review_present", "safety_scan"]], "QA records; it does not stop the reel");
  const { qa } = (await w.call("GET", `/v1/reels/${reel.id}/qa`, a.key)).body as { qa: { revision: number; gates: Gate[] } };
  assert.deepEqual(qa.gates.map((g) => [g.id, g.status]), [["cuts_on_beat", "pass"], ["flash", "pass"], ["master_tags", "pass"], ["review_present", "fail"], ["safety_scan", "fail"]]);
  assert.equal(qa.revision, 1);
  const other = await ready();
  assert.equal((await w.call("GET", `/v1/reels/${reel.id}/qa`, other.key)).status, 404, "another key cannot read it");
});

test("without measurements, and with a cut off the beat, those gates fail with their reasons", async () => {
  const a = await ready();
  const reel = await madeReel(a, 0.25);
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/finish`, a.key, { video: reel.video })).status, 200, "a reel still finishes without QA measurements");
  const { qa } = (await w.call("GET", `/v1/reels/${reel.id}/qa`, a.key)).body as { qa: { gates: Gate[] } };
  const gate = (id: string) => qa.gates.find((g) => g.id === id) as Gate;
  assert.match(gate("cuts_on_beat").reason ?? "", /1 of 1 cuts miss the beat/, "2.25 s is 0.25 s off the 0.5 s grid");
  assert.match(gate("flash").reason ?? "", /did not measure flashes/);
  assert.match(gate("master_tags").reason ?? "", /did not measure/);
});

test("bad measurements are refused and leave the reel unfinished", async () => {
  const a = await ready();
  const reel = await madeReel(a, 0);
  const refused = await w.call("POST", `/v1/reels/${reel.id}/finish`, a.key, { video: reel.video, qa: { flash: { ...measured.flash, worstPerSecond: -1 } } });
  assert.deepEqual([refused.status, refused.body.error.code], [400, "invalid_qa"]);
  assert.equal((await w.call("GET", `/v1/reels/${reel.id}`, a.key)).body.reel.status, "approved");
  const strobe = await w.call("POST", `/v1/reels/${reel.id}/finish`, a.key, { video: reel.video, qa: { ...measured, flash: { transitions: 40, flashes: [1, 1.1, 1.2, 1.3, 1.4], worstPerSecond: 5, worstAt: 1 } } });
  assert.equal(strobe.status, 200);
  assert.ok(strobe.body.reel.qa.failing.includes("flash"), "five flashes in a second fail the flash gate");
});

/** A reel whose first scene sings (its cast member performs the song slice) and whose second does not. */
async function sungReel(a: Awaited<ReturnType<typeof ready>>) {
  const plan = { title: "Sung", aspect: "9:16", song: a.song, songStart: 0, cast: [{ name: "MUSE", image: a.image }], scenes: [{ with: ["MUSE"], singer: "MUSE", lipSync: true, prompt: "MUSE sings to the camera", seconds: 5, cut: 2 }, { image: a.image, prompt: "a wide shot", seconds: 5, cut: 2 }] };
  const quoted = await w.call("POST", "/v1/reels/quote", a.key, { plan });
  assert.equal(quoted.status, 201, JSON.stringify(quoted.body));
  const reel = quoted.body.reel;
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, a.key, { credits: reel.credits })).status, 202);
  const slice = (await w.upload(a.key, "slice.wav", wav(4000))).body.ref as string;
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, a.key, { images: [a.image], audio: slice })).status, 202);
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/scenes/2/start`, a.key, { images: [a.image] })).status, 202);
  for (const n of [1, 2]) await w.call("POST", `/v1/reels/${reel.id}/scenes/${n}/poll`, a.key);
  const video = (await w.upload(a.key, "reel.mp4", mp4(5000, "mp42"))).body.ref as string;
  return { id: reel.id as string, video };
}

test("a singing scene's sync, measured by the browser, becomes the lipsync gate", async () => {
  const a = await ready();
  const lipsync = async (qa: unknown) => {
    const reel = await sungReel(a);
    assert.equal((await w.call("POST", `/v1/reels/${reel.id}/finish`, a.key, { video: reel.video, qa })).status, 200);
    const report = (await w.call("GET", `/v1/reels/${reel.id}/qa`, a.key)).body.qa as { gates: (Gate & { metrics?: Record<string, number> })[] };
    return report.gates.find((g) => g.id === "lipsync");
  };
  const covered = await lipsync({ ...measured, sung: [{ scene: 0, offset: 0.12, cutAt: 1.5 }] });
  assert.deepEqual([covered?.status, covered?.metrics?.sungScenes, covered?.metrics?.coveredScenes], ["pass", 1, 1], "measured, and held from its cut point");
  const unmeasured = await lipsync({ ...measured, sung: [{ scene: 0, offset: null, cutAt: null }] });
  assert.equal(unmeasured?.status, "fail", "an unmeasured sync is not a pass");
  const missing = await lipsync(measured);
  assert.match(missing?.reason ?? "", /did not measure the singing/);
});

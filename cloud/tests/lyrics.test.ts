// A song's words on slopacc, as on slop.cc: a few credits the person approves, the song sent in pieces to OpenRouter's
// transcription (whisper-1, word timestamps), each piece paid once, a failure refunded once, free corrections, and
// each planned scene showing the words sung over it.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { png, startWorker, wav } from "./harness.ts";

const heard: { body: { model: string; response_format: string; timestamp_granularities: string[]; input_audio: { format: string; data: string } }; auth: string | null }[] = [];
let failNext = false;

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.pathname === "/api/v1/audio/transcriptions" && request.method === "POST") {
      heard.push({ body: await request.json(), auth: request.headers.get("authorization") });
      if (failNext) {
        failNext = false;
        return Response.json({ error: { message: "upstream" } }, { status: 500 });
      }
      return Response.json({ text: "hey you", language: "english", words: [{ word: "hey", start: 4, end: 4.4 }, { word: "you", start: 9.5, end: 9.9 }], usage: { cost: 0.012 } });
    }
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

/** A 16 kHz mono 16-bit WAV of `seconds`. */
function piece(seconds: number, rate = 16_000, channels = 1) {
  const n = Math.round(seconds * rate) * channels;
  const bytes = new Uint8Array(44 + n * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + n * 2, true); text(8, "WAVE"); text(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, channels, true); view.setUint32(24, rate, true); view.setUint32(28, rate * channels * 2, true);
  view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, n * 2, true);
  return bytes;
}

let accounts = 0;
async function person() {
  const email = `words${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  const song = (await w.upload(key, "song.wav", wav(8000))).body.ref as string;
  return { key, song, id: song.slice(6) };
}
const balance = async (key: string) => (await w.call("GET", "/v1/studio", key)).body.credits.balance as number;
const put = (key: string, id: string, n: number, bytes: Uint8Array) => w.call("PUT", `/v1/media/${id}/lyrics/pieces/${n}`, key, undefined, bytes);

test("the words of a 200 s song: 3 credits, two pieces, each transcribed once, then editable for free", async () => {
  const a = await person();
  const quote = await w.call("GET", `/v1/media/${a.id}/lyrics?seconds=200`, a.key);
  assert.deepEqual([quote.body.status, quote.body.credits], ["none", 3], "a few credits: about 1 a minute");
  assert.equal((await w.call("POST", `/v1/media/${a.id}/lyrics`, a.key, { seconds: 200, credits: 2 })).status, 409, "only the exact price");
  const before = await balance(a.key);
  const started = await w.call("POST", `/v1/media/${a.id}/lyrics`, a.key, { seconds: 200, credits: 3 });
  assert.deepEqual([started.status, started.body.status, started.body.chunks], [201, "running", 2]);
  assert.equal(await balance(a.key), before - 3);
  assert.equal((await w.call("POST", `/v1/media/${a.id}/lyrics`, a.key, { seconds: 200, credits: 3 })).body.status, "running", "asking again charges nothing more");
  assert.equal(await balance(a.key), before - 3);

  assert.equal((await put(a.key, a.id, 0, piece(5, 44_100, 2))).status, 400, "pieces are 16 kHz mono");
  assert.equal((await put(a.key, a.id, 0, piece(121))).status, 413, "at most 120 s a piece");
  assert.equal((await put(a.key, a.id, 1, piece(100))).status, 413, "no more audio than was paid for (80 s left)");
  const first = await put(a.key, a.id, 0, piece(120));
  assert.deepEqual([first.status, first.body.status, first.body.done], [200, "running", 1]);
  const call = heard.at(-1);
  assert.deepEqual([call?.body.model, call?.body.response_format, call?.body.timestamp_granularities, call?.body.input_audio.format, call?.auth], ["openai/whisper-1", "verbose_json", ["word"], "wav", "Bearer sk-or-test"]);
  const calls = heard.length;
  assert.equal((await put(a.key, a.id, 0, piece(120))).status, 200);
  assert.equal(heard.length, calls, "a piece sent again is not transcribed (or paid) again");
  const done = await put(a.key, a.id, 1, piece(80));
  assert.equal(done.body.status, "ready");
  assert.deepEqual(done.body.words, [{ text: "hey", start: 4, end: 4.4 }, { text: "you", start: 9.5, end: 9.9 }, { text: "hey", start: 124, end: 124.4 }, { text: "you", start: 129.5, end: 129.9 }], "the second piece's words are moved to the song's clock");
  assert.equal(done.body.language, "english");

  const edited = await w.call("PATCH", `/v1/media/${a.id}/lyrics`, a.key, { words: [{ text: "hey", start: 4, end: 4.4 }, { text: "YOU!", start: 9.5, end: 9.9 }] });
  assert.deepEqual([edited.status, edited.body.edited, edited.body.words[1].text], [200, true, "YOU!"]);
  assert.equal(await balance(a.key), before - 3, "corrections are free");
  const b = await person();
  assert.equal((await w.call("GET", `/v1/media/${a.id}/lyrics`, b.key)).status, 400, "another person cannot read them");
  assert.equal((await put(b.key, a.id, 0, piece(10))).status, 400);
});

test("a piece the service fails refunds the song once; a new try is charged again", async () => {
  const a = await person();
  const before = await balance(a.key);
  await w.call("POST", `/v1/media/${a.id}/lyrics`, a.key, { seconds: 60, credits: 1 });
  failNext = true;
  assert.equal((await put(a.key, a.id, 0, piece(60))).status, 502);
  const state = (await w.call("GET", `/v1/media/${a.id}/lyrics`, a.key)).body;
  assert.equal(state.status, "failed");
  assert.equal(await balance(a.key), before, "refunded");
  assert.equal((await put(a.key, a.id, 0, piece(60))).status, 409, "a failed song takes no more pieces");
  assert.equal((await w.call("POST", `/v1/media/${a.id}/lyrics`, a.key, { seconds: 60, credits: 1 })).status, 201);
  assert.equal(await balance(a.key), before - 1);
  assert.equal((await put(a.key, a.id, 0, piece(60))).body.status, "ready");
});

test("a song whose pieces stop arriving is refunded by the sweep", async () => {
  const a = await person();
  const before = await balance(a.key);
  await w.call("POST", `/v1/media/${a.id}/lyrics`, a.key, { seconds: 150, credits: 3 });
  await w.db.prepare("UPDATE lyrics SET created_at = ? WHERE media_id = ?").bind(new Date(Date.now() - 40 * 60_000).toISOString(), a.id).run();
  const sweep = await w.operator("POST", "/v1/admin/sweep");
  assert.equal(sweep.body.refundedLyrics, 1);
  assert.equal((await w.call("GET", `/v1/media/${a.id}/lyrics`, a.key)).body.status, "failed");
  assert.equal(await balance(a.key), before);
});

test("planned scenes carry the words sung over them", async () => {
  const a = await person();
  const image = (await w.upload(a.key, "p.png", png())).body.ref as string;
  const beats = Array.from({ length: 120 }, (_, i) => i * 0.5);
  const profile = { grid: { bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), duration: 60, confidence: 0.6 }, bars: beats.filter((_, i) => i % 4 === 0).map((start) => ({ start, end: start + 2, energy: 0.5, vocal: 0.1 })), drop: null, duration: 60 };
  assert.equal((await w.call("POST", `/v1/media/${a.id}/analysis`, a.key, { profile })).status, 201);
  const plan = async () => (await w.call("POST", "/v1/slop/plan", a.key, { pictures: [image], song: a.song, seconds: 15 })).body as { plan: { songStart: number; scenes: { line?: string; cut?: number; seconds: number }[] }; song: { lyrics: string } };
  const without = await plan();
  assert.equal(without.song.lyrics, "none");
  assert.ok(without.plan.scenes.every((s) => !s.line));
  await w.call("POST", `/v1/media/${a.id}/lyrics`, a.key, { seconds: 60, credits: 1 });
  await put(a.key, a.id, 0, piece(60));
  const withWords = await plan();
  assert.equal(withWords.song.lyrics, "ready");
  // "hey" at 4 s and "you" at 9.5 s land in the scenes that play over them.
  let at = withWords.plan.songStart;
  const expected = withWords.plan.scenes.map((s) => {
    const from = at;
    at += s.cut ?? s.seconds;
    return [from <= 4 && 4 < at ? "hey" : null, from <= 9.5 && 9.5 < at ? "you" : null].filter(Boolean).join(" ") || undefined;
  });
  assert.deepEqual(withWords.plan.scenes.map((s) => s.line), expected);
  assert.ok(withWords.plan.scenes.some((s) => s.line), "at least one scene is sung");
});

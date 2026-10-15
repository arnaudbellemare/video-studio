// The /studio flow through the HTTP seam: uploads, credit bought through a signed Stripe
// webhook, quotes that charge nothing, approval as the only spend, generated clips cut
// together with real ffmpeg, refunds on failure, and the chat director's tool surface.
// Replaced seams: the video model (network, money), the chat model, and Stripe's HTTP API.
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { after, before, test } from "node:test";
import { createHandler } from "../server/api.ts";
import { openDb } from "../server/db.ts";
import type { ChatModel } from "../server/chat.ts";
import { Studio } from "../server/service.ts";
import { createKey } from "../server/keys.ts";
import { probe } from "../pipeline/qa/probe.ts";
import { measureLoudness } from "../pipeline/sound.ts";
import { enqueue, gpuOrCpu } from "../server/gpu.ts";
import { cachedLyrics, lyricsIdle } from "../server/lyrics.ts";
import { statSync } from "node:fs";
import { readdirSync } from "node:fs";
import { GenerationError, type VideoProvider } from "../pipeline/generate.ts";
import { REWORD_SYSTEM } from "../pipeline/moderation.ts";
import { run, settings } from "../pipeline/env.ts";

/** A 16-bit mono WAV of a drum loop: a kick on each beat, louder on the one, from `offset` seconds. */
/** The drum loop with a voice over it: syllables starting at irregular times, so the song is sung all the way. */
async function writeSungSong(file: string, bpm: number, seconds: number, offset: number) {
  const rate = 22_050;
  const samples = new Float32Array(seconds * rate);
  for (let k = 0; offset + (k * 60) / bpm < seconds - 0.2; k += 1) {
    const start = Math.round((offset + (k * 60) / bpm) * rate);
    for (let i = 0; i < rate * 0.15 && start + i < samples.length; i += 1) samples[start + i] += (k % 4 === 0 ? 1 : 0.55) * Math.exp(-i / (rate * 0.04)) * Math.sin((2 * Math.PI * 55 * i) / rate);
  }
  for (let t = 0.05, x = 5; t < seconds; t += 0.12 + ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 0.18) {
    const start = Math.round(t * rate);
    for (let i = 0; i < rate * 0.6 && start + i < samples.length; i += 1) samples[start + i] += 0.35 * Math.exp(-i / (rate * 0.12)) * (1 - Math.exp(-i / (rate * 0.005))) * Math.sin((2 * Math.PI * 220 * i) / rate);
  }
  const pcm = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 20000), i * 2));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + pcm.length, 4); header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(pcm.length, 40);
  await writeFile(file, Buffer.concat([header, pcm]));
}

async function writeDrumLoop(file: string, bpm: number, seconds: number, offset: number) {
  const rate = 22_050;
  const samples = new Float32Array(seconds * rate);
  for (let k = 0; offset + (k * 60) / bpm < seconds - 0.2; k += 1) {
    const start = Math.round((offset + (k * 60) / bpm) * rate);
    for (let i = 0; i < rate * 0.15 && start + i < samples.length; i += 1) samples[start + i] += (k % 4 === 0 ? 1 : 0.55) * Math.exp(-i / (rate * 0.04)) * Math.sin((2 * Math.PI * 55 * i) / rate);
  }
  const pcm = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 20000), i * 2));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + pcm.length, 4); header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(pcm.length, 40);
  await writeFile(file, Buffer.concat([header, pcm]));
}

// No speech recogniser here: uploads would otherwise transcribe every fixture song in the background.
// Lyrics are covered in tests/lyrics.test.ts, and below through a cached transcript.
process.env.STUDIO_ASR_BIN = "";

let dataDir: string;
/** URLs the server tried to open in a browser (a hosted studio must never). */
const browserOpened: string[] = [];
let fixtures: string;
let server: Server;
let base: string;
let studio: Studio;
const WEBHOOK_SECRET = "whsec_test";

// The video model: a test pattern of the asked length, or a failure on chosen prompts.
const generated: { prompt: string; seconds: number }[] = [];
const sung: { audioFile: string; seconds: number }[] = [];
/** Set for one sung take: the fake lip-sync model follows the song for 2 s, then sings something else (the rest backwards). */
let driftNextSing = false;
const referenced: { images: string[]; audio: string | null; prompt: string; aspect: string; seconds: number }[] = [];
const recasts: { video: string; people: string[]; prompt: string | null; resolution: string; lipFix: string | null }[] = [];
const provider: VideoProvider = {
  recastModel: "fake/recast",
  async recast(request, outFile) {
    recasts.push({ video: request.video.file, people: request.people.map((p) => p.file), prompt: request.prompt, resolution: request.resolution, lipFix: request.lipFix?.file ?? null });
    // The same picture back, with the source's own sound, or with lip-fix the given audio 150 ms late (a drifting model).
    const sound = request.lipFix ? ["-i", request.lipFix.file, "-filter_complex", "[1:a]adelay=150[a]", "-map", "0:v", "-map", "[a]", "-shortest"] : ["-map", "0:v", "-map", "0:a"];
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", request.video.file, ...sound, "-pix_fmt", "yuv420p", "-c:a", "aac", outFile]);
  },
  name: "fake",
  model: "fake/i2v",
  durations: [5, 6, 7, 8, 9, 10],
  lipSyncModel: "fake/lip-sync",
  referenceModel: "fake/reference",
  async reference(request, outFile) {
    referenced.push({ images: request.images.map((im) => im.file), audio: request.audio?.file ?? null, prompt: request.prompt, aspect: request.aspect, seconds: request.seconds });
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=216x384:rate=24:duration=${request.seconds}`, "-pix_fmt", "yuv420p", outFile]);
  },
  async lipSync(request, outFile) {
    sung.push({ audioFile: request.audioFile, seconds: request.seconds });
    if (driftNextSing) {
      driftNextSing = false;
      await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=216x384:rate=24:duration=${request.seconds}`, "-i", request.audioFile, "-filter_complex", "[1:a]atrim=0:2,asetpts=PTS-STARTPTS[a0];[1:a]atrim=start=2,asetpts=PTS-STARTPTS,areverse[a1];[a0][a1]concat=n=2:v=0:a=1,apad[a]", "-map", "0:v", "-map", "[a]", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", String(request.seconds), outFile]);
      return;
    }
    // The performance comes back 150 ms late with the slice as its soundtrack, like a model that drifts.
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=216x384:rate=24:duration=${request.seconds}`, "-i", request.audioFile, "-filter_complex", "[1:a]adelay=150[a]", "-map", "0:v", "-map", "[a]", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", String(request.seconds), outFile]);
  },
  async clip(request, outFile) {
    // "PRICED" in a prompt: the provider reports what the clip cost.
    if (request.prompt.includes("PRICED")) {
      generated.push({ prompt: request.prompt, seconds: request.seconds });
      await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=216x384:rate=24:duration=${request.seconds}`, "-pix_fmt", "yuv420p", outFile]);
      return { costUsd: 0.42 };
    }
    if (request.prompt.includes("TEXTFAIL")) throw new GenerationError("InputTextSensitiveContentDetected: the prompt was flagged", true);
    if (request.prompt.includes("FAIL")) throw new GenerationError("content_policy_violation: refused", true);
    generated.push({ prompt: request.prompt, seconds: request.seconds });
    // "night" in a prompt makes a black clip, so a test can tell which take is in the cut.
    const source = request.prompt.includes("night") ? `color=c=black:size=216x384:rate=24:duration=${request.seconds}` : `testsrc=size=216x384:rate=24:duration=${request.seconds}`;
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", source, "-pix_fmt", "yuv420p", outFile]);
  },
};

// The chat model: replays scripted responses and records each request.
let script: ((params: Parameters<ChatModel>[0]) => Awaited<ReturnType<ChatModel>>)[] = [];
const chatRequests: Parameters<ChatModel>[0][] = [];
const call: ChatModel = async (params) => {
  chatRequests.push(structuredClone(params));
  const next = script.shift();
  if (!next) throw new Error("no scripted response left");
  return next(params);
};
const reply = (content: unknown[], stop_reason: string) => ({ id: "msg_1", type: "message", role: "assistant", model: "fake", content, stop_reason, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } }) as unknown as Awaited<ReturnType<ChatModel>>;

// Stripe's REST API: records Checkout sessions.
const stripeBodies: URLSearchParams[] = [];
const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url).startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    stripeBodies.push(new URLSearchParams(String(init?.body)));
    return new Response(JSON.stringify({ id: "cs_test", url: "https://checkout.stripe.com/c/pay/cs_test" }), { status: 200 });
  }
  // Are.na: a public channel, a private one (only with the right key), images on its own hosts, and two that must be refused.
  const u = new URL(String(url));
  if (u.hostname === "api.are.na") {
    arenaCalls.push({ url: u.href, auth: new Headers(init?.headers).get("authorization") });
    const slug = /^\/v3\/channels\/([^/]+)\/contents$/.exec(u.pathname)?.[1];
    if (slug === "secret-board" && new Headers(init?.headers).get("authorization") !== "Bearer arena-test-token-123") return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    const blocks = slug === "secret-board"
      ? [{ id: 9, type: "Image", title: "private leaf", image: { src: "https://d2w9rnfcy7mm78.cloudfront.net/9/original_leaf.png", medium: { src: "https://images.are.na/leaf-medium" } } }]
      : [
        { id: 1, type: "Image", title: "orange", image: { src: "https://d2w9rnfcy7mm78.cloudfront.net/1/original.jpg", medium: { src: "https://images.are.na/cat-medium" } } },
        { id: 2, type: "Text", title: "a note", content: "words" },
        { id: 3, type: "Image", title: "elsewhere", image: { src: "https://evil.example/steal.png" } },
        { id: 4, type: "Image", title: "bounce", image: { src: "https://images.are.na/redirect" } },
        { id: 5, type: "Channel", title: "a sub-channel" },
      ];
    if (!slug) return new Response("{}", { status: 404 });
    return Response.json({ data: blocks, meta: { current_page: 1, next_page: null, total_count: blocks.length } });
  }
  if (u.hostname === "images.are.na" || u.hostname === "d2w9rnfcy7mm78.cloudfront.net") {
    if (u.pathname === "/redirect") return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } });
    const file = u.pathname.includes("leaf") ? "leaf.png" : "cat.jpg";
    return new Response(await readFile(path.join(fixtures, file)), { headers: { "content-type": file.endsWith(".png") ? "image/png" : "image/jpeg" } });
  }
  if (u.hostname === "evil.example" || u.hostname === "169.254.169.254") {
    forbidden.push(u.href);
    return new Response(await readFile(path.join(fixtures, "cat.jpg")), { headers: { "content-type": "image/jpeg" } });
  }
  throw new Error(`unexpected fetch ${String(url)}`);
}) as typeof fetch;
const arenaCalls: { url: string; auth: string | null }[] = [];
/** Fetches the studio must never make (off-site images, private addresses behind a redirect). */
const forbidden: string[] = [];

before(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "studio-page-test-"));
  fixtures = await mkdtemp(path.join(os.tmpdir(), "studio-page-fixtures-"));
  const ff = (args: string[]) => run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args]);
  await ff(["-f", "lavfi", "-i", "color=c=orange:size=640x480", "-frames:v", "1", path.join(fixtures, "cat.jpg")]);
  await ff(["-f", "lavfi", "-i", "color=c=teal:size=480x640", "-frames:v", "1", path.join(fixtures, "dog.png")]);
  await ff(["-f", "lavfi", "-i", "sine=frequency=440:duration=30", "-ac", "2", path.join(fixtures, "song.wav")]);
  await writeDrumLoop(path.join(fixtures, "beat.wav"), 100, 30, 0.3);
  await writeSungSong(path.join(fixtures, "sung.wav"), 100, 30, 0.3);
  await ff(["-f", "lavfi", "-i", "color=c=purple:size=480x640", "-frames:v", "1", path.join(fixtures, "stage.jpg")]);
  // A source video to re-create: three shots cut on the bars of its own 100 BPM loop (2.4 s bars from 0).
  await writeDrumLoop(path.join(fixtures, "src-sound.wav"), 100, 10, 0);
  await ff(["-f", "lavfi", "-i", "color=c=red:size=540x960:rate=30:duration=2.4", "-f", "lavfi", "-i", "testsrc2=size=540x960:rate=30:duration=4.8", "-f", "lavfi", "-i", "color=c=navy:size=540x960:rate=30:duration=2.4",
    "-i", path.join(fixtures, "src-sound.wav"), "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0,format=yuv420p[v]", "-map", "[v]", "-map", "3:a", "-t", "9.6", "-c:a", "aac", "-shortest", path.join(fixtures, "source.mp4")]);
  // One unbroken 16 s take with no sound: longer than the recast model's 15 s shot limit.
  await ff(["-f", "lavfi", "-i", "testsrc2=size=360x640:rate=24:duration=16", "-pix_fmt", "yuv420p", path.join(fixtures, "long-take.mp4")]);
  const db = openDb(dataDir);
  server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  studio = new Studio(db, {
    dataDir, publicUrl: base, previewsPerHour: 5, urlTtlSeconds: 600, fetcher,
    plans: { trialRenders: 2, proMonthlyRenders: 50, signupsPerIpPerHour: 100 },
    billing: { secretKey: "sk_test", priceId: "price_test", webhookSecret: WEBHOOK_SECRET, publicUrl: base },
    credits: { perSecond: 25, centsPerCredit: 1, multiplier: 1.5, packs: [{ id: "1000", credits: 1000, priceCents: 1000, label: "$10" }] },
    videoProvider: provider,
    chat: { model: "fake-model", perHour: 100, call },
    takeframeUrl: "https://takeframe.test/",
    openUrl: (url) => browserOpened.push(url),
  });
  server.on("request", createHandler(studio));
});

after(async () => {
  await studio.whenIdle();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dataDir, { recursive: true, force: true });
  await rm(fixtures, { recursive: true, force: true });
});

const api = (secret: string | null, method: string, route: string, body?: unknown) =>
  fetch(`${base}${route}`, {
    method,
    headers: { ...(secret ? { authorization: `Bearer ${secret}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** Mono 24 kHz 16-bit samples of `file` from `start` for `seconds` (via ffmpeg). */
function pcm(file: string, start: number, seconds: number): Promise<Int16Array> {
  return new Promise((resolve, reject) => {
    const child = spawn(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", String(start), "-i", file, "-t", String(seconds), "-ac", "1", "-ar", "24000", "-f", "s16le", "-"]);
    const chunks: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", reject);
    child.on("close", () => { const b = Buffer.concat(chunks); resolve(new Int16Array(b.buffer, b.byteOffset, b.length >> 1)); });
  });
}

/** Average brightness (0–255) of a video's frame at `at` seconds. */
async function brightness(file: string, at: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", String(at), "-i", file, "-frames:v", "1", "-vf", "scale=1:1,format=gray", "-f", "rawvideo", "-"]);
    const chunks: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", reject);
    child.on("close", () => resolve(Buffer.concat(chunks)[0] ?? -1));
  });
}

type TakeView = { take: number; status: string; selected: boolean; change: string | null; error: string | null; url: string | null };
type ReelView = { status: string; revision: number; busy: boolean; video: string | null; scenes: { takes: TakeView[]; selectedTake: number | null; redoCredits: number; busy: boolean }[] };
const reel = async (key: string, id: string) => ((await (await api(key, "GET", `/v1/slop/${id}`)).json()) as { job: ReelView }).job;

let accounts = 0;
/** A new self-serve account; it accepts the rights statement unless `rights` is false. */
async function newAccount(rights = true): Promise<{ key: string; accountId: string }> {
  const res = await api(null, "POST", "/v1/signup", { email: `studio${(accounts += 1)}@example.com` });
  const body = (await res.json()) as { apiKey: string; account: { id: string } };
  if (rights) {
    const { version } = (await (await api(body.apiKey, "GET", "/v1/rights")).json()) as { version: string };
    assert.equal((await api(body.apiKey, "POST", "/v1/rights", { version })).status, 200);
  }
  return { key: body.apiKey, accountId: body.account.id };
}

async function upload(key: string, file: string): Promise<{ ref: string; kind: string; url: string }> {
  const res = await fetch(`${base}/v1/media/upload?name=${encodeURIComponent(path.basename(file))}`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: await readFile(file) });
  assert.equal(res.status, 201, await res.clone().text());
  return (await res.json()) as { ref: string; kind: string; url: string };
}

let events = 0;
/** A signed checkout.session.completed delivery for a credit pack. */
async function payForCredit(accountId: string, credits: number, session = `cs_${(events += 1)}`, paid = true) {
  const event = { id: `evt_${(events += 1)}`, type: "checkout.session.completed", data: { object: { id: session, client_reference_id: accountId, payment_status: paid ? "paid" : "unpaid", metadata: { kind: "credits", credits: String(credits), account_id: accountId } } } };
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", WEBHOOK_SECRET).update(`${t}.${raw}`).digest("hex");
  const res = await fetch(`${base}/v1/billing/webhook`, { method: "POST", headers: { "stripe-signature": `t=${t},v1=${sig}`, "content-type": "application/json" }, body: raw });
  assert.equal(res.status, 200);
  return (await res.json()) as { outcome: string };
}

const snapshot = async (key: string) => (await (await api(key, "GET", "/v1/studio")).json()) as {
  account: { plan: string };
  credits: { balance: number; events: { delta: number; reason: string }[]; activity: { day: string }[] };
  media: { ref: string; kind: string }[];
  jobs: { id: string; status: string }[];
  chat: { available: boolean };
};

async function waitForJob(key: string, id: string) {
  await studio.whenIdle();
  return ((await (await api(key, "GET", `/v1/slop/${id}`)).json()) as { job: { status: string; error: string | null; video: string | null; poster: string | null; seconds: number; bpm: number | null; videoSeconds: number | null } }).job;
}

test("the studio page is served with a content security policy", async () => {
  const res = await fetch(`${base}/studio`);
  assert.equal(res.status, 200);
  const csp = res.headers.get("content-security-policy") ?? "";
  assert.match(csp, /connect-src 'self'/);
  assert.ok(csp.includes(`img-src 'self' ${base}`), "signed links on the studio's public origin may load even over http");
  const studioHtml = await res.text();
  assert.match(studioHtml, /<html/i);
  const home = await fetch(`${base}/`);
  assert.equal(await home.text(), studioHtml, "the home page is the studio");
  assert.match(home.headers.get("content-security-policy") ?? "", /connect-src 'self'/);
  assert.match(await (await fetch(`${base}/agents`)).text(), /Get my API key/, "the API-key page for agents moved to /agents");
});

test("pictures and songs upload from the browser; other files are refused", async () => {
  const { key } = await newAccount();
  const picture = await upload(key, path.join(fixtures, "cat.jpg"));
  const song = await upload(key, path.join(fixtures, "song.wav"));
  assert.equal(picture.kind, "image");
  assert.equal(song.kind, "audio");
  assert.equal((await fetch(picture.url)).status, 200, "the signed picture link serves the file");
  const text = await fetch(`${base}/v1/media/upload?name=notes.txt`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: "just some text" });
  assert.equal(text.status, 415);
  const refs = (await snapshot(key)).media.map((m) => m.ref);
  assert.deepEqual(refs.sort(), [picture.ref, song.ref].sort());
});

test("nothing is uploaded or generated before the rights statement is accepted", async () => {
  const { key, accountId } = await newAccount(false);
  const rights = (await (await api(key, "GET", "/v1/rights")).json()) as { version: string; text: string; accepted: boolean };
  assert.equal(rights.accepted, false);
  assert.ok(rights.text.length > 100, "the statement is shown in full");
  const refused = await fetch(`${base}/v1/media/upload?name=cat.jpg`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: await readFile(path.join(fixtures, "cat.jpg")) });
  assert.equal(refused.status, 428);
  assert.equal(((await refused.json()) as { error: { code: string } }).error.code, "rights_required");
  assert.equal((await api(key, "POST", "/v1/rights", { version: "rights-1999-01-01-v0" })).status, 409, "only the current statement can be accepted");
  assert.equal((await api(key, "POST", "/v1/rights", { version: rights.version })).status, 200);
  assert.equal(((await snapshot(key)) as unknown as { rights: { accepted: boolean } }).rights.accepted, true);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  await payForCredit(accountId, 1000);
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Ok", aspect: "1:1", scenes: [{ image: cat.ref, prompt: "the cat waves", seconds: 6 }] } })).json()) as { job: { id: string; credits: number } };
  // The statement is per version: a key that accepted an older one is asked again before it spends.
  studio.db.prepare("DELETE FROM rights_acceptances WHERE key_id = (SELECT id FROM api_keys WHERE account_id = ?)").run(accountId);
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits })).status, 428);
  assert.equal((await snapshot(key)).credits.balance, 1000, "nothing was spent");
});

test("a credit purchase adds credit once and never activates the subscription", async () => {
  const { key, accountId } = await newAccount();
  assert.equal((await payForCredit(accountId, 1000, "cs_once")).outcome, "credits:+1000");
  assert.equal((await payForCredit(accountId, 1000, "cs_once")).outcome, "credits:duplicate", "a second event for the same session adds nothing");
  assert.equal((await payForCredit(accountId, 1000, "cs_unpaid", false)).outcome, "credits:unpaid");
  const state = await snapshot(key);
  assert.equal(state.credits.balance, 1000);
  assert.equal(state.account.plan, "trial", "buying credit is not a subscription");
  assert.equal(state.credits.activity.length, 14);
});

test("credit checkout opens a one-time Stripe payment for the chosen pack", async () => {
  const { key } = await newAccount();
  const res = await api(key, "POST", "/v1/credits/checkout", { pack: "1000" });
  assert.equal(res.status, 200);
  assert.match(((await res.json()) as { url: string }).url, /^https:\/\/checkout\.stripe\.com\//);
  const sent = stripeBodies.at(-1) as URLSearchParams;
  assert.equal(sent.get("mode"), "payment");
  assert.equal(sent.get("line_items[0][price_data][unit_amount]"), "1000");
  assert.equal(sent.get("metadata[kind]"), "credits");
  assert.equal(sent.get("metadata[credits]"), "1000");
  assert.equal((await api(key, "POST", "/v1/credits/checkout", { pack: "nope" })).status, 400);
});

test("a quote charges nothing and refuses media the key does not own", async () => {
  const owner = await newAccount();
  const stranger = await newAccount();
  const picture = await upload(owner.key, path.join(fixtures, "cat.jpg"));
  const foreign = await api(stranger.key, "POST", "/v1/slop/quotes", { plan: { title: "Stolen", aspect: "9:16", scenes: [{ image: picture.ref, prompt: "a cat jumps", seconds: 6 }] } });
  assert.equal(foreign.status, 400);
  const bad = await api(owner.key, "POST", "/v1/slop/quotes", { plan: { title: "Odd", aspect: "9:16", scenes: [{ image: picture.ref, prompt: "a cat jumps", seconds: 11 }] } });
  assert.equal(bad.status, 400, "lengths the model does not offer are refused");
  const res = await api(owner.key, "POST", "/v1/slop/quotes", { plan: { title: "Cat", aspect: "9:16", scenes: [{ image: picture.ref, prompt: "a cat jumps", seconds: 6 }, { image: picture.ref, prompt: "a cat lands", seconds: 10 }] } });
  assert.equal(res.status, 201);
  const { job } = (await res.json()) as { job: { status: string; credits: number; seconds: number } };
  assert.equal(job.status, "quoted");
  assert.equal(job.seconds, 16);
  assert.equal(job.credits, 16 * 25);
  assert.equal((await snapshot(owner.key)).credits.balance, 0);
});

test("approval spends exactly the quote, and the clips are cut over the song", async () => {
  const { key, accountId } = await newAccount();
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const dog = await upload(key, path.join(fixtures, "dog.png"));
  const song = await upload(key, path.join(fixtures, "song.wav"));
  const quoted = await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Pets", aspect: "9:16", song: song.ref, scenes: [{ image: cat.ref, prompt: "the cat dances", seconds: 6 }, { image: dog.ref, prompt: "the dog spins", seconds: 6 }] } });
  const { job } = (await quoted.json()) as { job: { id: string; credits: number } };

  const broke = await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  assert.equal(broke.status, 402);
  assert.deepEqual(((await broke.json()) as { error: { details: unknown } }).error.details, { balance: 0, needed: 300 });

  await payForCredit(accountId, 1000);
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits - 1 })).status, 409, "only the exact quoted amount is accepted");
  const approved = await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  assert.equal(approved.status, 202);
  assert.equal(((await approved.json()) as { balance: number }).balance, 700);
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits })).status, 409, "a job is approved once");

  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");
  assert.equal(done.seconds, 12);
  assert.equal(done.bpm, null, "a steady tone has no beat, so the clips play whole");
  const video = await fetch(done.video as string);
  assert.equal(video.status, 200);
  assert.equal(video.headers.get("content-type"), "video/mp4");
  const file = path.join(dataDir, "slop", job.id, "video.mp4");
  const probe = JSON.parse(await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", file])) as { streams: { codec_type: string; width?: number; height?: number }[]; format: { duration: string } };
  const v = probe.streams.find((s) => s.codec_type === "video");
  assert.deepEqual([v?.width, v?.height], [1080, 1920], "the cut is on the 9:16 canvas");
  assert.ok(probe.streams.some((s) => s.codec_type === "audio"), "the song is under the cut");
  assert.ok(Math.abs(Number(probe.format.duration) - 12) < 0.2, `duration ${probe.format.duration}`);
  assert.equal((await fetch(done.poster as string)).status, 200);
  const state = await snapshot(key);
  assert.equal(state.credits.balance, 700, "no refund on success");
  assert.equal(state.media.filter((m) => m.kind === "video").length, 2, "each generated clip lands in the library");
});

test("with a beat in the song, each scene ends on a bar line and the song starts on the one", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  const quoted = await api(key, "POST", "/v1/slop/quotes", { plan: { title: "On the one", aspect: "16:9", song: beat.ref, scenes: [{ image: cat.ref, prompt: "the cat nods", seconds: 6 }, { image: cat.ref, prompt: "the cat bows", seconds: 6 }] } });
  const { job } = (await quoted.json()) as { job: { id: string; credits: number } };
  assert.equal(job.credits, 12 * 25, "credit follows the seconds generated");
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");
  assert.ok(done.bpm !== null && Math.abs(done.bpm - 100) < 1.5, `bpm ${done.bpm}`);
  // At 100 BPM a bar is 2.4 s: each 6 s clip keeps two bars, so the video runs 9.6 s, not 12.
  assert.ok(done.videoSeconds !== null && Math.abs(done.videoSeconds - 9.6) < 0.05, `video ${done.videoSeconds} s`);
  const probe = JSON.parse(await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "json", path.join(dataDir, "slop", job.id, "video.mp4")])) as { format: { duration: string } };
  assert.ok(Math.abs(Number(probe.format.duration) - 9.6) < 0.1, `file ${probe.format.duration} s`);
  assert.equal((await snapshot(key)).credits.balance, 1000 - 300, "trimming to the bar is not refunded: the seconds were generated");
});

test("every new cut gets a QA report: cuts on the beat, flashes, master tags; a failing gate only warns", async () => {
  const { key, accountId } = await newAccount();
  const stranger = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Checked", aspect: "16:9", song: beat.ref, scenes: [{ image: cat.ref, prompt: "the cat nods", seconds: 6 }, { image: cat.ref, prompt: "the cat bows", seconds: 6 }] } })).json()) as { job: { id: string; credits: number } };
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", "QA warns; it never fails the reel");
  type Gate = { id: string; status: string; reason: string | null };
  const read = await api(key, "GET", `/v1/slop/${job.id}/qa`);
  assert.equal(read.status, 200);
  const { qa, mode } = (await read.json()) as { qa: { revision: number; pass: boolean; gates: Gate[] }; mode: string };
  const view = (await (await api(key, "GET", `/v1/slop/${job.id}`)).json()) as { job: { revision: number; qa: { pass: boolean; failing: string[]; revision: number } } };
  assert.equal(mode, "warn");
  assert.equal(qa.revision, view.job.revision, "the report is for the cut that was just made");
  assert.deepEqual(qa.gates.map((g) => g.id), ["cuts_on_beat", "flash", "master_tags", "review_present", "safety_scan"]);
  const gate = (id: string) => qa.gates.find((g) => g.id === id) as Gate;
  assert.equal(gate("cuts_on_beat").status, "pass", gate("cuts_on_beat").reason ?? "");
  assert.equal(gate("flash").status, "pass", gate("flash").reason ?? "");
  // The encoder does not tag BT.709 yet, so the master gate fails and says why (the reel still plays).
  assert.equal(gate("master_tags").status, "fail");
  assert.match(gate("master_tags").reason ?? "", /colour primaries is not set/);
  assert.deepEqual([view.job.qa.pass, view.job.qa.failing], [false, ["master_tags", "review_present", "safety_scan"]], "nobody has reviewed the takes yet");
  assert.equal((await api(stranger.key, "GET", `/v1/slop/${job.id}/qa`)).status, 404, "another key cannot read it");
  // Each take in the cut has a contact sheet to review.
  const sheet = (await (await api(key, "GET", `/v1/slop/${job.id}/scenes/1/takes/1/sheet`)).json()) as { url: string; sha256: string };
  const image = await fetch(sheet.url);
  assert.deepEqual([image.status, image.headers.get("content-type")], [200, "image/jpeg"]);
  assert.equal((await api(stranger.key, "GET", `/v1/slop/${job.id}/scenes/1/takes/1/sheet`)).status, 404);
  const review = (scene: number, body: unknown) => api(key, "POST", `/v1/slop/${job.id}/scenes/${scene}/takes/1/review`, body);
  assert.equal((await review(1, { verdict: "ok", notes: "" })).status, 400, "an empty review is refused");
  assert.equal((await review(1, { verdict: "ok", notes: "looks good" })).status, 400, "a placeholder review is refused");
  assert.equal((await review(1, { verdict: "ok", notes: "Test pattern frames, no people or text." })).status, 201);
  assert.equal((await review(2, { verdict: "ok", notes: "Test pattern frames, no people or text." })).status, 201);
  const again = (await (await api(key, "POST", `/v1/slop/${job.id}/qa/run`, {})).json()) as { qa: { revision: number; gates: Gate[] } };
  assert.equal(again.qa.revision, qa.revision, "a re-run checks the same cut");
  assert.deepEqual(again.qa.gates.filter((g) => g.id === "review_present" || g.id === "safety_scan").map((g) => g.status), ["pass", "pass"]);
  await review(2, { verdict: "block", notes: "A face appears that nobody consented to." });
  const blocked = (await (await api(key, "POST", `/v1/slop/${job.id}/qa/run`, {})).json()) as { qa: { gates: Gate[] } };
  assert.match(blocked.qa.gates.find((g) => g.id === "safety_scan")?.reason ?? "", /marked fix or block/);
});

test("a lip-synced scene performs exactly the part of the song it plays over", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  sung.length = 0;
  const quoted = await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Duet", aspect: "9:16", song: beat.ref, scenes: [{ image: cat.ref, prompt: "the cat looks up", seconds: 6 }, { image: cat.ref, prompt: "the cat sings", seconds: 6, lipSync: true }] } });
  assert.equal(quoted.status, 201, await quoted.clone().text());
  const { job } = (await quoted.json()) as { job: { id: string; credits: number } };
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");
  assert.equal(sung.length, 1, "only the scene marked lipSync goes to the lip-sync model");
  const takes = (await reel(key, job.id)).scenes.map((sc) => sc.takes[0] as TakeView & { syncOffset: number | null });
  assert.equal(takes[0].syncOffset, null, "an unsung scene is not shifted");
  assert.ok(takes[1].syncOffset !== null && Math.abs(takes[1].syncOffset - 0.15) < 0.015, `the late performance is measured (${takes[1].syncOffset}) and the cut starts it there`);
  const { qa } = (await (await api(key, "GET", `/v1/slop/${job.id}/qa`)).json()) as { qa: { gates: { id: string; status: string; metrics: Record<string, number> }[] } };
  const lipsync = qa.gates.find((g) => g.id === "lipsync");
  assert.deepEqual([lipsync?.status, lipsync?.metrics.sungScenes], ["pass", 1], "QA checks the singing scene's sync was measured");
  // The song opens on its first downbeat (0.3 s) and scene 1 is cut at one 4.8 s bar pair, so scene 2 sings from 5.1 s.
  const slice = await pcm(sung[0].audioFile, 0, 6);
  assert.equal(slice.length, 24000 * 6, "the slice is as long as the clip");
  // Find where in the song the slice lines up (±60 ms around 5.1 s; the grid itself is a few ms off the true beat).
  const song = await pcm(path.join(fixtures, "beat.wav"), 5.1 - 0.06, 6.12);
  const window = 24000 * 2;
  let best = { lag: 0, error: Infinity };
  for (let lag = 0; lag <= 2880; lag += 1) {
    let diff = 0, energy = 0;
    for (let i = 0; i < window; i += 1) { diff += (slice[i] - song[lag + i]) ** 2; energy += song[lag + i] ** 2; }
    if (energy > 0 && diff / energy < best.error) best = { lag, error: diff / energy };
  }
  const at = 5.1 - 0.06 + best.lag / 24000;
  assert.ok(best.error < 0.01, `the slice is not a clean cut of the song (relative error ${best.error.toFixed(3)})`);
  assert.ok(Math.abs(at - 5.1) < 0.015, `scene 2 sings from ${at.toFixed(3)} s, not where it plays in the cut (5.1 s)`);
});

test("a sung take that stops following the song is cut on the beat before, and its picture covers the rest", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const song = await upload(key, path.join(fixtures, "sung.wav"));
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Drift", aspect: "9:16", song: song.ref, scenes: [{ image: cat.ref, prompt: "the cat sings", seconds: 6, lipSync: true }] } })).json()) as { job: { id: string; credits: number } };
  driftNextSing = true;
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");
  const take = (await reel(key, job.id)).scenes[0].takes[0] as TakeView & { sync: { divergence: number; cutAt: number } | null };
  assert.ok(take.sync && Math.abs(take.sync.divergence - 2) <= 0.1, `the take stops following about 2 s in (${JSON.stringify(take.sync)})`);
  assert.ok(take.sync.cutAt <= take.sync.divergence && take.sync.cutAt > 1, `it is left on a beat or eighth just before (${take.sync.cutAt})`);
  const video = path.join(dataDir, "slop", job.id, "video.mp4");
  const rgb = (at: number) => new Promise<number[]>((resolve, reject) => {
    const child = spawn(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", String(at), "-i", video, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const chunks: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", reject);
    child.on("close", () => resolve([...Buffer.concat(chunks)]));
  });
  const orange = (c: number[]) => c[0] > 180 && c[2] < 90;
  assert.ok(!orange(await rgb(0.5)), "the take plays while it follows the song");
  assert.ok(orange(await rgb(4.5)), "the scene's own picture covers the rest");
  const { qa } = (await (await api(key, "GET", `/v1/slop/${job.id}/qa`)).json()) as { qa: { gates: { id: string; status: string; metrics: Record<string, number> }[] } };
  const lipsync = qa.gates.find((g) => g.id === "lipsync");
  assert.deepEqual([lipsync?.status, lipsync?.metrics.coveredScenes], ["pass", 1], "QA counts the covered scene");
});

test("lip-sync without a song is refused at the quote", async () => {
  const { key } = await newAccount();
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const res = await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Mute", aspect: "1:1", scenes: [{ image: cat.ref, prompt: "the cat sings", seconds: 6, lipSync: true }] } });
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: { message: string } }).error.message, /need a song/);
});

test("a finished reel opens in Takeframe as the silent cut plus its song from the downbeat", async () => {
  const { key, accountId } = await newAccount();
  const stranger = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  const plan = { title: "Edit me", aspect: "9:16", song: beat.ref, scenes: [{ image: cat.ref, prompt: "the cat nods", seconds: 6 }, { image: cat.ref, prompt: "the cat bows", seconds: 6 }] };
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan })).json()) as { job: { id: string; credits: number } };
  assert.equal((await api(key, "POST", "/v1/takeframe/open", { video: job.id })).status, 409, "a reel that is not finished cannot be edited");
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");

  assert.equal((await api(stranger.key, "POST", "/v1/takeframe/open", { video: job.id })).status, 404, "another key cannot open it");
  assert.equal((await api(key, "POST", "/v1/takeframe/open", { video: job.id, music: beat.ref })).status, 400, "a reel brings its own song");
  browserOpened.length = 0;
  const res = await api(key, "POST", "/v1/takeframe/open", { video: job.id });
  assert.equal(res.status, 200, await res.clone().text());
  const body = (await res.json()) as { opened: string; handoff: string };
  assert.ok(body.opened.startsWith("https://takeframe.test/en/editor?handoff="), body.opened);
  assert.deepEqual(browserOpened, [], "a hosted studio returns the link and opens nothing on the server");
  assert.equal((await snapshot(key) as unknown as { takeframe: { available: boolean } }).takeframe.available, true);

  // Takeframe (another origin, no key) reads the handoff and the files it points to.
  const handoff = (await (await fetch(body.handoff)).json()) as { format: string; aspectRatio: string; zoom: string; video: { url: string }; music: { url: string; trimStart: number; duration: number; keepOriginalAudio: boolean } };
  assert.deepEqual([handoff.format, handoff.aspectRatio, handoff.zoom], ["video-studio-handoff", "9:16", "none"], "a reel opens without Takeframe's default zooms");
  assert.ok(Math.abs(handoff.music.trimStart - 0.3) < 0.03, `the song starts at the downbeat the cut started on (got ${handoff.music.trimStart})`);
  assert.ok(Math.abs(handoff.music.duration - (done.videoSeconds as number)) < 0.01, "the song spans the reel");
  assert.equal(handoff.music.keepOriginalAudio, false);
  assert.equal((await fetch(handoff.music.url)).status, 200);
  const cut = await fetch(handoff.video.url);
  assert.equal(cut.headers.get("content-type"), "video/mp4");
  const file = path.join(fixtures, "cut.mp4");
  await writeFile(file, Buffer.from(await cut.arrayBuffer()));
  const probe = JSON.parse(await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type:format=duration", "-of", "json", file])) as { streams: { codec_type: string }[]; format: { duration: string } };
  assert.deepEqual(probe.streams.map((st) => st.codec_type), ["video"], "the cut has no sound, so the song track is the only music");
  assert.ok(Math.abs(Number(probe.format.duration) - (done.videoSeconds as number)) < 0.1, `cut runs ${probe.format.duration} s`);
});

test("redoing a scene charges that scene once, makes a new take with the change, and cuts it in", async () => {
  const { key, accountId } = await newAccount();
  const stranger = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Takes", aspect: "9:16", scenes: [{ image: cat.ref, prompt: "the cat dances", seconds: 6 }, { image: cat.ref, prompt: "the cat bows", seconds: 10 }] } })).json()) as { job: { id: string; credits: number } };
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: 150 })).status, 409, "a reel that is not finished has nothing to redo");
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  await waitForJob(key, job.id);
  const first = await reel(key, job.id);
  assert.deepEqual(first.scenes.map((sc) => sc.takes.map((t) => [t.take, t.selected])), [[[1, true]], [[1, true]]], "each scene starts with its take 1 selected");
  assert.deepEqual(first.scenes.map((sc) => sc.redoCredits), [150, 250], "a redo costs that scene's seconds only");
  const video = path.join(dataDir, "slop", job.id, "video.mp4");
  assert.ok((await brightness(video, 1)) > 40, "take 1 is the test pattern");

  const wrong = await api(key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: 100 });
  assert.equal(wrong.status, 409);
  assert.deepEqual(((await wrong.json()) as { error: { details: unknown } }).error.details, { credits: 150 });
  assert.equal((await api(stranger.key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: 150 })).status, 404, "another key cannot redo it");
  const redo = await api(key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: 150, change: "make it night" });
  assert.equal(redo.status, 202, await redo.clone().text());
  assert.equal(((await redo.json()) as { balance: number }).balance, 1000 - 400 - 150);
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: 150 })).status, 409, "one take at a time per scene");
  await studio.whenIdle();

  const after = await reel(key, job.id);
  assert.deepEqual(after.scenes[0].takes.map((t) => [t.take, t.status, t.selected, t.change]), [[1, "succeeded", false, null], [2, "succeeded", true, "make it night"]]);
  assert.equal(after.revision, first.revision + 1, "the reel was cut again");
  assert.ok(generated.some((g) => g.prompt === "the cat dances\nChange for this take: make it night"), "the change rides on this take's prompt only");
  assert.ok((await brightness(video, 1)) < 20, "the new (night) take is in the cut");
  assert.equal((await fetch(after.scenes[0].takes[0].url as string)).status, 200, "earlier takes stay playable");
  assert.notEqual(after.video, first.video, "the video link changes with the cut, so no stale copy plays");

  // Putting take 1 back is free and cuts again.
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/select`, { take: 1 })).status, 202);
  await studio.whenIdle();
  const back = await reel(key, job.id);
  assert.equal(back.scenes[0].selectedTake, 1);
  assert.ok((await brightness(video, 1)) > 40, "take 1 is back in the cut");
  assert.equal((await snapshot(key)).credits.balance, 1000 - 400 - 150, "choosing a take costs nothing");
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/select`, { take: 9 })).status, 404);
});

test("a redo the model refuses is refunded and leaves the cut as it was", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Refused", aspect: "1:1", scenes: [{ image: cat.ref, prompt: "the cat sits", seconds: 6 }] } })).json()) as { job: { id: string; credits: number } };
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  await waitForJob(key, job.id);
  const before = await reel(key, job.id);
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: 150, lipSync: true })).status, 400, "lip-sync needs a song");
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: 150, change: "FAIL please" })).status, 202);
  await studio.whenIdle();
  const after = await reel(key, job.id);
  assert.deepEqual(after.scenes[0].takes.map((t) => [t.take, t.status, t.selected]), [[1, "succeeded", true], [2, "failed", false]]);
  assert.match(after.scenes[0].takes[1].error ?? "", /content_policy_violation/);
  assert.equal(after.revision, before.revision, "the cut is untouched");
  assert.equal((await snapshot(key)).credits.balance, 1000 - 150, "the failed take's 150 credits came back");

  // The refusal is told apart from a plain failure, and the ladder offers its next step.
  type Recovery = { kind: string; next: string | null; credits: number } | null;
  const recoveryOf = async () => ((await reel(key, job.id)).scenes[0] as unknown as { recovery: Recovery }).recovery;
  assert.equal((after.scenes[0].takes[1] as TakeView & { declineKind: string | null }).declineKind, "moderated");
  assert.deepEqual(await recoveryOf(), { kind: "moderated", next: "reword", credits: 150 }, "a chat model that was down never used up the reword");
  const reworded = await api(key, "POST", `/v1/slop/${job.id}/scenes/1/recover`, { step: "reword", credits: 150, prompt: "FAIL again, in other words" });
  assert.equal(reworded.status, 202, await reworded.clone().text());
  await studio.whenIdle();
  assert.equal((await snapshot(key)).credits.balance, 1000 - 150, "the refused reword was refunded too");
  assert.deepEqual(await recoveryOf(), { kind: "moderated", next: "ask_for_other_image", credits: 0 }, "with no second provider, the next step is the person's own picture");
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/recover`, { step: "reword", credits: 150, prompt: "the cat sits, once more" })).status, 409, "a step runs once");
  const ask = await api(key, "POST", `/v1/slop/${job.id}/scenes/1/recover`, { step: "ask_for_other_image", credits: 0 });
  assert.equal(ask.status, 202, await ask.clone().text());
  assert.match(((await ask.json()) as { needsUser: string }).needsUser, /another picture/, "choosing the picture is left to the person");
  assert.equal((await snapshot(key)).credits.balance, 1000 - 150, "asking costs nothing");
  assert.deepEqual(await recoveryOf(), { kind: "moderated", next: null, credits: 0 }, "the ladder is spent and stops");
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/recover`, { step: "cutaway", credits: 150 })).status, 409, "an unsung scene has no cutaway");
});

test("a refused scene is reworded once on its own, under the credit already approved", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const asked = chatRequests.length;
  script = [() => reply([{ type: "text", text: "the cat dances under soft lights" }], "end_turn")];
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Reworded", aspect: "1:1", scenes: [{ image: cat.ref, prompt: "the cat does a FAIL dance", seconds: 6 }] } })).json()) as { job: { id: string; credits: number } };
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");
  assert.equal(chatRequests.length, asked + 1, "one reword, no more");
  assert.equal(chatRequests.at(-1)?.system, REWORD_SYSTEM);
  assert.match(JSON.stringify(chatRequests.at(-1)?.messages), /the cat does a FAIL dance/);
  assert.ok(generated.some((g) => g.prompt === "the cat dances under soft lights"), "the reworded prompt was the one retried");
  assert.equal((await snapshot(key)).credits.balance, 1000 - 150, "the retry was covered by the approved credit");
});

test("with automatic rewording off, a refused reel fails as declined and is refunded", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const asked = chatRequests.length;
  process.env.STUDIO_LADDER_AUTO = "none";
  try {
    const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "No auto", aspect: "1:1", scenes: [{ image: cat.ref, prompt: "the cat does a FAIL dance", seconds: 6 }] } })).json()) as { job: { id: string; credits: number } };
    await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
    const done = (await waitForJob(key, job.id)) as Awaited<ReturnType<typeof waitForJob>> & { declineKind: string | null };
    assert.equal(done.status, "failed");
    assert.equal(done.declineKind, "moderated", "the reel says a filter refused it, not that it broke");
    assert.equal(chatRequests.length, asked, "nothing was reworded");
    assert.equal((await snapshot(key)).credits.balance, 1000, "the refused reel was refunded");
  } finally {
    delete process.env.STUDIO_LADDER_AUTO;
  }
});

const after0 = (r: ReelView) => r.scenes[0].takes.at(-1) as TakeView;

test("a sung scene the filter keeps refusing ends on a cutaway with the mouth out of shot", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Cutaway", aspect: "9:16", song: beat.ref, scenes: [{ image: cat.ref, prompt: "the cat sings", seconds: 6, lipSync: true }] } })).json()) as { job: { id: string; credits: number } };
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  assert.equal((await waitForJob(key, job.id)).status, "succeeded");
  type Recovery = { kind: string; next: string | null; credits: number } | null;
  const recoveryOf = async () => ((await reel(key, job.id)).scenes[0] as unknown as { recovery: Recovery }).recovery;
  assert.equal(await recoveryOf(), null, "nothing to recover on a scene that was not refused");
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/recover`, { step: "reword", credits: 150, prompt: "the cat sings" })).status, 409);

  const plain = 150;
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: plain, lipSync: false, change: "TEXTFAIL" })).status, 202);
  await studio.whenIdle();
  const first = await recoveryOf();
  assert.deepEqual(first, { kind: "text", next: "reword", credits: plain });
  const offered = await api(key, "POST", `/v1/slop/${job.id}/scenes/1/recover`, { step: "cutaway", credits: plain });
  assert.equal(offered.status, 409, "only the offered step is accepted");
  assert.deepEqual(((await offered.json()) as { error: { details: unknown } }).error.details, { next: "reword" });
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/recover`, { step: "reword", credits: plain })).status, 400, "a reword needs the person's own words");
  // The person's own reword is the reword: no automatic one runs after it, even with a chat model ready to answer.
  const asked = chatRequests.length;
  script = [() => reply([{ type: "text", text: "the cat sings softly" }], "end_turn")];
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/scenes/1/recover`, { step: "reword", credits: plain, prompt: "TEXTFAIL but calmer" })).status, 202);
  await studio.whenIdle();
  assert.equal(chatRequests.length, asked, "the reword step ran once, in the person's words");
  script = [];
  assert.equal((after0(await reel(key, job.id))).status, "failed", "the person's reword was refused too");
  const second = await recoveryOf();
  assert.equal(second?.next, "cutaway", "after the reword, a singing scene can cut away");
  const before = (await snapshot(key)).credits.balance;
  assert.equal(before, 1000 - job.credits, "both refused takes were refunded");
  const cut = await api(key, "POST", `/v1/slop/${job.id}/scenes/1/recover`, { step: "cutaway", credits: second?.credits });
  assert.equal(cut.status, 202, await cut.clone().text());
  await studio.whenIdle();
  const after = await reel(key, job.id);
  const last = after.scenes[0].takes.at(-1) as TakeView & { ladderStep: string | null; change: string | null };
  assert.deepEqual([last.status, last.selected, last.ladderStep], ["succeeded", true, "cutaway"]);
  assert.ok(generated.some((g) => g.prompt.startsWith("the cat sings\nChange for this take: ") && g.prompt.includes("nobody's mouth is visible")), "the cutaway keeps the scene and hides the mouth");
  assert.equal(await recoveryOf(), null, "a scene whose newest take worked has nothing to recover");
  assert.equal((await snapshot(key)).credits.balance, before - (second?.credits ?? 0), "the cutaway that worked is paid once");
});

test("an agent plans a reel on the song's bars over MCP, and only the approval spends", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const dog = await upload(key, path.join(fixtures, "dog.png"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  let id = 0;
  const rpc = async (method: string, params: unknown) => {
    const response = await fetch(`${base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: (id += 1), method, params }) });
    assert.equal(response.status, 200);
    return ((await response.json()) as { result: { content: { type: string; text?: string; data?: string; mimeType?: string }[]; isError?: boolean } }).result;
  };
  const tool = async (name: string, args: Record<string, unknown>) => {
    const result = await rpc("tools/call", { name, arguments: args });
    assert.notEqual(result.isError, true, `${name}: ${result.content.map((c) => c.text).join(" ")}`);
    return result;
  };
  const text = (result: { content: { type: string; text?: string }[] }) => JSON.parse(result.content.find((c) => c.type === "text")?.text ?? "null");
  await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "agent", version: "0" } });
  const tools = (await rpc("tools/list", {})) as unknown as { tools: { name: string; annotations?: { destructiveHint?: boolean; readOnlyHint?: boolean } }[] };
  const spends = tools.tools.filter((t) => t.annotations?.destructiveHint).map((t) => t.name).sort();
  assert.deepEqual(spends, ["approve_reel", "recover_scene", "redo_scene"], "the tools that spend say so to the host");

  const song = text(await tool("analyze_song", { song: beat.ref, seconds: 12 })) as { bpm: number; window: { start: number; end: number } };
  assert.ok(Math.abs(song.bpm - 100) < 1.5, `bpm ${song.bpm}`);
  const planned = await tool("plan_reel", { pictures: [cat.ref, dog.ref], song: beat.ref, seconds: 12, vibe: "neon arcade, glitter", pace: "music" });
  const storyboard = planned.content.find((c) => c.type === "image");
  assert.equal(storyboard?.mimeType, "image/jpeg", "the plan comes with a storyboard image");
  const { plan, credits, scenes } = text(planned) as { plan: { songStart: number; scenes: { image: string; prompt: string; seconds: number; cut: number }[] }; credits: number; scenes: { role: string }[] };
  assert.ok(Math.abs(plan.songStart - song.window.start) < 0.01, "the plan starts at the song's best window");
  assert.ok(plan.scenes.every((sc) => sc.cut <= sc.seconds && sc.prompt.endsWith("neon arcade, glitter")), "cuts fit their clips and prompts carry the vibe");
  assert.equal(plan.scenes[1].image, dog.ref, "pictures are used in order");
  assert.ok(scenes.length >= 2 && scenes.every((sc) => typeof sc.role === "string"));
  assert.equal((await snapshot(key)).credits.balance, 1000, "planning is free");

  // An agent may move the window; the reel must follow the plan it was given (one bar later here).
  plan.songStart = Math.round((plan.songStart + 2.4) * 1000) / 1000;
  const quote = text(await tool("quote_reel", { plan })) as { job: { id: string; credits: number } };
  assert.equal(quote.job.credits, credits, "the quote matches the plan's estimate");
  const wrong = await rpc("tools/call", { name: "approve_reel", arguments: { reel_id: quote.job.id, credits: credits - 1 } });
  assert.equal(wrong.isError, true, "approve_reel refuses any amount but the quote");
  await tool("approve_reel", { reel_id: quote.job.id, credits });
  await studio.whenIdle();
  const reelNow = text(await tool("get_reel", { reel_id: quote.job.id })) as { job: { status: string; videoSeconds: number; songStart: number } };
  assert.equal(reelNow.job.status, "succeeded");
  assert.equal(reelNow.job.songStart, plan.songStart, "the reel starts where the plan says");
  const planned_seconds = plan.scenes.reduce((sum, sc) => sum + sc.cut, 0);
  assert.ok(Math.abs(reelNow.job.videoSeconds - planned_seconds) < 0.05, `the reel plays the planned cuts (${reelNow.job.videoSeconds} vs ${planned_seconds})`);
  assert.equal((await snapshot(key)).credits.balance, 1000 - credits);
});

test("the chat director plans on the song's bars, sees the storyboard, and quotes the timed plan", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  let planned: { plan: Record<string, unknown> } | null = null;
  script = [
    () => reply([{ type: "tool_use", id: "tu_p", name: "plan_reel", input: { pictures: [cat.ref], song: beat.ref, seconds: 10, aspect: "9:16", vibe: "disco cat", pace: "music" } }], "tool_use"),
    (params) => {
      const result = (params.messages.at(-1)?.content as { type: string; content: { type: string; text?: string }[] }[])[0];
      planned = JSON.parse(result.content.find((c) => c.type === "text")?.text ?? "null");
      assert.ok(result.content.some((c) => c.type === "image"), "the director sees the storyboard");
      const plan = planned!.plan as { scenes: Record<string, unknown>[] } & Record<string, unknown>;
      return reply([{ type: "tool_use", id: "tu_q", name: "quote_reel", input: { ...plan, title: "Disco cat", scenes: plan.scenes.map((sc) => ({ ...sc, lipSync: Boolean(sc.lipSync), prompt: "the cat spins under a mirror ball" })) } }], "tool_use");
    },
    () => reply([{ type: "text", text: "Here is your quote." }], "end_turn"),
  ];
  const res = await api(key, "POST", "/v1/chat", { messages: [{ role: "user", text: "disco cat, go", attachments: [cat.ref, beat.ref] }] });
  assert.equal(res.status, 200, await res.clone().text());
  const body = (await res.json()) as { quote: { id: string; songStart: number | null } | null };
  assert.ok(planned && body.quote, "planned, then quoted");
  const job = await reel(key, body.quote.id) as unknown as { scenes: { cut?: number; seconds: number }[] };
  assert.ok(job.scenes.every((sc) => typeof sc.cut === "number" && sc.cut <= sc.seconds), "the quote keeps the plan's bar-aligned cuts");
});

test("a cast keeps each name bound to its picture in every scene, and the singer performs their part", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const maya = await upload(key, path.join(fixtures, "cat.jpg"));
  const rico = await upload(key, path.join(fixtures, "dog.png"));
  const stage = await upload(key, path.join(fixtures, "stage.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  const cast = [{ name: "MAYA", image: maya.ref }, { name: "RICO", image: rico.ref }];
  const quoteOf = async (plan: Record<string, unknown>) => api(key, "POST", "/v1/slop/quotes", { plan: { title: "Duo", aspect: "9:16", song: beat.ref, cast, ...plan } });
  const scene = (extra: Record<string, unknown>) => ({ prompt: "they dance", seconds: 6, ...extra });
  assert.equal((await quoteOf({ scenes: [scene({ with: ["NOBODY"] })] })).status, 400, "an unknown name is refused");
  assert.equal((await quoteOf({ scenes: [scene({})] })).status, 400, "a scene needs a picture or a cast");
  assert.equal((await quoteOf({ scenes: [scene({ with: ["MAYA"], singer: "RICO", lipSync: true })] })).status, 400, "the singer must be in the scene");
  assert.equal((await quoteOf({ cast: [...cast, { name: "maya", image: rico.ref }], scenes: [scene({ with: ["MAYA"] })] })).status, 400, "a name is listed once");
  const crowd = ["A", "B", "C", "D", "E"].map((name) => ({ name, image: maya.ref }));
  assert.equal((await quoteOf({ cast: crowd, scenes: [scene({ with: ["A", "B", "C", "D", "E"], image: stage.ref })] })).status, 400, "at most five references per scene");

  // A transcript of the song (as the recogniser would cache it): RICO's line lands in scene 2.
  mkdirSync(path.join(dataDir, "lyrics"), { recursive: true });
  writeFileSync(path.join(dataDir, "lyrics", `${beat.ref.slice(6)}.json`), JSON.stringify([{ text: "never", start: 6.0, end: 6.4 }, { text: "stop", start: 6.45, end: 6.9 }, { text: "tonight", start: 7.0, end: 7.6 }, { text: "outro", start: 20, end: 21 }]));
  referenced.length = 0;
  sung.length = 0;
  const quoted = await quoteOf({ scenes: [
    scene({ with: ["MAYA"], image: stage.ref, prompt: "MAYA dances on the stage" }),
    scene({ with: ["MAYA", "RICO"], singer: "RICO", lipSync: true, prompt: "RICO sings to MAYA, slow push-in" }),
  ] });
  assert.equal(quoted.status, 201, await quoted.clone().text());
  const { job } = (await quoted.json()) as { job: { id: string; credits: number } };
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");
  assert.equal(referenced.length, 2, "both cast scenes go to the reference model");
  assert.equal(sung.length, 0, "a cast scene sings through the reference model, not the prompt-less lip-sync model");

  // The two scenes generate side by side, so they are told apart by their compiled scope, not by arrival order.
  const first = referenced.find((r) => r.prompt.startsWith("Scene 1 of 2")) as (typeof referenced)[number];
  const second = referenced.find((r) => r.prompt.startsWith("Scene 2 of 2")) as (typeof referenced)[number];
  assert.deepEqual(first.images.map((f) => path.basename(f)), ["cast-0.jpg", "still-0.jpg"], "MAYA first, then the scene's setting");
  // The prompt is compiled like slop.cc's: scope and frame, who is who, the scene, then the rules.
  const blocks = first.prompt.split("\n\n");
  assert.match(blocks[0], /^Scene 1 of 2, song 00:00\.3\d\d-00:05\.\d{3}\. Output frame 9:16 \(vertical\)/, "its place in the song (the bar grid, to the millisecond)");
  assert.deepEqual(blocks[1].split("\n").slice(0, 3), ["Who is who:", "Image 1 is MAYA, the character shown in reference image 1; preserve that exact identity whenever MAYA appears.", "Image 2 sets the setting and framing of this shot."]);
  assert.match(blocks[1], /no face drift, no duplicate characters, no extra limbs/);
  assert.equal(blocks[2], "Scene:\nMAYA dances on the stage");
  assert.match(blocks[3], /Never render captions, lyrics, signs, logos/);
  assert.match(blocks[3], /Nobody sings, speaks or lip-syncs in this shot/, "a scene that does not sing keeps mouths closed");
  assert.match(blocks[3], /Audio 1 is the only music and timing reference for this shot: follow its beat, energy; never add/);
  // A scene that does not sing still hears the song, with the voice filtered out, so it moves on the beat.
  assert.equal(path.basename(first.audio ?? ""), "audio-0-bed.wav");
  const highs = async (file: string) => Number(/max_volume: (-?[\d.]+) dB/.exec(await new Promise<string>((resolve) => { const c = spawn(settings().ffmpeg, ["-hide_banner", "-i", file, "-af", "highpass=f=1000,volumedetect", "-f", "null", "-"]); let e = ""; c.stderr.on("data", (d: Buffer) => { e += d; }); c.on("close", () => resolve(e)); }))?.[1] ?? "0");
  const full = path.join(path.dirname(first.audio ?? ""), "audio-0.wav");
  const [bedHighs, fullHighs] = [await highs(first.audio ?? ""), await highs(full)];
  assert.ok(bedHighs < fullHighs - 20, `the bed keeps the kick, not the higher sounds a voice lives in (above 1 kHz: bed ${bedHighs} dB, slice ${fullHighs} dB)`);
  assert.equal(first.aspect, "9:16");
  assert.deepEqual(second.images.map((f) => path.basename(f)), ["cast-0.jpg", "cast-1.jpg"], "the same MAYA reference in every scene she is in");
  assert.ok(second.prompt.includes("Image 2 is RICO, the character shown in reference image 2") && second.prompt.includes("RICO is the only performer: RICO visibly sings Audio 1"), second.prompt);
  // Scene 2 starts at 0.3 + 4.8 = 5.1 s in the song, so "never" is cued from +0.900 s, word by word, and nothing outside the clip.
  assert.ok(second.prompt.includes("Vocal cues:\n(S1) = RICO") && /\+0\.9\d\d-\+1\.3\d\ds \(S1\) <d>never<\/d>/.test(second.prompt) && /\+1\.9\d\d-\+2\.5\d\ds \(S1\) <d>tonight<\/d>/.test(second.prompt) && !second.prompt.includes("outro"), second.prompt);
  assert.ok(!first.prompt.includes("Vocal cues"), "a scene that does not sing gets no vocal cues");
  assert.equal(path.basename(second.audio ?? ""), "audio-1.wav", "the singer gets that scene's slice of the song");
  const probe = JSON.parse(await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", first.images[0]])) as { streams: { width: number; height: number }[] };
  assert.deepEqual([probe.streams[0].width, probe.streams[0].height], [640, 480], "a cast picture is sent whole, never cropped to the reel's shape");

  // Redoing a cast scene keeps the bindings and adds the one-off change.
  await api(key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: 150, change: "under a mirror ball" });
  await studio.whenIdle();
  assert.ok(referenced[2].prompt.includes("Image 1 is MAYA,") && referenced[2].prompt.includes("Scene:\nMAYA dances on the stage\nChange for this take: under a mirror ball"), referenced[2].prompt);
});

test("a style's look goes into every scene's prompt, and its pacing into the plan", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  const { styles } = (await (await api(key, "GET", "/v1/styles")).json()) as { styles: { id: string; name: string; pace: string }[] };
  const clay = styles.find((x) => x.id === "claymation");
  assert.ok(clay && ((await snapshot(key)) as unknown as { styles: unknown[] }).styles.length === styles.length, "the page gets the same list");

  const res = await api(key, "POST", "/v1/slop/plan", { pictures: [cat.ref], cast: [{ name: "MAYA", image: cat.ref }], song: beat.ref, seconds: 10, style: "claymation" });
  assert.equal(res.status, 200, await res.clone().text());
  const { plan } = (await res.json()) as { plan: { style: string; scenes: Record<string, unknown>[] } & Record<string, unknown> };
  assert.equal(plan.style, "claymation");
  assert.equal((await api(key, "POST", "/v1/slop/plan", { pictures: [cat.ref], song: beat.ref, style: "no-such-look" })).status, 400);
  const sceneCount = async (style: string) => ((await (await api(key, "POST", "/v1/slop/plan", { pictures: [cat.ref], song: beat.ref, seconds: 20, style })).json()) as { plan: { scenes: unknown[] } }).plan.scenes.length;
  assert.ok(await sceneCount("anime") > await sceneCount("cinematic"), "anime cuts fast (hype), cinematic holds long takes (calm), when no pace is asked for");
  assert.equal((await api(key, "POST", "/v1/slop/quotes", { plan: { ...plan, style: "no-such-look" } })).status, 400, "a quote names a real style");

  // One scene with the cast (compiled prompt) and one plain picture scene, both in the style.
  const scenes = [{ ...plan.scenes[0], with: ["MAYA"], image: undefined, lipSync: false }, { image: cat.ref, prompt: "the cat leaps", seconds: 5 }].map((sc) => JSON.parse(JSON.stringify(sc)));
  const custom = { title: "Clay", aspect: "9:16", song: beat.ref, style: "claymation", cast: [{ name: "MAYA", image: cat.ref }], scenes: scenes.map(({ cut: _c, line: _l, ...sc }) => sc) };
  const quoted = await api(key, "POST", "/v1/slop/quotes", { plan: custom });
  assert.equal(quoted.status, 201, await quoted.clone().text());
  const { job } = (await quoted.json()) as { job: { id: string; credits: number; style: { name: string } | null } };
  assert.equal(job.style?.name, "Claymation");
  referenced.length = 0;
  generated.length = 0;
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  assert.equal((await waitForJob(key, job.id)).status, "succeeded");
  const look = "Stop-motion claymation: handmade clay figures";
  assert.ok(referenced[0].prompt.includes(`Look (the reel's style, for every shot):\n${look}`), referenced[0].prompt);
  assert.ok(generated.some((g) => g.prompt.startsWith("the cat leaps") && g.prompt.includes(`Look: ${look}`)), "a plain scene carries the look too");
});

test("plan_reel with a cast puts the names in every scene and gives singing scenes a singer", async () => {
  const { key } = await newAccount();
  const maya = await upload(key, path.join(fixtures, "cat.jpg"));
  const rico = await upload(key, path.join(fixtures, "dog.png"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  const res = await api(key, "POST", "/v1/slop/plan", { cast: [{ name: "MAYA", image: maya.ref }, { name: "RICO", image: rico.ref }], song: beat.ref, seconds: 10, vibe: "disco" });
  assert.equal(res.status, 200, await res.clone().text());
  const { plan } = (await res.json()) as { plan: { cast: unknown[]; scenes: { image?: string; with: string[]; prompt: string; singer?: string; lipSync?: boolean }[] } };
  assert.equal(plan.cast.length, 2);
  assert.ok(plan.scenes.every((sc) => sc.with.join() === "MAYA,RICO" && sc.image === undefined), "cast-only scenes with both names");
  assert.ok(plan.scenes.every((sc) => sc.prompt.includes("MAYA and RICO") && !sc.prompt.includes("the subject")), "starter prompts use the names");
  assert.ok(plan.scenes.filter((sc) => sc.lipSync).every((sc) => sc.singer === "MAYA"));
  assert.equal((await api(key, "POST", "/v1/slop/quotes", { plan })).status, 201, "the plan quotes as is");
});

test("each planned scene carries the words sung while it plays, and the reel shows them", async () => {
  const { key } = await newAccount();
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  // The song as the on-device recogniser would have transcribed it: a word every half second.
  const words = Array.from({ length: 60 }, (_, k) => ({ text: `w${k}`, start: k * 0.5, end: k * 0.5 + 0.3 }));
  mkdirSync(path.join(dataDir, "lyrics"), { recursive: true });
  writeFileSync(path.join(dataDir, "lyrics", `${beat.ref.slice(6)}.json`), JSON.stringify(words));
  const expected = (start: number, cut: number) => words.filter((w) => w.start >= start - 0.05 && w.start < start + cut - 0.05).map((w) => w.text).join(" ");

  const res = await api(key, "POST", "/v1/slop/plan", { pictures: [cat.ref], song: beat.ref, seconds: 20 });
  assert.equal(res.status, 200, await res.clone().text());
  const planned = (await res.json()) as { plan: { scenes: { line?: string }[] } & Record<string, unknown>; scenes: { start: number; cut: number }[] };
  assert.ok(planned.plan.scenes.length >= 2);
  planned.scenes.forEach((sc, i) => assert.equal(planned.plan.scenes[i].line, expected(sc.start, sc.cut), `scene ${i + 1}'s line`));

  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: planned.plan })).json()) as { job: { scenes: { line: string | null }[] } };
  assert.deepEqual(job.scenes.map((sc) => sc.line), planned.plan.scenes.map((sc) => sc.line), "the quote keeps each line");
  // A reel planned before its song was transcribed still shows its lines once the transcript exists.
  const bare = { ...planned.plan, scenes: planned.plan.scenes.map(({ line: _line, ...sc }) => sc) };
  const { job: older } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: bare })).json()) as { job: { scenes: { line: string | null }[] } };
  assert.deepEqual(older.scenes.map((sc) => sc.line), planned.plan.scenes.map((sc) => sc.line));
});

test("without a beat to cut to, a plan still fits the length asked and varies its shots", async () => {
  const { key } = await newAccount();
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const tone = await upload(key, path.join(fixtures, "song.wav"));
  const res = await api(key, "POST", "/v1/slop/plan", { pictures: [cat.ref], song: tone.ref, seconds: 15, vibe: "beach" });
  assert.equal(res.status, 200, await res.clone().text());
  const { plan, scenes } = (await res.json()) as { plan: { scenes: { seconds: number; prompt: string }[] }; scenes: { role: string }[] };
  assert.deepEqual(plan.scenes.map((sc) => sc.seconds), [5, 5, 5], "15 s asked, 15 s planned");
  assert.deepEqual(scenes.map((sc) => sc.role), ["establish", "peak", "payoff"]);
  assert.equal(new Set(plan.scenes.map((sc) => sc.prompt)).size, 3, "each scene gets its own direction");
});

test("an uploaded video is read into a recipe and re-made with the user's pictures on its own timing", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const source = await upload(key, path.join(fixtures, "source.mp4"));
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  assert.equal(source.kind, "video");
  assert.equal(((await snapshot(key)) as unknown as { media: { ref: string; source: string }[] }).media.find((m) => m.ref === source.ref)?.source, "upload");

  const read = await api(key, "POST", "/v1/slop/analyze-video", { video: source.ref });
  assert.equal(read.status, 200, await read.clone().text());
  const { recipe } = (await read.json()) as { recipe: { duration: number; aspect: string; shots: { start: number; stillUrl: string }[]; audio: { bpm: number; rhythm: string } | null } };
  assert.deepEqual(recipe.shots.map((sh) => Math.round(sh.start * 10) / 10), [0, 2.4, 7.2], "the cuts");
  assert.equal(recipe.aspect, "9:16");
  assert.ok(recipe.audio && Math.abs(recipe.audio.bpm - 100) < 1.5 && recipe.audio.rhythm === "bar", `the source cuts on its bars: ${JSON.stringify(recipe.audio)}`);
  assert.equal((await fetch(recipe.shots[1].stillUrl)).headers.get("content-type"), "image/jpeg", "each shot has a still");

  const res = await api(key, "POST", "/v1/slop/plan-from-video", { video: source.ref, pictures: [cat.ref], details: "at night in Tokyo" });
  assert.equal(res.status, 200, await res.clone().text());
  const { plan, timing } = (await res.json()) as { plan: { song: string | null; aspect: string; scenes: { cut: number; seconds: number; prompt: string; image: string }[] }; timing: string };
  assert.equal(timing, "source");
  assert.equal(plan.song, null, "nothing from the source is reused unless asked");
  assert.deepEqual(plan.scenes.map((sc) => Math.round(sc.cut * 10) / 10), [2.4, 4.8, 2.4], "each scene lasts as long as its source shot");
  assert.deepEqual(plan.scenes.map((sc) => sc.seconds), [5, 5, 5], "each generated at the shortest clip");
  assert.ok(plan.scenes.every((sc) => sc.prompt.endsWith("at night in Tokyo") && sc.image === cat.ref));
  assert.ok(plan.scenes[1].prompt.includes("movement") && plan.scenes[0].prompt.startsWith("Opening shot"), plan.scenes[1].prompt);

  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan })).json()) as { job: { id: string; credits: number } };
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");
  assert.ok(done.videoSeconds !== null && Math.abs(done.videoSeconds - 9.6) < 0.1, `the re-make runs as long as the source (${done.videoSeconds} s)`);
});

test("a re-made video can follow the user's song bars, or reuse its own sound once", async () => {
  const { key } = await newAccount();
  const source = await upload(key, path.join(fixtures, "source.mp4"));
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  const onSong = (await (await api(key, "POST", "/v1/slop/plan-from-video", { video: source.ref, pictures: [cat.ref], song: beat.ref })).json()) as { timing: string; plan: { songStart: number; scenes: { cut: number }[] } };
  assert.equal(onSong.timing, "song-bars");
  assert.ok(Math.abs(onSong.plan.songStart - 0.3) < 0.03, `starts on the song's first bar (${onSong.plan.songStart})`);
  assert.ok(onSong.plan.scenes.every((sc) => Math.abs(sc.cut / 2.4 - Math.round(sc.cut / 2.4)) < 0.03), `cuts on the song's 2.4 s bars: ${onSong.plan.scenes.map((sc) => sc.cut)}`);
  assert.equal((await api(key, "POST", "/v1/slop/plan-from-video", { video: source.ref, pictures: [cat.ref], song: beat.ref, useSourceAudio: true })).status, 400, "one soundtrack");

  // Over MCP, reusing the source's own sound (the user owns it): it becomes the reel's song, added to the library once.
  let id = 0;
  const call = async (args: Record<string, unknown>) => {
    const response = await fetch(`${base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: (id += 1), method: "tools/call", params: { name: "plan_from_video", arguments: args } }) });
    return ((await response.json()) as { result: { content: { type: string; text?: string }[]; isError?: boolean } }).result;
  };
  const first = await call({ video: source.ref, pictures: [cat.ref], use_source_audio: true });
  assert.notEqual(first.isError, true, first.content.map((c) => c.text).join(" "));
  assert.equal(first.content.filter((c) => c.type === "image").length, 2, "the source's shots and the new scenes");
  const planned = JSON.parse(first.content.at(-1)?.text ?? "{}") as { plan: { song: string; songStart: number } };
  assert.match(planned.plan.song, /^media:med_/);
  assert.equal(planned.plan.songStart, 0);
  await call({ video: source.ref, pictures: [cat.ref], use_source_audio: true });
  const sounds = ((await snapshot(key)) as unknown as { media: { name: string }[] }).media.filter((m) => m.name.endsWith("(sound).wav"));
  assert.equal(sounds.length, 1, "planning again reuses the extracted sound");
});

type RecastPlanView = { plan: { song: string | null; songStart?: number; scenes: { seconds: number; cut: number }[]; recast: { sound: string; lipFix: boolean; resolution: string; start: number; consent: string } } & Record<string, unknown>; credits: number; lipFixCredits: number; tradeoff: string | null; window: { start: number; seconds: number } };
const recastConsent = async (key: string, video: string) => {
  const { recast } = (await snapshot(key)) as unknown as { recast: { consent: { version: string } } };
  const res = await api(key, "POST", "/v1/recast/consent", { video, version: recast.consent.version });
  assert.equal(res.status, 200, await res.clone().text());
};
const planRecast = async (key: string, body: Record<string, unknown>) => {
  const res = await api(key, "POST", "/v1/slop/plan-recast", body);
  assert.equal(res.status, 200, await res.clone().text());
  return (await res.json()) as RecastPlanView;
};

test("recasting a video needs the person's own consent for that video, ticked on the page", async () => {
  const { key } = await newAccount();
  const source = await upload(key, path.join(fixtures, "source.mp4"));
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const state = (await snapshot(key)) as unknown as { recast: { available: boolean; consent: { version: string; text: string } } };
  assert.equal(state.recast.available, true);
  assert.match(state.recast.consent.text, /everyone shown in it agreed to be replaced/);

  const refused = await api(key, "POST", "/v1/slop/plan-recast", { video: source.ref, people: [cat.ref] });
  assert.equal(refused.status, 428);
  assert.equal(((await refused.json()) as { error: { code: string } }).error.code, "recast_consent_required");
  const handmade = { title: "Mine", aspect: "9:16", song: null, scenes: [{ prompt: "same video, new people", seconds: 6, cut: 6 }], recast: { video: source.ref, start: 0, people: [{ name: "A", image: cat.ref }], resolution: "768P", lipFix: false, sound: "none", prompt: null, consent: state.recast.consent.version } };
  assert.equal((await api(key, "POST", "/v1/slop/quotes", { plan: handmade })).status, 428, "a quote cannot skip the consent either");
  const mcp = await fetch(`${base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "plan_recast", arguments: { video: source.ref, people: [cat.ref] } } }) });
  const tool = ((await mcp.json()) as { result: { isError?: boolean; content: { text?: string }[] } }).result;
  assert.equal(tool.isError, true, "an agent cannot recast without the person's tick");
  assert.match(tool.content.map((c) => c.text).join(" "), /recast consent/);

  assert.equal((await api(key, "POST", "/v1/recast/consent", { video: source.ref, version: "recast-old" })).status, 409, "only the current wording counts");
  assert.equal((await api(key, "POST", "/v1/recast/consent", { video: cat.ref, version: state.recast.consent.version })).status, 400, "consent is for a video");
  await recastConsent(key, source.ref);
  assert.equal((await api(key, "POST", "/v1/slop/quotes", { plan: handmade })).status, 201);
  assert.equal((await api(key, "POST", "/v1/slop/quotes", { plan: { ...handmade, scenes: [...handmade.scenes, handmade.scenes[0]] } })).status, 400, "a recast is one scene");

  const other = await newAccount();
  const theirs = await upload(other.key, path.join(fixtures, "source.mp4"));
  const theirCat = await upload(other.key, path.join(fixtures, "cat.jpg"));
  assert.equal((await api(other.key, "POST", "/v1/slop/plan-recast", { video: theirs.ref, people: [theirCat.ref] })).status, 428, "one person's consent never covers another's");
});

test("a recast sends the trimmed part and the photos left to right, keeps the video's own sound, and spends only the quote", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const source = await upload(key, path.join(fixtures, "source.mp4"));
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const dog = await upload(key, path.join(fixtures, "dog.png"));
  await recastConsent(key, source.ref);
  const planned = await planRecast(key, { video: source.ref, people: [{ name: "MAYA", image: cat.ref }, dog.ref], start: 0.5, details: "both wear red" });
  assert.deepEqual([planned.plan.recast.sound, planned.plan.recast.resolution, planned.plan.recast.lipFix, planned.tradeoff], ["source", "1080P", false, null]);
  assert.deepEqual(planned.window, { start: 0.5, seconds: 9 }, "as many whole seconds as fit from the start");
  assert.deepEqual([planned.plan.scenes[0].seconds, planned.plan.scenes[0].cut, planned.plan.songStart], [9, 9, 0.5], "the video's sound plays from where the recast starts");
  assert.match(String(planned.plan.song), /^media:med_/);
  assert.equal(planned.credits, 225, "9 s at this test server's flat 25 credits a second");

  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: planned.plan })).json()) as { job: { id: string; credits: number } };
  assert.equal(job.credits, planned.credits);
  const before = recasts.length;
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits })).status, 202);
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");
  assert.equal(recasts.length, before + 1, "one recast");
  const sent = recasts.at(-1)!;
  assert.deepEqual(sent.people.map((f) => path.basename(f)), ["person-0.jpg", "person-1.jpg"], "photos in the order given, left to right");
  assert.deepEqual([sent.prompt, sent.resolution, sent.lipFix], ["both wear red", "1080P", null]);
  assert.ok(Math.abs((await pcm(sent.video, 0, 30)).length / 24000 - 9) < 0.1, "the model gets just the 9 s being recast");
  const view = (await reel(key, job.id)) as unknown as { videoSeconds: number; recast: { people: { name: string }[] }; scenes: { takes: { syncOffset: number | null }[] }[] };
  assert.ok(Math.abs(view.videoSeconds - 9) < 0.1, `the reel is the recast part (${view.videoSeconds} s)`);
  assert.deepEqual(view.recast.people.map((p) => p.name), ["MAYA", "Person 2"]);
  const offset = view.scenes[0].takes[0].syncOffset;
  assert.ok(offset !== null && Math.abs(offset) < 0.05, `the recast's sound lines up with the source's (${offset})`);
  assert.equal((await snapshot(key)).credits.balance, 1000 - 225);
});

test("with a new song the plan says mouths follow the original sound; lip-fix re-syncs them to the song's slice", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 2000);
  const source = await upload(key, path.join(fixtures, "source.mp4"));
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  await recastConsent(key, source.ref);
  const plain = await planRecast(key, { video: source.ref, people: [cat.ref], song: beat.ref, resolution: "768P" });
  assert.equal(plain.plan.song, beat.ref);
  assert.equal(plain.plan.recast.sound, "song");
  assert.match(plain.tradeoff ?? "", /original sound/);
  assert.equal(plain.lipFixCredits, 225, "the tradeoff carries its price");
  const fixed = await planRecast(key, { video: source.ref, people: [cat.ref], song: beat.ref, resolution: "768P", lipFix: true });
  assert.equal(fixed.credits, plain.credits + plain.lipFixCredits);

  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: fixed.plan })).json()) as { job: { id: string; credits: number } };
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "succeeded", done.error ?? "");
  assert.match(path.basename(recasts.at(-1)?.lipFix ?? ""), /^audio-0\.wav$/, "lip-fix gets the song's slice");
  const view = (await reel(key, job.id)) as unknown as { scenes: { redoCredits: number; takes: { syncOffset: number | null }[] }[] };
  const offset = view.scenes[0].takes[0].syncOffset;
  assert.ok(offset !== null && Math.abs(offset - 0.15) < 0.03, `sync repair finds the lip-fixed take 150 ms late (${offset})`);

  // A take without lip-fix costs the plain recast.
  assert.equal(view.scenes[0].redoCredits, fixed.credits);
  const redo = await api(key, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: plain.credits, lipSync: false });
  assert.equal(redo.status, 202, await redo.clone().text());
  await studio.whenIdle();
  assert.equal(recasts.at(-1)?.lipFix, null);
  assert.equal((await snapshot(key)).credits.balance, 2000 - fixed.credits - plain.credits);
});

test("a single shot over 15 s cannot be recast whole, and a silent video has no lip-fix", async () => {
  const { key } = await newAccount();
  const long = await upload(key, path.join(fixtures, "long-take.mp4"));
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  await recastConsent(key, long.ref);
  const res = await api(key, "POST", "/v1/slop/plan-recast", { video: long.ref, people: [cat.ref] });
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: { message: string } }).error.message, /longer than 15 s/);
  const part = await planRecast(key, { video: long.ref, people: [cat.ref], seconds: 15, lipFix: true });
  assert.deepEqual([part.plan.recast.sound, part.plan.song, part.plan.recast.lipFix], ["none", null, false]);
  assert.match(part.tradeoff ?? "", /no sound/);
  assert.equal((await api(key, "POST", "/v1/slop/quotes", { plan: part.plan })).status, 201);
});

test("the chat director recasts the customer's video into a quote card, and cannot tick the consent", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const source = await upload(key, path.join(fixtures, "source.mp4"));
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const recastCall = () => reply([{ type: "tool_use", id: "tu_r", name: "recast_video", input: { video: source.ref, people: [{ name: "ME", image: cat.ref }], start: null, seconds: 6, resolution: "768P", lipFix: false, song: null, details: "" } }], "tool_use");
  let toolText = "";
  script = [recastCall, (params) => {
    const result = (params.messages.at(-1)?.content as { content: { type: string; text?: string }[] | string }[])[0];
    toolText = typeof result.content === "string" ? result.content : result.content.map((c) => c.text ?? "").join(" ");
    return reply([{ type: "text", text: "Tick the recast box on the page first." }], "end_turn");
  }];
  const first = (await (await api(key, "POST", "/v1/chat", { messages: [{ role: "user", text: "put me in this video", attachments: [source.ref, cat.ref] }] })).json()) as { quote: unknown };
  assert.equal(first.quote, null);
  assert.match(toolText, /recast consent/, "the director is told the person must tick it");

  await recastConsent(key, source.ref);
  script = [recastCall, () => reply([{ type: "text", text: "Here is your quote." }], "end_turn")];
  const res = await api(key, "POST", "/v1/chat", { messages: [{ role: "user", text: "ticked, go", attachments: [source.ref, cat.ref] }] });
  assert.equal(res.status, 200, await res.clone().text());
  const body = (await res.json()) as { quote: { id: string; credits: number; status: string; recast: { seconds: number } | null } | null };
  assert.equal(body.quote?.status, "quoted");
  assert.equal(body.quote?.recast?.seconds, 6);
  const events = ((await snapshot(key)).credits.events as unknown as { ref: string }[]);
  assert.ok(!events.some((e) => e.ref === body.quote?.id), "the director never spends the quote");
  assert.ok(chatRequests.at(-1)?.system?.toString().includes("public figure"), "the director is told to refuse public figures");
});

test("a failed job refunds the scenes it did not deliver", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const quoted = await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Half", aspect: "1:1", scenes: [{ image: cat.ref, prompt: "the cat waves", seconds: 6 }, { image: cat.ref, prompt: "FAIL this one", seconds: 10 }] } });
  const { job } = (await quoted.json()) as { job: { id: string; credits: number } };
  assert.equal(job.credits, 400);
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  const done = await waitForJob(key, job.id);
  assert.equal(done.status, "failed");
  assert.match(done.error ?? "", /content_policy_violation/);
  const state = await snapshot(key);
  assert.equal(state.credits.balance, 1000 - 400 + 250, "the refused 10 s scene (250 credits) comes back; the delivered 6 s scene does not");
  assert.equal(state.credits.events[0].reason, "refund");
});

test("every paid call is in the spend ledger: listed price before, the provider's figure after, refusals at 0", async () => {
  const operator = createKey(studio.db, "operator", null, null).secret;
  const { version } = (await (await api(operator, "GET", "/v1/rights")).json()) as { version: string };
  assert.equal((await api(operator, "POST", "/v1/rights", { version })).status, 200);
  const customer = await newAccount();
  const cat = await upload(operator, path.join(fixtures, "cat.jpg"));
  const listed = provider.prices;
  provider.prices = { clip: 0.1 };
  try {
    const quoteOf = async (title: string, scenes: unknown[]) => ((await (await api(operator, "POST", "/v1/slop/quotes", { plan: { title, aspect: "1:1", scenes } })).json()) as { job: { id: string; credits: number; scenes: { credits: number }[] } }).job;
    const job = await quoteOf("Ledger", [{ image: cat.ref, prompt: "the cat waves", seconds: 6 }, { image: cat.ref, prompt: "the cat PRICED bows", seconds: 5 }]);
    const estimate = ((await (await api(operator, "GET", `/v1/slop/${job.id}/estimate`)).json()) as { estimate: { usd: number; scenesUsd: number[]; credits: number; priceSource: string } }).estimate;
    assert.deepEqual([estimate.usd, estimate.scenesUsd, estimate.credits, estimate.priceSource], [1.1, [0.6, 0.5], job.credits, "fake listed prices"]);
    assert.deepEqual(job.scenes.map((sc) => sc.credits), [90, 75], "the scenes' credits are those listed prices x1.5");
    assert.equal((await api(customer.key, "GET", `/v1/slop/${job.id}/estimate`)).status, 403, "a customer key never sees the studio's costs");
    await api(operator, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
    assert.equal((await waitForJob(operator, job.id)).status, "succeeded");
    type Spend = { calls: { scene: number; take: number; status: string; estUsd: number | null; actualUsd: number | null; drift: boolean }[]; totals: { estimatedUsd: number | null; actualUsd: number | null; actualKnownFor: string; drifted: number; open: number } };
    const spend = async (id: string) => (await (await api(operator, "GET", `/v1/slop/${id}/spend`)).json()) as Spend;
    const made = await spend(job.id);
    assert.deepEqual(made.calls.map((c) => [c.scene, c.take, c.status, c.estUsd, c.actualUsd]), [[1, 1, "succeeded", 0.6, null], [2, 1, "succeeded", 0.5, 0.42]], "a cost the provider did not report stays unknown, never 0");
    assert.deepEqual([made.totals.estimatedUsd, made.totals.actualUsd, made.totals.actualKnownFor, made.totals.open], [1.1, 0.42, "1 of 2 calls", 0]);

    // A refused redo: in the ledger at 0, and refunded once as before.
    assert.equal((await api(operator, "POST", `/v1/slop/${job.id}/scenes/1/redo`, { credits: 90, change: "FAIL now" })).status, 202);
    await studio.whenIdle();
    const refused = (await spend(job.id)).calls.find((c) => c.scene === 1 && c.take === 2);
    assert.deepEqual([refused?.take, refused?.status, refused?.actualUsd], [2, "declined", 0]);

    // A price that rose between the quote and the run: refused before anything is paid, and the credits come back.
    const late = await quoteOf("Drift", [{ image: cat.ref, prompt: "the cat naps", seconds: 6 }]);
    const made0 = generated.length;
    provider.prices = { clip: 1 };
    await api(operator, "POST", `/v1/slop/${late.id}/approve`, { credits: late.credits });
    const refusedRun = await waitForJob(operator, late.id);
    assert.equal(refusedRun.status, "failed", "a $6 call on 90 credits ($0.90) is not made");
    assert.match(refusedRun.error ?? "", /price rose to \$6\.00, more than the 90 credits approved/);
    assert.equal(generated.length, made0, "nothing was sent to the video model");
    assert.equal((await spend(late.id)).calls.length, 0, "no paid call, no ledger row");

    // With the guard on "warn", the same rise is only flagged and the run goes ahead.
    process.env.STUDIO_SPEND_GUARD = "warn";
    try {
      provider.prices = { clip: 0.1 };
      const warned = await quoteOf("Drift warn", [{ image: cat.ref, prompt: "the cat naps again", seconds: 6 }]);
      provider.prices = { clip: 1 };
      await api(operator, "POST", `/v1/slop/${warned.id}/approve`, { credits: warned.credits });
      assert.equal((await waitForJob(operator, warned.id)).status, "succeeded", "warn mode runs it");
      const drift = await spend(warned.id);
      assert.deepEqual([drift.calls[0].estUsd, drift.calls[0].drift, drift.totals.drifted], [6, true, 1], "and flags it");
    } finally {
      delete process.env.STUDIO_SPEND_GUARD;
    }

    const forbidden = await api(customer.key, "GET", `/v1/slop/${job.id}/spend`);
    assert.equal(forbidden.status, 403, "customers never see the studio's costs");
  } finally {
    provider.prices = listed;
  }
});

test("the music-video pipeline drafts and audits a board, lays out a vertical cut and drafts the post, only when on", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const dog = await upload(key, path.join(fixtures, "dog.png"));
  const beat = await upload(key, path.join(fixtures, "beat.wav"));
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Board", aspect: "16:9", song: beat.ref, scenes: [{ image: cat.ref, prompt: "wide shot of the cat on a rooftop", seconds: 6 }, { image: dog.ref, prompt: "close-up of the dog", seconds: 6 }] } })).json()) as { job: { id: string; credits: number } };
  await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits });
  assert.equal((await waitForJob(key, job.id)).status, "succeeded");
  const off = await api(key, "GET", `/v1/slop/${job.id}/board`);
  assert.deepEqual([off.status, ((await off.json()) as { error: { code: string } }).error.code], [404, "not_enabled"], "off by default");
  process.env.STUDIO_MV_PIPELINE = "on";
  try {
    type Audit = { pass: boolean; gates: { id: string; status: string }[] };
    const board = (await (await api(key, "GET", `/v1/slop/${job.id}/board`)).json()) as { shots: { id: string; t0: number; t1: number; framing: string }[]; audit: Audit };
    assert.deepEqual(board.shots.map((s) => [s.id, s.t0, s.framing]), [["s1", 0, "wide shot"], ["s2", board.shots[0].t1, "close-up"]]);
    assert.deepEqual(board.audit.gates.filter((g) => ["tile", "cuts", "todo"].includes(g.id)).map((g) => [g.id, g.status]), [["tile", "pass"], ["cuts", "pass"], ["todo", "pass"]], "the drafted board tiles the reel and cuts on the beat");
    const edited = { shots: board.shots.map((s, i) => (i === 1 ? { ...s, t0: s.t0 - 0.3 } : s)) };
    const audited = (await (await api(key, "POST", `/v1/slop/${job.id}/board/audit`, edited)).json()) as { audit: Audit };
    assert.equal(audited.audit.gates.find((g) => g.id === "tile")?.status, "fail", "an edited board that overlaps is caught");
    assert.equal((await api(key, "POST", `/v1/slop/${job.id}/board/audit`, { shots: [] })).status, 400);

    const vertical = await api(key, "POST", `/v1/slop/${job.id}/vertical`);
    assert.equal(vertical.status, 200, await vertical.clone().text());
    const made = (await vertical.json()) as { video: string; seconds: number; checks: { loudness: { pass: boolean; reason: string | null; measured: { I: number; TP: number } | null } }; aiDisclosure: { required: boolean; tools: string[] } };
    const file = path.join(dataDir, "slop", job.id, "vertical.mp4");
    const info = await probe(file);
    const v = info.streams.find((x) => x.codec_type === "video");
    assert.deepEqual([v?.width, v?.height, v?.color_primaries, v?.color_transfer, v?.color_space, v?.color_range], [1080, 1920, "bt709", "bt709", "bt709", "tv"], "1080x1920, tagged BT.709");
    assert.ok(info.streams.some((x) => x.codec_type === "audio"), "the song comes with it");
    // Laid out, not cropped: the 16:9 picture sits whole in a band across the middle over a blurred fill, so the top
    // of the frame is smooth and the middle is sharp (a crop would be sharp everywhere).
    const grey = await new Promise<Buffer>((resolve, reject) => {
      const child = spawn(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", "1", "-i", file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"]);
      const chunks: Buffer[] = [];
      child.stdout.on("data", (c: Buffer) => chunks.push(c));
      child.on("error", reject);
      child.on("close", () => resolve(Buffer.concat(chunks)));
    });
    const edges = (y0: number, y1: number) => {
      let sum = 0, n = 0;
      for (let y = y0; y < y1; y += 4) for (let x = 1; x < 1080; x += 1) { sum += Math.abs(grey[y * 1080 + x] - grey[y * 1080 + x - 1]); n += 1; }
      return sum / n;
    };
    const [top, middle] = [edges(40, 400), edges(760, 1160)];
    assert.ok(middle > top * 2, `the picture is whole in the middle over a blurred fill (edges top ${top.toFixed(2)}, middle ${middle.toFixed(2)})`);
    assert.equal((await fetch(made.video)).status, 200, "its link plays");
    // The vertical keeps the reel's master; the check reports that master's loudness truthfully (this peaky test loop
    // masters to about -16 LUFS: its true peak reaches the ceiling first; see docs/failures.md H4).
    const master = await measureLoudness(path.join(dataDir, "slop", job.id, "video.mp4"));
    const heard = made.checks.loudness.measured;
    assert.ok(master && heard && Math.abs(heard.I - master.I) < 0.5, `the vertical keeps the master's loudness (${JSON.stringify({ master, heard })})`);
    assert.equal(made.checks.loudness.pass, Math.abs(heard.I + 14) <= 1 && heard.TP <= -0.9, "the verdict follows the measurement");
    assert.deepEqual([made.aiDisclosure.required, made.aiDisclosure.tools], [true, ["I2v (fake)"]]);
    const copy = ((await (await api(key, "GET", `/v1/slop/${job.id}/copy`)).json()) as { copy: { text: string; draft: boolean } }).copy;
    assert.match(copy.text, /^Board\n\nwide shot of the cat on a rooftop\n\nMade with AI: I2v \(fake\)\.$/);
    assert.equal(copy.draft, true);
  } finally {
    delete process.env.STUDIO_MV_PIPELINE;
  }
});

test("taste: each account's own pool, a feed that never repeats, verdicts word for word, applied only once confirmed", async () => {
  const a = await newAccount();
  const b = await newAccount();
  await payForCredit(a.accountId, 1000);
  const off = await api(a.key, "GET", "/v1/taste/profile");
  assert.deepEqual([off.status, ((await off.json()) as { error: { code: string } }).error.code], [404, "not_enabled"], "off by default");
  const offPage = await fetch(`${base}/taste`);
  assert.ok(offPage.status >= 400 && !/Your taste/.test(await offPage.text()), `no feed page while off (${offPage.status})`);
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=green:size=320x320", "-frames:v", "1", path.join(fixtures, "leaf.png")]);
  process.env.STUDIO_TASTE = "on";
  try {
    const pageRes = await fetch(`${base}/taste`);
    assert.equal(pageRes.status, 200);
    assert.match(await pageRes.text(), /Your taste/, "the feed page is served when taste is on");
    const pics = await Promise.all(["cat.jpg", "dog.png", "stage.jpg", "leaf.png"].map((f) => upload(a.key, path.join(fixtures, f))));
    const [cat, dog] = pics;
    const added = (await (await api(a.key, "POST", "/v1/taste/pool", { media: pics.map((p) => p.ref) })).json()) as { added: number; pool: number };
    assert.deepEqual([added.added, added.pool], [4, 4]);
    assert.equal((await api(b.key, "POST", "/v1/taste/pool", { media: [cat.ref] })).status, 400, "another account cannot add A's pictures");

    // Four pictures make six pairs, each served once.
    const seen = new Set<string>();
    type Pair = { left: { item: string; media: string; url: string }; right: { item: string; media: string; url: string } } | null;
    let first: Pair = null;
    for (let i = 0; i < 6; i += 1) {
      const { pair } = (await (await api(a.key, "GET", "/v1/taste/feed/next")).json()) as { pair: Pair };
      assert.ok(pair, `pair ${i + 1}`);
      first ??= pair;
      const id = [pair.left.item, pair.right.item].sort().join("|");
      assert.ok(!seen.has(id), "no pair twice");
      seen.add(id);
    }
    assert.equal(((await (await api(a.key, "GET", "/v1/taste/feed/next")).json()) as { pair: Pair }).pair, null, "then the feed is done");
    assert.equal((await fetch(first?.left.url as string)).status, 200, "the page can show the pictures");

    // Account B sees none of it, and cannot pick on A's pairs.
    const bProfile = (await (await api(b.key, "GET", "/v1/taste/profile")).json()) as { pool: number; draft: unknown };
    assert.deepEqual([bProfile.pool, bProfile.draft], [0, null]);
    assert.equal(((await (await api(b.key, "GET", "/v1/taste/feed/next")).json()) as { pair: Pair }).pair, null);
    assert.equal((await api(b.key, "POST", "/v1/taste/tap", { left: first?.left.item, right: first?.right.item, pick: "left" })).status, 404);

    // A's picks favour the dog over the cat three times; a finished-reel verdict on a cat reel outweighs them.
    const catItem = (m: { media: string }) => m.media === cat.ref;
    const all = (await (await api(a.key, "GET", "/v1/taste/profile")).json()) as { ranking: { item: string; media: string }[] };
    const itemOf = (ref: string) => (all.ranking.find((r) => r.media === ref) as { item: string }).item;
    const catDog = [itemOf(cat.ref), itemOf(dog.ref)].sort();
    for (let i = 0; i < 3; i += 1) assert.equal((await api(a.key, "POST", "/v1/taste/tap", { left: catDog[0], right: catDog[1], pick: catDog[0] === itemOf(dog.ref) ? "left" : "right" })).status, 201);
    const byTaps = (await (await api(a.key, "GET", "/v1/taste/profile")).json()) as { ranking: { media: string; score: number }[] };
    assert.equal(byTaps.ranking[0].media, dog.ref, "the taps put the dog first");
    const { job } = (await (await api(a.key, "POST", "/v1/slop/quotes", { plan: { title: "Cat reel", aspect: "1:1", scenes: [{ image: cat.ref, prompt: "the cat waves", seconds: 6 }] } })).json()) as { job: { id: string } };
    const note = "  Loved it — the 🍊 light, NOT the blue one.\n";
    assert.equal((await api(a.key, "POST", "/v1/taste/verdict", { subjectKind: "reel", subjectRef: job.id, status: "confirmed", note })).status, 201);
    const byVerdict = (await (await api(a.key, "GET", "/v1/taste/profile")).json()) as { ranking: { media: string }[]; verdicts: { note: string }[]; draft: { version: number; tokens: { rules: { id: string }[] } }; confirmed: unknown };
    assert.ok(catItem(byVerdict.ranking[0]), "a verdict on a finished reel beats any number of picks");
    assert.equal(byVerdict.verdicts.at(-1)?.note, note, "the verdict is kept word for word");

    // Not applied until confirmed.
    const plan = { title: "Taste", aspect: "1:1", style: "taste", scenes: [{ image: cat.ref, prompt: "the cat bows", seconds: 6 }] };
    assert.equal(byVerdict.confirmed, null);
    const early = await api(a.key, "POST", "/v1/slop/quotes", { plan });
    assert.equal(early.status, 400, "no confirmed profile, no taste style");
    assert.equal((await api(a.key, "POST", "/v1/taste/profile", { version: byVerdict.draft.version })).status, 200);
    assert.equal((await api(b.key, "POST", "/v1/taste/profile", { version: byVerdict.draft.version })).status, 404, "B cannot confirm A's profile");
    const quoted = (await (await api(a.key, "POST", "/v1/slop/quotes", { plan })).json()) as { job: { id: string; credits: number; style: { name: string } } };
    assert.equal(quoted.job.style.name, "Your taste");
    await api(a.key, "POST", `/v1/slop/${quoted.job.id}/approve`, { credits: quoted.job.credits });
    assert.equal((await waitForJob(a.key, quoted.job.id)).status, "succeeded");
    const prompt = generated.find((g) => g.prompt.startsWith("the cat bows"))?.prompt ?? "";
    assert.match(prompt, /\nLook: .*palette #/, "the confirmed look rides on the prompt");

    // The cache of picture stats is by content: B adding the same picture reads it from the cache, into B's own pool.
    const bCat = await upload(b.key, path.join(fixtures, "cat.jpg"));
    const bAdded = (await (await api(b.key, "POST", "/v1/taste/pool", { media: [bCat.ref] })).json()) as { cachedStats: number; pool: number };
    assert.deepEqual([bAdded.cachedStats, bAdded.pool], [1, 1]);
  } finally {
    delete process.env.STUDIO_TASTE;
  }
});

test("gpu: off by default, nothing answers", async () => {
  const { key } = await newAccount();
  assert.equal((await api(key, "POST", "/v1/gpu/pair-codes")).status, 404);
  assert.equal((await api(null, "POST", "/v1/gpu/hello", { code: "x", name: "pc" })).status, 404);
});

/** Turns the GPU worker on for one test. */
async function withGpu(fn: () => Promise<void>) {
  process.env.STUDIO_GPU = "on";
  try {
    await fn();
  } finally {
    delete process.env.STUDIO_GPU;
  }
}
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
async function pairWorker(key: string, name = "home pc") {
  const { code } = (await (await api(key, "POST", "/v1/gpu/pair-codes")).json()) as { code: string };
  const res = await api(null, "POST", "/v1/gpu/hello", { code, name });
  assert.equal(res.status, 201, await res.clone().text());
  return { code, ...((await res.json()) as { workerId: string; token: string }) };
}

test("gpu pairing: a code works once and expires, tokens are hashed at rest, and the 31st wrong code is refused", () => withGpu(async () => {
  const { key } = await newAccount();
  const worker = await pairWorker(key);
  let bad = 0;
  const again = await api(null, "POST", "/v1/gpu/hello", { code: worker.code, name: "second" });
  bad += 1;
  assert.equal(again.status, 401, "a pairing code is single use");
  const { code } = (await (await api(key, "POST", "/v1/gpu/pair-codes")).json()) as { code: string };
  studio.db.prepare("UPDATE gpu_pair_codes SET expires_at = ? WHERE code_hash = ?").run(new Date(Date.now() - 1000).toISOString(), sha(code));
  assert.equal((await api(null, "POST", "/v1/gpu/hello", { code, name: "late" })).status, 401, "an expired code is refused");
  bad += 1;

  const stored = studio.db.prepare("SELECT token_hash FROM gpu_workers WHERE id = ?").get(worker.workerId) as { token_hash: string };
  const secret = worker.token.split(".")[1];
  assert.equal(stored.token_hash, sha(secret), "the token is stored as its sha256 only");
  assert.ok(!JSON.stringify(studio.db.prepare("SELECT * FROM gpu_workers").all()).includes(secret) && !JSON.stringify(studio.db.prepare("SELECT * FROM gpu_pair_codes").all()).includes(code), "no secret or code in clear");

  assert.equal((await api(worker.token, "POST", "/v1/gpu/next")).status, 200, "the worker's own token works");
  assert.equal((await api(`${worker.workerId}.${"A".repeat(43)}`, "POST", "/v1/gpu/next")).status, 401, "a wrong token is refused");
  assert.equal((await api(key, "POST", "/v1/gpu/next")).status, 401, "an API key is not a worker token");
  assert.equal((await api(worker.token, "GET", "/v1/media")).status, 401, "a worker token opens nothing outside /v1/gpu");

  for (;;) {
    const res = await api(null, "POST", "/v1/gpu/hello", { code: `wrong${bad}`, name: "guess" });
    if (res.status === 429) break;
    assert.equal(res.status, 401);
    bad += 1;
    assert.ok(bad <= 30, "refused by the 31st try");
  }
  assert.equal(bad, 30, "30 wrong codes a minute, then 429");
  const locked = await pairWorker(key).catch((e: Error) => e);
  assert.ok(locked instanceof Error, "while locked out, even a right code waits");
  // This test's wrong tries came from the shared test address; clear them for the tests after it.
  studio.db.prepare("DELETE FROM gpu_bad_codes").run();
}));

test("gpu jobs: a worker claims only its owner's jobs, leases run out, outputs are checked, tokens rotate and revoke", () => withGpu(async () => {
  const a = await newAccount();
  const b = await newAccount();
  const [wa, wa2, wb] = [await pairWorker(a.key, "a1"), await pairWorker(a.key, "a2"), await pairWorker(b.key, "b1")];
  const next = async (token: string) => ((await (await api(token, "POST", "/v1/gpu/next")).json()) as { job: { id: string; task: string; outputs: string[] } | null }).job;
  const id = enqueue(studio.db, a.accountId, "align_lyrics", [{ name: "song.wav", url: "https://example.test/x", sha256: "0".repeat(64) }], { language: "en" });
  assert.equal(await next(wb.token), null, "B's worker never sees A's jobs");
  const onlyDepth = ((await (await api(wa.token, "POST", "/v1/gpu/next?tasks=depth")).json()) as { job: unknown }).job;
  assert.equal(onlyDepth, null, "a worker gets only the tasks it says it can do");
  const job = await next(wa.token);
  assert.deepEqual([job?.id, job?.task, job?.outputs], [id, "align_lyrics", ["words.json"]]);
  assert.equal(await next(wa2.token), null, "a claimed job is not handed out twice");
  studio.db.prepare("UPDATE gpu_jobs SET lease_until = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), id);
  assert.equal((await next(wa2.token))?.id, id, "a lapsed lease goes back to the queue");

  const put = (token: string, name: string, body: Buffer, digest = sha(body)) => fetch(`${base}/v1/gpu/jobs/${id}/out/${name}`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "x-sha256": digest }, body: new Uint8Array(body) });
  const words = Buffer.from(JSON.stringify([{ word: "hey", start: 0.1, end: 0.4 }]));
  assert.equal((await put(wa.token, "words.json", words)).status, 409, "the first worker lost the lease");
  assert.equal((await put(wa2.token, "run.sh", words)).status, 400, "only the task's own outputs");
  assert.equal((await put(wa2.token, "words.json", words, "f".repeat(64))).status, 400, "a sha256 that does not match is refused");
  assert.equal((await put(wa2.token, "words.json", Buffer.from("{\"not\": \"words\"}"))).status, 400, "an output must be what its name says");
  assert.equal((await put(wa2.token, "words.json", Buffer.alloc(33 * 1024 * 1024 + 1, 32))).status, 413, "outputs are capped at 33 MiB");
  assert.equal((await api(wa2.token, "POST", `/v1/gpu/jobs/${id}/done`, { ok: true })).status, 409, "done needs every output");
  assert.equal((await put(wa2.token, "words.json", words)).status, 201);
  assert.equal((await api(wa2.token, "POST", `/v1/gpu/jobs/${id}/done`, { ok: true })).status, 200);
  assert.equal((studio.db.prepare("SELECT state FROM gpu_jobs WHERE id = ?").get(id) as { state: string }).state, "done");

  const rotated = (await (await api(wa.token, "POST", "/v1/gpu/rotate")).json()) as { token: string };
  assert.equal((await api(wa.token, "POST", "/v1/gpu/next")).status, 401, "the old token stops at once");
  assert.equal((await api(rotated.token, "POST", "/v1/gpu/next")).status, 200);
  assert.equal((await api(b.key, "DELETE", `/v1/gpu/workers/${wa.workerId}`)).status, 404, "B cannot revoke A's worker");
  assert.equal((await api(a.key, "DELETE", `/v1/gpu/workers/${wa.workerId}`)).status, 200);
  assert.equal((await api(rotated.token, "POST", "/v1/gpu/next")).status, 401, "a revoked worker is locked out");
  const status = (await (await api(a.key, "GET", "/v1/gpu/status")).json()) as { workers: { id: string; revoked: boolean }[]; jobs: Record<string, number> };
  assert.deepEqual(status.workers.map((w) => w.revoked), [true, false]);
  assert.ok(!JSON.stringify(status).includes(rotated.token.split(".")[1]), "status shows no token");
}));

test("gpu or cpu: the CPU does the work when no worker is live, or when the worker does not finish in time", () => withGpu(async () => {
  const { key, accountId } = await newAccount();
  const cpu = async () => "cpu result";
  const fromGpu = async (folder: string) => `gpu result from ${readdirSync(folder).join(",")}`;
  const input = [{ name: "song.wav", url: "https://example.test/x", sha256: "0".repeat(64) }];
  assert.deepEqual(await gpuOrCpu(studio.db, dataDir, accountId, "align_lyrics", input, {}, fromGpu, cpu, { timeoutMs: 200, pollMs: 20 }), { via: "cpu", result: "cpu result" }, "no worker: straight to the CPU");
  const worker = await pairWorker(key);
  const started = Date.now();
  const slow = await gpuOrCpu(studio.db, dataDir, accountId, "align_lyrics", input, {}, fromGpu, cpu, { timeoutMs: 300, pollMs: 20 });
  const waited = Date.now() - started;
  assert.equal(slow.via, "cpu", "a worker that does not finish in time is not waited for");
  assert.ok(waited >= 280 && waited < 1000, `it gave up after its 300 ms timeout (${waited} ms)`);
  assert.equal((studio.db.prepare("SELECT state FROM gpu_jobs WHERE owner = ? ORDER BY created_at DESC LIMIT 1").get(accountId) as { state: string }).state, "expired");
  // A worker that does the job in time.
  const run = gpuOrCpu(studio.db, dataDir, accountId, "align_lyrics", input, {}, fromGpu, cpu, { timeoutMs: 5000, pollMs: 20 });
  let job: { id: string } | null = null;
  for (let i = 0; i < 50 && !job; i += 1) {
    job = ((await (await api(worker.token, "POST", "/v1/gpu/next")).json()) as { job: { id: string } | null }).job;
    if (!job) await new Promise((r) => setTimeout(r, 20));
  }
  assert.ok(job, "the worker got the job");
  const words = Buffer.from(JSON.stringify([{ word: "hey", start: 0.1, end: 0.4 }]));
  await fetch(`${base}/v1/gpu/jobs/${job.id}/out/words.json`, { method: "PUT", headers: { authorization: `Bearer ${worker.token}`, "x-sha256": sha(words) }, body: new Uint8Array(words) });
  await api(worker.token, "POST", `/v1/gpu/jobs/${job.id}/done`, { ok: true });
  assert.deepEqual(await run, { via: "gpu", result: "gpu result from words.json" });
}));

const workerDir = path.join(import.meta.dirname, "..", "python", "gpu_worker");
/** Runs python3 with the GPU worker package on its path; resolves with its exit code and output. */
function python(args: string[], env: Record<string, string>): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", args, { env: { ...process.env, PYTHONPATH: workerDir, ...env } });
    let out = "";
    child.stdout.on("data", (c) => { out += c; });
    child.stderr.on("data", (c) => { out += c; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out }));
  });
}

test("the GPU worker program's own tests pass", async () => {
  const { code, out } = await python(["-m", "unittest", "discover", "-s", path.join(workerDir, "tests"), "-t", workerDir], {});
  assert.equal(code, 0, out);
  assert.match(out, /Ran [1-9]\d* tests/, "it ran some tests");
});

test("the GPU worker program pairs with its code, takes a song's lyrics job, and the studio keeps the words", () => withGpu(async () => {
  process.env.STUDIO_GPU_TIMEOUT_MS = "30000";
  const home = await mkdtemp(path.join(os.tmpdir(), "gpu-worker-home-"));
  try {
    const { key } = await newAccount();
    const { code } = (await (await api(key, "POST", "/v1/gpu/pair-codes")).json()) as { code: string };
    const paired = await python(["-m", "slopacc_gpu_worker", "pair", "--studio", base, "--code", code, "--name", "test box"], { SLOPACC_GPU_WORKER_HOME: home });
    assert.equal(paired.code, 0, paired.out);
    assert.equal(statSync(path.join(home, "config.json")).mode & 0o777, 0o600, "the pairing is readable only by its owner");
    assert.equal((await python(["-m", "slopacc_gpu_worker", "pair", "--studio", base, "--code", code], { SLOPACC_GPU_WORKER_HOME: home })).code, 1, "the code was single use");

    // The song arrives; its lyrics go to the worker (whisper itself stands in as a handler given through run_once).
    const song = await upload(key, path.join(fixtures, "beat.wav"));
    const worker = await python(["-c", [
      "import json, sys",
      "from slopacc_gpu_worker import config",
      "from slopacc_gpu_worker.client import Studio",
      "from slopacc_gpu_worker.worker import run_once",
      "saved = config.load()",
      "def whisper(inputs, params):",
      "    assert open(inputs['song.wav'], 'rb').read(4) == b'RIFF'",
      "    return {'words.json': json.dumps([{'word': 'hey', 'start': 0.5, 'end': 0.9}]).encode()}",
      "result = run_once(Studio(saved['studio'], saved['token']), {'whisper_words': whisper}, wait=20)",
      "print('RESULT', result)",
      "sys.exit(0 if result else 1)",
    ].join("\n")], { SLOPACC_GPU_WORKER_HOME: home });
    assert.equal(worker.code, 0, worker.out);
    await lyricsIdle();
    assert.deepEqual(cachedLyrics(dataDir, song.ref.slice(6)), [{ text: "hey", start: 0.5, end: 0.9 }], "the worker's words are the song's lyrics");
  } finally {
    delete process.env.STUDIO_GPU_TIMEOUT_MS;
    await rm(home, { recursive: true, force: true });
  }
}));

test("the studio serves no script or archive to run: no route hands out .sh, .ps1 or .zip", async () => {
  const sources = readdirSync(path.join(import.meta.dirname, "..", "server")).filter((f) => f.endsWith(".ts"));
  for (const file of sources) {
    const code = await readFile(path.join(import.meta.dirname, "..", "server", file), "utf8");
    // The only mention allowed is the guard that refuses them.
    const mentions = code.split("\n").filter((line) => /\.(sh|ps1|zip)\b/.test(line) && !line.includes("Never a script or an archive") && !/\.test\(parts\[1\]\)/.test(line));
    assert.deepEqual(mentions, [], `${file} mentions a script or archive`);
  }
  await withGpu(async () => {
    for (const name of ["install.sh", "worker.ps1", "worker.zip"]) {
      const res = await fetch(`${base}/v1/gpu/${name}`);
      assert.ok(res.status === 401 || res.status === 404, `${name}: ${res.status}`);
      assert.notEqual(res.headers.get("content-type"), "application/x-sh");
    }
  });
});

test("taste: a channel from Are.na, public or with the person's own key, only from Are.na's image hosts", async () => {
  const a = await newAccount();
  const b = await newAccount();
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=green:size=320x320", "-frames:v", "1", path.join(fixtures, "leaf.png")]);
  process.env.STUDIO_TASTE = "on";
  try {
    const imported = await api(a.key, "POST", "/v1/taste/arena/import", { channel: "https://www.are.na/someone/orange-things" });
    assert.equal(imported.status, 201, await imported.clone().text());
    const result = (await imported.json()) as { channel: string; found: number; added: number; skipped: number; pool: number };
    assert.deepEqual([result.channel, result.found, result.added, result.skipped, result.pool], ["orange-things", 3, 1, 2, 1], "three image blocks: one kept, the foreign host and the off-site redirect skipped");
    assert.equal(arenaCalls.at(-1)?.auth, null, "a public channel is read with no key");
    assert.deepEqual(forbidden, [], "nothing was fetched from outside Are.na's image hosts");
    const media = ((await (await api(a.key, "GET", "/v1/media")).json()) as { media: { source: string; kind: string }[] }).media;
    assert.ok(media.some((m) => m.source === "arena:orange-things" && m.kind === "image"), "the picture is in A's library");

    const locked = await api(a.key, "POST", "/v1/taste/arena/import", { channel: "secret-board" });
    assert.deepEqual([locked.status, ((await locked.json()) as { error: { code: string } }).error.code], [403, "arena_private"]);
    const token = "arena-test-token-123";
    assert.equal((await api(a.key, "PUT", "/v1/taste/arena", { token })).status, 200);
    const profile = await (await api(a.key, "GET", "/v1/taste/profile")).text();
    assert.ok(profile.includes('"arena":{"connected":true}') && !profile.includes(token), "connected, and the key is never shown back");
    assert.ok(!JSON.stringify(studio.db.prepare("SELECT * FROM taste_arena").all()).includes(token), "the key is stored encrypted");
    const privateImport = (await (await api(a.key, "POST", "/v1/taste/arena/import", { channel: "secret-board" })).json()) as { added: number; pool: number };
    assert.deepEqual([privateImport.added, privateImport.pool], [1, 2]);
    assert.equal(arenaCalls.at(-1)?.auth, `Bearer ${token}`, "a private channel is read with the person's own key");

    // B never uses A's key.
    const other = await api(b.key, "POST", "/v1/taste/arena/import", { channel: "secret-board" });
    assert.equal(other.status, 403, "another account's import does not get A's key");
    assert.equal(((await (await api(b.key, "GET", "/v1/taste/profile")).json()) as { arena: { connected: boolean } }).arena.connected, false);

    assert.equal((await api(a.key, "DELETE", "/v1/taste/arena")).status, 200);
    assert.equal((await api(a.key, "POST", "/v1/taste/arena/import", { channel: "secret-board" })).status, 403, "a removed key is gone");
    assert.equal((await api(a.key, "POST", "/v1/taste/arena/import", { channel: "https://evil.example/x/y" })).status, 400, "only Are.na links");
  } finally {
    delete process.env.STUDIO_TASTE;
  }
});

test("an expired quote cannot be approved", async () => {
  const { key, accountId } = await newAccount();
  await payForCredit(accountId, 1000);
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const { job } = (await (await api(key, "POST", "/v1/slop/quotes", { plan: { title: "Late", aspect: "16:9", scenes: [{ image: cat.ref, prompt: "the cat naps", seconds: 6 }] } })).json()) as { job: { id: string; credits: number } };
  studio.db.prepare("UPDATE slop_jobs SET quote_expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), job.id);
  assert.equal((await api(key, "POST", `/v1/slop/${job.id}/approve`, { credits: job.credits })).status, 410);
  assert.equal((await snapshot(key)).credits.balance, 1000);
});

test("chat waits for credit, then the director can quote but never spend", async () => {
  const { key, accountId } = await newAccount();
  const cat = await upload(key, path.join(fixtures, "cat.jpg"));
  const turn = { messages: [{ role: "user", text: "make my cat a rock star, just go", attachments: [cat.ref] }] };
  const locked = await api(key, "POST", "/v1/chat", turn);
  assert.equal(locked.status, 402);
  assert.equal(((await locked.json()) as { error: { code: string } }).error.code, "chat_needs_credit");
  assert.equal((await snapshot(key)).chat.available, false);

  await payForCredit(accountId, 1000);
  script = [
    () => reply([{ type: "tool_use", id: "tu_1", name: "quote_reel", input: { title: "Rock Cat", aspect: "9:16", song: null, scenes: [{ image: cat.ref, prompt: "the cat shreds a guitar on stage, camera pushes in", seconds: 6 }] } }], "tool_use"),
    () => reply([{ type: "text", text: "Your quote is ready: press Approve." }], "end_turn"),
  ];
  chatRequests.length = 0;
  const res = await api(key, "POST", "/v1/chat", turn);
  assert.equal(res.status, 200, await res.clone().text());
  const body = (await res.json()) as { reply: string; quote: { status: string; credits: number } | null };
  assert.equal(body.reply, "Your quote is ready: press Approve.");
  assert.equal(body.quote?.status, "quoted");
  assert.equal(body.quote?.credits, 150);
  assert.equal((await snapshot(key)).credits.balance, 1000, "the director's quote spends nothing");

  const first = chatRequests[0];
  assert.deepEqual(first.tools?.map((t) => (t as { name: string }).name).sort(), ["list_library", "plan_from_video", "plan_reel", "quote_reel", "recast_video", "view_pictures"], "no tool can approve or spend");
  const content = first.messages[0].content as { type: string }[];
  assert.ok(content.some((b) => b.type === "image"), "the attached picture is shown to the model");
  const second = chatRequests[1].messages.at(-1)?.content as { type: string; is_error?: boolean }[];
  assert.equal(second[0].type, "tool_result");
  assert.notEqual(second[0].is_error, true);
});

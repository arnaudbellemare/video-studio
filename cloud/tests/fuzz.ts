// Red-team fuzzing of the Worker API through the same harness the other tests use (Miniflare, real D1 and R2, a
// fake for every outbound service, so nothing paid or remote is ever called). Seeded, so a failure reproduces:
//
//   cd cloud && npm run build && FUZZ_SEED=<seed> node --test --test-force-exit tests/fuzz.ts
//
// Not part of `npm test` (the name has no .test): one run sends about 18,000 requests, and the local runtime it
// uses grows to several hundred MB, so on a machine short of memory it can die mid-run; every later case then fails
// with "fetch failed", which is the machine, not a finding. There, run it in parts, each with a fresh runtime:
//
//   node --test --test-force-exit --test-name-pattern="^(auth matrix|methods|route fuzz|cross-tenant|mcp|uploads|files)" tests/fuzz.ts
//   node --test --test-force-exit --test-name-pattern="^(money|stripe|caps|bodies|sign-in|google|upstream)" tests/fuzz.ts
//   node --test --test-force-exit --test-name-pattern="^(F|ledger)" tests/fuzz.ts
//
// FUZZ_SCALE=2 doubles the number of random cases. Every response of every case goes through inspect(): no 5xx
// (a 5xx is a finding unless the case deliberately breaks the upstream), a JSON error with a code on every non-2xx,
// no stack traces or secrets in a body, nothing of another person's in a person's answer, and each wrong method
// or credential refused. The ledger invariants (no negative balance, nothing paid twice, every approval charged
// exactly once) are checked after every money case and once more at the end.
//
// Findings are collected (not thrown on the first), de-duplicated by route shape + status + code, written to
// /private/tmp/claude-501/fuzz/findings.json, and a test fails if it produced one that is not in KNOWN.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { mp4, png, startWorker, wav } from "./harness.ts";

const SEED = Number(process.env.FUZZ_SEED ?? 20261018);
const SCALE = Number(process.env.FUZZ_SCALE ?? 1);
const OUT = "/private/tmp/claude-501/fuzz";
console.log(`[fuzz] seed=${SEED} scale=${SCALE}  rerun: FUZZ_SEED=${SEED} FUZZ_SCALE=${SCALE} node --test --test-force-exit tests/fuzz.ts`);

// ---------------------------------------------------------------------------------------------------------------
// A small seeded PRNG, one stream per test (so running one test alone gives the same cases as the whole file).
// ---------------------------------------------------------------------------------------------------------------
function makeRng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    chance: (p: number) => next() < p,
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
  };
}
type Rng = ReturnType<typeof makeRng>;
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const rngFor = (name: string) => makeRng((SEED ^ hash(name)) >>> 0);

// ---------------------------------------------------------------------------------------------------------------
// JSON built by hand, so a body can carry what JSON.stringify refuses to write (1e999, -0, lone surrogates, depth).
// ---------------------------------------------------------------------------------------------------------------
class Raw { text: string; constructor(text: string) { this.text = text; } }
const ser = (v: unknown): string =>
  v instanceof Raw ? v.text
  : Array.isArray(v) ? `[${v.map(ser).join(",")}]`
  : v && typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}:${ser(x)}`).join(",")}}`
  : (JSON.stringify(v) ?? "null");

const HOSTILE: unknown[] = [
  null, true, false, 0, -1, 1, 0.5, 1.5, 2 ** 31, 2 ** 32, 2 ** 53, -(2 ** 53), 3, 7, 100, 99, 101,
  new Raw("-0"), new Raw("1e308"), new Raw("-1e308"), new Raw("1e999"), new Raw("-1e999"), new Raw("1e-999"), new Raw("9007199254740993"), new Raw("0.1"), new Raw("4.9e-324"), new Raw("100.00000000000001"), new Raw("99.99999999999999"),
  "", " ", "0", "-1", "NaN", "Infinity", "-Infinity", "1e999", "100", "5", "true", "null", "undefined", "[object Object]", "__proto__", "constructor", "toString", "hasOwnProperty",
  "A".repeat(300), "A".repeat(5000), "é".repeat(2000), "\u0000", "a\u0000b", "‮evil‬", "​﻿", "😀👩‍👩‍👧🏳️‍🌈", "\ud83d" /* lone surrogate, as JSON text below */,
  "../../../etc/passwd", "..\\..\\windows", "%2e%2e%2f%2e%2e%2f", "%00", "..%2fadmin", "/v1/admin/usage", "file:///etc/passwd", "http://169.254.169.254/latest/meta-data/", "https://localhost/", "javascript:alert(1)",
  "'; DROP TABLE credit_events;--", "' OR '1'='1", "\" OR \"\"=\"", "%' OR 1=1 --", "${7*7}", "{{7*7}}", "<script>alert(1)</script>", "\\", "\n\r\n", "\t",
  "slp_00000000000000000000", "media:med_0000000000000000", "med_0000000000000000", "media:", "ref_00", "acct_00",
  [], [null], [[]], [0], ["a"], [1, 2, 3], new Array(300).fill(1), {}, { a: 1 }, { "": "" }, { length: 5 }, { toString: "x" },
  new Raw('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}'),
  new Raw('"\\ud800"'), new Raw('"\\u0000\\u001f"'), new Raw("[".repeat(400) + "]".repeat(400)), new Raw("{\"a\":".repeat(200) + "1" + "}".repeat(200)), new Raw("[".repeat(5000) + "]".repeat(5000)),
];
const wavN = (n: number) => (n >= 16 ? wav(n) : new Uint8Array(n).fill(82));
/** A real 16 kHz mono 16-bit WAV of `seconds`, as a lyrics piece must be. */
function pcmWav(seconds: number): Uint8Array {
  const n = Math.round(seconds * 16_000);
  const out = new Uint8Array(44 + n * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, t: string) => out.set(new TextEncoder().encode(t), at);
  tag(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); tag(8, "WAVE"); tag(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16_000, true); v.setUint32(28, 32_000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); tag(36, "data"); v.setUint32(40, n * 2, true);
  return out;
}
const hostile = (r: Rng): unknown => { const v = r.pick(HOSTILE); return v === "\ud83d" ? new Raw('"\\ud83d"') : v; };

/** Path segments that stay hostile after URL parsing (some of them are normalised by the client; the rest arrive as sent). */
const HOSTILE_SEGMENTS = ["..", "%2e%2e", "%2e%2e%2fadmin", "a%2Fb", "%2F", "%5C", "%00", "%", "%zz", "%E0%A4%A", "undefined", "null", "-1", "0", "1e3", "0x10", "NaN", "99999999999999999999", "slp_" + "0".repeat(20), "slp_" + "0".repeat(21), "SLP_" + "A".repeat(20), "med_" + "0".repeat(16), "media:med_" + "0".repeat(16), "media%3Amed_" + "0".repeat(16), "x".repeat(2000), encodeURIComponent("😀"), encodeURIComponent("‮"), "%20", "+", ";", "%3Bx", "*", "$(id)", "a.b", ".hidden", "~", "%7E", "%252e%252e"];

// ---------------------------------------------------------------------------------------------------------------
// Mutation: change one to three places in a valid body (replace, delete, add), or break the JSON itself.
// ---------------------------------------------------------------------------------------------------------------
function allPaths(v: unknown, prefix: (string | number)[] = [], out: (string | number)[][] = []): (string | number)[][] {
  out.push(prefix);
  if (Array.isArray(v)) v.forEach((x, i) => allPaths(x, [...prefix, i], out));
  else if (v && typeof v === "object" && !(v instanceof Raw)) for (const k of Object.keys(v)) allPaths((v as Record<string, unknown>)[k], [...prefix, k], out);
  return out;
}
function setAt(root: any, at: (string | number)[], make: (old: unknown) => unknown, remove = false): unknown {
  if (!at.length) return make(root);
  const parent = at.slice(0, -1).reduce((o, k) => o?.[k], root);
  const last = at[at.length - 1];
  if (parent === undefined || parent === null || typeof parent !== "object") return root;
  if (remove) { if (Array.isArray(parent)) parent.splice(Number(last), 1); else delete parent[last]; }
  else parent[last] = make(parent[last]);
  return root;
}
function mutate(r: Rng, base: unknown): string {
  if (base === undefined) return ser(hostile(r));
  const roll = r.next();
  if (roll < 0.06) return ser(hostile(r));
  const text = ser(base);
  if (roll < 0.1) {
    const cuts = [() => text.slice(0, r.int(0, text.length)), () => text + ",", () => text.replace(/"/g, "'"), () => text + text, () => `﻿${text}`, () => text.replace(/:/, ""), () => `[${text}]`, () => `"${text.replace(/"/g, '\\"')}"`, () => text.replace(/\{/, "{,")];
    return r.pick(cuts)();
  }
  let copy: unknown = structuredClone(base);
  for (let n = r.int(1, 3); n > 0; n -= 1) {
    const at = r.pick(allPaths(copy));
    const how = r.next();
    if (how < 0.5) copy = setAt(copy, at, () => hostile(r));
    else if (how < 0.7 && at.length) copy = setAt(copy, at, () => undefined, true);
    else if (how < 0.85) copy = setAt(copy, at, (old) => (old && typeof old === "object" && !Array.isArray(old) ? { ...(old as object), [r.pick(["extra", "__proto__", "credits", "account", "key", "role", "admin", "operator", "id"])]: hostile(r) } : old));
    else copy = setAt(copy, at, (old) => (Array.isArray(old) ? [...old, ...old, ...old] : old));
  }
  return ser(copy);
}

// ---------------------------------------------------------------------------------------------------------------
// The upstream: a fake OpenRouter / Stripe / Are.na / image host. It misbehaves sometimes, from its own stream.
// ---------------------------------------------------------------------------------------------------------------
const UP = makeRng(SEED ^ 0xfeed);
const outbound: { host: string; path: string; auth: string | null }[] = [];
const hits = { transcribe: 0 };
const upstream = { videoMode: "ok" as "ok" | "noid" | "evilpoll" | "html" | "chunked", breakChat: false, breakVideo: false, chatCostUsd: 0.001, wildChat: true };
let jobs = 0;
const VIDEO_LISTING = { data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] };
const sse = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;

async function fakeUpstream(request: Request): Promise<Response> {
  const url = new URL(request.url);
  outbound.push({ host: url.host, path: url.pathname, auth: request.headers.get("authorization") });
  // Always drain the request body: an unread body wedges Miniflare's outbound channel for the next caller.
  const bodyText = request.method === "GET" || request.method === "HEAD" ? "" : await request.text().catch(() => "");
  if (url.hostname === "openrouter.test") {
    if (url.pathname === "/api/v1/videos/models") return Response.json(VIDEO_LISTING);
    if (url.pathname === "/api/v1/chat/completions") {
      const body = (() => { try { return JSON.parse(bodyText) as Record<string, any>; } catch { return {}; } })();
      if (upstream.breakChat) return Response.json({ error: { message: "upstream exploded" } }, { status: 500 });
      if (body.stream) {
        const half = btoa(String.fromCharCode(...new Uint8Array(24_000)));
        return new Response(": ok\n\n" + sse({ choices: [{ delta: { audio: { data: half, transcript: "Hey" } } }] }) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
      }
      const director = Array.isArray(body.tools);
      if (!director) return Response.json({ choices: [{ message: { content: UP.chance(0.05) ? "PUBLIC_FIGURE" : "a young man with curly hair in a green hoodie." } }] });
      const lastRole = body.messages?.at(-1)?.role;
      const roll = upstream.wildChat ? UP.next() : 0.9;
      const usage = { prompt_tokens: 100, completion_tokens: 20, cost: upstream.chatCostUsd };
      if (roll < 0.12) return Response.json({ id: "x", choices: [] });
      if (roll < 0.17) return new Response("not json", { status: 200 });
      if (roll < 0.21) return Response.json({ choices: [{ finish_reason: "content_filter", message: { role: "assistant", content: null } }], usage });
      if (roll < 0.25) return Response.json({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: "ok" } }], usage: { prompt_tokens: -5, completion_tokens: "x", cost: UP.pick([-3, 1e9, "0.5", null, 0]) } });
      if (roll < 0.5 && lastRole !== "tool") {
        const names = ["list_library", "list_reels", "list_scenes", "list_styles", "view_pictures", "plan_reel", "quote_reel", "restyle_video", "recast_video", "nope", "", "__proto__"];
        const calls = Array.from({ length: UP.int(1, 3) }, (_, i) => ({ id: `call_${i}`, type: "function", function: { name: UP.pick(names), arguments: UP.pick([ser(hostile(UP)), ser({ refs: [hostile(UP)], plan: hostile(UP), scenes: hostile(UP), video: hostile(UP), song: hostile(UP), cast: hostile(UP), title: hostile(UP), aspect: hostile(UP) }), "{", "[]", "null", ""]) } }));
        return Response.json({ choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: calls } }], usage });
      }
      return Response.json({ id: "gen-chat", choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Done." } }], usage });
    }
    if (url.pathname === "/api/v1/audio/transcriptions") { hits.transcribe += 1; await new Promise((r) => setTimeout(r, 30)); return Response.json({ text: "hey you", words: [{ word: "hey", start: 1, end: 1.4 }], usage: { cost: 0.01 } }); }
    if (false) return Response.json({ text: "hey you", words: [{ word: "hey", start: 1, end: 1.4 }], usage: { cost: 0.01 } });
    if (url.pathname === "/api/v1/videos" && request.method === "POST") {
      if (upstream.breakVideo) return Response.json({ error: { message: "busy" } }, { status: 503 });
      if (upstream.videoMode === "noid") return Response.json({ nothing: true }, { status: 202 });
      if (upstream.videoMode === "evilpoll") return Response.json({ id: "gen-evil", polling_url: "https://evil.test/steal", status: "pending" }, { status: 202 });
      if (upstream.videoMode === "html") return new Response("<html>gateway</html>", { status: 202, headers: { "content-type": "text/html" } });
      const id = `gen-${++jobs}`;
      return Response.json({ id, polling_url: `/api/v1/videos/${id}`, status: "pending" }, { status: 202 });
    }
    const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
    if (job?.[2]) return UP.chance(0.2) ? new Response("not a video", { status: 200, headers: { "content-length": "11" } }) : new Response(mp4(3000), { headers: { "content-type": "video/mp4", "content-length": String(mp4(3000).length) } });
    if (job && upstream.videoMode === "chunked") return Response.json({ id: job[1], status: "completed", unsigned_urls: ["https://evil.test/clip.mp4"], usage: { cost: 0.13 } });
    if (job) return Response.json(UP.pick([{ id: job[1], status: "completed", usage: { cost: 0.13 } }, { id: job[1], status: "in_progress" }, { id: job[1], status: "failed", error: "content blocked" }, { id: job[1] }, { id: job[1], status: "completed", usage: { cost: "free" }, unsigned_urls: ["https://evil.test/clip.mp4"] }]));
    if (url.pathname === "/api/v1/key") return Response.json({ data: { usage: 1.5 } });
  }
  if (url.hostname === "stripe.test") {
    if (url.pathname === "/v1/checkout/sessions" && request.method === "POST") {
      const id = `cs_test_${++sessionsMade}`;
      return Response.json({ id, url: `https://checkout.stripe.test/${id}`, payment_status: "unpaid" });
    }
    const charge = /^\/v1\/charges\/(ch_\w+)$/.exec(url.pathname);
    if (charge) return Response.json({ id: charge[1], payment_intent: `pi_for_${charge[1]}` });
    return Response.json({ error: { message: "no such" } }, { status: 404 });
  }
  if (url.hostname === "api.are.na") return Response.json({ contents: [{ type: "Image", title: "x", image: { original: { url: "https://images.are.na/a.png" } } }, { type: "Image", image: { original: { url: "http://169.254.169.254/x.png" } } }, null, 7, { type: "Image" }] });
  if (url.hostname === "images.are.na" || url.hostname === "img.test") return new Response(png(), { headers: { "content-type": "image/png", "content-length": String(png().length) } });
  if (url.hostname === "loop.test") return new Response(null, { status: 302, headers: { location: "https://loop.test/again" } });
  if (url.hostname === "evil.test") {
    if (url.pathname === "/clip.mp4") return new Response(new ReadableStream({ start(c) { c.enqueue(mp4(3000)); c.close(); } }), { headers: { "content-type": "video/mp4" } }); // a storage host answering chunked, with no Content-Length
    return new Response("evil", { status: 200 });
  }
  return new Response("unexpected", { status: 404 });
}
let sessionsMade = 0;

// ---------------------------------------------------------------------------------------------------------------
// The Worker, and the people in it.
// ---------------------------------------------------------------------------------------------------------------
let w: Awaited<ReturnType<typeof startWorker>>;
type Person = { label: string; email: string; key: string; account: string; image: string; photo: string; song: string; video: string; quoted: string; approved: string; refId: string; upload: string; fileUrl: string; markers: string[] };
let people: Person[] = [];
let victim: Person;
let boss: { key: string; account: string };
let broke: { key: string; account: string; email: string };
const ctx = { rights: "", profile: undefined as unknown, templates: [] as string[], looks: new Uint8Array(), keys: new Set<string>() };

const callJson = async (method: string, route: string, key: string, body?: unknown) => {
  const r = await hit(method, route, { key, body: body === undefined ? undefined : ser(body), track: false });
  return { status: r.status, body: r.json as Record<string, any> };
};

async function makePerson(label: string, credits = 100_000): Promise<Person> {
  const email = `${label}@fuzz.example.com`;
  const key = await w.signIn(email);
  ctx.keys.add(key);
  await callJson("POST", "/v1/rights", key, { version: ctx.rights });
  if (credits) assert.equal((await w.operator("POST", "/v1/admin/grant", { email, credits, ref: `seed-${label}` })).status, 200);
  const account = (await callJson("GET", "/v1/studio", key)).body.account.id as string;
  const up = async (name: string, bytes: Uint8Array) => { const r = await w.upload(key, name, bytes); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.ref as string; };
  const image = await up(`F-${label}.png`, png());
  const photo = await up(`P-${label}.png`, new Uint8Array(ctx.looks));
  const song = await up(`S-${label}.wav`, wav(8000));
  const video = await up(`V-${label}.mp4`, mp4(6000));
  const plan = (title: string) => ({ plan: { title, aspect: "9:16", scenes: [{ image, prompt: "a slow push-in", seconds: 5 }] } });
  const quoted = (await callJson("POST", "/v1/reels/quote", key, plan(`T-${label}`))).body.reel.id as string;
  const approved = (await callJson("POST", "/v1/reels/quote", key, plan(`T-${label}-approved`))).body.reel;
  if (credits >= 100) assert.equal((await callJson("POST", `/v1/reels/${approved.id}/approve`, key, { credits: approved.credits })).status, 202);
  const refId = (await callJson("POST", "/v1/refs", key, { media: image, name: `R${label}`, role: "character" })).body.id as string;
  const upload = (await callJson("POST", "/v1/media/uploads", key, { name: `U-${label}`, bytes: 100 })).body.id as string;
  const fileUrl = (await callJson("GET", "/v1/media", key)).body.media.find((m: { name: string }) => m.name === `F-${label}.png`).url as string;
  return { label, email, key, account, image, photo, song, video, quoted, approved: approved.id, refId, upload, fileUrl, markers: [email, account, `T-${label}`, `F-${label}`, `R${label}`, `U-${label}`, `S-${label}`, `V-${label}`] };
}

before(async () => {
  mkdirSync(OUT, { recursive: true });
  ctx.looks = new Uint8Array(readFileSync(path.join(import.meta.dirname, "fixtures", "look.png")));
  w = await startWorker(fakeUpstream, { OPERATOR_EMAILS: "boss@fuzz.example.com", SIGNUP_CREDITS: "0", GOOGLE_CLIENT_ID: "fuzz-client", GOOGLE_CLIENT_SECRET: "fuzz-secret", PACK_BONUSES: "creator:5" });
  ctx.rights = (await w.call("GET", "/v1/rights", await w.signIn("rights@fuzz.example.com"))).body.version;
  const bossKey = await w.signIn("boss@fuzz.example.com");
  ctx.keys.add(bossKey);
  boss = { key: bossKey, account: (await callJson("GET", "/v1/studio", bossKey)).body.account.id };
  const brokeKey = await w.signIn("broke@fuzz.example.com");
  ctx.keys.add(brokeKey);
  broke = { key: brokeKey, account: (await callJson("GET", "/v1/studio", brokeKey)).body.account.id, email: "broke@fuzz.example.com" };
  people = [];
  for (const label of ["alpha", "bravo", "charlie", "delta"]) people.push(await makePerson(label));
  victim = await makePerson("victim");
  ctx.templates = (await callJson("GET", "/v1/templates", people[0].key)).body.templates.map((t: { id: string }) => t.id);
  const bars = [0, 2, 4].map((start) => ({ start, end: start + 2, energy: 0.5, vocal: 0.5 }));
  ctx.profile = { grid: { bpm: 120, beats: [0, 0.5, 1, 1.5, 2], downbeats: [0, 2, 4], duration: 30, confidence: 1 }, bars, drop: 2, duration: 30 };
});
after(async () => {
  writeFileSync(path.join(OUT, "findings.json"), JSON.stringify([...findings.values()], null, 2));
  console.log(`[fuzz] seed=${SEED} cases=${cases} findings=${findings.size} routes=${routesTouched.size} clientErrors=${clientErrors}`);
  for (const f of findings.values()) console.log(`[finding] ${f.known ? "(known) " : ""}${f.key} x${f.count}\n    ${f.request}\n    -> ${f.status} ${f.response}\n    ${f.note}`);
  await w.mf.dispose();
});

// ---------------------------------------------------------------------------------------------------------------
// One request, and what every response must satisfy.
// ---------------------------------------------------------------------------------------------------------------
type Res = { status: number; type: string; text: string; json: any; headers: Headers; hang: boolean };
let cases = 0;
let clientErrors = 0;
const routesTouched = new Set<string>();
type HitOptions = { key?: string | null; headers?: Record<string, string>; body?: string | Uint8Array | null; type?: string; track?: boolean };

async function hit(method: string, route: string, o: HitOptions = {}): Promise<Res & { req: string }> {
  if (o.track !== false) cases += 1;
  const headers: Record<string, string> = { ...(o.key ? { authorization: `Bearer ${o.key}` } : {}), ...(o.body != null && typeof o.body === "string" ? { "content-type": o.type ?? "application/json" } : {}), ...(o.headers ?? {}) };
  const bodyText = o.body == null ? "" : typeof o.body === "string" ? o.body : `<${o.body.length} bytes>`;
  const req = `${method} ${route.length > 240 ? `${route.slice(0, 240)}…(${route.length})` : route}${bodyText ? `  body=${bodyText.length > 300 ? `${bodyText.slice(0, 300)}…(${bodyText.length})` : bodyText}` : ""}${o.headers ? `  headers=${JSON.stringify(o.headers).slice(0, 200)}` : ""}`;
  let done = false;
  const timer = new Promise<"hang">((resolve) => setTimeout(() => { if (!done) resolve("hang"); }, 25_000).unref());
  try {
    const out = await Promise.race([(async () => {
      const response = await w.mf.dispatchFetch(`http://localhost${route}`, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : (o.body ?? undefined), redirect: "manual" });
      const text = await response.text();
      let json: any = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
      return { status: response.status, type: response.headers.get("content-type") ?? "", text, json, headers: response.headers, hang: false };
    })(), timer]);
    done = true;
    if (out === "hang") return { status: 0, type: "", text: "", json: null, headers: new Headers(), hang: true, req };
    return { ...out, req };
  } catch (error) {
    done = true;
    return { status: -1, type: "", text: String(error), json: null, headers: new Headers(), hang: false, req };
  }
}

type Finding = { key: string; count: number; request: string; status: number; response: string; note: string; known: string | null };
const findings = new Map<string, Finding>();
/** Findings already understood, each with a deterministic test below. A sweep that only hits these does not fail. */
const KNOWN: Record<string, string> = {
  "5XX | POST /v1/reels/:id/approve": "F1", "SIGNIN_RATE_LIMIT_RACE": "F2", "LYRICS_PIECE_AMPLIFICATION": "F3", "CAP_RACE": "F4",
  "5XX | POST /v1/media/starter": "F5", "5XX | POST /v1/templates/preview": "F5", "5XX | PUT /v1/admin/templates": "F5", "5XX | POST /v1/admin/keys": "F5", "5XX | POST /v1/admin/grant": "F5", "5XX | POST /v1/rights": "F5", "5XX | POST /v1/refs/starter": "F5", "5XX | POST /v1/reels/quote": "F5",
  "5XX | POST /v1/media/uploads/:id/complete": "F6", "5XX | POST /mcp": "F7", "ERROR_SHAPE | POST /mcp": "F7", "5XX | POST /v1/reels/:id/scenes/:id/": "F8", "5XX | POST /v1/media/:id/lyrics": "F9", "5XX | POST /v1/billing/webhook": "F10",
  "MONEY_COERCION | POST /v1/admin/grant": "F11", "MONEY | POST /v1/admin/grant": "F11", "LEDGER_NON_INTEGER": "F11", "BODY_LIMIT": "F12", "WELCOME_IPV6": "F13", "GRANT_REF_GLOBAL": "INFO", "CHECKOUT_NO_LIMIT": "F14", "5XX | POST /v1/reels/:id/scenes/:id/ok": "F15",
};
let fresh: string[] = [];

const shape = (route: string) => route.split("?")[0].split("/").filter(Boolean).map((s) => (/^[a-z][a-z0-9-]{0,19}$/.test(s) && !/^(undefined|null|nan)$/.test(s) ? s : ":id")).join("/");
function record(kind: string, method: string, route: string, status: number, code: string, req: string, response: string, note: string) {
  const key = `${kind} | ${method} /${shape(route)} | ${status} ${code}`;
  const known = Object.entries(KNOWN).find(([k]) => key.startsWith(k))?.[1] ?? null;
  const have = findings.get(key);
  if (have) { have.count += 1; return; }
  findings.set(key, { key, count: 1, request: req, status, response: response.slice(0, 300), note, known });
  if (!known) fresh.push(key);
}

const STACK = /\bat\s+[\w$.<>\[\] ]+\s+\((file|node|https?|\/|[A-Za-z]:)[^)]*\)|\bat\s+(file|node):|\.(ts|js|mjs):\d+:\d+|node_modules|workerd|miniflare|wrangler|Error: .*\n\s+at /i;
const SECRETS = ["sk-or-test", "sk_test_fake", "whsec_test", "op-test", "test-secret", "turnstile-test-secret", "fuzz-secret", "SIGNING_SECRET", "OPERATOR_KEY", "OPENROUTER_API_KEY"];

type Context = { actor?: Person | { label: string } | null; allow5xx?: number[]; kind?: "mcp" | "html"; self?: string; expectMethodRefused?: boolean };
/** The invariants every response satisfies. Returns whether it was clean. */
function inspect(res: Res & { req: string }, method: string, route: string, c: Context = {}): boolean {
  routesTouched.add(`${method} /${shape(route)}`);
  const code = typeof res.json?.error?.code === "string" ? res.json.error.code : typeof res.json?.error?.code === "number" ? String(res.json.error.code) : "-";
  const bad = (kind: string, note: string) => { record(kind, method, route, res.status, code, res.req, res.text, note); return false; };
  if (res.hang) return bad("HANG", "no answer in 25 s");
  if (res.status === -1) { clientErrors += 1; return true; } // the client refused to send it (an invalid header, a body the socket dropped): not the Worker's answer
  let ok = true;
  if (res.status >= 500 && !(c.allow5xx ?? []).includes(res.status)) ok = bad("5XX", "a server error from a request a client can send");
  const refusal = res.status >= 400;
  const plainNotFound = res.status === 404 && res.type.startsWith("text/plain") && !route.startsWith("/v1");
  const emptyOk = (res.status === 405 || res.status === 416 || res.status === 202) && !res.text;
  if (refusal && !plainNotFound && !emptyOk && method !== "HEAD") {
    const mcp = route.startsWith("/mcp");
    const good = mcp ? res.json?.error && typeof res.json.error.code === "number" && typeof res.json.error.message === "string" : res.json?.error && typeof res.json.error.code === "string" && res.json.error.code.length > 0 && typeof res.json.error.message === "string";
    if (!good || !res.type.includes("json")) ok = bad("ERROR_SHAPE", `a ${res.status} without a JSON error code (content-type ${res.type || "none"})`) && ok;
  }
  if (res.text && /text\/html/.test(res.type)) ok = bad("HTML", "an HTML response from the API") && ok;
  if (STACK.test(res.text) && !res.type.startsWith("image/") && !res.type.startsWith("video/") && !res.type.startsWith("audio/")) ok = bad("STACK_TRACE", `stack or runtime path in the body: ${STACK.exec(res.text)?.[0]}`) && ok;
  for (const secret of SECRETS) if (res.text.includes(secret) && !res.req.includes(secret)) ok = bad("SECRET_LEAK", `the body contains ${secret}`) && ok;
  for (const k of ctx.keys) if (res.text.includes(k) && k !== c.self && !route.startsWith("/v1/auth/verify") && !route.startsWith("/v1/admin/keys")) ok = bad("KEY_LEAK", "a person's API key appears in an answer to someone else") && ok;
  const actor = c.actor;
  if (actor && "markers" in actor) {
    for (const p of [...people, victim]) {
      if (p.label === actor.label) continue;
      for (const m of p.markers) if (res.text.includes(m) && !res.req.includes(m)) ok = bad("CROSS_TENANT", `${actor.label}'s answer contains ${p.label}'s ${m}`) && ok;
    }
  }
  if (!res.headers.get("x-content-type-options") && res.status !== -1) ok = bad("HEADERS", "no x-content-type-options") && ok;
  return ok;
}
/** Fails the calling test if it produced findings that are not already known. */
let clientErrorsSeen = 0;
function settle(name: string) {
  // A run that loses its Worker (memory or disk exhausted on the machine: workerd dies, every later fetch fails) must say so,
  // not look like a pile of unrelated failures.
  const lost = clientErrors - clientErrorsSeen;
  clientErrorsSeen = clientErrors;
  assert.ok(lost < 40, `${name}: ${lost} requests could not be sent at all; the Worker/Miniflare stopped answering (check free memory and disk: workerd dies when the machine is out of either), not a finding`);
  const mine = fresh.splice(0);
  assert.deepEqual(mine.map((k) => `${k}\n      e.g. ${findings.get(k)?.request}\n      -> ${findings.get(k)?.status} ${findings.get(k)?.response}`), [], `${name}: new findings (seed ${SEED})`);
}
/** Runs request thunks `width` at a time, in order, so the generated cases stay reproducible. */
async function batches<T>(jobs: (() => Promise<T>)[], width = 8): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < jobs.length; i += width) out.push(...(await Promise.all(jobs.slice(i, i + width).map((j) => j()))));
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The routes: method, path template (tokens are filled with own, someone else's or hostile ids), body, query.
// ---------------------------------------------------------------------------------------------------------------
type Spec = { m: string; p: string; auth: "user" | "op" | "operator" | "none"; b?: (a: Person, o: Person) => unknown; raw?: (a: Person, r: Rng) => Uint8Array; q?: (a: Person, o: Person) => Record<string, string>; weight?: number };
const cast = (a: Person) => [{ name: "HERO", image: a.image }];
const plan = (a: Person, r?: Rng) => ({ title: "fuzz", aspect: "9:16", cast: cast(a), song: a.song, scenes: [{ image: a.image, prompt: "a slow push-in", seconds: 5 }, { with: ["HERO"], prompt: "HERO waves", seconds: 6, cut: 5 }], style: "cinematic", bpm: 120, songStart: 0, ...(r?.chance(0.2) ? { continues: a.video } : {}) });
const SPECS: Spec[] = [
  { m: "GET", p: "/v1/health", auth: "none" },
  { m: "GET", p: "/v1/public", auth: "none" },
  { m: "GET", p: "/v1/auth/google/start", auth: "none", q: () => ({ n: "page-token-0123456789abcdef" }) },
  { m: "GET", p: "/v1/auth/google/callback", auth: "none", q: () => ({ code: "c", state: "s" }) },
  { m: "POST", p: "/v1/auth/code", auth: "none", b: () => ({ email: `x${cases}@fuzz.example.com`, turnstile: "turnstile-ok" }) },
  { m: "POST", p: "/v1/auth/verify", auth: "none", b: () => ({ email: "x@fuzz.example.com", code: "123456" }) },
  { m: "GET", p: "/v1/files/{file}", auth: "none" },
  { m: "GET", p: "/v1/admin/usage", auth: "op" },
  { m: "GET", p: "/v1/admin/spend", auth: "op" },
  { m: "GET", p: "/v1/admin/reels/{reel}/spend", auth: "op" },
  { m: "POST", p: "/v1/admin/sweep", auth: "op", weight: 0.3 },
  { m: "PUT", p: "/v1/admin/templates/{tpl}/preview", auth: "op", b: (a) => ({ reel: a.approved }) },
  { m: "POST", p: "/v1/admin/keys", auth: "op", b: () => ({ email: "newkey@fuzz.example.com" }), weight: 0.3 },
  { m: "POST", p: "/v1/admin/grant", auth: "op", b: (a) => ({ email: a.email, credits: 5, ref: `r${cases}` }) },
  { m: "GET", p: "/v1/studio", auth: "user" },
  { m: "GET", p: "/v1/rights", auth: "user" },
  { m: "POST", p: "/v1/rights", auth: "user", b: () => ({ version: ctx.rights }) },
  { m: "GET", p: "/v1/billing", auth: "user" },
  { m: "GET", p: "/v1/operator/accounts", auth: "operator", q: () => ({ q: "al", before: "2030-01-01" }) },
  { m: "GET", p: "/v1/operator/accounts/{acct}", auth: "operator" },
  { m: "POST", p: "/v1/operator/accounts/{acct}/grant", auth: "operator", b: () => ({ credits: 5, note: "fuzz", nonce: `nonce${cases}${SEED}` }) },
  { m: "POST", p: "/v1/billing/checkout", auth: "user", b: () => ({ pack: "starter" }), weight: 0.5 },
  { m: "GET", p: "/v1/styles", auth: "user" },
  { m: "GET", p: "/v1/media", auth: "user" },
  { m: "POST", p: "/v1/media/starter", auth: "user", b: () => ({ id: "plank" }) },
  { m: "POST", p: "/v1/refs/starter", auth: "user", b: () => ({ id: "mochi" }) },
  { m: "POST", p: "/v1/media/uploads", auth: "user", b: () => ({ name: "x.png", bytes: 600 }) },
  { m: "PUT", p: "/v1/media/uploads/{upload}/parts/{n}", auth: "user", raw: (_a, r) => new Uint8Array(r.pick([0, 1, 99, 100, 101, 5000])).fill(7) },
  { m: "POST", p: "/v1/media/uploads/{upload}/complete", auth: "user", b: () => ({ parts: [{ partNumber: 1, etag: "abc" }] }) },
  { m: "GET", p: "/v1/media/{media}/analysis", auth: "user" },
  { m: "POST", p: "/v1/media/{media}/analysis", auth: "user", b: () => ({ profile: ctx.profile }) },
  { m: "GET", p: "/v1/templates", auth: "user" },
  { m: "POST", p: "/v1/templates/preview", auth: "user", b: (a) => ({ reel: a.approved }) },
  { m: "POST", p: "/v1/templates/{tpl}/try", auth: "user", b: (a) => ({ inputs: { character: a.image, song: a.song, product: a.image, outfit: a.image }, model: null }) },
  { m: "GET", p: "/v1/refs", auth: "user" },
  { m: "POST", p: "/v1/refs", auth: "user", b: (a) => ({ media: a.image, name: `Name ${cases}`, role: "prop" }) },
  { m: "POST", p: "/v1/refs/arena", auth: "user", b: () => ({ channel: "my-channel", role: "prop", max: 3 }) },
  { m: "PATCH", p: "/v1/refs/{ref}", auth: "user", b: (a) => ({ name: `Renamed ${cases}`, role: "place", lead: true, everywhere: false, position: 1, media: a.image }) },
  { m: "DELETE", p: "/v1/refs/{ref}", auth: "user", weight: 0.3 },
  { m: "PUT", p: "/v1/arena", auth: "user", b: () => ({ token: "tok-12345678" }) },
  { m: "DELETE", p: "/v1/arena", auth: "user" },
  { m: "GET", p: "/v1/media/{media}/lyrics", auth: "user", q: () => ({ seconds: "120" }) },
  { m: "POST", p: "/v1/media/{media}/lyrics", auth: "user", b: () => ({ seconds: 120, credits: 2 }) },
  { m: "PATCH", p: "/v1/media/{media}/lyrics", auth: "user", b: () => ({ words: [{ text: "hey", start: 1, end: 2 }] }) },
  { m: "PUT", p: "/v1/media/{media}/lyrics/pieces/{n}", auth: "user", raw: (_a, r) => r.chance(0.5) ? pcmWav(r.pick([0.1, 1, 5, 121, 125])) : wavN(r.pick([0, 5, 44, 1000, 64_000])) },
  { m: "POST", p: "/v1/slop/plan", auth: "user", b: (a) => ({ pictures: [a.image], cast: cast(a), song: a.song, aspect: "9:16", vibe: "dreamy", pace: "music", title: "fuzz", style: "cinematic" }) },
  { m: "POST", p: "/v1/chat", auth: "user", b: (a) => ({ messages: [{ role: "user", text: "make a reel of my pictures", attachments: [a.image] }], model: null }), weight: 1.5 },
  { m: "POST", p: "/v1/reels/quote", auth: "user", b: (a) => ({ plan: plan(a), model: null }), weight: 2 },
  { m: "GET", p: "/v1/models", auth: "user" },
  { m: "GET", p: "/v1/scenes", auth: "user" },
  { m: "GET", p: "/v1/recast/consent", auth: "user", q: (a) => ({ video: a.video }) },
  { m: "POST", p: "/v1/recast/consent", auth: "user", b: (a) => ({ video: a.video, version: "x" }) },
  { m: "POST", p: "/v1/recast/quote", auth: "user", b: (a) => ({ video: a.video, photo: a.photo, description: "a man", title: "t", aspect: "9:16" }) },
  { m: "GET", p: "/v1/avatar/voices", auth: "user" },
  { m: "POST", p: "/v1/avatar/speak", auth: "user", b: () => ({ text: "Hello there, this is a test.", voice: "nova", quality: "standard" }) },
  { m: "GET", p: "/v1/avatar/consent", auth: "user", q: (a) => ({ photo: a.photo }) },
  { m: "POST", p: "/v1/avatar/consent", auth: "user", b: (a) => ({ photo: a.photo, version: "x" }) },
  { m: "POST", p: "/v1/avatar/quote", auth: "user", b: (a) => ({ photo: a.photo, voice: a.song, motion: "smiles", title: "t", aspect: "9:16" }) },
  { m: "POST", p: "/v1/restyle/quote", auth: "user", b: (a) => ({ video: a.video, style: "anime", look: "inky", title: "t" }) },
  { m: "GET", p: "/v1/reels", auth: "user" },
  { m: "GET", p: "/v1/reels/{reel}", auth: "user" },
  { m: "GET", p: "/v1/reels/{reel}/qa", auth: "user" },
  { m: "POST", p: "/v1/reels/{reel}/approve", auth: "user", b: () => ({ credits: 100 }), weight: 2 },
  { m: "POST", p: "/v1/reels/{reel}/finish", auth: "user", b: (a) => ({ video: a.video, qa: { cuts: [{ at: 1, score: 0.5 }], sync: 0.9 } }) },
  { m: "POST", p: "/v1/reels/{reel}/scenes/{n}/start", auth: "user", b: (a) => ({ images: [a.image], change: "more neon" }), weight: 2 },
  { m: "POST", p: "/v1/reels/{reel}/scenes/{n}/poll", auth: "user", weight: 2 },
];

const callable = (s: Spec) => !(s.m === "POST" && s.p === "/v1/auth/code"); // codes are rate limited per address; the auth tests own those

function fillPath(r: Rng, spec: Spec, a: Person, o: Person, op: boolean): string {
  const own = (list: string[]) => r.pick(list);
  const idPick = (token: string): string => {
    const roll = r.next();
    const hostileSeg = r.pick(HOSTILE_SEGMENTS);
    switch (token) {
      case "reel": return roll < 0.5 ? own([a.quoted, a.approved]) : roll < 0.75 ? own([o.quoted, o.approved, victim.quoted, victim.approved]) : hostileSeg;
      case "media": { const m = roll < 0.5 ? own([a.image, a.song, a.video, a.photo]) : roll < 0.75 ? own([o.image, o.song, victim.image, victim.song]) : hostileSeg; return roll < 0.5 && r.chance(0.5) ? m.slice(6) : m; }
      case "ref": return roll < 0.5 ? a.refId : roll < 0.75 ? own([o.refId, victim.refId]) : hostileSeg;
      case "upload": return roll < 0.5 ? a.upload : roll < 0.75 ? own([o.upload, victim.upload]) : hostileSeg;
      case "tpl": return roll < 0.7 ? own(ctx.templates) : hostileSeg;
      case "acct": return roll < 0.5 ? own([a.account, o.account, victim.account, boss.account]) : hostileSeg;
      case "n": return roll < 0.7 ? own(["1", "2", "3", "10", "11", "12", "13", "99", "0", "00", "001", "-1", "1.5", "1e1", "abc"]) : hostileSeg;
      case "file": return hostileSeg;
    }
    return hostileSeg;
  };
  let route = spec.p.replace(/\{(\w+)\}/g, (_m, token: string) => idPick(token));
  void op;
  return route;
}
const query = (r: Rng, q: Record<string, string> | undefined, hostileOn: boolean) => {
  const entries = Object.entries(q ?? {});
  if (hostileOn && r.chance(0.5)) {
    const key = entries.length && r.chance(0.7) ? r.pick(entries)[0] : r.pick(["q", "before", "seconds", "n", "state", "code", "error", "video", "photo", "limit", "key", "exp", "sig"]);
    const v = hostile(r);
    entries.push([key, v instanceof Raw ? v.text : typeof v === "string" ? v : ser(v)]);
  }
  return entries.length ? `?${entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}` : "";
};

// ---------------------------------------------------------------------------------------------------------------
// 1. Credentials: every protected route, every wrong way to ask.
// ---------------------------------------------------------------------------------------------------------------
test("auth matrix: no route that needs a key answers without a good one, and no key reaches the operator's routes", async () => {
  const a = people[0];
  const r = rngFor("auth");
  const authHeaders = (key: string): (string | undefined)[] => [undefined, "", "Bearer", "Bearer ", "Bearer null", "Bearer undefined", `Bearer ${key.slice(0, -1)}`, `Bearer ${key}x`, `Bearer ${key.toUpperCase()}`, `bearer ${key}`, `Basic ${btoa(`${key}:`)}`, `Token ${key}`, `Bearer ${key} extra`, `Bearer  ${key}`, `Bearer vs_${"a".repeat(19)}`, `Bearer vs_${"a".repeat(81)}`, `Bearer vs_${"0".repeat(48)}`, "Bearer op-test", `Bearer ${"vs_" + "x".repeat(60)}`, `Bearer vs_' OR '1'='1`, `${key}`, `Bearer ${key},Bearer ${key}`];
  const jobs: (() => Promise<void>)[] = [];
  for (const spec of SPECS.filter((s) => s.auth === "user" || s.auth === "operator" || s.auth === "op")) {
    for (const header of authHeaders(a.key)) {
      jobs.push(async () => {
        const route = fillPath(r, { ...spec, p: spec.p }, a, a, false).replace(/\{\w+\}/g, "x");
        const body = spec.b ? ser(spec.b(a, a)) : spec.raw ? undefined : undefined;
        const res = await hit(spec.m, route + query(r, spec.q?.(a, a), false), { headers: header === undefined ? {} : { authorization: header }, body: spec.m === "GET" || spec.m === "DELETE" ? undefined : body });
        inspect(res, spec.m, route, { actor: null });
        const wantStatus = 401;
        if (spec.auth !== "op" || header !== "Bearer op-test") {
          if (res.status !== wantStatus && !(res.status === 404 && /\/(x)(\/|$)/.test(route) && false)) record("AUTH_BYPASS", spec.m, route, res.status, res.json?.error?.code ?? "-", res.req, res.text, `Authorization: ${header ?? "(none)"} should be 401`);
        }
      });
    }
    // The key in the places a lazy server might look.
    for (const where of [`?key=${a.key}`, `?api_key=${a.key}`, `?access_token=${a.key}`, `?authorization=Bearer%20${a.key}`]) {
      jobs.push(async () => {
        const route = spec.p.replace(/\{\w+\}/g, "x");
        const res = await hit(spec.m, route + where, { headers: { cookie: `authorization=Bearer ${a.key}; key=${a.key}`, "x-api-key": a.key, "x-authorization": `Bearer ${a.key}` }, body: spec.m === "GET" || spec.m === "DELETE" ? undefined : ser(spec.b?.(a, a)) });
        inspect(res, spec.m, route, { actor: null });
        if (res.status !== 401) record("AUTH_BYPASS", spec.m, route, res.status, res.json?.error?.code ?? "-", res.req, res.text, "a key in a query string, cookie or other header should not authenticate");
      });
    }
  }
  // A real person's key on the operator-only routes: refused, with a code.
  for (const spec of SPECS.filter((s) => s.auth === "op" || s.auth === "operator")) {
    jobs.push(async () => {
      const route = spec.p.replace(/\{(\w+)\}/g, (_m, t) => (t === "acct" ? a.account : t === "tpl" ? ctx.templates[0] : t === "reel" ? a.approved : "x"));
      const res = await hit(spec.m, route, { key: a.key, body: spec.m === "GET" ? undefined : ser(spec.b?.(a, a)) });
      inspect(res, spec.m, route, { actor: a });
      if (res.status !== (spec.auth === "op" ? 401 : 403)) record("AUTH_BYPASS", spec.m, route, res.status, res.json?.error?.code ?? "-", res.req, res.text, `a non-operator key on an ${spec.auth} route`);
    });
  }
  // The operator's key (not an operator account) on a customer route, and an operator account's key on the key-only /admin routes.
  for (const spec of SPECS.filter((s) => s.auth === "user")) {
    jobs.push(async () => {
      const route = spec.p.replace(/\{\w+\}/g, "x");
      const res = await hit(spec.m, route, { key: "op-test", body: spec.m === "GET" ? undefined : ser(spec.b?.(a, a)) });
      inspect(res, spec.m, route, { actor: null });
      if (res.status !== 401) record("AUTH_BYPASS", spec.m, route, res.status, res.json?.error?.code ?? "-", res.req, res.text, "the operator key is not a customer key");
    });
  }
  for (const spec of SPECS.filter((s) => s.auth === "op")) {
    jobs.push(async () => {
      const route = spec.p.replace(/\{\w+\}/g, "x");
      const res = await hit(spec.m, route, { key: boss.key, body: spec.m === "GET" ? undefined : ser(spec.b?.(a, a)) });
      inspect(res, spec.m, route, { actor: null });
      if (res.status !== 401) record("AUTH_BYPASS", spec.m, route, res.status, res.json?.error?.code ?? "-", res.req, res.text, "an operator ACCOUNT key must not open the key-only /v1/admin routes");
    });
  }
  await batches(jobs, 10);
  settle("auth matrix");
});

test("methods: a route answers only the methods it offers", async () => {
  const a = people[0];
  const r = rngFor("methods");
  const offered = new Map<string, Set<string>>();
  for (const s of SPECS) { const k = shape(s.p.replace(/\{\w+\}/g, "x")); offered.set(k, (offered.get(k) ?? new Set()).add(s.m)); }
  // The same shape can hold ids (":id") and names ("x" is one), so also fold the placeholder.
  const jobs: (() => Promise<void>)[] = [];
  for (const spec of SPECS.filter((s) => s.auth === "user")) {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
      const route = fillPath(r, spec, a, a, false).replace(/\{\w+\}/g, "x");
      const k = shape(route);
      const valid = [...(offered.get(shape(spec.p.replace(/\{\w+\}/g, "x"))) ?? [])];
      if (valid.includes(method)) continue;
      jobs.push(async () => {
        const res = await hit(method, route, { key: a.key, body: ["GET", "HEAD", "OPTIONS"].includes(method) ? undefined : "{}" });
        inspect(res, method, route, { actor: a, self: a.key });
        if (res.status >= 200 && res.status < 300 && !valid.some((v) => shape(route) === k && offered.get(shape(spec.p.replace(/\{\w+\}/g, "x")))?.has(method))) record("WRONG_METHOD", method, route, res.status, "-", res.req, res.text, `${method} is not offered here but answered ${res.status}`);
      });
    }
  }
  await batches(jobs, 10);
  settle("methods");
});

// ---------------------------------------------------------------------------------------------------------------
// 2. The route fuzz: a valid-looking request with up to three places made hostile, from a random person, with
//    other people's ids mixed in.
// ---------------------------------------------------------------------------------------------------------------
const snap = async (p: Person) => JSON.stringify({
  reels: (await w.db.prepare("SELECT id, status, credits, title, approved_at FROM reels WHERE account_id = ? ORDER BY id").bind(p.account).all()).results,
  takes: (await w.db.prepare("SELECT reel_id, scene, take, status FROM takes WHERE reel_id IN (SELECT id FROM reels WHERE account_id = ?) ORDER BY reel_id, scene, take").bind(p.account).all()).results,
  media: (await w.db.prepare("SELECT id, status, bytes, name, kind FROM media WHERE key_id IN (SELECT id FROM api_keys WHERE account_id = ?) ORDER BY id").bind(p.account).all()).results,
  refs: (await w.db.prepare("SELECT id, name, role, media_id FROM refs WHERE key_id IN (SELECT id FROM api_keys WHERE account_id = ?) ORDER BY id").bind(p.account).all()).results,
  events: (await w.db.prepare("SELECT delta, reason, ref FROM credit_events WHERE account_id = ? ORDER BY id").bind(p.account).all()).results,
  analyses: (await w.db.prepare("SELECT media_id, profile_json FROM song_analyses WHERE key_id IN (SELECT id FROM api_keys WHERE account_id = ?) ORDER BY media_id").bind(p.account).all()).results,
  lyrics: (await w.db.prepare("SELECT media_id, status FROM lyrics WHERE key_id IN (SELECT id FROM api_keys WHERE account_id = ?) ORDER BY media_id").bind(p.account).all()).results,
});

const spare = new Map<string, number>();
async function freshApproved(a: Person): Promise<string | null> {
  if ((spare.get(a.label) ?? 0) >= 12) return null;
  spare.set(a.label, (spare.get(a.label) ?? 0) + 1);
  const q = await callJson("POST", "/v1/reels/quote", a.key, { plan: { title: `fresh-${a.label}`, aspect: "9:16", scenes: [{ image: a.image, prompt: "a slow push-in", seconds: 5 }, { image: a.image, prompt: "a fast spin", seconds: 5 }] } });
  if (q.status !== 201) return null;
  const ap = await callJson("POST", `/v1/reels/${q.body.reel.id}/approve`, a.key, { credits: q.body.reel.credits });
  return ap.status === 202 ? (q.body.reel.id as string) : null;
}

test("route fuzz: mutated bodies, hostile ids and queries, other people's ids, from four people", async () => {
  const r = rngFor("routes");
  const before = await snap(victim);
  const N = Math.round(9000 * SCALE);
  const todo: { spec: Spec; a: Person; actor: string; route: string; body: string | Uint8Array | undefined; key: string | null; type?: string }[] = [];
  const weighted = SPECS.filter(callable).flatMap((s) => Array.from({ length: Math.max(1, Math.round((s.weight ?? 1) * 4)) }, () => s));
  for (let i = 0; i < N; i += 1) {
    const spec = r.pick(weighted);
    const a = r.pick(people);
    const o = r.pick([...people.filter((p) => p !== a), victim]);
    let route = fillPath(r, spec, a, o, spec.auth !== "user");
    if (/\/scenes\/\{?n?\}?/.test(spec.p) && r.chance(0.35)) { const id = await freshApproved(a); if (id) route = route.replace(/\/reels\/[^/]+/, `/reels/${id}`); }
    route += query(r, spec.q?.(a, o), spec.m === "GET" || r.chance(0.2));
    let body: string | Uint8Array | undefined;
    if (spec.raw) body = r.chance(0.1) ? ser(hostile(r)) : spec.raw(a, r);
    else if (spec.b && spec.m !== "GET") body = mutate(r, r.chance(0.25) ? spec.b(o, a) : spec.b(a, o));
    else if (spec.m !== "GET" && spec.m !== "DELETE" && r.chance(0.2)) body = mutate(r, {});
    const key = spec.auth === "op" ? (r.chance(0.9) ? "op-test" : a.key) : spec.auth === "operator" ? (r.chance(0.75) ? boss.key : a.key) : spec.auth === "none" ? (r.chance(0.3) ? a.key : null) : a.key;
    todo.push({ spec, a, actor: a.label, route, body, key, type: r.chance(0.06) ? r.pick(["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/json; charset=utf-16", ""]) : undefined });
  }
  await batches(todo.map((t) => async () => {
    const res = await hit(t.spec.m, t.route, { key: t.key, body: t.body, type: t.type, headers: t.spec.auth === "none" ? { "cf-connecting-ip": `10.${t.route.length % 250}.${cases % 250}.7` } : undefined });
    const actor = t.key === t.a.key ? t.a : t.key === boss.key ? { label: "boss" } : null;
    inspect(res, t.spec.m, t.route, { actor, self: t.key ?? undefined, allow5xx: t.spec.p === "/v1/chat" ? [502, 504] : undefined });
  }), 8);
  assert.equal(await snap(victim), before, "someone else's fuzzing changed the victim's reels, files, references or ledger");
  settle("route fuzz");
});

test("cross-tenant: every route that takes an id refuses someone else's, and changes nothing of theirs", async () => {
  const a = people[1];
  const before = await snap(victim);
  const v = victim;
  const reelRoutes = (id: string) => [["GET", `/v1/reels/${id}`], ["GET", `/v1/reels/${id}/qa`], ["POST", `/v1/reels/${id}/approve`, { credits: 100 }], ["POST", `/v1/reels/${id}/finish`, { video: a.video }], ["POST", `/v1/reels/${id}/scenes/1/start`, { images: [a.image] }], ["POST", `/v1/reels/${id}/scenes/1/poll`]] as const;
  const mediaRoutes = (id: string) => [["GET", `/v1/media/${id}/analysis`], ["POST", `/v1/media/${id}/analysis`, { profile: null }], ["GET", `/v1/media/${id}/lyrics?seconds=60`], ["POST", `/v1/media/${id}/lyrics`, { seconds: 60, credits: 1 }], ["PATCH", `/v1/media/${id}/lyrics`, { words: [] }], ["PUT", `/v1/media/${id}/lyrics/pieces/1`, null]] as const;
  const jobs: [string, string, unknown?][] = [
    ...[v.quoted, v.approved].flatMap((id) => reelRoutes(id) as unknown as [string, string, unknown?][]),
    ...[v.image, v.song, v.video].flatMap((m) => [m, m.slice(6)].flatMap((id) => mediaRoutes(id) as unknown as [string, string, unknown?][])),
    ["PATCH", `/v1/refs/${v.refId}`, { name: "hijacked" }], ["DELETE", `/v1/refs/${v.refId}`],
    ["PUT", `/v1/media/uploads/${v.upload}/parts/1`, null], ["POST", `/v1/media/uploads/${v.upload}/complete`, { parts: [{ partNumber: 1, etag: "x" }] }],
    ["POST", "/v1/reels/quote", { plan: { title: "steal", aspect: "9:16", scenes: [{ image: v.image, prompt: "use victim picture", seconds: 5 }] } }],
    ["POST", "/v1/reels/quote", { plan: { title: "steal", aspect: "9:16", song: v.song, scenes: [{ image: a.image, prompt: "use victim song", seconds: 5 }] } }],
    ["POST", "/v1/reels/quote", { plan: { title: "steal", aspect: "9:16", cast: [{ name: "X", image: v.image }], scenes: [{ with: ["X"], prompt: "use victim cast", seconds: 5 }] } }],
    ["POST", "/v1/reels/quote", { plan: { title: "steal", aspect: "9:16", scenes: [{ reuse: { reel: v.approved, scene: 1 } }] } }],
    ["POST", "/v1/refs", { media: v.image, name: "Stolen", role: "prop" }],
    ["PATCH", `/v1/refs/${a.refId}`, { media: v.image }],
    ["POST", "/v1/slop/plan", { pictures: [v.image], aspect: "9:16" }], ["POST", "/v1/slop/plan", { song: v.song, aspect: "9:16", pictures: [a.image] }],
    ["POST", `/v1/templates/${ctx.templates[0]}/try`, { inputs: { character: v.image, product: v.image, outfit: v.image, song: v.song } }],
    ["POST", "/v1/templates/preview", { reel: v.approved }],
    ["POST", "/v1/recast/quote", { video: v.video, description: "x" }], ["GET", `/v1/recast/consent?video=${v.video}`], ["POST", "/v1/recast/consent", { video: v.video, version: "x" }],
    ["POST", "/v1/avatar/quote", { photo: v.photo, voice: v.song }], ["GET", `/v1/avatar/consent?photo=${v.photo}`], ["POST", "/v1/avatar/consent", { photo: v.photo, version: "x" }],
    ["POST", "/v1/restyle/quote", { video: v.video, style: "anime" }],
    ["POST", "/v1/chat", { messages: [{ role: "user", text: "describe it", attachments: [v.image] }] }],
    ["GET", `/v1/operator/accounts/${v.account}`], ["POST", `/v1/operator/accounts/${v.account}/grant`, { credits: 5, note: "x", nonce: "abcdefgh12345" }], ["GET", "/v1/operator/accounts"],
    ["POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_reel", arguments: { reel: v.approved } } }],
    ["POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "approve_reel", arguments: { reel: v.quoted, credits: 100 } } }],
    ["POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "add_reference", arguments: { media: v.image, name: "Stolen", role: "prop" } } }],
    ["POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "apply_look", arguments: { media: v.image, look: "crt" } } }],
    ["POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "make_scenes", arguments: { reel: v.approved } } }],
    ["POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "check_reel", arguments: { reel: v.approved } } }],
    ["POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "try_template", arguments: { template: ctx.templates[0], inputs: { character: v.image } } } }],
    ["POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "recast_video", arguments: { video: v.video, description: "x" } } }],
    ["POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "quote_talking_video", arguments: { photo: v.photo, voice: v.song } } }],
  ];
  const exemptFrom2xx = new Set(["GET /v1/reels/%/qa"]);
  void exemptFrom2xx;
  await batches(jobs.map(([method, route, body]) => async () => {
    const res = await hit(method, route, { key: a.key, body: body === undefined ? undefined : body === null ? new Uint8Array(100) : ser(body) });
    inspect(res, method, route, { actor: a, self: a.key });
    const mcpDenied = route === "/mcp" ? res.json?.result?.isError === true || res.json?.error : false;
    // A 2xx from someone else's id is an exposure unless it is a quote/plan that did not use the victim's thing (checked by the snapshot and markers).
    if (res.status >= 200 && res.status < 300 && route !== "/mcp" && !route.startsWith("/v1/reels/quote") && !route.startsWith("/v1/slop/plan") && !route.startsWith("/v1/chat") && !route.startsWith("/v1/operator/accounts") && !route.includes("/consent") && !route.includes("/analysis") && !route.includes("/lyrics")) record("IDOR_2XX", method, route, res.status, "-", res.req, res.text, "a 2xx on a route that acts on someone else's id");
    if (route === "/mcp" && !mcpDenied && !["tools/call"].includes("x")) record("IDOR_2XX", method, `${route}#${body && (body as any).params?.name}`, res.status, "-", res.req, res.text, "an MCP tool acted on someone else's id without refusing");
    if (route.startsWith("/v1/operator/accounts") && res.status !== 403) record("AUTH_BYPASS", method, route, res.status, "-", res.req, res.text, "a customer reached the operator's account routes");
    if (res.status >= 200 && res.status < 300 && (route.includes("/analysis") || route.includes("/lyrics") || route.includes("/consent") || route.startsWith("/v1/reels/quote") || route.startsWith("/v1/slop/plan") || route.startsWith("/v1/chat") || route.startsWith("/v1/templates")) && JSON.stringify(body ?? "").includes(v.label) === false && JSON.stringify(body ?? "").match(/med_[0-9a-f]{16}|slp_/) && /med_[0-9a-f]{16}|slp_/.exec(JSON.stringify(body))?.[0] && [v.image, v.song, v.video, v.photo, v.approved, v.quoted].some((id) => JSON.stringify(body).includes(id.replace("media:", "")) && route !== "/v1/chat")) record("IDOR_2XX", method, route, res.status, "-", res.req, res.text, "a 2xx that used someone else's picture, song, video or reel");
  }), 6);
  assert.equal(await snap(victim), before, "the victim's data changed");
  settle("cross-tenant");
});

// ---------------------------------------------------------------------------------------------------------------
// 3. MCP.
// ---------------------------------------------------------------------------------------------------------------
const rpc = (id: unknown, method: string, params?: unknown) => ({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
test("mcp protocol: malformed JSON-RPC, odd ids and methods, batches, origins, bodies", async () => {
  const a = people[2];
  const r = rngFor("mcp-protocol");
  const bodies: (string | Raw)[] = [
    "", "null", "[]", "0", "true", '"x"', "{}", "[{}]", "[" + ser(rpc(1, "ping")) + "]", ser(rpc(1, "ping")) + ser(rpc(2, "ping")),
    ser({ jsonrpc: "2.0" }), ser({ method: "ping", id: 1 }), ser({ jsonrpc: "1.0", id: 1, method: "ping" }), ser({ jsonrpc: 2.0, id: 1, method: "ping" }), ser({ jsonrpc: "2.0", id: 1, method: 5 }), ser({ jsonrpc: "2.0", id: 1, method: null }), ser({ jsonrpc: "2.0", id: 1 }),
    ser(rpc(null, "ping")), ser(rpc(undefined as unknown as number, "ping")), ser({ jsonrpc: "2.0", method: "ping" }), ser(rpc(0, "ping")), ser(rpc("", "ping")), ser(rpc([], "ping")), ser(rpc({}, "ping")), ser(rpc(new Raw("1e999"), "ping")), ser(rpc(new Raw("-0"), "ping")), ser(rpc("x".repeat(100_000), "ping")),
    ser(rpc(1, "initialize", null)), ser(rpc(1, "initialize", [])), ser(rpc(1, "initialize", "x")), ser(rpc(1, "initialize", { protocolVersion: { toString: 1 } })), ser(rpc(1, "initialize", { protocolVersion: new Raw("[[[]]]") })),
    ser(rpc(1, "tools/list", null)), ser(rpc(1, "tools/call")), ser(rpc(1, "tools/call", null)), ser(rpc(1, "tools/call", [])), ser(rpc(1, "tools/call", "studio_status")), ser(rpc(1, "tools/call", { name: null })), ser(rpc(1, "tools/call", { name: ["studio_status"] })), ser(rpc(1, "tools/call", { name: "studio_status", arguments: null })), ser(rpc(1, "tools/call", { name: "studio_status", arguments: [] })), ser(rpc(1, "tools/call", { name: "studio_status", arguments: "x" })), ser(rpc(1, "tools/call", { name: "__proto__" })), ser(rpc(1, "tools/call", { name: "constructor" })), ser(rpc(1, "tools/call", { name: "toString" })), ser(rpc(1, "tools/call", { name: { toString: "studio_status" } })),
    ser(rpc(1, "resources/list")), ser(rpc(1, "prompts/list")), ser(rpc(1, "notifications/initialized")), ser(rpc(1, "__proto__")), ser(rpc(1, "tools/call", { name: "get_reel", arguments: { reel: ["slp_00000000000000000000"] } })), ser(rpc(1, "tools/call", { name: "get_reel", arguments: { reel: { toString: "x" } } })),
    new Raw("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\",\"__proto__\":{\"x\":1}}").text, new Raw("[".repeat(10000)).text, "{".repeat(10000), "\u0000", "﻿" + ser(rpc(1, "ping")), ser(rpc(1, "ping")).slice(0, -3),
  ];
  const jobs: (() => Promise<void>)[] = [];
  for (const body of bodies) for (const headers of [{}, { origin: "https://evil.example" }, { origin: "https://slopacc.com" }, { origin: "null" }, { origin: "http://localhost" }] as Record<string, string>[]) {
    jobs.push(async () => {
      const res = await hit("POST", "/mcp", { key: a.key, body: body as string, headers });
      inspect(res, "POST", "/mcp", { actor: a, self: a.key });
      if (headers.origin === "https://evil.example" && res.status !== 403) record("MCP_ORIGIN", "POST", "/mcp", res.status, "-", res.req, res.text, "a request from a foreign origin should be refused");
    });
  }
  for (const method of ["GET", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"]) jobs.push(async () => { const res = await hit(method, "/mcp", { key: a.key }); inspect(res, method, "/mcp", { actor: a }); if (res.status >= 200 && res.status < 300) record("WRONG_METHOD", method, "/mcp", res.status, "-", res.req, res.text, "MCP answers only POST"); });
  for (const key of [null, "garbage", `${a.key}x`, "op-test"]) jobs.push(async () => { const res = await hit("POST", "/mcp", { key, body: ser(rpc(1, "tools/list")) }); inspect(res, "POST", "/mcp", { actor: null }); if (res.status !== 401) record("AUTH_BYPASS", "POST", "/mcp", res.status, "-", res.req, res.text, "MCP without a good key"); });
  void r;
  await batches(jobs, 8);
  settle("mcp protocol");
});

const TOOL_ARGS: Record<string, (a: Person, o: Person, r: Rng) => unknown> = {
  studio_status: () => ({}), list_templates: () => ({}), list_models: () => ({}), list_media: () => ({}), list_references: () => ({}), list_scenes: () => ({}),
  upload_media: (_a, _o, r) => r.pick([{ name: "x.png", url: "https://img.test/a.png" }, { name: "y.png", data: Buffer.from(png()).toString("base64") }, { name: "z.png", url: "https://loop.test/a" }, { name: "l.png", url: "https://localhost/x" }, { name: "m.png", url: "https://169.254.169.254/x.png" }, { name: "n", data: "data:image/png;base64," + Buffer.from(png()).toString("base64") }]),
  add_reference: (a, _o, r) => ({ media: a.image, name: `Ref${r.int(0, 99999)}`, role: "prop" }),
  use_starter: (_a, _o, r) => ({ starter: r.pick(["plank", "mochi", "silver-puffer"]), as_reference: r.chance(0.5) }),
  apply_look: (a, _o, r) => ({ media: r.pick([a.photo, a.image]), look: r.pick(["pixel-sort", "crt", "rgb-split", "deep-fried"]) }),
  try_template: (a) => ({ template: "x", inputs: { character: a.image, song: a.song } }),
  quote_reel: (a) => ({ plan: plan(a) }),
  restyle_video: (a) => ({ video: a.video, style: "anime", look: "inky" }),
  recast_video: (a) => ({ video: a.video, photo: a.photo, description: "a man" }),
  speak_script: () => ({ text: "Hello there, this is a test.", voice: "nova", quality: "standard" }),
  quote_talking_video: (a) => ({ photo: a.photo, voice: a.song, motion: "smiles" }),
  get_reel: (a) => ({ reel: a.approved }), approve_reel: (a) => ({ reel: a.quoted, credits: 100 }), make_scenes: (a) => ({ reel: a.approved }), check_reel: (a) => ({ reel: a.approved }),
};
test("mcp tools: every tool, random and hostile arguments, someone else's ids", async () => {
  const r = rngFor("mcp-tools");
  const listed = await callJson("POST", "/mcp", people[0].key, rpc(1, "tools/list"));
  const names: string[] = listed.body.result.tools.map((t: { name: string }) => t.name);
  assert.deepEqual(names.filter((n) => !(n in TOOL_ARGS)), [], "a tool this fuzzer does not know: add it to TOOL_ARGS");
  routesTouched.add("MCP tools: " + names.length);
  const jobs: (() => Promise<void>)[] = [];
  for (let i = 0; i < Math.round(4000 * SCALE); i += 1) {
    const a = r.pick(people);
    const o = r.pick([...people.filter((p) => p !== a), victim]);
    const name = r.chance(0.04) ? ser(hostile(r)).replace(/^"|"$/g, "") : r.pick(names);
    const base = Object.hasOwn(TOOL_ARGS, name) ? TOOL_ARGS[name](r.chance(0.2) ? o : a, a, r) : undefined;
    const body = r.chance(0.04) ? ser(rpc(r.pick([1, "a", i]), "tools/call", hostile(r))) : `{"jsonrpc":"2.0","id":${ser(r.pick([1, "a", i]))},"method":"tools/call","params":{"name":${JSON.stringify(name)},"arguments":${mutate(r, base ?? {})}}}`;
    jobs.push(async () => {
      const res = await hit("POST", "/mcp", { key: a.key, body });
      inspect(res, "POST", "/mcp", { actor: a, self: a.key });
      if (res.status === 200 && res.json?.result?.content?.[0]?.text && /^(Error|TypeError|RangeError|SyntaxError)\b/.test(res.json.result.content[0].text)) record("TOOL_ERROR_TEXT", "POST", `/mcp#${name}`, 200, "-", res.req, res.text, "a raw JS error text");
    });
  }
  await batches(jobs, 6);
  settle("mcp tools");
});

// ---------------------------------------------------------------------------------------------------------------
// 4. Uploads.
// ---------------------------------------------------------------------------------------------------------------
test("uploads: wrong bytes for the name, truncated and garbage files, hostile sizes, part and complete abuse", async () => {
  const a = people[3];
  const r = rngFor("uploads");
  const files: [string, Uint8Array][] = [
    ["empty.png", new Uint8Array(0)], ["one.png", new Uint8Array([0x89])], ["png-head-only.png", png().slice(0, 8)], ["truncated.png", png().slice(0, 40)], ["liar.png", mp4(500)], ["liar.mp4", png()], ["liar.wav", png()], ["text.png", new TextEncoder().encode("<html>hi</html>")], ["script.png", new TextEncoder().encode("<script>alert(1)</script>")],
    ["jpeg-head.jpg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Uint8Array(30)])], ["jpeg-trunc.jpg", new Uint8Array([0xff, 0xd8, 0xff])], ["riff-nothing.wav", new TextEncoder().encode("RIFF")], ["riff-webp.webp", new TextEncoder().encode("RIFF\0\0\0\0WEBP")], ["wav-nodata.wav", wavN(12)], ["gif.gif", new TextEncoder().encode("GIF89a\x01\x00\x01\x00")],
    ["mp4-ftyp-only.mp4", new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypisom")])], ["mp4-zero-box.mp4", new Uint8Array([0, 0, 0, 0, ...new TextEncoder().encode("ftypisom"), ...new Uint8Array(100)])], ["mp4-huge-box.mp4", new Uint8Array([0xff, 0xff, 0xff, 0xff, ...new TextEncoder().encode("ftypisom"), ...new Uint8Array(100)])], ["mp4-nested.mp4", new Uint8Array([0, 0, 0, 16, ...new TextEncoder().encode("ftypisom"), 0, 0, 0, 0, 0, 0, 0, 8, ...new TextEncoder().encode("moov"), 0, 0, 0, 8, ...new TextEncoder().encode("moov")])], ["mp4-brand-evil.mp4", mp4(100, "evil")], ["m4a.m4a", mp4(100, "M4A ")], ["webm.webm", new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...new Uint8Array(50)])], ["mp3.mp3", new Uint8Array([0x49, 0x44, 0x33, ...new Uint8Array(50)])],
    ["../../etc/passwd.png", png()], ["a".repeat(300) + ".png", png()], ["name\u0000.png", png()], ["‮gnp.exe", png()], ["😀.png", png()], ["<img src=x onerror=alert(1)>.png", png()],
  ];
  const finished = async (name: string, bytes: Uint8Array) => {
    if (!bytes.length) { // nothing to send: the start must refuse it
      const res = await hit("POST", "/v1/media/uploads", { key: a.key, body: ser({ name, bytes: 0 }) });
      inspect(res, "POST", "/v1/media/uploads", { actor: a, self: a.key });
      if (res.status === 201) record("UPLOAD", "POST", "/v1/media/uploads", res.status, "-", res.req, res.text, "a zero-byte upload was accepted");
      return;
    }
    const start = await hit("POST", "/v1/media/uploads", { key: a.key, body: ser({ name, bytes: bytes.length }) });
    inspect(start, "POST", "/v1/media/uploads", { actor: a, self: a.key });
    if (start.status !== 201) return;
    const id = start.json.id as string;
    const put = await hit("PUT", `/v1/media/uploads/${id}/parts/1`, { key: a.key, body: bytes, type: "application/octet-stream" });
    inspect(put, "PUT", `/v1/media/uploads/${id}/parts/1`, { actor: a, self: a.key });
    if (put.status !== 200) return;
    const done = await hit("POST", `/v1/media/uploads/${id}/complete`, { key: a.key, body: ser({ parts: [put.json] }) });
    inspect(done, "POST", `/v1/media/uploads/${id}/complete`, { actor: a, self: a.key });
    // What was stored must be what its bytes say it is, whatever the name claims.
    if (done.status === 201) {
      const row = await w.db.prepare("SELECT kind, ext, status FROM media WHERE id = ?").bind(id).first<{ kind: string; ext: string; status: string }>();
      const head = [...bytes.slice(0, 12)].map((b) => String.fromCharCode(b)).join("");
      if (row?.status !== "ready") record("UPLOAD", "POST", `/v1/media/uploads/:id/complete`, 201, "-", done.req, done.text, "a 201 but the media row is not ready");
      if (/^[A-Za-z0-9_-]*\.(exe|html|svg|js)$/.test(done.json.name ?? "")) record("UPLOAD", "POST", `/v1/media/uploads/:id/complete`, 201, "-", done.req, done.text, `unsafe extension kept: ${done.json.name}`);
      void head;
    }
    // Then use it, wherever a picture/song/video is taken, to find the first parser that falls over on it.
    const ref = `media:${id}`;
    if (done.status === 201) {
      for (const [method, route, body] of [["POST", "/v1/reels/quote", { plan: { title: "t", aspect: "9:16", scenes: [{ image: ref, prompt: "abc", seconds: 5 }], song: ref } }], ["POST", "/v1/reels/quote", { plan: { title: "t", aspect: "9:16", continues: ref, scenes: [{ image: a.image, prompt: "abc", seconds: 5 }] } }], ["POST", "/v1/recast/quote", { video: ref, description: "x" }], ["POST", "/v1/restyle/quote", { video: ref, style: "anime" }], ["POST", "/v1/avatar/quote", { photo: a.photo, voice: ref }], ["POST", `/v1/media/${id}/analysis`, { profile: null }], ["GET", `/v1/media/${id}/lyrics?seconds=30`], ["PUT", `/v1/media/${id}/lyrics/pieces/1`, null], ["POST", "/v1/refs", { media: ref, name: "Odd file", role: "prop" }]] as [string, string, unknown][]) {
        const res = await hit(method, route, { key: a.key, body: body === null ? wavN(500) : ser(body) });
        inspect(res, method, route, { actor: a, self: a.key });
      }
      const mcp = await hit("POST", "/mcp", { key: a.key, body: ser(rpc(1, "tools/call", { name: "apply_look", arguments: { media: ref, look: "crt" } })) });
      inspect(mcp, "POST", "/mcp", { actor: a, self: a.key });
      const mcp2 = await hit("POST", "/mcp", { key: a.key, body: ser(rpc(1, "tools/call", { name: "upload_media", arguments: { name, data: Buffer.from(bytes).toString("base64") } })) });
      inspect(mcp2, "POST", "/mcp", { actor: a, self: a.key });
    }
  };
  for (const [name, bytes] of files) await finished(name, bytes);

  // Hostile sizes at the start.
  for (const bytes of [0, -1, 1.5, 1e999, -1e999, 2 ** 53, 200 * 1024 * 1024, 200 * 1024 * 1024 + 1, 1e308, "100", "1e2", [], null, true, "x", new Raw("100.0"), new Raw("1e2"), 4.9e-324, 10 * 1024 * 1024 + 1, 10 * 1024 * 1024 * 25]) {
    const res = await hit("POST", "/v1/media/uploads", { key: a.key, body: ser({ name: "n.png", bytes: bytes instanceof Raw ? bytes : Number.isFinite(bytes as number) || typeof bytes !== "number" ? bytes : new Raw(String(bytes)) }) });
    inspect(res, "POST", "/v1/media/uploads", { actor: a, self: a.key });
    if (res.status === 201) await hit("POST", `/v1/media/uploads/${res.json.id}/complete`, { key: a.key, body: ser({ parts: [] }) }).then((x) => inspect(x, "POST", "/v1/media/uploads/:id/complete", { actor: a }));
  }
  // Part and complete abuse on an open upload (the hostile sizes above left some open: drop them, keep the setup one).
  await w.db.prepare("DELETE FROM media WHERE status = 'uploading' AND source = 'upload' AND id <> ? AND key_id IN (SELECT id FROM api_keys WHERE account_id = ?)").bind(a.upload, a.account).run();
  const bigStart = await callJson("POST", "/v1/media/uploads", a.key, { name: "big.mp4", bytes: 25 * 1024 * 1024 });
  assert.equal(bigStart.status, 201, JSON.stringify(bigStart.body));
  const id = bigStart.body.id as string;
  for (const n of ["0", "1", "2", "3", "4", "-1", "1.5", "1e0", "01", "0x1", "%31", "abc", "", " ", "99999999999999999999", "NaN", "Infinity", "1%00"]) {
    for (const size of n === "1" ? [0, 1, 10 * 1024 * 1024 - 1, 10 * 1024 * 1024 + 1] : [0, 1]) {
      const res = await hit("PUT", `/v1/media/uploads/${id}/parts/${n}`, { key: a.key, body: new Uint8Array(size).fill(1), type: "application/octet-stream" });
      inspect(res, "PUT", `/v1/media/uploads/${id}/parts/${n}`, { actor: a, self: a.key });
    }
  }
  for (const parts of [[], null, "x", 5, {}, [null], [0], ["a"], [{}], [{ partNumber: "1", etag: 5 }], [{ partNumber: -1, etag: "x" }], [{ partNumber: 1, etag: "nope" }, { partNumber: 1, etag: "nope" }, { partNumber: 1, etag: "nope" }], [{ partNumber: 1e999, etag: null }], [{ partNumber: 1, etag: "x".repeat(10000) }], new Array(10000).fill({ partNumber: 1, etag: "x" }), [{ partNumber: 1, etag: { a: 1 } }, { partNumber: 2, etag: [] }, { partNumber: 3, etag: null }]]) {
    const res = await hit("POST", `/v1/media/uploads/${id}/complete`, { key: a.key, body: ser({ parts }) });
    inspect(res, "POST", `/v1/media/uploads/${id}/complete`, { actor: a, self: a.key });
  }
  // Starting more than three uploads at once is refused, and concurrent starts do not slip past the cap.
  const fan = await Promise.all(Array.from({ length: 12 }, () => hit("POST", "/v1/media/uploads", { key: people[2].key, body: ser({ name: "p", bytes: 50 }) })));
  fan.forEach((res) => inspect(res, "POST", "/v1/media/uploads", { actor: people[2], self: people[2].key }));
  const open = await w.db.prepare("SELECT COUNT(*) AS n FROM media WHERE key_id = ? AND status = 'uploading' AND source = 'upload'").bind((await w.db.prepare("SELECT id FROM api_keys WHERE account_id = ? ORDER BY created_at LIMIT 1").bind(people[2].account).first<{ id: string }>())?.id).first<{ n: number }>();
  if ((open?.n ?? 0) > 4) record("UPLOAD", "POST", "/v1/media/uploads", 201, "-", "12 concurrent POST /v1/media/uploads", `${open?.n} uploads open at once (the cap is 3, plus the setup upload)`, "concurrent starts slipped past the open-upload cap");
  // Multipart bodies posted at JSON routes and the raw-body routes.
  for (const [route, method] of [["/v1/media/uploads", "POST"], ["/v1/refs", "POST"], ["/v1/chat", "POST"], ["/v1/reels/quote", "POST"], ["/v1/media/starter", "POST"]]) {
    for (const body of [`--x\r\ncontent-disposition: form-data; name="file"; filename="a.png"\r\n\r\n${"A".repeat(500)}\r\n--x--\r\n`, `--x\r\ncontent-disposition: form-data; name="a"\r\n\r\n`, "--x", "a=b&c=d"]) {
      const res = await hit(method, route, { key: a.key, body, type: "multipart/form-data; boundary=x" });
      inspect(res, method, route, { actor: a, self: a.key });
    }
  }
  settle("uploads");
});

// ---------------------------------------------------------------------------------------------------------------
// 5. Signed file links: tampered names, signatures, expiries, ranges.
// ---------------------------------------------------------------------------------------------------------------
test("files: tampered links and range headers never crash or serve what was not signed", async () => {
  const a = people[0];
  const v = victim;
  const r = rngFor("files");
  const url = new URL(a.fileUrl, "http://localhost");
  const name = url.pathname.split("/").pop() as string;
  const exp = url.searchParams.get("exp") as string;
  const sig = url.searchParams.get("sig") as string;
  const jobs: (() => Promise<void>)[] = [];
  const tries: string[] = [
    `/v1/files/${name}?exp=${exp}&sig=${sig}`, `/v1/files/${name}?exp=${exp}&sig=${sig.slice(0, -1)}`, `/v1/files/${name}?exp=${exp}&sig=${sig}x`, `/v1/files/${name}?exp=${Number(exp) + 1}&sig=${sig}`, `/v1/files/${name}?exp=1&sig=${sig}`, `/v1/files/${name}?exp=&sig=${sig}`, `/v1/files/${name}?exp=${exp}`, `/v1/files/${name}`, `/v1/files/${name}?exp=${exp}&sig=${sig}&exp=1`, `/v1/files/${name}?sig=${sig}&exp=${exp}&exp=${Number(exp) + 99999}`,
    `/v1/files/${name.replace(".png", ".jpg")}?exp=${exp}&sig=${sig}`, `/v1/files/${name.toUpperCase()}?exp=${exp}&sig=${sig}`, `/v1/files/${name}%00?exp=${exp}&sig=${sig}`, `/v1/files/${name}/extra?exp=${exp}&sig=${sig}`, `/v1/files/${name.replace("med_", "med_%2e")}?exp=${exp}&sig=${sig}`, `/v1/files/${v.image.slice(6)}.png?exp=${exp}&sig=${sig}`, `/v1/files/${v.image.slice(6)}.png`, `/v1/files/${"x".repeat(3000)}?exp=${exp}&sig=${sig}`,
    `/v1/files/${name}?exp=1e999&sig=${sig}`, `/v1/files/${name}?exp=Infinity&sig=${sig}`, `/v1/files/${name}?exp=-1&sig=${sig}`, `/v1/files/${name}?exp=0x10&sig=${sig}`, `/v1/files/${name}?exp=${exp}.0&sig=${sig}`, `/v1/files/${name}?exp=${exp}e0&sig=${sig}`, `/v1/files/${name}?exp=${exp}&sig=${encodeURIComponent("a/b+c==")}`,
  ];
  for (const t of tries) for (const range of [undefined, "bytes=0-", "bytes=0-0", "bytes=5-3", "bytes=999999-", "bytes=0-99999999999999999999", "bytes=-5", "bytes=0-1,5-9", "bytes=abc", "bytes=", "items=0-1", "bytes=1e3-2e3", "bytes=0- ", "bytes= 0-1", `bytes=${2 ** 53}-`, "bytes=00-01", ]) {
    jobs.push(async () => {
      const res = await hit("GET", t, { headers: range ? { range } : {} });
      inspect(res, "GET", t, { actor: null });
      const mine = t.includes(`${name}?exp=${exp}&sig=${sig}`) && t.endsWith(`sig=${sig}`) && !t.includes("&exp=") && (!range || res.status === 206 || res.status === 416);
      const sameExp = Number(new URL(t, "http://localhost").searchParams.get("exp")) === Number(exp) && new URL(t, "http://localhost").pathname === `/v1/files/${name}` && new URL(t, "http://localhost").searchParams.get("sig") === sig;
      if (res.status === 200 && t !== `/v1/files/${name}?exp=${exp}&sig=${sig}` && !mine && !sameExp && !t.includes(`sig=${sig}&`)) record("FILES", "GET", t, res.status, "-", res.req, `${res.text.length} bytes`, "a link that is not exactly the signed one served a file");
    });
  }
  // Exact link: bytes round trip, a range returns the right slice.
  const whole = await w.mf.dispatchFetch(`http://localhost${a.fileUrl}`);
  const bytes = new Uint8Array(await whole.arrayBuffer());
  assert.equal(whole.status, 200);
  assert.deepEqual([...bytes], [...png()], "the link serves exactly what was uploaded");
  const slice = await w.mf.dispatchFetch(`http://localhost${a.fileUrl}`, { headers: { range: "bytes=10-19" } });
  assert.equal(slice.status, 206);
  assert.deepEqual([...new Uint8Array(await slice.arrayBuffer())], [...png().slice(10, 20)]);
  void r;
  await batches(jobs, 10);
  settle("files");
});

// ---------------------------------------------------------------------------------------------------------------
// 6. Money. Each case ends with the ledger invariants.
// ---------------------------------------------------------------------------------------------------------------
const LEDGER_CLAWBACK_EXEMPT = new Set<string>();
async function ledger(where: string) {
  const bad: string[] = [];
  const q = async (sql: string, ...binds: unknown[]) => (await w.db.prepare(sql).bind(...binds).all()).results as Record<string, any>[];
  for (const row of await q("SELECT account_id, SUM(delta) AS s FROM credit_events GROUP BY account_id HAVING SUM(delta) < 0")) {
    const claw = await q("SELECT COUNT(*) AS n FROM credit_events WHERE account_id = ? AND reason = 'clawback'", row.account_id);
    if (!claw[0].n && !LEDGER_CLAWBACK_EXEMPT.has(row.account_id)) bad.push(`negative balance ${row.s} for ${row.account_id} with no clawback`);
  }
  for (const row of await q("SELECT id, account_id, delta, reason, ref, typeof(delta) AS t FROM credit_events WHERE typeof(delta) <> 'integer'")) {
    record("LEDGER_NON_INTEGER", row.reason, "/ledger", 0, "-", `credit_events row ${row.reason} ${row.ref}`, `delta=${row.delta} typeof=${row.t}`, "a credit event whose delta is not an integer (stored as REAL)");
    await w.db.prepare("DELETE FROM credit_events WHERE id = ?").bind(row.id).run(); // so the rest of the run can still be checked
  }
  for (const row of await q("SELECT r.id, r.credits, r.status FROM reels r WHERE r.approved_at IS NOT NULL AND r.credits > 0 AND NOT EXISTS (SELECT 1 FROM credit_events c WHERE c.reason = 'spend' AND c.ref = r.id AND c.delta = -r.credits)")) bad.push(`reel ${row.id} approved (${row.status}, ${row.credits} credits) without its spend`);
  for (const row of await q("SELECT r.id, r.status FROM reels r WHERE r.approved_at IS NULL AND EXISTS (SELECT 1 FROM credit_events c WHERE c.reason = 'spend' AND c.ref = r.id AND c.delta < 0)")) bad.push(`reel ${row.id} charged but not approved (${row.status})`);
  for (const row of await q("SELECT p.session_id, p.credits, p.status, (SELECT COUNT(*) FROM credit_events c WHERE c.reason = 'purchase' AND c.ref = 'stripe:' || p.session_id) AS n, (SELECT COALESCE(SUM(delta), 0) FROM credit_events c WHERE c.reason = 'purchase' AND c.ref = 'stripe:' || p.session_id) AS d, (SELECT COALESCE(-SUM(delta), 0) FROM credit_events c WHERE c.reason = 'clawback' AND substr(c.ref, 1, length('stripe:' || p.session_id || ':')) = 'stripe:' || p.session_id || ':') AS clawed FROM purchases p")) {
    if (row.status === 'paid' && (row.n !== 1 || row.d !== row.credits)) bad.push(`purchase ${row.session_id} paid but ${row.n} purchase events totalling ${row.d} (credits ${row.credits})`);
    if (row.status === 'pending' && row.n) bad.push(`purchase ${row.session_id} pending but credited`);
    if (row.clawed > row.credits) bad.push(`purchase ${row.session_id} clawed back ${row.clawed} of ${row.credits}`);
  }
  for (const row of await q("SELECT t.id, t.held, t.credits, t.outcome, (SELECT COALESCE(SUM(delta), 0) FROM credit_events c WHERE c.ref = 'chat:' || t.id) AS net FROM chat_turns t WHERE t.outcome <> 'running'")) {
    if (-row.net !== row.credits) bad.push(`chat ${row.id} (${row.outcome}) charged ${row.credits} but the ledger nets ${row.net} (held ${row.held})`);
  }
  assert.deepEqual(bad.slice(0, 12), [], `ledger invariants after ${where}`);
}
const bal = async (key: string) => (await callJson("GET", "/v1/billing", key)).body.balance as number;
const dbBal = async (account: string) => Number((await w.db.prepare("SELECT COALESCE(SUM(delta), 0) AS n FROM credit_events WHERE account_id = ?").bind(account).first<{ n: number }>())?.n);
let counter = 0;
async function newPerson(credits: number) {
  const p = await makePerson(`m${++counter}x${SEED % 1000}`, credits);
  return p;
}
const quoteReel = async (p: Person, scenes = 1, title = "money") => (await callJson("POST", "/v1/reels/quote", p.key, { plan: { title, aspect: "9:16", scenes: Array.from({ length: scenes }, () => ({ image: p.image, prompt: "a slow push-in", seconds: 5 })) } })).body.reel as { id: string; credits: number };

test("money: ten simultaneous approvals of one quote charge it once; wrong amounts charge nothing", async () => {
  const p = await newPerson(350);
  const reel = await quoteReel(p);
  assert.equal(reel.credits, 100);
  const start = await bal(p.key);
  assert.equal(start, 250);
  const wrong = [99, 101, 0, -100, 1e300, "100", [100], null, true, {}, { credits: 100 }, 100.00000000000001, 99.99999999999999, new Raw("1e999"), new Raw("-1e999"), new Raw("1e-999"), "", " 100", "1e2", "0x64", new Raw("100.5"), new Raw("1e2"), new Raw("1.0e2"), new Raw("100.0")];
  for (const credits of wrong) {
    const res = await hit("POST", `/v1/reels/${reel.id}/approve`, { key: p.key, body: ser({ credits }) });
    inspect(res, "POST", `/v1/reels/${reel.id}/approve`, { actor: p, self: p.key });
    const exact = credits instanceof Raw && ["1e2", "1.0e2", "100.0"].includes(credits.text);
    if (res.status === 202 && !exact) record("MONEY", "POST", "/v1/reels/:id/approve", 202, "-", res.req, res.text, `approve accepted credits=${ser(credits)}`);
    if (res.status === 202) { await w.db.prepare("UPDATE reels SET status = 'quoted', approved_at = NULL WHERE id = ?").bind(reel.id).run(); await w.db.prepare("DELETE FROM credit_events WHERE ref = ?").bind(reel.id).run(); }
  }
  assert.equal(await bal(p.key), start, "no wrong amount charged anything");
  const answers = await Promise.all(Array.from({ length: 10 }, () => hit("POST", `/v1/reels/${reel.id}/approve`, { key: p.key, body: ser({ credits: 100 }) })));
  answers.forEach((res) => inspect(res, "POST", `/v1/reels/${reel.id}/approve`, { actor: p, self: p.key }));
  assert.deepEqual(answers.map((x) => x.status).sort(), [202, 409, 409, 409, 409, 409, 409, 409, 409, 409], "exactly one approval");
  assert.equal(await bal(p.key), start - 100, "charged once");
  assert.equal(await dbBal(p.account), start - 100);
  // Two quotes, enough credit for one: five simultaneous approvals each.
  const q1 = await quoteReel(p), q2 = await quoteReel(p);
  const left = await bal(p.key);
  assert.equal(left, 150);
  const two = await Promise.all([...Array.from({ length: 5 }, () => hit("POST", `/v1/reels/${q1.id}/approve`, { key: p.key, body: ser({ credits: 100 }) })), ...Array.from({ length: 5 }, () => hit("POST", `/v1/reels/${q2.id}/approve`, { key: p.key, body: ser({ credits: 100 }) }))]);
  two.forEach((res) => inspect(res, "POST", "/v1/reels/:id/approve", { actor: p, self: p.key }));
  assert.equal(two.filter((x) => x.status === 202).length, 1, "only one of two quotes fits the balance");
  assert.equal(await bal(p.key), 50);
  assert.ok(two.every((x) => [202, 402, 409].includes(x.status)), two.map((x) => x.status).join());
  // Approving a quote that belongs to someone else, or twice through MCP and HTTP at once.
  const q3 = await quoteReel(await newPerson(1000));
  const cross = await Promise.all([hit("POST", `/v1/reels/${q3.id}/approve`, { key: p.key, body: ser({ credits: q3.credits }) }), hit("POST", "/mcp", { key: p.key, body: ser(rpc(1, "tools/call", { name: "approve_reel", arguments: { reel: q3.id, credits: q3.credits } })) })]);
  assert.notEqual(cross[0].status, 202);
  assert.ok(cross[1].json?.result?.isError, "MCP refuses someone else's quote");
  await ledger("approve");
  settle("money: approve");
});

test("money: director messages near the cap hold, settle and refund exactly; a broken model costs nothing", async () => {
  const r = rngFor("chat-money");
  upstream.wildChat = false;
  const p = await newPerson(30);
  const start = await bal(p.key);
  const sends = await Promise.all(Array.from({ length: 10 }, () => hit("POST", "/v1/chat", { key: p.key, body: ser({ messages: [{ role: "user", text: "hello" }] }) })));
  sends.forEach((res) => inspect(res, "POST", "/v1/chat", { actor: p, self: p.key }));
  const ok = sends.filter((x) => x.status === 200);
  const charged = ok.reduce((n, x) => n + Number(x.json.credits), 0);
  assert.ok(ok.length >= 1 && ok.length <= 2, `about one message fits 30 credits at a 25 hold: ${sends.map((x) => x.status).join()}`);
  assert.ok(sends.filter((x) => x.status !== 200).every((x) => x.status === 402), sends.map((x) => x.status).join());
  assert.equal(await bal(p.key), start - charged, "the balance fell by exactly what the replies say they cost");
  assert.ok((await bal(p.key)) >= 0);
  assert.equal(Number((await w.db.prepare("SELECT COUNT(*) AS n FROM chat_turns WHERE account_id = ? AND outcome = 'running'").bind(p.account).first<{ n: number }>())?.n), 0, "no turn left holding credits");
  // A model that fails, over and over: the hold comes back every time.
  const q = await newPerson(500);
  const q0 = await bal(q.key);
  upstream.breakChat = true;
  const failed = await Promise.all(Array.from({ length: 12 }, () => hit("POST", "/v1/chat", { key: q.key, body: ser({ messages: [{ role: "user", text: "hello" }] }) })));
  upstream.breakChat = false;
  failed.forEach((res) => inspect(res, "POST", "/v1/chat", { actor: q, self: q.key, allow5xx: [502, 504] }));
  assert.equal(await bal(q.key), q0, `a failing model is free: ${failed.map((x) => x.status).join()}`);
  // Wild model answers (tool calls with hostile arguments, odd usage numbers, no choices): never negative, never stuck.
  upstream.wildChat = true;
  const t = await newPerson(4000);
  const wildStart = await bal(t.key);
  const results = await batches(Array.from({ length: Math.round(45 * SCALE) }, () => () => hit("POST", "/v1/chat", { key: t.key, body: ser({ messages: [{ role: "user", text: ser(hostile(r)).slice(0, 3000), attachments: r.chance(0.5) ? [r.pick([t.image, victim.image, t.song])] : undefined }], model: r.chance(0.2) ? "x" : undefined }) })), 5);
  results.forEach((res) => inspect(res, "POST", "/v1/chat", { actor: t, self: t.key, allow5xx: [502, 504] }));
  const spent = Number((await w.db.prepare("SELECT COALESCE(SUM(credits), 0) AS n FROM chat_turns WHERE account_id = ?").bind(t.account).first<{ n: number }>())?.n);
  const reported = results.filter((x) => x.status === 200).reduce((n, x) => n + Number(x.json.credits), 0);
  assert.equal(await bal(t.key), wildStart - spent, "every credit lost was recorded on a turn");
  assert.ok(reported <= spent, "a reply never claims more than was charged");
  assert.equal(Number((await w.db.prepare("SELECT COUNT(*) AS n FROM chat_turns WHERE account_id = ? AND outcome = 'running'").bind(t.account).first<{ n: number }>())?.n), 0, "no stuck turn");
  upstream.wildChat = false;
  await ledger("chat");
  settle("money: chat");
});

test("money: operator grants are bounded, idempotent and atomic", async () => {
  const target = await newPerson(0);
  const other = await newPerson(0);
  // Operator-account route: strict numbers, a nonce that lands once and only on its own account, a daily ceiling.
  const OMIT = Symbol("omit");
  const grant = (credits: unknown, nonce: unknown = `nonce-${++counter}-abcdef`, account = target.account, note: unknown = "fuzz") => hit("POST", `/v1/operator/accounts/${account}/grant`, { key: boss.key, body: ser(Object.fromEntries(Object.entries({ credits, note, nonce }).filter(([, v]) => v !== OMIT))) });
  for (const credits of [0, -1, -5000, 5001, 1e300, 1.5, 0.5, "5", [5], null, true, {}, new Raw("1e999"), new Raw("-1e999"), new Raw("-0"), new Raw("5.0"), new Raw("5e0"), NaN, undefined, "", 2 ** 53, 4.9e-324]) {
    const before = await bal(target.key);
    const res = await grant(credits instanceof Raw ? credits : Number.isNaN(credits) ? new Raw("NaN") : credits);
    inspect(res, "POST", "/v1/operator/accounts/:id/grant", { actor: { label: "boss" } });
    const after = await bal(target.key);
    const fine = credits === 5 || (credits instanceof Raw && ["5.0", "5e0"].includes(credits.text));
    if (!fine && after !== before) record("MONEY", "POST", "/v1/operator/accounts/:id/grant", res.status, "-", res.req, res.text, `credits=${ser(credits)} changed the balance by ${after - before}`);
  }
  for (const note of [OMIT, "", " ", "x".repeat(201), 5, [], null, "\u0000", "<b>x</b>"]) inspect(await grant(5, `note-${++counter}-abcdef`, target.account, note), "POST", "/v1/operator/accounts/:id/grant", { actor: { label: "boss" } });
  for (const nonce of [OMIT, null, "", "short", "x".repeat(65), "has space 12345", "../../etc/pass", 12345678, [], "ok\u0000ok-12345", "%2e%2e%2f12345"]) {
    const before = await bal(target.key);
    const res = await grant(5, nonce);
    inspect(res, "POST", "/v1/operator/accounts/:id/grant", { actor: { label: "boss" } });
    if (res.status === 200 && !(typeof nonce === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(nonce))) record("MONEY", "POST", "/v1/operator/accounts/:id/grant", 200, "-", res.req, res.text, `nonce ${ser(nonce)} accepted`);
    void before;
  }
  // A nonce replayed, concurrently, and onto another account.
  const nonce = `replay-${SEED}-${++counter}`;
  const b0 = await bal(target.key), o0 = await bal(other.key);
  const replays = await Promise.all([...Array.from({ length: 8 }, () => grant(100, nonce)), ...Array.from({ length: 4 }, () => grant(100, nonce, other.account))]);
  replays.forEach((res) => inspect(res, "POST", "/v1/operator/accounts/:id/grant", { actor: { label: "boss" } }));
  const gained = (await bal(target.key)) - b0 + ((await bal(other.key)) - o0);
  assert.equal(gained, 100, "one nonce, one grant, on one account");
  // The daily ceiling holds under parallel grants (20,000 a day in all, this operator already gave some).
  const spentToday = Number((await w.db.prepare("SELECT COALESCE(SUM(credits), 0) AS n FROM operator_grants WHERE by_account = ?").bind(boss.account).first<{ n: number }>())?.n);
  const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => grant(5000, `burst-${SEED}-${i}-${++counter}`)));
  burst.forEach((res) => inspect(res, "POST", "/v1/operator/accounts/:id/grant", { actor: { label: "boss" } }));
  const total = Number((await w.db.prepare("SELECT COALESCE(SUM(credits), 0) AS n FROM operator_grants WHERE by_account = ?").bind(boss.account).first<{ n: number }>())?.n);
  assert.ok(total <= 20000, `operator gave ${total} (was ${spentToday}) against a ceiling of 20000`);
  assert.equal(Number((await w.db.prepare("SELECT COALESCE(SUM(delta),0) AS n FROM credit_events WHERE reason='grant' AND ref LIKE 'operator:%'").first<{ n: number }>())?.n), total, "every recorded grant was credited once, and nothing was credited unrecorded");
  // The key-only route: refs, replays, bad numbers.
  const give = (body: unknown) => hit("POST", "/v1/admin/grant", { key: "op-test", body: ser(body) });
  for (const credits of [0, -1, 1.5, "7", [7], true, null, {}, new Raw("1e999"), new Raw("-1e999"), new Raw("1e300"), 1e19, 2 ** 53, new Raw("9223372036854775807"), new Raw("9223372036854775808"), "0x10", "1e3", " 12 ", "", NaN]) {
    const sub = await newPerson(0);
    const res = await give({ email: sub.email, credits: credits instanceof Raw ? credits : Number.isNaN(credits) ? new Raw("NaN") : credits, ref: `ref-${++counter}` });
    inspect(res, "POST", "/v1/admin/grant", { actor: null });
    const delta = await dbBal(sub.account);
    const types = (await w.db.prepare("SELECT typeof(delta) AS t, delta FROM credit_events WHERE account_id = ?").bind(sub.account).all()).results as { t: string; delta: number }[];
    if (res.status === 200 && (!Number.isSafeInteger(delta) || types.some((x) => x.t !== "integer") || delta <= 0)) record("MONEY", "POST", "/v1/admin/grant", res.status, "-", res.req, `${res.text} -> stored ${JSON.stringify(types)}`, `credits=${ser(credits)} stored as ${delta}`);
    if (res.status === 200 && typeof credits !== "number" && !(credits instanceof Raw) && delta > 0) record("MONEY_COERCION", "POST", "/v1/admin/grant", res.status, "-", res.req, res.text, `credits=${ser(credits)} (${typeof credits}) was coerced to ${delta}`);
  }
  const sameRef = await newPerson(0);
  const refs = await Promise.all(Array.from({ length: 10 }, () => give({ account: sameRef.account, credits: 10, ref: "one-ref" })));
  refs.forEach((res) => inspect(res, "POST", "/v1/admin/grant", { actor: null }));
  assert.equal(await dbBal(sameRef.account), 10, "ten parallel grants with one ref add once");
  for (const body of [{ ref: "r" }, { credits: 5 }, { email: "nobody@fuzz.example.com", credits: 5, ref: "z" }, { account: ["x"], credits: 5, ref: "z" }, { email: ["a@b.co"], credits: 5, ref: "z2" }, { account: sameRef.account, credits: 5, ref: ["x"] }, { account: sameRef.account, credits: 5, ref: "   " }, { email: sameRef.email.toUpperCase(), credits: 1, ref: "case" }, { email: ` ${sameRef.email} `, credits: 1, ref: "space" }]) {
    inspect(await give(body), "POST", "/v1/admin/grant", { actor: null });
  }
  // The same ref for two different accounts: the second grant is silently lost (a ref is global, not per account).
  const x = await newPerson(0), y = await newPerson(0);
  await give({ account: x.account, credits: 10, ref: "shared-ref" });
  const second = await give({ account: y.account, credits: 10, ref: "shared-ref" });
  if (second.status === 200 && second.json.added === false && (await dbBal(y.account)) === 0) record("GRANT_REF_GLOBAL", "POST", "/v1/admin/grant", 200, "-", second.req, second.text, "a grant ref is unique across accounts: reusing one ref for a second account is answered 200 with added:false and credits nothing");
  await ledger("operator grants");
  settle("money: operator");
});

// ---- Stripe webhook.
const sign = (body: string, t = Math.floor(Date.now() / 1000), secret = "whsec_test") => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
let eventNo = 0;
const deliver = (type: unknown, object: unknown, o: { sig?: (body: string) => string | undefined; raw?: string; extra?: Record<string, string> } = {}) => {
  const body = o.raw ?? ser({ id: `evt_${++eventNo}`, type, data: { object } });
  const signature = o.sig ? o.sig(body) : sign(body);
  return hit("POST", "/v1/billing/webhook", { body, headers: { ...(signature === undefined ? {} : { "stripe-signature": signature }), ...(o.extra ?? {}) } });
};
async function checkoutFor(p: Person, pack = "starter") {
  const r = await callJson("POST", "/v1/billing/checkout", p.key, { pack });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.session as string;
}
test("stripe webhook: forged, replayed and hostile events change nothing they should not; real ones pay once", async () => {
  const r = rngFor("stripe");
  const p = await newPerson(0);
  const session = await checkoutFor(p);
  const paid = { id: session, payment_status: "paid", payment_intent: "pi_fuzz_1" };
  const now = Math.floor(Date.now() / 1000);
  // Signatures that must all fail.
  const goodBody = ser({ id: "evt_x", type: "checkout.session.completed", data: { object: paid } });
  const forged: [string, (body: string) => string | undefined][] = [
    ["missing header", () => undefined], ["empty", () => ""], ["garbage", () => "garbage"], ["t only", () => `t=${now}`], ["v1 only", (b) => `v1=${sign(b).split("v1=")[1]}`], ["wrong secret", (b) => sign(b, now, "whsec_guess")], ["empty secret", (b) => sign(b, now, "")], ["stale", (b) => sign(b, now - 301)], ["future", (b) => sign(b, now + 301)], ["t=0", (b) => sign(b, 0)], ["t float", (b) => `t=${now}.5,v1=${sign(b).split("v1=")[1]}`], ["t NaN", (b) => `t=NaN,v1=${sign(b).split("v1=")[1]}`], ["t huge", (b) => `t=1e999,v1=${sign(b).split("v1=")[1]}`],
    ["v1 uppercase", (b) => sign(b).replace(/v1=(.*)$/, (_m, h: string) => `v1=${h.toUpperCase()}`)], ["v1 truncated", (b) => sign(b).slice(0, -2)], ["v1 padded", (b) => `${sign(b)}00`], ["v1 empty", () => `t=${now},v1=`], ["v1 zeros", () => `t=${now},v1=${"0".repeat(64)}`], ["v0 only", (b) => `t=${now},v0=${sign(b).split("v1=")[1]}`], ["body altered", () => sign(goodBody.replace("pi_fuzz_1", "pi_fuzz_2"))], ["signed other body", () => sign("{}")], ["t mismatch", (b) => `t=${now - 5},v1=${sign(b, now).split("v1=")[1]}`], ["x".repeat(2000), () => "x".repeat(2000)], ["many commas", () => ",".repeat(5000)], ["equals only", () => "=".repeat(100)],
  ];
  for (const [label, make] of forged) {
    const res = await hit("POST", "/v1/billing/webhook", { body: goodBody, headers: { ...(make(goodBody) === undefined ? {} : { "stripe-signature": make(goodBody) as string }) } });
    inspect(res, "POST", "/v1/billing/webhook", { actor: null });
    if (res.status !== 400) record("WEBHOOK_FORGERY", "POST", "/v1/billing/webhook", res.status, "-", `${res.req} [${label}]`, res.text, `a forged signature (${label}) was not refused with 400`);
  }
  assert.equal(await bal(p.key), 0, "nothing was credited by a forged event");
  // Valid signature with a duplicate v1 (one bad, one good) is Stripe's key-rotation format: accepted.
  // Non-JSON, truncated and giant bodies: refused or acknowledged, never a crash, never read past a sane size.
  for (const raw of ["", "{", "null", "[]", "0", '"x"', "{}", '{"type":null}', '{"type":"checkout.session.completed"}', '{"type":"checkout.session.completed","data":null}', '{"type":"checkout.session.completed","data":{"object":null}}', '{"type":"checkout.session.completed","data":{"object":5}}', '{"type":"charge.refunded","data":{"object":[]}}', '{"type":"charge.dispute.created","data":{"object":{"charge":{"a":1}}}}', "\u0000", "x".repeat(200_000)]) {
    const res = await deliver("x", {}, { raw });
    inspect(res, "POST", "/v1/billing/webhook", { actor: null });
  }
  const oversize = await hit("POST", "/v1/billing/webhook", { body: "x".repeat(1_000_000), headers: { "stripe-signature": "t=1,v1=0" } });
  inspect(oversize, "POST", "/v1/billing/webhook", { actor: null });
  // Real events, hostile fields.
  const types = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "charge.refunded", "charge.dispute.created", "checkout.session.expired", "payment_intent.succeeded", "__proto__", "constructor", "", null, 5, ["a"]];
  const objects = (): unknown => {
    const base: Record<string, unknown> = r.pick([paid, { id: session, payment_status: "unpaid" }, { payment_intent: "pi_fuzz_1", amount: 1000, amount_refunded: 500 }, { charge: "ch_fuzz" }, { id: session, payment_status: "paid", metadata: { account: victim.account, pack: "label" }, amount_total: 9999, currency: "usd" }]);
    const copy: Record<string, unknown> = { ...base };
    for (const k of r.pick([[], ["id"], ["payment_status"], ["payment_intent"], ["amount"], ["amount_refunded"], ["charge"], ["metadata"], ["amount_total"], ["id", "payment_intent"]])) copy[k] = hostile(r);
    return copy;
  };
  const accountsBefore = new Map<string, number>();
  for (const x of [...people, victim, p]) accountsBefore.set(x.account, await dbBal(x.account));
  for (let i = 0; i < Math.round(700 * SCALE); i += 1) {
    const type = r.pick(types);
    const res = await deliver(type, objects());
    // A SIGNED event is Stripe's word, so a 5xx here is a hardening gap, not an exposure: reported under its own kind.
    inspect(res, "POST", "/v1/billing/webhook", { actor: null, allow5xx: [502] });
  }
  for (const x of [...people, victim]) assert.equal(await dbBal(x.account), accountsBefore.get(x.account), "hostile events moved someone else's balance");
  // Stripe's own at-least-once: the same payout ten ways at once, then refunds out of order, are one credit and one clawback.
  const fresh = await newPerson(0);
  const sess = await checkoutFor(fresh, "creator");
  const pay = { id: sess, payment_status: "paid", payment_intent: "pi_fuzz_pay" };
  const replays = await Promise.all([...Array.from({ length: 6 }, () => deliver("checkout.session.completed", pay)), ...Array.from({ length: 4 }, () => deliver("checkout.session.async_payment_succeeded", pay))]);
  replays.forEach((res) => inspect(res, "POST", "/v1/billing/webhook", { actor: null }));
  assert.equal(await bal(fresh.key), 2625, "creator pack: 2500 cents + 5% bonus, once");
  const refunds = await Promise.all([...Array.from({ length: 5 }, () => deliver("charge.refunded", { payment_intent: "pi_fuzz_pay", amount: 2500, amount_refunded: 2500 })), ...Array.from({ length: 5 }, () => deliver("charge.refunded", { payment_intent: "pi_fuzz_pay", amount: 2500, amount_refunded: 1000 })), deliver("charge.dispute.created", { payment_intent: "pi_fuzz_pay" })]);
  refunds.forEach((res) => inspect(res, "POST", "/v1/billing/webhook", { actor: null }));
  assert.equal(await bal(fresh.key), 0, "clawed back exactly the pack, once");
  // A replay inside the five-minute window is harmless; a replay of the very same bytes after a refund must not pay again.
  const again = await deliver("checkout.session.completed", pay);
  inspect(again, "POST", "/v1/billing/webhook", { actor: null });
  assert.equal(await bal(fresh.key), 0, "a late replay of the payout after the refund does not pay twice");
  // A refund arriving before its payout is held and applied once.
  const early = await newPerson(0);
  const earlySession = await checkoutFor(early);
  await deliver("charge.refunded", { payment_intent: "pi_fuzz_early", amount: 1000, amount_refunded: 1000 });
  await Promise.all(Array.from({ length: 4 }, () => deliver("checkout.session.completed", { id: earlySession, payment_status: "paid", payment_intent: "pi_fuzz_early" })));
  assert.equal(await bal(early.key), 0);
  // Partial-refund arithmetic with awkward numbers.
  const odd = await newPerson(0);
  const oddSession = await checkoutFor(odd, "label");
  await deliver("checkout.session.completed", { id: oddSession, payment_status: "paid", payment_intent: "pi_fuzz_odd" });
  const label = await bal(odd.key);
  for (const [amount, refunded] of [[10000, 1], [10000, 3333], [3, 1], [0, 0], [-100, -50], [10000, -5000], [10000, 20000], [1e-300, 1e-300], [new Raw("1e999"), 5], [5, new Raw("1e999")], ["10000", "5000"], [null, null], [10000, new Raw("0.4")], [10000, new Raw("-0")], [10000, 10000]] as [unknown, unknown][]) {
    const res = await deliver("charge.refunded", { payment_intent: "pi_fuzz_odd", amount, amount_refunded: refunded });
    inspect(res, "POST", "/v1/billing/webhook", { actor: null, allow5xx: [] });
    const now = await bal(odd.key);
    if (now > label) record("MONEY", "POST", "/v1/billing/webhook", res.status, "-", res.req, res.text, `a refund event INCREASED the balance from ${label} to ${now}`);
    if (now < 0) record("MONEY", "POST", "/v1/billing/webhook", res.status, "-", res.req, res.text, `a refund event took the balance below zero (${now}) of a ${label}-credit pack`);
  }
  await ledger("stripe");
  settle("stripe webhook");
});

test("stripe checkout: bad packs, bodies and a burst of sessions", async () => {
  const p = await newPerson(0);
  const r = rngFor("checkout");
  for (const pack of ["starter", "STARTER", " starter", "starter ", "starter\u0000", "__proto__", "constructor", ["starter"], { id: "starter" }, null, 5, true, "free", "", "label,starter", "starter&amount=1", new Raw('"starter"'), "Starter", "../starter"]) {
    const res = await hit("POST", "/v1/billing/checkout", { key: p.key, body: ser({ pack }) });
    inspect(res, "POST", "/v1/billing/checkout", { actor: p, self: p.key });
    if (res.status === 201 && !(pack === "starter" || (pack instanceof Raw && pack.text === '"starter"'))) record("CHECKOUT", "POST", "/v1/billing/checkout", 201, "-", res.req, res.text, `pack ${ser(pack)} opened a checkout`);
  }
  for (let i = 0; i < 40; i += 1) { const res = await hit("POST", "/v1/billing/checkout", { key: p.key, body: mutate(r, { pack: "starter" }) }); inspect(res, "POST", "/v1/billing/checkout", { actor: p, self: p.key }); }
  // No-key-account keys cannot buy; the checkout's amount always comes from the server's own price list.
  const burst = await Promise.all(Array.from({ length: 70 }, () => hit("POST", "/v1/billing/checkout", { key: p.key, body: ser({ pack: "label" }) })));
  burst.forEach((res) => inspect(res, "POST", "/v1/billing/checkout", { actor: p, self: p.key }));
  const rows = Number((await w.db.prepare("SELECT COUNT(*) AS n FROM purchases WHERE account_id = ?").bind(p.account).first<{ n: number }>())?.n);
  if (rows > 60 && !burst.some((x) => x.status === 429)) record("CHECKOUT_NO_LIMIT", "POST", "/v1/billing/checkout", 201, "-", "70 x POST /v1/billing/checkout {\"pack\":\"label\"}", `${rows} pending purchase rows and ${rows} Stripe sessions for one account`, "no rate limit or cap on pending checkouts per account (each opens a Stripe session and writes a row)");
  settle("checkout");
});

test("money: a song's words are paid once however many ask at once, and a piece is transcribed once", async () => {
  const p = await newPerson(2000);
  const id = p.song;
  const price = (await callJson("GET", `/v1/media/${id}/lyrics?seconds=120`, p.key)).body.credits as number;
  const start = await bal(p.key);
  const asks = await Promise.all(Array.from({ length: 10 }, () => hit("POST", `/v1/media/${id}/lyrics`, { key: p.key, body: ser({ seconds: 120, credits: price }) })));
  asks.forEach((res) => inspect(res, "POST", `/v1/media/${id}/lyrics`, { actor: p, self: p.key }));
  const paid = Number((await w.db.prepare("SELECT COUNT(*) AS n FROM credit_events WHERE account_id = ? AND reason = 'spend' AND ref LIKE ?").bind(p.account, `lyrics:${id.slice(6)}:%`).first<{ n: number }>())?.n);
  if (paid !== 1 || start - (await bal(p.key)) !== price) record("LYRICS_DOUBLE_CHARGE", "POST", "/v1/media/:id/lyrics", 0, "-", `10 parallel POST /v1/media/${id}/lyrics {"seconds":120,"credits":${price}}`, `statuses ${asks.map((x) => x.status).join(",")}; ${paid} spend events; balance fell ${start - (await bal(p.key))} for a ${price}-credit price`, "a parallel start is not guarded: each request reads 'no row yet', then spends under its own timestamped ref");
  // Pieces: the same piece sent in parallel is one paid transcription at the model, not ten.
  const before = hits.transcribe;
  const sends = await Promise.all(Array.from({ length: 10 }, () => hit("PUT", `/v1/media/${id}/lyrics/pieces/0`, { key: p.key, body: pcmWav(5), type: "application/octet-stream" })));
  sends.forEach((res) => inspect(res, "PUT", `/v1/media/${id}/lyrics/pieces/:id`, { actor: p, self: p.key, allow5xx: [] }));
  if (hits.transcribe - before > 1) record("LYRICS_PIECE_AMPLIFICATION", "PUT", "/v1/media/:id/lyrics/pieces/:n", 200, "-", `10 parallel PUT /v1/media/${id}/lyrics/pieces/0`, `${hits.transcribe - before} transcription calls at OpenRouter for one paid piece (statuses ${sends.map((x) => x.status).join(",")})`, "the stored-piece check happens before the model call and the insert after it, so parallel sends each call the model");
  // Hostile prices.
  for (const seconds of [0, 0.5, 1, 599.99, 600, 601, -1, 1e999, new Raw("1e-999"), "120", null, [120], new Raw("NaN"), 120.0000001]) for (const credits of [price, 0, -price, price + 1, 1.5, "2", new Raw("1e999"), null]) {
    const res = await hit("POST", `/v1/media/${p.photo}/lyrics`, { key: p.key, body: ser({ seconds, credits }) });
    inspect(res, "POST", "/v1/media/:id/lyrics", { actor: p, self: p.key });
  }
  for (const secs of ["1e999", "-5", "0", "NaN", "abc", "99999999999", "0x10", "", "1e-999", "120abc"]) inspect(await hit("GET", `/v1/media/${id}/lyrics?seconds=${secs}`, { key: p.key }), "GET", `/v1/media/${id}/lyrics`, { actor: p, self: p.key });
  await ledger("lyrics");
  settle("money: lyrics");
});

test("money: abandoned reels are refunded once however many sweeps run at once", async () => {
  const p = await newPerson(2000);
  const start = await bal(p.key);
  const reels: string[] = [];
  for (let i = 0; i < 3; i += 1) { const q = await quoteReel(p, 2, "abandon"); assert.equal((await callJson("POST", `/v1/reels/${q.id}/approve`, p.key, { credits: q.credits })).status, 202); reels.push(q.id); }
  assert.equal(await bal(p.key), start - 600);
  for (const id of reels) await w.db.prepare("UPDATE reels SET approved_at = ? WHERE id = ?").bind(new Date(Date.now() - 25 * 3600_000).toISOString(), id).run();
  const sweeps = await Promise.all(Array.from({ length: 6 }, () => hit("POST", "/v1/admin/sweep", { key: "op-test" })));
  sweeps.forEach((res) => inspect(res, "POST", "/v1/admin/sweep", { actor: null }));
  assert.equal(await bal(p.key), start, "refunded exactly what was approved and never started, once");
  await hit("POST", "/v1/admin/sweep", { key: "op-test" });
  assert.equal(await bal(p.key), start, "a later sweep refunds nothing more");
  await ledger("sweep");
  settle("money: sweep");
});

test("caps hold under parallel requests: references, quotes a day, starters, open uploads", async () => {
  const p = await newPerson(5000);
  const refs = await Promise.all(Array.from({ length: 75 }, (_, i) => hit("POST", "/v1/refs", { key: p.key, body: ser({ media: p.image, name: `Cap${i}`, role: "prop" }) })));
  refs.forEach((res) => inspect(res, "POST", "/v1/refs", { actor: p, self: p.key }));
  const nRefs = Number((await w.db.prepare("SELECT COUNT(*) AS n FROM refs WHERE key_id IN (SELECT id FROM api_keys WHERE account_id = ?)").bind(p.account).first<{ n: number }>())?.n);
  if (nRefs > 60) record("CAP_RACE", "POST", "/v1/refs", 201, "-", "75 parallel POST /v1/refs", `${nRefs} references (cap 60)`, "the reference-bank cap is a count then an insert");
  const quotes = await batches(Array.from({ length: 130 }, () => () => hit("POST", "/v1/reels/quote", { key: p.key, body: ser({ plan: { title: "cap", aspect: "9:16", scenes: [{ image: p.image, prompt: "a slow push-in", seconds: 5 }] } }) })), 130);
  quotes.forEach((res) => inspect(res, "POST", "/v1/reels/quote", { actor: p, self: p.key }));
  const nQuotes = Number((await w.db.prepare("SELECT COUNT(*) AS n FROM reels WHERE account_id = ?").bind(p.account).first<{ n: number }>())?.n);
  if (nQuotes > 101) record("CAP_RACE", "POST", "/v1/reels/quote", 201, "-", "130 parallel POST /v1/reels/quote", `${nQuotes} quotes in a day (cap 100)`, "the daily quote cap is a count then an insert");
  const q = await newPerson(0);
  const starters = await Promise.all(Array.from({ length: 10 }, () => hit("POST", "/v1/media/starter", { key: q.key, body: ser({ id: "plank" }) })));
  starters.forEach((res) => inspect(res, "POST", "/v1/media/starter", { actor: q, self: q.key }));
  const copies = Number((await w.db.prepare("SELECT COUNT(*) AS n FROM media WHERE name = 'starter-plank.webp' AND key_id IN (SELECT id FROM api_keys WHERE account_id = ?)").bind(q.account).first<{ n: number }>())?.n);
  if (copies > 1) record("CAP_RACE", "POST", "/v1/media/starter", 200, "-", "10 parallel POST /v1/media/starter {id:plank}", `${copies} copies of one starter stored`, "'their earlier copy' is looked up before it is stored, so parallel requests each store one (storage and R2 writes)");
  settle("caps");
});

test("bodies of the wrong top-level type: every route that reads JSON answers 4xx, not 500", async () => {
  const a = people[0];
  const bodies = ["null", "[]", "0", '"x"', "true", "{}", "[null]", "", " ", "\u0000", "{\"__proto__\":null}"];
  const jobs: (() => Promise<void>)[] = [];
  for (const spec of SPECS.filter((s) => s.m !== "GET" && s.m !== "DELETE" && s.auth !== "none" && callable(s))) {
    for (const body of bodies) jobs.push(async () => {
      const route = spec.p.replace(/\{(\w+)\}/g, (_m, t: string) => ({ reel: a.quoted, media: a.song, ref: a.refId, upload: a.upload, tpl: ctx.templates[0], acct: a.account, n: "1" } as Record<string, string>)[t] ?? "x");
      const key = spec.auth === "op" ? "op-test" : spec.auth === "operator" ? boss.key : a.key;
      const res = await hit(spec.m, route, { key, body });
      inspect(res, spec.m, route, { actor: spec.auth === "user" ? a : null, self: key });
    });
  }
  for (const body of bodies) for (const route of ["/v1/auth/code", "/v1/auth/verify"]) jobs.push(async () => inspect(await hit("POST", route, { body, headers: { "cf-connecting-ip": "10.99.1.1" } }), "POST", route, { actor: null }));
  await batches(jobs, 8);
  settle("body types");
});

test("sign-in and welcome credits: codes, aliases, rate limits and the one-time grant", async () => {
  const welcome = await startWorker(fakeUpstream, { SIGNUP_CREDITS: "100", OPERATOR_EMAILS: "" });
  try {
    const r = rngFor("signin");
    const post = (route: string, body: unknown, ip: string) => welcome.mf.dispatchFetch(`http://localhost${route}`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: typeof body === "string" ? body : ser(body) }).then(async (x) => { const text = await x.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ } return { status: x.status, text, json, type: x.headers.get("content-type") ?? "", headers: x.headers, hang: false, req: `POST ${route} ${typeof body === "string" ? body.slice(0, 200) : ser(body).slice(0, 200)} ip=${ip}` } as Res & { req: string }; });
    // Bodies and addresses.
    const emails = ["", " ", "a", "a@b", "a@b.c", "@x.com", "a@@x.com", "a b@x.com", "a@x .com", `${"a".repeat(65)}@x.com`, `a@${"b".repeat(191)}.com`, "a@x.toolongtldxxxxxxxxxxxxxxxxxxxxxxxx", "<script>@x.com", "a@x.com\r\nBcc: victim@x.com", "a@x.com,b@x.com", "a@x.com;b@x.com", "a@x.com\u0000", "‮a@x.com", "ａ@x.com", "a@x.com ", "A@X.COM", ["a@x.com"], { toString: 1 }, null, 5, true];
    for (const [i, email] of emails.entries()) for (const turnstile of ["turnstile-ok", "", null, 5, ["turnstile-ok"], "x".repeat(5000)]) {
      const ip = `10.7.${i}.${turnstile ? String(turnstile).length % 250 : 0}`;
      const res = await post("/v1/auth/code", { email, turnstile }, ip);
      inspect(res, "POST", "/v1/auth/code", { actor: null });
      if (res.status === 202 && turnstile !== "turnstile-ok") record("SIGNIN", "POST", "/v1/auth/code", 202, "-", res.req, res.text, `a code was sent with turnstile=${ser(turnstile)}`);
    }
    // Verify: wrong codes, a code reused, parallel guessing of one code, attempts reset by asking again.
    const email = "guess@fuzz.example.com";
    await post("/v1/auth/code", { email, turnstile: "turnstile-ok" }, "10.8.0.1");
    const sent = welcome.mail.filter((m) => m.to === email).at(-1)?.text ?? "";
    const code = /\b(\d{6})\b/.exec(sent)?.[1] as string;
    assert.ok(code, "the code mail arrived");
    for (const bad of ["", "000000", "12345", "1234567", " 123456", "12345a", "١٢٣٤٥٦", "0".repeat(6), [code], { code }, null, 123456, new Raw(code), `${code}\u0000`, `${code} `, `+${code}`, `${code}.0`]) {
      const res = await post("/v1/auth/verify", { email, code: bad instanceof Raw ? bad : bad }, "10.8.0.2");
      inspect(res, "POST", "/v1/auth/verify", { actor: null });
      if (res.status === 201 && bad !== `${code} `) record("SIGNIN", "POST", "/v1/auth/verify", 201, "-", res.req, res.text, `code ${ser(bad)} signed in`);
    }
    const attempts = Number((await welcome.db.prepare("SELECT attempts FROM login_codes WHERE email = ?").bind(email).first<{ attempts: number }>())?.attempts ?? 0);
    assert.ok(attempts <= 5, `attempts are capped at 5 (${attempts})`);
    await post("/v1/auth/code", { email, turnstile: "turnstile-ok" }, "10.8.0.3");
    const code2 = /\b(\d{6})\b/.exec(welcome.mail.filter((m) => m.to === email).at(-1)?.text ?? "")?.[1] as string;
    const race = await Promise.all(Array.from({ length: 12 }, () => post("/v1/auth/verify", { email, code: code2 }, "10.8.0.4")));
    race.forEach((res) => inspect(res, "POST", "/v1/auth/verify", { actor: null }));
    assert.equal(race.filter((x) => x.status === 201).length, 1, "a code signs in once");
    const hourly = await Promise.all(Array.from({ length: 10 }, () => post("/v1/auth/code", { email: "flood@fuzz.example.com", turnstile: "turnstile-ok" }, `10.9.${r.int(0, 250)}.${r.int(0, 250)}`)));
    hourly.forEach((res) => inspect(res, "POST", "/v1/auth/code", { actor: null }));
    const flooded = welcome.mail.filter((m) => m.to === "flood@fuzz.example.com").length;
    if (flooded > 3) record("SIGNIN_RATE_LIMIT_RACE", "POST", "/v1/auth/code", 202, "-", "10 parallel POST /v1/auth/code {email: flood@…, turnstile: ok} from 10 addresses", `${flooded} sign-in mails sent to one address (limit: 3 an hour)`, "the per-email and per-address limits are a SELECT then an INSERT: parallel requests all pass the check");
    // Welcome credits: one per inbox (aliases), three per address a day, and never two for parallel sign-ups.
    const grantsFor = async (inbox: string[]) => { let total = 0; for (const addr of inbox) total += Number((await welcome.db.prepare("SELECT COALESCE(SUM(delta), 0) AS n FROM credit_events WHERE account_id = (SELECT id FROM accounts WHERE email = ?)").bind(addr).first<{ n: number }>())?.n ?? 0); return total; };
    const signed = async (addr: string, ip: string) => { await post("/v1/auth/code", { email: addr, turnstile: "turnstile-ok" }, ip); const c = /\b(\d{6})\b/.exec(welcome.mail.filter((m) => m.to === addr).at(-1)?.text ?? "")?.[1]; return c ? post("/v1/auth/verify", { email: addr, code: c }, ip) : null; };
    const aliases = ["target.name@gmail.com", "targetname@gmail.com", "target.name+a@gmail.com", "t.a.r.g.e.t.name@googlemail.com", "TargetName@Gmail.com", "targetname+b@gmail.com"];
    for (const addr of aliases) await signed(addr, `10.20.${aliases.indexOf(addr)}.1`);
    const aliasTotal = await grantsFor(aliases.map((x) => x.toLowerCase()));
    if (aliasTotal > 100) record("WELCOME_ALIAS", "POST", "/v1/auth/verify", 201, "-", `sign in as ${aliases.join(", ")}`, `${aliasTotal} welcome credits to one Gmail inbox`, "aliases of one Gmail inbox each got the welcome credits");
    // One address, many accounts: capped at three a day.
    for (let i = 0; i < 6; i += 1) await signed(`same.ip.${i}@fuzz.example.com`, "10.30.0.1");
    const sameIp = await grantsFor([0, 1, 2, 3, 4, 5].map((i) => `same.ip.${i}@fuzz.example.com`));
    if (sameIp > 300) record("WELCOME_IP", "POST", "/v1/auth/verify", 201, "-", "6 sign-ups from 10.30.0.1", `${sameIp} welcome credits from one address`, "more than three welcome grants from one address in a day");
    // The same /64 IPv6 network is one household: addresses that differ only in the host half share the cap?
    for (let i = 0; i < 6; i += 1) await signed(`v6.${i}@fuzz.example.com`, `2001:db8:1:2:${i}:${i}:${i}:${i}`);
    const v6 = await grantsFor([0, 1, 2, 3, 4, 5].map((i) => `v6.${i}@fuzz.example.com`));
    if (v6 > 300) record("WELCOME_IPV6", "POST", "/v1/auth/verify", 201, "-", "6 sign-ups from 2001:db8:1:2:N:N:N:N (one /64)", `${v6} welcome credits across one /64`, "the per-address welcome cap and the code-request cap key on the full IPv6 address, so one /64 (and a catch-all domain) farms credits without limit");
    // Parallel first sign-ups of one new inbox.
    const par = `parallel.${SEED % 1000}@fuzz.example.com`;
    await post("/v1/auth/code", { email: par, turnstile: "turnstile-ok" }, "10.40.0.1");
    const pc = /\b(\d{6})\b/.exec(welcome.mail.filter((m) => m.to === par).at(-1)?.text ?? "")?.[1] as string;
    await Promise.all(Array.from({ length: 5 }, (_, i) => post("/v1/auth/verify", { email: par, code: pc }, `10.40.1.${i}`)));
    assert.ok((await grantsFor([par])) <= 100, "parallel verification of one inbox is welcomed once");
    const rows = await welcome.db.prepare("SELECT account_id, COUNT(*) AS n FROM credit_events WHERE reason = 'grant' AND ref LIKE 'signup:%' GROUP BY account_id HAVING n > 1").all();
    assert.deepEqual(rows.results, [], "no account has two welcome grants");
  } finally {
    await welcome.mf.dispose();
  }
  settle("sign-in");
});

test("google callback: tampered cookies, states and codes redirect, never crash", async () => {
  const r = rngFor("google");
  const start = await w.mf.dispatchFetch("http://localhost/v1/auth/google/start?n=page-token-0123456789abcdef", { redirect: "manual" });
  assert.equal(start.status, 302);
  const cookie = (start.headers.get("set-cookie") as string).split(";")[0];
  const [name, value] = [cookie.slice(0, cookie.indexOf("=")), cookie.slice(cookie.indexOf("=") + 1)];
  const [body, sig] = value.split(".");
  const cookies = [cookie, `${name}=`, `${name}=x`, `${name}=${body}`, `${name}=${body}.`, `${name}=.${sig}`, `${name}=${body}.${sig}x`, `${name}=${body}.${sig.slice(1)}`, `${name}=${sig}.${body}`, `${name}=${body}.${sig}.${sig}`, `${name}=${"A".repeat(3000)}.${"B".repeat(86)}`, `${name}=%00.%00`, `${name}=${body}%2e${sig}`, "", "other=1", `${name}=${body}.${sig}; ${name}=x`];
  const jobs: (() => Promise<void>)[] = [];
  for (const c of cookies) for (const q of ["", "?code=c&state=s", "?error=access_denied", "?code=c", "?state=s", `?code=${"x".repeat(5000)}&state=${"y".repeat(5000)}`, "?code=c&state=", "?code[]=a&state[]=b", "?code=c&code=d&state=s&state=t"]) {
    jobs.push(async () => {
      const res = await hit("GET", `/v1/auth/google/callback${q}`, { headers: c ? { cookie: c } : {} });
      inspect(res, "GET", "/v1/auth/google/callback", { actor: null });
      if (res.status !== 302) record("GOOGLE", "GET", "/v1/auth/google/callback", res.status, "-", res.req, res.text, "the callback should always redirect");
      if ((res.headers.get("location") ?? "").includes("signin=")) record("GOOGLE", "GET", "/v1/auth/google/callback", res.status, "-", res.req, res.text, "a key was issued without a valid flow");
    });
  }
  for (const n of ["", "short", "page-token-0123456789abcdef", "a".repeat(65), "a b c d e f g h i j k l", "<script>", "../x", "%0d%0aSet-Cookie:x=y", "page-token-0123456789abcdef\r\nx: y", "page-token-0123456789abcdef&signin=evil"]) {
    jobs.push(async () => {
      const res = await hit("GET", `/v1/auth/google/start?n=${encodeURIComponent(n)}`, {});
      inspect(res, "GET", "/v1/auth/google/start", { actor: null });
      const loc = res.headers.get("location") ?? "";
      if (res.status !== 302 || !(loc.startsWith("https://accounts.google.com/") || loc.startsWith("http://localhost/#"))) record("GOOGLE", "GET", "/v1/auth/google/start", res.status, "-", res.req, loc, "the start should redirect to Google or back to the page");
    });
  }
  void r;
  await batches(jobs, 10);
  settle("google");
});

// ---------------------------------------------------------------------------------------------------------------
// 7. A broken upstream: 5xx is expected here, but never a loss of credits and never a stack trace.
// ---------------------------------------------------------------------------------------------------------------
test("upstream down: video submit failures and hostile provider answers cost nothing and leak nothing", async () => {
  const p = await newPerson(5000);
  const r = rngFor("upstream");
  const results: (Res & { req: string })[] = [];
  upstream.breakVideo = true;
  for (let i = 0; i < 6; i += 1) {
    const q = await quoteReel(p, 2, "upstream");
    const approved = await callJson("POST", `/v1/reels/${q.id}/approve`, p.key, { credits: q.credits });
    assert.equal(approved.status, 202);
    for (const scene of [1, 2]) results.push(await hit("POST", `/v1/reels/${q.id}/scenes/${scene}/start`, { key: p.key, body: ser({ images: [p.image] }) }));
    results.push(await hit("POST", "/mcp", { key: p.key, body: ser(rpc(1, "tools/call", { name: "make_scenes", arguments: { reel: q.id } })) }));
    results.push(await hit("POST", "/mcp", { key: p.key, body: ser(rpc(1, "tools/call", { name: "check_reel", arguments: { reel: q.id } })) }));
  }
  upstream.breakVideo = false;
  results.forEach((res) => inspect(res, "POST", "/v1/reels/:id/scenes/:n/start", { actor: p, self: p.key, allow5xx: [502, 503, 504] }));
  // Wild provider answers over many starts and polls.
  for (let i = 0; i < Math.round(8 * SCALE); i += 1) {
    const q = await quoteReel(p, 3, "wild");
    await callJson("POST", `/v1/reels/${q.id}/approve`, p.key, { credits: q.credits });
    for (const scene of [1, 2, 3]) {
      upstream.videoMode = r.pick(["ok", "ok", "noid", "evilpoll", "html"]);
      for (const call of [() => hit("POST", `/v1/reels/${q.id}/scenes/${scene}/start`, { key: p.key, body: ser({ images: [p.image] }) }), () => hit("POST", `/v1/reels/${q.id}/scenes/${scene}/poll`, { key: p.key }), () => hit("POST", `/v1/reels/${q.id}/scenes/${scene}/poll`, { key: p.key })]) {
        const out = await call();
        inspect(out, "POST", `/v1/reels/:id/scenes/:n/${upstream.videoMode}`, { actor: p, self: p.key, allow5xx: [502, 504] });
      }
    }
    upstream.videoMode = "ok";
    inspect(await hit("POST", `/v1/reels/${q.id}/finish`, { key: p.key, body: ser({ video: p.video, qa: r.pick([{}, null, { cuts: "x" }, { sync: hostile(r) }]) }) }), "POST", "/v1/reels/:id/finish", { actor: p, self: p.key });
  }
  inspect(await hit("POST", "/v1/admin/sweep", { key: "op-test" }), "POST", "/v1/admin/sweep", { actor: null });
  // No key leaves for any host but OpenRouter (and Stripe, with Stripe's own key).
  const strays = outbound.filter((o) => o.auth && o.auth.includes("sk-or-test") && o.host !== "openrouter.test");
  assert.deepEqual(strays, [], "the OpenRouter key went to a host that is not OpenRouter");
  const stripeAuth = outbound.filter((o) => o.host === "stripe.test" && o.auth !== `Basic ${btoa("sk_test_fake:")}`);
  assert.deepEqual(stripeAuth, []);
  await ledger("upstream");
  settle("upstream");
});

// ---------------------------------------------------------------------------------------------------------------
// Findings: one deterministic test each.
// Each of these is a bug found by the sweeps above, reduced to the request that shows it and asserting what the API
// should do. They FAIL until the bug is fixed. Severity in brackets is the fuzzer's judgement (see the report).
// ---------------------------------------------------------------------------------------------------------------
test("F1 [medium] parallel approvals of one quote: the losers get a 409, not a 500 (the charge is already safe)", async () => {
  const p = await newPerson(5000);
  const seen: number[] = [];
  for (let round = 0; round < 15; round += 1) {
    const q = await quoteReel(p);
    const before = await bal(p.key);
    const answers = await Promise.all(Array.from({ length: 12 }, () => hit("POST", `/v1/reels/${q.id}/approve`, { key: p.key, body: ser({ credits: q.credits }) })));
    seen.push(...answers.map((x) => x.status));
    assert.equal(before - (await bal(p.key)), q.credits, "charged exactly once whatever the answers");
    assert.equal(answers.filter((x) => x.status === 202).length, 1);
  }
  assert.deepEqual(seen.filter((x) => x >= 500), [], `losers of the race answered ${[...new Set(seen)].join(",")}: the second INSERT of the same 'spend' ref hits UNIQUE(reason, ref) in credit_events and surfaces as 500 (reels.ts approve -> credits.ts spendStatement)`);
});

test("F1b [medium] the loser of an approval race, replayed deterministically: the winner's spend is already in the ledger, the loser answers 409 not 500", async () => {
  const p = await newPerson(1000);
  const q = await quoteReel(p);
  // What the loser sees: the reel still reads 'quoted' when it checks, and by the time its batch runs the winner's
  // spend (ref = the reel id) is committed. Putting that row in by hand is exactly the interleaving.
  await w.db.prepare("INSERT INTO credit_events (account_id, delta, reason, ref, created_at) VALUES (?, ?, 'spend', ?, ?)").bind(p.account, -q.credits, q.id, new Date().toISOString()).run();
  const res = await hit("POST", `/v1/reels/${q.id}/approve`, { key: p.key, body: ser({ credits: q.credits }) });
  await w.db.prepare("DELETE FROM credit_events WHERE reason = 'spend' AND ref = ?").bind(q.id).run();
  assert.ok(res.status < 500, `${res.status} ${res.text}: the batch [spendStatement, UPDATE reels] throws on UNIQUE(reason, ref) instead of reporting that the quote was already approved (reels.ts approve)`);
});

test("F2 [medium] sign-in codes: ten parallel requests for one address send at most three mails an hour", async () => {
  const email = `flood-${SEED}@fuzz.example.com`;
  await Promise.all(Array.from({ length: 12 }, (_, i) => hit("POST", "/v1/auth/code", { body: ser({ email, turnstile: "turnstile-ok" }), headers: { "cf-connecting-ip": `10.77.${i}.1` } })));
  const sent = w.mail.filter((m) => m.to === email).length;
  assert.ok(sent <= 3, `${sent} sign-in mails went to one address (auth.ts requestCode reads the counts with a SELECT, then INSERTs the request: the check and the record are not one statement)`);
});

test("F3 [medium] a lyrics piece sent ten times at once is transcribed (and paid for at OpenRouter) once", async () => {
  const p = await newPerson(500);
  const price = (await callJson("GET", `/v1/media/${p.song}/lyrics?seconds=120`, p.key)).body.credits;
  assert.equal((await callJson("POST", `/v1/media/${p.song}/lyrics`, p.key, { seconds: 120, credits: price })).status, 201);
  const before = hits.transcribe;
  const sends = await Promise.all(Array.from({ length: 10 }, () => hit("PUT", `/v1/media/${p.song}/lyrics/pieces/0`, { key: p.key, body: pcmWav(5), type: "application/octet-stream" })));
  assert.ok(sends.every((x) => x.status === 200), sends.map((x) => x.status).join());
  assert.equal(hits.transcribe - before, 1, "lyrics.ts putPiece checks lyrics_chunks, calls the model, then INSERT OR IGNOREs: parallel sends each call the model");
});

test("F4a [low] the reference bank holds at most 60 pictures even when they arrive at once", async () => {
  const p = await newPerson(0);
  await Promise.all(Array.from({ length: 80 }, (_, i) => hit("POST", "/v1/refs", { key: p.key, body: ser({ media: p.image, name: `Cap${i}`, role: "prop" }) })));
  const refs = Number((await w.db.prepare("SELECT COUNT(*) AS n FROM refs WHERE key_id IN (SELECT id FROM api_keys WHERE account_id = ?)").bind(p.account).first<{ n: number }>())?.n);
  assert.ok(refs <= 60, `${refs} references, cap 60 (refs.ts insertRef: count, then insert)`);
});

test("F4b [low] at most 100 quotes a day even when they arrive at once", async () => {
  const p = await newPerson(0);
  await Promise.all(Array.from({ length: 130 }, () => hit("POST", "/v1/reels/quote", { key: p.key, body: ser({ plan: { title: "cap", aspect: "9:16", scenes: [{ image: p.image, prompt: "a slow push-in", seconds: 5 }] } }) })));
  const quotes = Number((await w.db.prepare("SELECT COUNT(*) AS n FROM reels WHERE account_id = ?").bind(p.account).first<{ n: number }>())?.n);
  assert.ok(quotes <= 100, `${quotes} quotes in a day, cap 100 (reels.ts storeQuote: count, then insert)`);
});

test("F4c [low] ten parallel requests for one starter store one copy", async () => {
  const q = await newPerson(0);
  await Promise.all(Array.from({ length: 10 }, () => hit("POST", "/v1/media/starter", { key: q.key, body: ser({ id: "plank" }) })));
  const copies = Number((await w.db.prepare("SELECT COUNT(*) AS n FROM media WHERE name = 'starter-plank.webp' AND key_id IN (SELECT id FROM api_keys WHERE account_id = ?)").bind(q.account).first<{ n: number }>())?.n);
  assert.equal(copies, 1, "starters.ts starterMedia looks for the earlier copy, then stores one (each copy is an R2 write and stored bytes)");
});

test("F5 [low] a JSON body of null (or any non-object) is a 400, not a 500, on every route that reads a field from it", async () => {
  const a = people[0];
  const routes: [string, string, string][] = [["POST", "/v1/rights", a.key], ["POST", "/v1/media/starter", a.key], ["POST", "/v1/refs/starter", a.key], ["POST", "/v1/templates/preview", a.key], ["POST", "/v1/reels/quote", a.key], ["POST", `/v1/reels/${a.quoted}/approve`, a.key], ["POST", "/v1/admin/keys", "op-test"], ["POST", "/v1/admin/grant", "op-test"], ["PUT", `/v1/admin/templates/${ctx.templates[0]}/preview`, "op-test"]];
  const failed: string[] = [];
  for (const [method, route, key] of routes) for (const body of ["null", "5", '"x"', "true"]) {
    const res = await hit(method, route, { key, body });
    if (res.status >= 500) failed.push(`${method} ${route.replace(/slp_\w+/, ":reel")} body=${body} -> ${res.status}`);
  }
  assert.deepEqual(failed, [], "worker.ts reads `((await readJson(request)) as {x?: unknown}).x` without checking it is an object");
});

test("F6 [low] completing an upload with a wrong etag or part list is a 400, and leaves the upload usable", async () => {
  const a = people[3];
  await w.db.prepare("DELETE FROM media WHERE status = 'uploading' AND source = 'upload' AND id <> ? AND key_id IN (SELECT id FROM api_keys WHERE account_id = ?)").bind(a.upload, a.account).run();
  const start = await callJson("POST", "/v1/media/uploads", a.key, { name: "x.png", bytes: png().length });
  const id = start.body.id as string;
  const part = await hit("PUT", `/v1/media/uploads/${id}/parts/1`, { key: a.key, body: png(), type: "application/octet-stream" });
  assert.equal(part.status, 200);
  const failed: string[] = [];
  for (const parts of [[{ partNumber: 1, etag: "wrong" }], [{ partNumber: 0, etag: part.json.etag }], [{ partNumber: 2, etag: "x" }], [null], ["x"], [{ partNumber: "1", etag: 5 }]]) {
    const res = await hit("POST", `/v1/media/uploads/${id}/complete`, { key: a.key, body: ser({ parts }) });
    if (res.status >= 500) failed.push(`${ser(parts)} -> ${res.status}`);
  }
  assert.deepEqual(failed, [], "media.ts completeUpload passes the client's parts straight to R2, whose errors are not HttpErrors");
  const good = await hit("POST", `/v1/media/uploads/${id}/complete`, { key: a.key, body: ser({ parts: [part.json] }) });
  assert.equal(good.status, 201, "the upload is still completable after the bad attempts");
});

test("F7 [low] MCP: an object with a non-function toString, or a deeply nested array, where a string is expected is a JSON-RPC error, not a 500", async () => {
  const a = people[2];
  const deep = new Raw("[".repeat(5000) + "]".repeat(5000));
  const calls: unknown[] = [
    rpc(1, "initialize", { protocolVersion: { toString: 1 } }), rpc(2, "tools/call", { name: { toString: 1 } }), rpc(3, "tools/call", { name: "get_reel", arguments: { reel: { toString: 1 } } }), rpc(4, "tools/call", { name: "get_reel", arguments: { reel: deep } }), rpc(5, "tools/call", { name: "approve_reel", arguments: { reel: { toString: 1 }, credits: 1 } }), rpc(6, "tools/call", { name: "make_scenes", arguments: { reel: { toString: 1 } } }),
  ];
  const failed: string[] = [];
  for (const call of calls) { const res = await hit("POST", "/mcp", { key: a.key, body: ser(call) }); if (res.status >= 500) failed.push(`${ser(call).slice(0, 120)} -> ${res.status}`); }
  assert.deepEqual(failed, [], "mcp.ts calls String() on client values (params.protocolVersion, params.name, args.reel): String({toString: 1}) throws");
});

test("F8 [low] a video provider answer without a job id, or an HTML gateway page, is a 502 and the scene can be started again", async () => {
  const p = await newPerson(1000);
  const failed: string[] = [];
  for (const mode of ["noid", "html"] as const) {
    const q = await quoteReel(p, 1, mode);
    assert.equal((await callJson("POST", `/v1/reels/${q.id}/approve`, p.key, { credits: q.credits })).status, 202);
    upstream.videoMode = mode;
    const res = await hit("POST", `/v1/reels/${q.id}/scenes/1/start`, { key: p.key, body: ser({ images: [p.image] }) });
    upstream.videoMode = "ok";
    if (res.status >= 500 && res.status !== 502) failed.push(`${mode}: start -> ${res.status}`);
    const again = await hit("POST", `/v1/reels/${q.id}/scenes/1/start`, { key: p.key, body: ser({ images: [p.image] }) });
    if (again.status === 409) failed.push(`${mode}: the scene stays claimed after the failed start (409 already_started); only the sweep frees it`);
  }
  assert.deepEqual(failed, [], "reels.ts startScene: `job.id` undefined goes into a D1 bind (TypeError), or res.json() throws on HTML, after the scene is already claimed");
});

test("F15 [low] a finished clip served by a storage host without a Content-Length is copied (or refused cleanly), not a 500 on every poll", async () => {
  const p = await newPerson(1000);
  const q = await quoteReel(p, 1, "chunked");
  assert.equal((await callJson("POST", `/v1/reels/${q.id}/approve`, p.key, { credits: q.credits })).status, 202);
  upstream.videoMode = "chunked";
  const started = await hit("POST", `/v1/reels/${q.id}/scenes/1/start`, { key: p.key, body: ser({ images: [p.image] }) });
  assert.equal(started.status, 202, started.text);
  const polls: number[] = [];
  for (let i = 0; i < 3; i += 1) polls.push((await hit("POST", `/v1/reels/${q.id}/scenes/1/poll`, { key: p.key })).status);
  upstream.videoMode = "ok";
  assert.ok(polls.every((x) => x < 500), `polls answered ${polls.join(",")}: reels.ts downloadVideo returns the storage host's response whenever it is ok, and media.ts storeMedia hands its body to R2.put(), which throws 'Provided readable stream must have a known length' for a chunked body (the OpenRouter content route, which would work, is never tried)`);
});

test("F9 [low] parallel starts of a song's words: no 500s and one charge", async () => {
  const p = await newPerson(3000);
  const seen: number[] = [];
  for (let round = 0; round < 6; round += 1) {
    const song = (await w.upload(p.key, `song${round}.wav`, wav(8000))).body.ref as string;
    const price = (await callJson("GET", `/v1/media/${song}/lyrics?seconds=120`, p.key)).body.credits;
    const before = await bal(p.key);
    const answers = await Promise.all(Array.from({ length: 10 }, () => hit("POST", `/v1/media/${song}/lyrics`, { key: p.key, body: ser({ seconds: 120, credits: price }) })));
    seen.push(...answers.map((x) => x.status));
    assert.equal(before - (await bal(p.key)), price, "charged once");
  }
  assert.deepEqual(seen.filter((x) => x >= 500), [], `statuses ${[...new Set(seen)].join(",")}: lyrics.ts startLyrics reads 'no row yet', then spends under a ref made from now(): two requests in one millisecond collide on UNIQUE(reason, ref)`);
});

test("F10 [low] a correctly signed Stripe event with a body that is not an event is acknowledged or refused, never a 500", async () => {
  const failed: string[] = [];
  for (const raw of ["null", "[]", "5", '"x"', "{", "", '{"type":"checkout.session.completed","data":null}', '{"type":"checkout.session.completed","data":{"object":{"id":{"a":1},"payment_status":"paid"}}}', '{"type":"checkout.session.completed","data":{"object":{"id":"cs_x","payment_status":"paid","metadata":{"pack":"starter","account":{"a":1}},"amount_total":1000,"currency":"usd"}}}']) {
    const res = await deliver("x", {}, { raw });
    if (res.status >= 500) failed.push(`${raw.slice(0, 80)} -> ${res.status}`);
  }
  assert.deepEqual(failed, [], "billing.ts stripeWebhook JSON.parse()s and dereferences a signed body with no shape check; Stripe retries a 5xx for days");
});

test("F11 [low] /v1/admin/grant (operator key): credits must be a positive safe integer, not a coerced string or a float-stored giant", async () => {
  const sub = await newPerson(0);
  const results: string[] = [];
  for (const credits of ["7", [7], true, 1e300, 1e19, 2 ** 53]) {
    const res = await hit("POST", "/v1/admin/grant", { key: "op-test", body: ser({ email: sub.email, credits, ref: `f11-${results.length}-${SEED}` }) });
    if (res.status === 200) results.push(`${ser(credits)} accepted`);
  }
  const bad = (await w.db.prepare("SELECT delta, typeof(delta) AS t FROM credit_events WHERE account_id = ? AND typeof(delta) <> 'integer'").bind(sub.account).all()).results;
  await w.db.prepare("DELETE FROM credit_events WHERE account_id = ? AND typeof(delta) <> 'integer'").bind(sub.account).run();
  assert.deepEqual([results, bad], [[], []], "worker.ts /v1/admin/grant does Number(body.credits); credits.ts grant() accepts any JS integer, so 1e300 is stored as a REAL and the account never runs out (the account-operator route caps at 5000)");
});

test("F12 [low] a request body past the limit is refused even when it arrives without a Content-Length", async () => {
  const a = people[0];
  const res = await hit("POST", "/mcp", { key: a.key, body: ser(rpc(1, "tools/call", { name: "studio_status", arguments: { pad: "x".repeat(17_500_000) } })) });
  assert.equal(res.status, 413, "mcp.ts and env.ts readJson check the Content-Length header only; a chunked body is read whole (readJson checks text.length after reading it; mcp.ts never does)");
});

test("F13 [low] welcome credits and code requests are limited per IPv6 /64, not per full address", async () => {
  const welcome = await startWorker(fakeUpstream, { SIGNUP_CREDITS: "100", OPERATOR_EMAILS: "" });
  try {
    let total = 0;
    for (let i = 0; i < 6; i += 1) {
      const email = `v6f.${i}.${SEED}@fuzz.example.com`;
      const ip = `2001:db8:9:9:${i}:${i}:${i}:${i}`;
      const asked = await welcome.call("POST", "/v1/auth/code", null, { email, turnstile: "turnstile-ok" }, undefined, { "cf-connecting-ip": ip });
      if (asked.status !== 202) continue;
      const verified = await welcome.call("POST", "/v1/auth/verify", null, { email, code: welcome.codeFor(email) }, undefined, { "cf-connecting-ip": ip });
      if (verified.status === 201) total += Number((await welcome.db.prepare("SELECT COALESCE(SUM(delta), 0) AS n FROM credit_events WHERE account_id = ?").bind(verified.body.account.id).first<{ n: number }>())?.n);
    }
    assert.ok(total <= 300, `${total} welcome credits across one /64 (3 a day per address is the stated cap): auth.ts keys requestCode and welcome() on the full ip string`);
  } finally {
    await welcome.mf.dispose();
  }
});

test("F14 [low] one account cannot open an unbounded number of Stripe Checkout sessions", async () => {
  const p = await newPerson(0);
  const answers = await batches(Array.from({ length: 120 }, () => () => hit("POST", "/v1/billing/checkout", { key: p.key, body: ser({ pack: "starter" }) })), 20);
  assert.ok(answers.some((x) => x.status === 429), "billing.ts startCheckout calls Stripe and inserts a pending purchase for every request, with no per-account limit");
});

// ---------------------------------------------------------------------------------------------------------------
// 8. The end: invariants over everything above.
// ---------------------------------------------------------------------------------------------------------------
test("ledger: after everything, every balance is the sum of its events and none is wrong", async () => {
  await ledger("the whole run");
  for (const p of [...people, victim, boss, broke]) assert.equal(await bal(p.key), await dbBal(p.account), "the reported balance is the ledger's sum");
  const stuck = Number((await w.db.prepare("SELECT COUNT(*) AS n FROM chat_turns WHERE outcome = 'running'").first<{ n: number }>())?.n);
  assert.equal(stuck, 0, "no chat turn is left holding credits");
  const dup = (await w.db.prepare("SELECT reason, ref, COUNT(*) AS n FROM credit_events GROUP BY reason, ref HAVING n > 1").all()).results;
  assert.deepEqual(dup, [], "no event twice");
  console.log(`[fuzz] cases=${cases} routes=${routesTouched.size} findings=${findings.size} clientErrors=${clientErrors}`);
  settle("final");
});


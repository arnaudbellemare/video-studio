// Templates on slopacc, like Melius's "Try template": a catalogue of recipes with what each needs and about what it
// costs; trying one turns the person's own pictures (and song) into a normal quote, nothing spent; the operator sets
// each template's preview from a finished reel.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { mp4, png, startWorker, wav } from "./harness.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
let jobs = 0;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.pathname === "/api/v1/videos" && request.method === "POST") return Response.json({ id: `gen-${++jobs}`, polling_url: `/api/v1/videos/gen-${jobs}`, status: "pending" }, { status: 202 });
    const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
    if (job?.[2]) return new Response(mp4(3000), { headers: { "content-type": "video/mp4", "content-length": String(mp4(3000).length) } });
    if (job) return Response.json({ id: job[1], status: "completed" });
    // The public-figure check on a singing scene's face (a plain description: nobody famous).
    if (url.pathname === "/api/v1/chat/completions") { await request.text(); return Response.json({ choices: [{ message: { content: "a person with short dark hair in a denim jacket." } }] }); }
    return new Response("unexpected", { status: 500 });
  }, { OPERATOR_EMAILS: "boss@example.com" });
});
after(async () => { await w.mf.dispose(); });

let accounts = 0;
async function person() {
  const email = `tpl${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  const face = (await w.upload(key, "me.png", png())).body.ref as string;
  const thing = (await w.upload(key, "bottle.png", png())).body.ref as string;
  return { key, face, thing };
}
type Scene = { prompt: string; with?: string[]; seconds: number; cut?: number; lipSync?: boolean; singer?: string; image?: string };
type Card = { id: string; name: string; group: string; inputs: { id: string; required: boolean; label: string }[]; credits: number; preview: string | null; poster: string; style: string | null };

test("the catalogue lists slop and marketing templates with what they need and about what they cost", async () => {
  const a = await person();
  const { templates } = (await w.call("GET", "/v1/templates", a.key)).body as { templates: Card[] };
  assert.ok(templates.length >= 9);
  assert.deepEqual([...new Set(templates.map((t) => t.group))].sort(), ["marketing", "slop"]);
  const rave = templates.find((t) => t.id === "rave-celebration") as Card;
  assert.deepEqual(rave.inputs.map((i) => [i.id, i.required]), [["character", true], ["song", false]]);
  assert.equal(rave.style, "Neon night");
  assert.equal(rave.credits, 300, "three 5 s scenes at 20 credits a second");
  assert.ok(templates.every((t) => t.preview === null), "no previews until the operator sets them");
  for (const t of templates) {
    assert.equal(t.poster, `/templates/${t.id}.webp`, `${t.id} has a poster`);
    assert.ok(existsSync(new URL(`../web${t.poster}`, import.meta.url)), `${t.poster} is in the repo`);
  }
  assert.equal((await w.call("GET", "/v1/templates", null)).status, 401);
});

test("a starter cast of characters and clothes comes with the catalogue and the reference bank, every picture in the repo", async () => {
  const a = await person();
  const { starters } = (await w.call("GET", "/v1/templates", a.key)).body as { starters: { id: string; name: string; role: string; url: string }[] };
  assert.ok(starters.length >= 12);
  assert.deepEqual([...new Set(starters.map((s) => s.role))].sort(), ["character", "wardrobe"]);
  for (const s of starters) assert.ok(existsSync(new URL(`../web${s.url}`, import.meta.url)), `${s.url} is in the repo`);
  assert.deepEqual((await w.call("GET", "/v1/refs", a.key)).body.starters, starters, "the same cast in Cast & references");
  const plank = starters.find((s) => s.id === "plank") as { name: string; role: string };
  assert.equal((await w.call("POST", "/v1/refs", a.key, { media: a.face, name: plank.name, role: plank.role })).status, 201, "a starter's name and role are valid for the bank");
  const tried = await w.call("POST", "/v1/templates/fruit-drama/try", a.key, { inputs: { character: a.face } });
  assert.equal(tried.status, 201, JSON.stringify(tried.body));
  assert.ok((tried.body.reel as { scenes: Scene[] }).scenes.every((s) => s.prompt.includes("STAR") && s.with?.join() === "STAR"));
});

test("trying a template turns your picture into a quote from its recipe, nothing spent", async () => {
  const a = await person();
  const before = (await w.call("GET", "/v1/studio", a.key)).body.credits.balance;
  const tried = await w.call("POST", "/v1/templates/rave-celebration/try", a.key, { inputs: { character: a.face } });
  assert.equal(tried.status, 201, JSON.stringify(tried.body));
  const reel = tried.body.reel as { status: string; credits: number; style: { id: string }; cast: { name: string; kind: string; image: string }[]; scenes: Scene[] };
  assert.equal(reel.status, "quoted");
  assert.deepEqual(reel.cast.map((c) => [c.name, c.kind, c.image]), [["STAR", "character", a.face]]);
  assert.equal(reel.style.id, "neon-night");
  assert.ok(reel.scenes.length === 3 && reel.scenes.every((s) => s.with?.join() === "STAR" && s.prompt.includes("STAR")));
  assert.equal(reel.credits, 300);
  assert.equal((await w.call("GET", "/v1/studio", a.key)).body.credits.balance, before, "a quote spends nothing");

  assert.equal((await w.call("POST", "/v1/templates/rave-celebration/try", a.key, { inputs: {} })).status, 400, "it needs your character");
  const b = await person();
  assert.equal((await w.call("POST", "/v1/templates/rave-celebration/try", b.key, { inputs: { character: a.face } })).status, 400, "only your own pictures");
  assert.equal((await w.call("POST", "/v1/templates/music-video-star/try", a.key, { inputs: { character: a.face } })).status, 400, "a singing template needs your song");
  assert.equal((await w.call("POST", "/v1/templates/nope/try", a.key, { inputs: {} })).status, 404);
});

test("a marketing template works without its optional person, and with a product as a prop", async () => {
  const a = await person();
  const tried = await w.call("POST", "/v1/templates/product-in-hand/try", a.key, { inputs: { product: a.thing } });
  assert.equal(tried.status, 201, JSON.stringify(tried.body));
  const reel = tried.body.reel as { cast: { name: string; kind: string }[]; scenes: Scene[] };
  assert.deepEqual(reel.cast.map((c) => [c.name, c.kind]), [["PRODUCT", "prop"]]);
  assert.ok(reel.scenes.every((s) => !s.prompt.includes("STAR") && s.prompt.includes("PRODUCT") && s.with?.join() === "PRODUCT"), "no STAR without a person: 'someone' holds it");
  const withPerson = await w.call("POST", "/v1/templates/product-in-hand/try", a.key, { inputs: { product: a.thing, character: a.face } });
  assert.deepEqual((withPerson.body.reel as { scenes: Scene[] }).scenes[0].with, ["STAR", "PRODUCT"]);
});

test("with a song, the scenes are cut on its bars and the singing shots sing", async () => {
  const a = await person();
  const tune = (await w.upload(a.key, "tune.wav", wav(8000))).body.ref as string;
  const beats = Array.from({ length: 240 }, (_, i) => i * 0.5);
  const profile = { grid: { bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), duration: 120, confidence: 0.6 }, bars: beats.filter((_, i) => i % 4 === 0).map((start) => ({ start, end: start + 2, energy: 0.6, vocal: 0.8 })), drop: 16, duration: 120 };
  assert.equal((await w.call("POST", `/v1/media/${tune.slice(6)}/analysis`, a.key, { profile })).status, 201);
  const tried = await w.call("POST", "/v1/templates/music-video-star/try", a.key, { inputs: { character: a.face, song: tune } });
  assert.equal(tried.status, 201, JSON.stringify(tried.body));
  const reel = tried.body.reel as { song: string; songStart: number; scenes: Scene[] };
  assert.equal(reel.song, tune);
  assert.ok(reel.scenes.every((s) => typeof s.cut === "number"), "every scene ends on a bar line");
  assert.ok(reel.scenes.some((s) => s.lipSync && s.singer === "STAR"), "the singing shots sing");
});

test("the operator sets a template's preview from a finished reel; customers cannot", async () => {
  const a = await person();
  const reel = (await w.call("POST", "/v1/templates/tiny-world/try", a.key, { inputs: { character: a.face } })).body.reel as { id: string; credits: number };
  assert.equal((await w.operator("PUT", "/v1/admin/templates/tiny-world/preview", { reel: reel.id })).status, 409, "a quote has no video yet");
  const approved = await w.call("POST", `/v1/reels/${reel.id}/approve`, a.key, { credits: reel.credits });
  assert.equal(approved.status, 202, JSON.stringify(approved.body));
  for (const n of [1, 2, 3]) {
    const started = await w.call("POST", `/v1/reels/${reel.id}/scenes/${n}/start`, a.key, { images: [a.face] });
    assert.equal(started.status, 202, `scene ${n}: ${JSON.stringify(started.body)}`);
    await w.call("POST", `/v1/reels/${reel.id}/scenes/${n}/poll`, a.key);
  }
  const video = (await w.upload(a.key, "reel.mp4", mp4(5000, "mp42"))).body.ref as string;
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/finish`, a.key, { video })).status, 200);
  assert.equal((await w.call("PUT", "/v1/admin/templates/tiny-world/preview", a.key, { reel: reel.id })).status, 401, "operator only");
  // The route is the operator's only under /v1/admin: any other first segment is no way around the operator check.
  for (const path of ["/v1/x/templates/tiny-world/preview", "/v1/studio/templates/tiny-world/preview"]) {
    for (const k of [null, a.key]) assert.notEqual((await w.call("PUT", path, k, { reel: reel.id })).status, 200, `${path} ${k ? "with" : "without"} a customer key`);
  }
  assert.equal(((await w.call("GET", "/v1/templates", a.key)).body.templates as Card[]).find((t) => t.id === "tiny-world")?.preview ?? null, null, "still no preview");
  assert.equal((await w.operator("PUT", "/v1/admin/templates/tiny-world/preview", { reel: reel.id })).status, 200);
  const card = ((await w.call("GET", "/v1/templates", a.key)).body.templates as Card[]).find((t) => t.id === "tiny-world") as Card;
  assert.match(card.preview ?? "", /^\/v1\/files\/med_[0-9a-f]{16}\.mp4\?exp=/);
});

test("the operator, signed in on the site, sets a preview from their own finished template video; nobody else can", async () => {
  const boss = await w.signIn("boss@example.com");
  const { version } = (await w.call("GET", "/v1/rights", boss)).body;
  await w.call("POST", "/v1/rights", boss, { version });
  await w.operator("POST", "/v1/admin/grant", { email: "boss@example.com", credits: 5000, ref: "grant-boss" });
  assert.equal((await w.call("GET", "/v1/studio", boss)).body.account.operator, true);
  const face = (await w.upload(boss, "me.png", png())).body.ref as string;
  const quoted = (await w.call("POST", "/v1/templates/vhs-memory/try", boss, { inputs: { character: face } })).body.reel as { id: string; credits: number; templateId: string };
  assert.equal(quoted.templateId, "vhs-memory");
  await w.call("POST", `/v1/reels/${quoted.id}/approve`, boss, { credits: quoted.credits });
  for (const n of [1, 2, 3]) {
    await w.call("POST", `/v1/reels/${quoted.id}/scenes/${n}/start`, boss, { images: [face] });
    await w.call("POST", `/v1/reels/${quoted.id}/scenes/${n}/poll`, boss);
  }
  const video = (await w.upload(boss, "reel.mp4", mp4(5000, "mp42"))).body.ref as string;
  assert.equal((await w.call("POST", `/v1/reels/${quoted.id}/finish`, boss, { video })).status, 200);
  const someone = await person();
  assert.equal((await w.call("GET", "/v1/studio", someone.key)).body.account.operator, false);
  assert.equal((await w.call("POST", "/v1/templates/preview", someone.key, { reel: quoted.id })).status, 403, "only operators");
  assert.equal((await w.call("POST", "/v1/templates/preview", boss, { reel: quoted.id })).status, 200);
  const card = ((await w.call("GET", "/v1/templates", someone.key)).body.templates as Card[]).find((t) => t.id === "vhs-memory") as Card;
  assert.ok(card.preview, "everyone sees the preview");
});

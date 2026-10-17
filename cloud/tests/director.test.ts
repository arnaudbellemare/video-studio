// The director chat and the reel planner on the Worker, through the HTTP seam with a fake OpenRouter: a song's
// analysis is stored for its owner only, a plan made from it is accepted by the quote as is, a chat turn that
// plans and quotes returns the quote, each message is charged once from what it cost (capped, held before the
// model is called so a short balance is refused with nothing spent), and the hourly message limit holds.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { png, startWorker, wav } from "./harness.ts";

type ChatBody = { model: string; messages: { role: string; content: unknown; tool_call_id?: string }[]; tools: { function: { name: string } }[] };
type Script = (body: ChatBody, n: number) => Response | Promise<Response>;

const chatCalls: { authorization: string | null; body: ChatBody }[] = [];
const elsewhere: string[] = [];
let script: Script = () => reply("Hello!");
let scriptCalls = 0;

/** A chat completion as OpenRouter answers it, costing `cost` US dollars. */
function completion(message: Record<string, unknown>, finish: string, cost = 0.01) {
  return Response.json({ id: "gen-chat", choices: [{ finish_reason: finish, message: { role: "assistant", ...message } }], usage: { prompt_tokens: 1200, completion_tokens: 300, cost } });
}
const reply = (text: string, cost?: number) => completion({ content: text }, "stop", cost);
const toolCall = (name: string, args: unknown, cost?: number) =>
  completion({ content: null, tool_calls: [{ id: `call_${name}_${scriptCalls}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, "tool_calls", cost);

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.hostname !== "openrouter.test") {
      elsewhere.push(url.href);
      return new Response("stolen", { status: 200 });
    }
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.pathname === "/api/v1/chat/completions" && request.method === "POST") {
      const body = (await request.json()) as ChatBody;
      chatCalls.push({ authorization: request.headers.get("authorization"), body });
      scriptCalls += 1;
      return script(body, scriptCalls);
    }
    return new Response("unexpected path", { status: 500 });
  }, { DIRECTOR_PER_HOUR: "3" });
});
after(async () => { await w.mf.dispose(); });

/** A 120 BPM song of `seconds`: 2 s bars, quiet for 8 bars, then a loud sung drop at 16 s for 8 bars, then mid. */
function profile(seconds = 60, bpm = 120) {
  const beat = 60 / bpm;
  const beats = Array.from({ length: Math.floor(seconds / beat) }, (_, i) => i * beat);
  const downbeats = beats.filter((_, i) => i % 4 === 0);
  const bars = downbeats.map((start, i) => ({ start, end: Math.min(seconds, start + 4 * beat), energy: i < 8 ? 0.3 : i < 16 ? 0.9 : 0.6, vocal: i >= 8 && i < 16 ? 0.7 : 0.1 }));
  return { grid: { bpm, beats, downbeats, duration: seconds, confidence: 0.61 }, bars, drop: bars[8].start, duration: seconds };
}

let accounts = 0;
/** A signed-up key with the rights accepted, `credits` granted, a picture and a song. */
async function ready(credits = 1000) {
  accounts += 1;
  const email = `director${accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  if (credits) assert.equal((await w.operator("POST", "/v1/admin/grant", { email, credits, ref: `grant-${email}` })).status, 200);
  const image = (await w.upload(key, "muse.png", png())).body.ref as string;
  const song = (await w.upload(key, "song.wav", wav(4000))).body.ref as string;
  return { key, email, image, song, songId: song.slice("media:".length) };
}

const balance = async (key: string) => (await w.call("GET", "/v1/studio", key)).body.credits.balance as number;
const events = (ref: string) => w.db.prepare("SELECT delta, reason FROM credit_events WHERE ref = ? ORDER BY id").bind(ref).all<{ delta: number; reason: string }>().then((r) => r.results);
const say = (key: string, text: string, attachments?: string[]) => w.call("POST", "/v1/chat", key, { messages: [{ role: "user", text, ...(attachments ? { attachments } : {}) }] });

test("a song's analysis is stored for its owner only, checked and bounded", async () => {
  const a = await ready();
  const b = await ready();
  const stored = await w.call("POST", `/v1/media/${a.songId}/analysis`, a.key, { profile: profile() });
  assert.equal(stored.status, 201, JSON.stringify(stored.body));
  assert.deepEqual([stored.body.media, stored.body.profile.bars.length, stored.body.profile.drop], [a.song, 30, 16]);
  const read = await w.call("GET", `/v1/media/${a.songId}/analysis`, a.key);
  assert.deepEqual([read.status, read.body.profile], [200, stored.body.profile]);

  // Another key can neither read nor overwrite it.
  assert.equal((await w.call("GET", `/v1/media/${a.songId}/analysis`, b.key)).status, 400);
  const overwrite = await w.call("POST", `/v1/media/${a.songId}/analysis`, b.key, { profile: profile(30) });
  assert.deepEqual([overwrite.status, overwrite.body.error.code], [400, "invalid_media"]);
  assert.equal((await w.call("GET", `/v1/media/${a.songId}/analysis`, a.key)).body.profile.duration, 60, "the owner's analysis is unchanged");

  // Only songs, only sane profiles, and a song not analysed yet is a 404.
  assert.equal((await w.call("POST", `/v1/media/${a.image.slice(6)}/analysis`, a.key, { profile: profile() })).status, 400);
  assert.equal((await w.call("GET", `/v1/media/${b.songId}/analysis`, b.key)).status, 404);
  const tooLong = await w.call("POST", `/v1/media/${b.songId}/analysis`, b.key, { profile: { ...profile(), duration: 601 } });
  assert.deepEqual([tooLong.status, tooLong.body.error.code], [400, "invalid_analysis"]);
  assert.equal((await w.call("POST", `/v1/media/${b.songId}/analysis`, b.key, { profile: { ...profile(), drop: 15.5 } })).status, 400, "the drop must be a bar's start");
  assert.equal((await w.call("POST", `/v1/media/${b.songId}/analysis`, b.key, {})).status, 400);
  assert.equal((await w.call("GET", `/v1/media/${b.songId}/analysis`, b.key)).status, 404, "nothing stored by a refused analysis");

  // A ten-minute profile near the schema's bounds, with full-precision times, is bigger than the API's usual
  // 64 KB JSON limit and still fits.
  const long = profile(600, 240);
  const jitter = (t: number) => t + Math.PI * 1e-9;
  long.grid.beats = long.grid.beats.map(jitter);
  long.grid.downbeats = long.grid.downbeats.map(jitter);
  long.bars = long.bars.map((bar) => ({ ...bar, start: jitter(bar.start), end: jitter(bar.end) }));
  long.drop = long.bars[8].start;
  assert.ok(JSON.stringify({ profile: long }).length > 64 * 1024);
  assert.equal((await w.call("POST", `/v1/media/${b.songId}/analysis`, b.key, { profile: long })).status, 201);
});

test("a plan from the stored analysis is cut on the bars and accepted by the quote as is", async () => {
  const a = await ready();
  const body = { pictures: [a.image], song: a.song, seconds: 15, aspect: "9:16", vibe: "dancing in the rain", pace: "music", title: "Rain dance" };
  const early = await w.call("POST", "/v1/slop/plan", a.key, body);
  assert.deepEqual([early.status, early.body.error.code], [400, "song_not_analysed"], "a song with no analysis yet is refused clearly");
  await w.call("POST", `/v1/media/${a.songId}/analysis`, a.key, { profile: profile() });

  const planned = await w.call("POST", "/v1/slop/plan", a.key, body);
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const { plan, song, scenes, credits } = planned.body;
  assert.deepEqual([plan.songStart, plan.bpm, song.window.hooksOnDrop, song.lyrics, planned.body.storyboardJpegBase64], [16, 120, true, "none", null], "the window opens on the drop");
  assert.deepEqual(plan.scenes.map((s: { cut: number }) => s.cut), [4, 4, 6], "scenes end on bar lines");
  assert.deepEqual(plan.scenes.map((s: { seconds: number }) => s.seconds), [5, 5, 6], "each clip is the shortest that covers its scene");
  assert.deepEqual(scenes.map((s: { role: string }) => s.role), ["hook", "peak", "payoff"]);
  assert.ok(plan.scenes.every((s: { lipSync?: boolean }) => !s.lipSync), "a lone picture does not sing here");
  const quoted = await w.call("POST", "/v1/reels/quote", a.key, { plan });
  assert.equal(quoted.status, 201, JSON.stringify(quoted.body));
  assert.deepEqual([quoted.body.reel.credits, quoted.body.reel.songStart, quoted.body.reel.bpm], [credits, 16, 120], "the plan's price is the quote's");

  // A cast sings the sung bars; no song gives even scenes. Both quote as is.
  const cast = await w.call("POST", "/v1/slop/plan", a.key, { cast: [{ name: "MAYA", image: a.image, kind: "character" }], song: a.song, seconds: 15, pace: "music" });
  assert.equal(cast.status, 200, JSON.stringify(cast.body));
  assert.ok(cast.body.plan.scenes.every((s: { lipSync?: boolean; singer?: string; with?: string[] }) => s.lipSync && s.singer === "MAYA" && s.with?.[0] === "MAYA"));
  assert.equal((await w.call("POST", "/v1/reels/quote", a.key, { plan: cast.body.plan })).status, 201);
  const silent = await w.call("POST", "/v1/slop/plan", a.key, { pictures: [a.image], song: null, seconds: 15 });
  assert.deepEqual([silent.body.song, silent.body.plan.scenes.length, silent.body.plan.songStart], [null, 3, undefined]);
  assert.equal((await w.call("POST", "/v1/reels/quote", a.key, { plan: silent.body.plan })).status, 201);

  // Someone else's picture is refused.
  const b = await ready();
  assert.equal((await w.call("POST", "/v1/slop/plan", b.key, { pictures: [a.image] })).status, 400);
});

test("a chat turn that plans and quotes returns the quote, and the message is charged what it cost", async () => {
  const a = await ready();
  await w.call("POST", `/v1/media/${a.songId}/analysis`, a.key, { profile: profile() });
  const start = await balance(a.key);
  const before = chatCalls.length;
  script = (body) => {
    const last = body.messages.at(-1) as { role: string; content: string };
    if (last.role === "user") return toolCall("plan_reel", { pictures: [a.image], cast: null, song: a.song, seconds: 15, aspect: "9:16", vibe: "dancing in the rain", pace: "music", style: null });
    if (last.role === "tool" && last.content.startsWith("{")) {
      const { plan } = JSON.parse(last.content);
      return toolCall("quote_reel", {
        ...plan, cast: null, style: null,
        scenes: plan.scenes.map((s: Record<string, unknown>) => ({ image: s.image ?? null, with: null, singer: null, prompt: `${s.prompt} Neon puddles.`, seconds: s.seconds, lipSync: false, cut: s.cut ?? null, line: null })),
      });
    }
    return reply("Done: check the quote card and press Approve if it looks right.");
  };
  const turn = await say(a.key, "Make my picture dance to this song", [a.image, a.song]);
  assert.equal(turn.status, 200, JSON.stringify(turn.body));
  assert.match(turn.body.reply, /quote card/);
  assert.deepEqual([turn.body.quote.status, turn.body.quote.scenes.length, turn.body.quote.songStart], ["quoted", 3, 16]);
  assert.match(turn.body.quote.id, /^slp_/);
  assert.ok(turn.body.quote.quoteExpiresAt, "the quote is the Worker's reel view");

  // Three model calls, each to OpenRouter with the key, the default model and the tools; the picture is shown.
  const calls = chatCalls.slice(before);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => c.authorization === "Bearer sk-or-test" && c.body.model === "anthropic/claude-sonnet-5.5"));
  assert.deepEqual(calls[0].body.tools.map((t) => t.function.name).sort(), ["list_library", "list_reels", "list_scenes", "list_styles", "plan_reel", "quote_reel", "recast_video", "restyle_video", "view_pictures"]);
  const firstUser = calls[0].body.messages.find((m) => m.role === "user") as { content: { type: string; image_url?: { url: string } }[] };
  assert.equal(firstUser.content.filter((p) => p.type === "image_url").length, 1, "the attached picture is shown, the song only named");
  assert.match(firstUser.content.find((p) => p.type === "image_url")?.image_url?.url ?? "", /^http:\/\/localhost\/v1\/files\/med_[0-9a-f]{16}\.png\?exp=/);
  assert.equal(elsewhere.length, 0, "nothing went anywhere but OpenRouter");

  // $0.03 over three calls, times 1.5, is 4.5 credits: 5 charged. The 25 held come back but for those 5.
  assert.equal(turn.body.credits, 5);
  assert.equal(await balance(a.key), start - 5);
  const row = await w.db.prepare("SELECT id, outcome, credits, quote_reel, user_text, reply FROM chat_turns WHERE quote_reel = ?").bind(turn.body.quote.id).first<Record<string, any>>();
  assert.deepEqual([row?.outcome, row?.credits, row?.user_text], ["ok", 5, "Make my picture dance to this song"]);
  assert.deepEqual(await events(`chat:${row?.id}`), [{ delta: -25, reason: "spend" }, { delta: 20, reason: "refund" }]);
});

test("each message is charged once, capped, and a balance below the cap gets 402 with nothing spent", async () => {
  const a = await ready(30);
  script = () => reply("Sounds fun! Attach a picture and a song.", 0.05);
  const first = await say(a.key, "hi");
  assert.equal(first.status, 200, JSON.stringify(first.body));
  // $0.05 × 1.5 = 7.5 credits, rounded up.
  assert.deepEqual([first.body.credits, await balance(a.key)], [8, 22]);
  const turn = await w.db.prepare("SELECT id FROM chat_turns WHERE account_id = (SELECT id FROM accounts WHERE email = ?)").bind(a.email).all<{ id: string }>();
  assert.equal(turn.results.length, 1);
  assert.deepEqual(await events(`chat:${turn.results[0].id}`), [{ delta: -25, reason: "spend" }, { delta: 17, reason: "refund" }], "one spend, one refund of the unused hold");

  // 22 credits cannot cover a message's 25-credit cap: refused before the model is called, nothing spent.
  const calls = chatCalls.length;
  const ledger = (await w.db.prepare("SELECT COUNT(*) AS n FROM credit_events WHERE account_id = (SELECT id FROM accounts WHERE email = ?)").bind(a.email).first<{ n: number }>())?.n;
  const refused = await say(a.key, "and now?");
  assert.equal(refused.status, 402, `a message the balance cannot hold is refused: ${JSON.stringify(refused.body)}`);
  assert.deepEqual([refused.body.error.code, refused.body.error.details], ["chat_needs_credit", { balance: 22, needed: 25 }]);
  assert.equal(await balance(a.key), 22);
  assert.equal(chatCalls.length, calls, "the model was not called");
  assert.equal((await w.db.prepare("SELECT COUNT(*) AS n FROM credit_events WHERE account_id = (SELECT id FROM accounts WHERE email = ?)").bind(a.email).first<{ n: number }>())?.n, ledger, "no ledger event");
  assert.equal((await w.db.prepare("SELECT COUNT(*) AS n FROM chat_turns WHERE account_id = (SELECT id FROM accounts WHERE email = ?)").bind(a.email).first<{ n: number }>())?.n, 1, "a refused message does not count");
  const studio = (await w.call("GET", "/v1/studio", a.key)).body;
  assert.deepEqual([studio.chat.available, studio.chat.model], [false, "anthropic/claude-sonnet-5.5"], "the page is told chat needs credit");

  // A message that costs more than the cap is charged the cap.
  const b = await ready(100);
  script = () => reply("A long answer.", 1);
  const capped = await say(b.key, "tell me everything");
  assert.deepEqual([capped.body.credits, await balance(b.key)], [25, 75]);

  // Two messages at once with room for one: one holds, the other is refused; the balance never goes below 0.
  const c = await ready(30);
  script = () => reply("ok", 0.01);
  const both = await Promise.all([say(c.key, "one"), say(c.key, "two")]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 402]);
  assert.equal(await balance(c.key), 28);
});

test("a failed model call refunds the whole hold, and a redirect never takes the key elsewhere", async () => {
  const a = await ready(100);
  script = () => new Response(null, { status: 307, headers: { location: "https://evil.test/steal" } });
  const turn = await say(a.key, "hi");
  assert.deepEqual([turn.status, turn.body.error.code], [502, "chat_failed"]);
  assert.equal(elsewhere.length, 0, "the redirect was not followed");
  assert.equal(await balance(a.key), 100, "nothing charged");
  script = () => Response.json({ error: { code: 429, message: "rate limited" } }, { status: 429 });
  assert.deepEqual([(await say(a.key, "hi")).body.error.code, await balance(a.key)], ["chat_busy", 100]);
});

test("the hourly message limit holds, one message at a time or all at once", async () => {
  script = () => reply("ok", 0.001);
  const a = await ready(1000);
  for (let i = 0; i < 3; i += 1) assert.equal((await say(a.key, `message ${i}`)).status, 200);
  const spent = await balance(a.key);
  const limited = await say(a.key, "one more");
  assert.deepEqual([limited.status, limited.body.error.code], [429, "chat_limit_reached"]);
  assert.equal(await balance(a.key), spent, "a limited message holds nothing");
  // An hour later the slots are free again.
  await w.db.prepare("UPDATE chat_turns SET created_at = ? WHERE account_id = (SELECT id FROM accounts WHERE email = ?)").bind(new Date(Date.now() - 61 * 60_000).toISOString(), a.email).run();
  assert.equal((await say(a.key, "back again")).status, 200);

  const b = await ready(1000);
  const burst = await Promise.all(Array.from({ length: 6 }, (_, i) => say(b.key, `burst ${i}`)));
  assert.deepEqual(burst.map((r) => r.status).sort(), [200, 200, 200, 429, 429, 429]);
});

test("the studio shows the account, credit activity, the director and what this server can do", async () => {
  const a = await ready(200);
  script = () => reply("hello", 0.02);
  await say(a.key, "hi");
  const studio = (await w.call("GET", "/v1/studio", a.key)).body;
  assert.equal(studio.account.email, a.email);
  assert.equal(studio.credits.balance, 197);
  assert.equal(studio.credits.activity.length, 14);
  assert.deepEqual(studio.credits.activity.at(-1), { day: new Date().toISOString().slice(0, 10), added: 200, spent: 3 });
  assert.deepEqual(studio.credits.events.map((e: { reason: string; delta: number }) => [e.reason, e.delta]), [["refund", 22], ["spend", -25], ["grant", 200]]);
  assert.deepEqual(studio.chat, { available: true, reason: null, model: "anthropic/claude-sonnet-5.5" });
  assert.deepEqual([studio.generation.available, studio.generation.provider, studio.generation.model, studio.generation.reason], [true, "openrouter", "minimax/hailuo-3", null]);
  assert.deepEqual([studio.takeframe.available, studio.recast.available, studio.recast.maxSeconds, typeof studio.recast.consent.text], [true, true, 15, "string"], "recasting is on when the model key is set");
  assert.ok(Array.isArray(studio.reels) && Array.isArray(studio.media) && studio.rights && studio.billing, "the existing fields stay");
});

test("the sweep settles a message that was cut off, charging what it recorded", async () => {
  const a = await ready(100);
  const accountId = (await w.db.prepare("SELECT id FROM accounts WHERE email = ?").bind(a.email).first<{ id: string }>())?.id as string;
  const keyId = (await w.db.prepare("SELECT key_id FROM media WHERE id = ?").bind(a.songId).first<{ key_id: string }>())?.key_id as string;
  // As a request leaves it when cut off after one model call: held, cost recorded, still running.
  const at = new Date(Date.now() - 15 * 60_000).toISOString();
  await w.db.batch([
    w.db.prepare("INSERT INTO chat_turns (id, key_id, account_id, model, user_text, held, cost_usd, outcome, created_at) VALUES ('chat_cutoff', ?, ?, 'm', 'hi', 25, 0.02, 'running', ?)").bind(keyId, accountId, at),
    w.db.prepare("INSERT INTO credit_events (account_id, delta, reason, ref, created_at) VALUES (?, -25, 'spend', 'chat:chat_cutoff', ?)").bind(accountId, at),
  ]);
  assert.equal(await balance(a.key), 75);
  assert.equal((await w.operator("POST", "/v1/admin/sweep")).body.settledChats, 1);
  assert.equal(await balance(a.key), 97, "charged 3 for $0.02, the rest refunded");
  await w.operator("POST", "/v1/admin/sweep");
  assert.equal(await balance(a.key), 97, "settled once");
});

test("the director sees the reference bank by @name, its lead and its looks for every scene", async () => {
  const a = await ready();
  assert.equal((await w.call("POST", "/v1/refs", a.key, { media: a.image, name: "MAYA", role: "character" })).status, 201);
  const look = (await w.upload(a.key, "grain.png", png())).body.ref as string;
  assert.equal((await w.call("POST", "/v1/refs", a.key, { media: look, name: "Film grain", role: "style" })).status, 201);
  const refs = (await w.call("GET", "/v1/refs", a.key)).body.refs as { id: string; name: string }[];
  await w.call("PATCH", `/v1/refs/${refs.find((r) => r.name === "MAYA")?.id}`, a.key, { lead: true });
  await w.call("PATCH", `/v1/refs/${refs.find((r) => r.name === "Film grain")?.id}`, a.key, { everywhere: true });
  script = () => reply("On it.", 0.01);
  assert.equal((await say(a.key, "make @MAYA dance")).status, 200);
  const system = String((chatCalls.at(-1)?.body as { messages: { role: string; content: unknown }[] }).messages[0].content);
  assert.match(system, new RegExp(`@MAYA \\(person, lead\\) ${a.image}`));
  assert.match(system, /@Film grain \(style, in every scene\)/);
  assert.match(system, /When the customer writes @NAME, they mean that reference/);
});

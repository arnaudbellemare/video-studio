// Reusing finished scenes: a scene of the customer's own finished reel goes into a new reel as it is, free and
// without a model call; only the new scenes are paid and made. Never someone else's scene, an unfinished one, or
// one of another shape.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mp4, png, startWorker } from "./harness.ts";

let submits = 0, jobs = 0;
/** The director's model: each chat call takes the next scripted answer. */
type ChatBody = { messages: { role: string; content: unknown }[]; tools: { function: { name: string } }[] };
const chatBodies: ChatBody[] = [];
let answers: Record<string, unknown>[] = [];
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.pathname === "/api/v1/chat/completions") {
      chatBodies.push(await request.json() as ChatBody);
      const message = answers.shift() ?? { content: "Done." };
      return Response.json({ id: "gen-chat", choices: [{ finish_reason: message.tool_calls ? "tool_calls" : "stop", message: { role: "assistant", ...message } }], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 } });
    }
    if (url.pathname === "/api/v1/videos" && request.method === "POST") { submits += 1; return Response.json({ id: `gen-${++jobs}`, polling_url: `/api/v1/videos/gen-${jobs}`, status: "pending" }, { status: 202 }); }
    const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
    if (job?.[2]) return new Response(mp4(3000), { headers: { "content-type": "video/mp4", "content-length": String(mp4(3000).length) } });
    if (job) return Response.json({ id: job[1], status: "completed" });
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

let n = 0, ids = 0;
async function person() {
  const email = `reuser${++n}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  return { key, face: (await w.upload(key, "me.png", png())).body.ref as string };
}
async function tool(key: string, name: string, args: Record<string, unknown>) {
  const r = await w.call("POST", "/mcp", key, { jsonrpc: "2.0", id: ++ids, method: "tools/call", params: { name, arguments: args } });
  const result = r.body.result as { content: { text: string }[]; structuredContent?: Record<string, any>; isError?: boolean };
  return { error: result.isError ? result.content[0].text : null, data: result.structuredContent ?? null };
}
const balance = async (key: string) => (await w.call("GET", "/v1/billing", key)).body.balance as number;
/** A finished two-scene reel of the person's (approved, both scenes made). */
async function finished(p: { key: string; face: string }, aspect = "9:16") {
  const plan = { title: "First one", aspect, scenes: [{ image: p.face, prompt: "a slow push-in on the face", seconds: 5 }, { image: p.face, prompt: "a fast spin around them", seconds: 6 }] };
  const reel = (await tool(p.key, "quote_reel", { plan })).data?.reel as { id: string; credits: number };
  assert.equal((await tool(p.key, "approve_reel", { reel: reel.id, credits: reel.credits })).error, null);
  await tool(p.key, "make_scenes", { reel: reel.id });
  await tool(p.key, "check_reel", { reel: reel.id });
  return reel.id;
}

test("a reused scene costs nothing and calls no model; only the new scene is paid and made", async () => {
  const a = await person();
  const first = await finished(a);
  const listed = (await tool(a.key, "list_scenes", {})).data?.scenes as { reel: string; scene: number; seconds: number; prompt: string; clip: string }[];
  assert.deepEqual(listed.filter((s) => s.reel === first).map((s) => [s.scene, s.seconds, s.prompt]), [[1, 5, "a slow push-in on the face"], [2, 6, "a fast spin around them"]]);
  assert.match(listed[0].clip, /^http:\/\/localhost\/v1\/files\/med_/);

  const newScene = { image: a.face, prompt: "they wave goodbye", seconds: 5 };
  const alone = (await tool(a.key, "quote_reel", { plan: { title: "Alone", aspect: "9:16", scenes: [newScene] } })).data?.reel as { credits: number };
  const plan = { title: "Second one", aspect: "9:16", scenes: [{ reuse: { reel: first, scene: 2 } }, newScene] };
  const quoted = await tool(a.key, "quote_reel", { plan });
  assert.equal(quoted.error, null, quoted.error ?? "");
  const reel = quoted.data?.reel as { id: string; credits: number; scenes: { seconds: number; prompt: string; credits: number }[] };
  assert.equal(reel.credits, alone.credits, "the reused scene adds nothing to the price");
  assert.deepEqual([reel.scenes[0].credits, reel.scenes[0].seconds, reel.scenes[0].prompt], [0, 6, "a fast spin around them"], "it keeps its own length and shot");

  const before = await balance(a.key), sent = submits;
  assert.equal((await tool(a.key, "approve_reel", { reel: reel.id, credits: reel.credits })).error, null);
  assert.equal(await balance(a.key), before - alone.credits);
  const made = (await tool(a.key, "make_scenes", { reel: reel.id })).data as { started: number[]; skipped: { scene: number }[] };
  assert.deepEqual([made.started, made.skipped.map((s) => s.scene)], [[2], [1]]);
  assert.equal(submits - sent, 1, "one model call, for the new scene only");
  const view = (await tool(a.key, "check_reel", { reel: reel.id })).data?.reel as { scenes: { take: { status: string; clip: string } }[] };
  assert.ok(view.scenes.every((s) => s.take.status === "succeeded"), JSON.stringify(view.scenes.map((s) => s.take)));
  const firstView = (await tool(a.key, "get_reel", { reel: first })).data?.reel as { scenes: { take: { clip: string } }[] };
  assert.equal(view.scenes[0].take.clip.split("?")[0], firstView.scenes[1].take.clip.split("?")[0], "the very same clip");
});

test("a reel made only of reused scenes is free", async () => {
  const a = await person();
  const first = await finished(a);
  const reel = (await tool(a.key, "quote_reel", { plan: { title: "Remix", aspect: "9:16", scenes: [{ reuse: { reel: first, scene: 2 } }, { reuse: { reel: first, scene: 1 } }] } })).data?.reel as { id: string; credits: number };
  assert.equal(reel.credits, 0);
  const before = await balance(a.key);
  assert.equal((await tool(a.key, "approve_reel", { reel: reel.id, credits: 0 })).error, null);
  assert.equal(await balance(a.key), before);
  const view = (await tool(a.key, "check_reel", { reel: reel.id })).data?.reel as { scenes: { take: { status: string } }[] };
  assert.deepEqual(view.scenes.map((s) => s.take.status), ["succeeded", "succeeded"]);
});

test("never someone else's scene, an unfinished one, or one of another shape", async () => {
  const a = await person(), b = await person();
  const first = await finished(a);
  const quote = (key: string, scenes: unknown[], aspect = "9:16") => tool(key, "quote_reel", { plan: { title: "No", aspect, scenes } });
  assert.match((await quote(b.key, [{ reuse: { reel: first, scene: 1 } }])).error ?? "", /not a finished scene of yours/);
  assert.match((await quote(a.key, [{ reuse: { reel: first, scene: 3 } }])).error ?? "", /not a finished scene of yours/);
  const unstarted = (await quote(a.key, [{ image: a.face, prompt: "never made", seconds: 5 }])).data?.reel as { id: string };
  assert.match((await quote(a.key, [{ reuse: { reel: unstarted.id, scene: 1 } }])).error ?? "", /not a finished scene of yours/);
  assert.match((await quote(a.key, [{ reuse: { reel: first, scene: 1 } }], "16:9")).error ?? "", /is 9:16 and this reel is 16:9/);
});

test("the director lists finished scenes and quotes a reused one for free", async () => {
  const a = await person();
  const first = await finished(a);
  const call = (name: string, args: unknown) => ({ content: null, tool_calls: [{ id: `call_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
  const newScene = { image: a.face, with: null, singer: null, prompt: "they wave goodbye", seconds: 5, lipSync: false, cut: null, line: null, reuse: null };
  // The model fills every field of a reused scene (the tool's schema asks for them all); only `reuse` counts.
  const reused = { image: a.face, with: null, singer: null, prompt: "", seconds: 9, lipSync: true, cut: null, line: null, reuse: { reel: first, scene: 2 } };
  answers = [
    call("list_scenes", {}),
    call("quote_reel", { title: "Again", aspect: "9:16", song: null, scenes: [reused, newScene], cast: null, songStart: null, bpm: null, style: null }),
    { content: "Check the quote card." },
  ];
  chatBodies.length = 0;
  const r = await w.call("POST", "/v1/chat", a.key, { messages: [{ role: "user", text: `Make a new video with this scene. [reuse: scene 2 of reel ${first}, "First one", 9:16]` }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(chatBodies[0].tools.some((t) => t.function.name === "list_scenes"), "the director has list_scenes");
  assert.match(String((chatBodies[0].messages[0] as { content: string }).content), /Reuse: a finished scene/);
  const listed = chatBodies[1].messages.find((m) => m.role === "tool")?.content as string;
  assert.match(listed, new RegExp(`reel ${first} scene 2 {2}9:16 {2}6 s {2}"First one": a fast spin around them`));
  const quote = r.body.quote as { credits: number; scenes: { seconds: number; prompt: string; credits: number; lipSync?: boolean; reuse?: unknown; reusedClip?: string }[] };
  const alone = (await tool(a.key, "quote_reel", { plan: { title: "Alone", aspect: "9:16", scenes: [{ image: a.face, prompt: "they wave goodbye", seconds: 5 }] } })).data?.reel as { credits: number };
  assert.equal(quote.credits, alone.credits, "only the new scene is priced");
  assert.deepEqual([quote.scenes[0].seconds, quote.scenes[0].prompt, quote.scenes[0].credits, quote.scenes[0].lipSync ?? false, quote.scenes[0].reuse], [6, "a fast spin around them", 0, false, { reel: first, scene: 2 }]);
  assert.match(quote.scenes[0].reusedClip ?? "", /^\/v1\/files\/med_/, "the quote shows the reused clip");
});

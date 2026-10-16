// slopacc's MCP server at POST /mcp: JSON-RPC over HTTP with the customer's own key, the same checks as the API,
// free quotes, credits spent only by approve_reel at the exact quoted price, and clip links an AI app can open.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mp4, png, startWorker } from "./harness.ts";

const submitted: Record<string, unknown>[] = [];
let jobs = 0;
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.pathname === "/api/v1/videos" && request.method === "POST") {
      submitted.push((await request.json()) as Record<string, unknown>);
      return Response.json({ id: `gen-${++jobs}`, polling_url: `/api/v1/videos/gen-${jobs}`, status: "pending" }, { status: 202 });
    }
    const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
    if (job?.[2]) return new Response(mp4(3000), { headers: { "content-type": "video/mp4", "content-length": String(mp4(3000).length) } });
    if (job) return Response.json({ id: job[1], status: "completed" });
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

let accounts = 0;
async function person() {
  const email = `mcp${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  return { key, face: (await w.upload(key, "me.png", png())).body.ref as string };
}
let ids = 0;
const rpc = (key: string | null, method: string, params?: unknown, headers: Record<string, string> = {}) =>
  w.call("POST", "/mcp", key, { jsonrpc: "2.0", id: ++ids, method, ...(params === undefined ? {} : { params }) }, undefined, headers);
async function tool(key: string, name: string, args: Record<string, unknown> = {}) {
  const r = await rpc(key, "tools/call", { name, arguments: args });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const result = r.body.result as { content: { text: string }[]; structuredContent?: Record<string, any>; isError?: boolean };
  return { error: result.isError ? result.content[0].text : null, data: result.structuredContent ?? null };
}

test("an AI app connects with the customer's key: the handshake, the tools, and nothing without a key", async () => {
  const a = await person();
  const init = await rpc(a.key, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.protocolVersion, "2025-06-18");
  assert.equal(init.body.result.serverInfo.name, "slopacc");
  assert.equal((await rpc(a.key, "initialize", { protocolVersion: "1999-01-01" })).body.result.protocolVersion, "2025-06-18", "an unknown version gets the newest");
  const note = await w.call("POST", "/mcp", a.key, { jsonrpc: "2.0", method: "notifications/initialized" });
  assert.deepEqual([note.status, note.body], [202, null]);
  const { tools } = (await rpc(a.key, "tools/list")).body.result as { tools: { name: string; annotations: { destructiveHint?: boolean } }[] };
  assert.deepEqual(tools.filter((t) => t.annotations.destructiveHint).map((t) => t.name).sort(), ["approve_reel", "speak_script"], "only approving a reel and a paid voice spend");
  assert.ok(["list_templates", "list_models", "try_template", "quote_reel", "make_scenes", "check_reel"].every((n) => tools.some((t) => t.name === n)));

  const anonymous = await rpc(null, "tools/list");
  assert.equal(anonymous.status, 401);
  assert.equal((await w.call("POST", "/mcp", "vs_" + "x".repeat(30), { jsonrpc: "2.0", id: 1, method: "ping" })).status, 401, "an unknown key");
  assert.equal((await w.call("GET", "/mcp", a.key)).status, 405);
  assert.equal((await rpc(a.key, "ping", {}, { origin: "https://evil.example" })).status, 403, "a web page elsewhere cannot drive it");
  assert.equal((await rpc(a.key, "resources/list")).body.error.code, -32601);
});

test("quote a template for free, approve only the exact price, then make and check the scenes, with links an app can open", async () => {
  const a = await person();
  const media = (await tool(a.key, "list_media")).data?.media as { ref: string; url: string }[];
  assert.ok(media.some((m) => m.ref === a.face));
  const balance = (await tool(a.key, "studio_status")).data?.credits;
  const quoted = await tool(a.key, "try_template", { template: "rave-celebration", inputs: { character: a.face } });
  assert.equal(quoted.error, null);
  const reel = quoted.data?.reel as { id: string; credits: number; status: string };
  assert.deepEqual([reel.status, reel.credits], ["quoted", 300]);
  assert.equal((await tool(a.key, "studio_status")).data?.credits, balance, "a quote spends nothing");

  const wrong = await tool(a.key, "approve_reel", { reel: reel.id, credits: 1 });
  assert.match(wrong.error ?? "", /^quote_changed/, "never a price the customer did not see");
  assert.equal((await tool(a.key, "approve_reel", { reel: reel.id, credits: 300 })).error, null);
  assert.equal((await tool(a.key, "studio_status")).data?.credits, balance - 300);

  const before = submitted.length;
  const made = await tool(a.key, "make_scenes", { reel: reel.id });
  assert.deepEqual(made.data, { started: [1, 2, 3], skipped: [] });
  assert.ok((submitted[before] as { input_references?: unknown[] }).input_references?.length, "the cast goes to the default model as references");
  assert.deepEqual((await tool(a.key, "make_scenes", { reel: reel.id })).data?.started, [], "starting again starts nothing (no double charge)");
  const checked = (await tool(a.key, "check_reel", { reel: reel.id })).data?.reel as { scenes: { take: { status: string; clip: string } }[] };
  assert.ok(checked.scenes.every((s) => s.take.status === "succeeded" && /^http:\/\/localhost\/v1\/files\/med_/.test(s.take.clip)), JSON.stringify(checked.scenes.map((s) => s.take)));
});

test("another customer's reel is not there, whatever the tool", async () => {
  const a = await person();
  const b = await person();
  const reel = (await tool(a.key, "try_template", { template: "tiny-world", inputs: { character: a.face } })).data?.reel as { id: string; credits: number };
  assert.match((await tool(b.key, "get_reel", { reel: reel.id })).error ?? "", /^not_found/);
  assert.match((await tool(b.key, "approve_reel", { reel: reel.id, credits: reel.credits })).error ?? "", /^not_found/);
  assert.match((await tool(b.key, "try_template", { template: "tiny-world", inputs: { character: a.face } })).error ?? "", /^invalid/, "not someone else's picture");
});

// HTTP API and hosted MCP behaviour through the public seam (real HTTP server,
// real SQLite). The render pipeline is the one replaced seam: it needs Chrome
// and Kokoro, so a stand-in writes the deliverables.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createHandler } from "../server/api.ts";
import { openDb } from "../server/db.ts";
import { createKey, revokeKey } from "../server/keys.ts";
import { Studio } from "../server/service.ts";
import { template as voicedExplainer } from "../templates/voiced-explainer.ts";

let dataDir: string;
let server: Server;
let base: string;
let studio: Studio;
let failNext = false;

const runner = async (_template: string, _input: unknown, outDir: string) => {
  if (failNext) {
    failNext = false;
    throw new Error("kokoro_tts.py exited 1: voice not found");
  }
  await mkdir(outDir, { recursive: true });
  const names = ["video.mp4", "video-quicktime.mp4", "poster.jpg", "captions.srt", "captions.vtt", "manifest.json"];
  for (const name of names) await writeFile(path.join(outDir, name), `fake ${name} `.repeat(50));
  const at = (name: string) => path.join(outDir, name);
  return {
    outputs: { video: at("video.mp4"), quicktime: at("video-quicktime.mp4"), poster: at("poster.jpg"), captionsSrt: at("captions.srt"), captionsVtt: at("captions.vtt"), manifest: at("manifest.json") },
    durationInFrames: 300, fps: 30, seconds: 10, wordTiming: null,
  };
};

before(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "studio-test-"));
  const db = openDb(dataDir);
  server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  studio = new Studio(db, { dataDir, publicUrl: base, previewsPerHour: 5, urlTtlSeconds: 600, runner });
  server.on("request", createHandler(studio));
});

after(async () => {
  await studio.whenIdle();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dataDir, { recursive: true, force: true });
});

const newKey = (limit: number | null = null) => createKey(studio.db, "test", limit).secret;
const api = (secret: string | null, method: string, route: string, body?: unknown) =>
  fetch(`${base}${route}`, {
    method,
    headers: { ...(secret ? { authorization: `Bearer ${secret}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

test("requests without a valid key are refused", async () => {
  assert.equal((await api(null, "GET", "/v1/templates")).status, 401, "no key");
  assert.equal((await api("vs_not-a-real-key", "GET", "/v1/templates")).status, 401, "unknown key");
  const secret = newKey();
  revokeKey(studio.db, (studio.db.prepare("SELECT id FROM api_keys ORDER BY created_at DESC LIMIT 1").get() as { id: string }).id);
  assert.equal((await api(secret, "GET", "/v1/templates")).status, 401, "revoked key");
});

test("templates are listed and described with a JSON Schema and a valid example", async () => {
  const secret = newKey();
  const list = (await (await api(secret, "GET", "/v1/templates")).json()) as { templates: { id: string }[] };
  assert.ok(list.templates.some((t) => t.id === "voiced-explainer"), "voiced-explainer listed");
  const detail = (await (await api(secret, "GET", "/v1/templates/voiced-explainer")).json()) as { inputSchema: { type: string; properties: Record<string, unknown> }; example: unknown; scenes: unknown[] };
  assert.equal(detail.inputSchema.type, "object");
  assert.ok("slots" in detail.inputSchema.properties && "scenes" in detail.inputSchema.properties, "schema exposes scenes and slots");
  assert.equal(detail.scenes.length, 12);
  assert.ok(voicedExplainer.input.safeParse(detail.example).success, "the published example validates");
  assert.equal((await api(secret, "GET", "/v1/templates/nope")).status, 404);
});

test("invalid input is rejected before queueing, with the issues", async () => {
  const secret = newKey();
  const response = await api(secret, "POST", "/v1/renders", { template: "voiced-explainer", input: { slots: { brand: "A name far too long for the end card layout" } } });
  assert.equal(response.status, 400);
  const body = (await response.json()) as { error: { code: string; details: { path: string[] }[] } };
  assert.equal(body.error.code, "invalid_input");
  assert.deepEqual(body.error.details[0].path, ["slots", "brand"]);
  const unknown = await api(secret, "POST", "/v1/renders", { template: "no-such-template", input: {} });
  assert.equal(unknown.status, 400);
});

test("a render is queued, runs, meters usage and serves its files by signed URL", async () => {
  const secret = newKey();
  const created = await api(secret, "POST", "/v1/renders", { template: "voiced-explainer", input: {} });
  assert.equal(created.status, 202);
  const { id } = (await created.json()) as { id: string };
  await studio.whenIdle();
  const done = (await (await api(secret, "GET", `/v1/renders/${id}`)).json()) as { status: string; seconds: number; files: Record<string, string> };
  assert.equal(done.status, "succeeded");
  assert.equal(done.seconds, 10);
  assert.deepEqual(Object.keys(done.files).sort(), ["captionsSrt", "captionsVtt", "poster", "quicktime", "video"]);

  const video = await fetch(done.files.video);
  assert.equal(video.status, 200, "signed URL works without a bearer");
  assert.equal(video.headers.get("content-type"), "video/mp4");
  const partial = await fetch(done.files.video, { headers: { range: "bytes=0-9" } });
  assert.equal(partial.status, 206, "range requests are honoured");
  assert.equal((await partial.arrayBuffer()).byteLength, 10);
  const tampered = done.files.video.replace(/sig=[^&]+/, "sig=AAAA");
  assert.equal((await fetch(tampered)).status, 403, "a changed signature is refused");

  const usage = (await (await api(secret, "GET", "/v1/usage")).json()) as { renders: number; renderedSeconds: number };
  assert.deepEqual([usage.renders, usage.renderedSeconds], [1, 10]);
  const other = newKey();
  assert.equal((await api(other, "GET", `/v1/renders/${id}`)).status, 404, "another key cannot see this render");
});

test("a failed render reports its error and is not metered", async () => {
  const secret = newKey();
  failNext = true;
  const { id } = (await (await api(secret, "POST", "/v1/renders", { template: "voiced-explainer", input: {} })).json()) as { id: string };
  await studio.whenIdle();
  const status = (await (await api(secret, "GET", `/v1/renders/${id}`)).json()) as { status: string; error: string; files: object };
  assert.equal(status.status, "failed");
  assert.match(status.error, /voice not found/);
  assert.deepEqual(status.files, {});
  const usage = (await (await api(secret, "GET", "/v1/usage")).json()) as { renders: number };
  assert.equal(usage.renders, 0);
});

test("the monthly render limit is enforced", async () => {
  const secret = newKey(1);
  assert.equal((await api(secret, "POST", "/v1/renders", { template: "voiced-explainer", input: {} })).status, 202);
  const second = await api(secret, "POST", "/v1/renders", { template: "voiced-explainer", input: {} });
  assert.equal(second.status, 429);
  assert.equal(((await second.json()) as { error: { code: string } }).error.code, "render_limit_reached");
  await studio.whenIdle();
});

test("the hosted MCP endpoint lists the tools and runs them under the caller's key", async () => {
  const secret = newKey();
  const rpc = async (id: number, method: string, params: unknown) => {
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    assert.equal(response.status, 200, `${method} HTTP status`);
    return (await response.json()) as { result: Record<string, unknown> };
  };
  const init = await rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
  assert.ok(init.result.serverInfo, "initialize returns server info");
  const tools = await rpc(2, "tools/list", {});
  const names = (tools.result.tools as { name: string }[]).map((t) => t.name).sort();
  assert.deepEqual(names, ["analyze_song", "analyze_video", "approve_reel", "capture_app", "fit_music", "get_account", "get_playbook", "get_qa", "get_reel", "get_render", "get_scenes", "get_script", "get_spend", "get_take_sheet", "get_template", "get_usage", "import_media", "import_recording", "list_media", "list_reels", "list_styles", "list_templates", "open_board", "open_in_takeframe", "open_recorder", "plan_from_video", "plan_recast", "plan_reel", "preview_frame", "quote_reel", "recover_scene", "redo_scene", "render_reel", "render_video", "review_render", "review_take", "run_qa", "select_take", "update_render", "upgrade"]);
  const called = await rpc(3, "tools/call", { name: "render_video", arguments: { template: "voiced-explainer", input: {} } });
  const text = (called.result.content as { text: string }[])[0].text;
  assert.ok(["queued", "running"].includes(JSON.parse(text).status), "render_video starts a render under the caller's key");
  const bad = await rpc(4, "tools/call", { name: "render_video", arguments: { template: "voiced-explainer", input: { voice: { voice: "xx_nobody" } } } });
  assert.equal(bad.result.isError, true, "invalid input comes back as a tool error");
  await studio.whenIdle();
  assert.equal((await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 401, "MCP needs a key");
});

test("a reel validates every chapter and spends one render per chapter", async () => {
  const secret = newKey(3);
  const chapter = (window: unknown) => ({ template: "voiced-explainer", input: {}, window });
  const badScene = await api(secret, "POST", "/v1/reels", { reel: { title: "t", chapters: [chapter({ scenes: ["nope"] }), chapter({ scenes: ["end"] })] } });
  assert.equal(badScene.status, 400, "unknown scene rejected");
  const badInput = await api(secret, "POST", "/v1/reels", { reel: { title: "t", chapters: [{ template: "voiced-explainer", input: { slots: { brand: "far too long for the end card" } } }, chapter({ scenes: ["end"] })] } });
  assert.equal(badInput.status, 400, "a chapter's invalid input is rejected");
  assert.match(((await badInput.json()) as { error: { message: string } }).error.message, /chapter 0/);
  const tooMany = await api(secret, "POST", "/v1/reels", { reel: { title: "t", chapters: [chapter({ scenes: ["this"] }), chapter({ scenes: ["system"] }), chapter({ scenes: ["end"] }), chapter({ scenes: ["fence"] })] } });
  assert.equal(tooMany.status, 429, "4 chapters exceed a 3-render limit");
  const ok = await api(secret, "POST", "/v1/reels", { reel: { title: "t", chapters: [chapter({ scenes: ["this"] }), chapter({ scenes: ["end"] })] } });
  assert.equal(ok.status, 202);
  await studio.whenIdle();
  const second = await api(secret, "POST", "/v1/reels", { reel: { title: "t", chapters: [chapter({ scenes: ["this"] }), chapter({ scenes: ["end"] })] } });
  assert.equal(second.status, 429, "2 used + 2 more exceed 3");
});

test("the script to record follows the input, and a recording must be an https URL", async () => {
  const secret = newKey();
  const res = await api(secret, "POST", "/v1/scripts", { template: "voiced-explainer", input: { scenes: { this: { sentences: ["This is Ledgerly."] } } } });
  assert.equal(res.status, 200);
  const script = (await res.json()) as { scenes: { id: string; sentences: string[] }[]; text: string };
  assert.equal(script.scenes.length, 12);
  assert.deepEqual(script.scenes[0], { id: "this", sentences: ["This is Ledgerly."] });
  assert.ok(script.text.startsWith("This is Ledgerly.\n\nAn operating system"), "plain text, scene by scene");
  assert.equal((await api(secret, "POST", "/v1/scripts", { template: "rhythm-cut", input: {} })).status, 400, "no narration to record");
  const plain = await api(secret, "POST", "/v1/renders", { template: "voiced-explainer", input: { voice: { recording: "http://example.com/take.wav" } } });
  assert.equal(plain.status, 400, "http recordings are refused");
  const local = await api(secret, "POST", "/v1/renders", { template: "voiced-explainer", input: { voice: { recording: "file:///etc/passwd" } } });
  assert.equal(local.status, 400, "file:// recordings are refused on the server");
});


test("a template drawn by the fframes engine is refused up front when the server has no engine", async () => {
  const secret = newKey();
  const saved = process.env.STUDIO_FFRAMES_BIN;
  process.env.STUDIO_FFRAMES_BIN = path.join(dataDir, "no-such-engine");
  try {
    const res = await api(secret, "POST", "/v1/renders", { template: "shader-launch", input: {} });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { error: { code: string } }).error.code, "engine_unavailable");
    assert.equal((await api(secret, "POST", "/v1/renders", { template: "voiced-explainer", input: {} })).status, 202, "Remotion templates still render");
  } finally {
    if (saved === undefined) delete process.env.STUDIO_FFRAMES_BIN;
    else process.env.STUDIO_FFRAMES_BIN = saved;
  }
});

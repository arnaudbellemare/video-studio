// Scenes, review, edits and the scene board through the public HTTP seam (real server,
// real SQLite, real video files). Replaced seam: the render pipeline (needs Chrome and
// Kokoro); the stand-in writes a real MP4 with hard cuts and the manifest a render writes.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createHandler } from "../server/api.ts";
import { openDb } from "../server/db.ts";
import { createKey } from "../server/keys.ts";
import { Studio } from "../server/service.ts";
import { run, settings } from "../pipeline/env.ts";
import { TEMPLATES } from "../templates/registry.ts";

let dataDir: string;
let server: Server;
let base: string;
let studio: Studio;
const inputs = new Map<string, unknown>();

const runner = async (template: string, input: unknown, outDir: string) => {
  inputs.set(path.basename(outDir), input);
  await mkdir(outDir, { recursive: true });
  const at = (name: string) => path.join(outDir, name);
  const colors = ["red", "blue", "green", "white", "black", "yellow", "gray"];
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...colors.flatMap((c) => ["-f", "lavfi", "-t", "2", "-i", `color=c=${c}:s=320x180:r=30`]),
    "-filter_complex", `${colors.map((_, i) => `[${i}:v]`).join("")}concat=n=${colors.length}:v=1:a=0[v]`, "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", at("video.mp4")]);
  for (const name of ["video-quicktime.mp4", "poster.jpg"]) await writeFile(at(name), "fake");
  await writeFile(at("manifest.json"), JSON.stringify({ template, input, inputProps: { take: { bpm: 120 } }, fps: 60, seconds: 14 }));
  return { outputs: { video: at("video.mp4"), quicktime: at("video-quicktime.mp4"), poster: at("poster.jpg"), captionsSrt: null, captionsVtt: null, manifest: at("manifest.json") }, durationInFrames: 840, fps: 60, seconds: 14, wordTiming: null };
};

before(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "studio-board-"));
  server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  studio = new Studio(openDb(dataDir), { dataDir, publicUrl: base, previewsPerHour: 5, urlTtlSeconds: 600, runner, local: true, openUrl: () => undefined });
  server.on("request", createHandler(studio));
});

after(async () => {
  await studio.whenIdle();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dataDir, { recursive: true, force: true });
});

const api = (secret: string, method: string, route: string, body?: unknown) =>
  fetch(`${base}${route}`, { method, headers: { authorization: `Bearer ${secret}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });

async function finishedRender(secret: string) {
  const response = await api(secret, "POST", "/v1/renders", { template: "moment-cut", input: TEMPLATES["moment-cut"].example });
  assert.equal(response.status, 202);
  await studio.whenIdle();
  return ((await response.json()) as { id: string }).id;
}

type SceneView = { id: string; start: number; end: number; fields: string[]; thumbnail: string; texts: { path: string }[] };

test("a render's scenes come with their times, fields and a still each", async () => {
  const secret = createKey(studio.db, "scenes", null).secret;
  const id = await finishedRender(secret);
  const map = (await (await api(secret, "GET", `/v1/renders/${id}/scenes`)).json()) as { scenes: SceneView[] };
  assert.deepEqual(map.scenes.map((s) => s.id), ["icon", "limit", "laterA", "rival", "posts", "payoff", "end"]);
  const payoff = map.scenes.find((s) => s.id === "payoff")!;
  assert.deepEqual([payoff.start, payoff.end, payoff.fields], [8, 12, ["payoff"]]);
  assert.ok(payoff.texts.some((t) => t.path === "payoff.word"), "its words are listed by path for editing");
  const still = await fetch(payoff.thumbnail);
  assert.equal(still.headers.get("content-type"), "image/jpeg");
  assert.ok((await still.arrayBuffer()).byteLength > 500, "a real still of that moment");
  const other = createKey(studio.db, "other", null).secret;
  assert.equal((await api(other, "GET", `/v1/renders/${id}/scenes`)).status, 404, "another key cannot see them");
});

test("the review names what to change, by path", async () => {
  const secret = createKey(studio.db, "review", null).secret;
  const id = await finishedRender(secret);
  const { suggestions } = (await (await api(secret, "GET", `/v1/renders/${id}/review`)).json()) as { suggestions: { kind: string; path?: string }[] };
  assert.ok(suggestions.some((s) => s.kind === "example-copy" && s.path === "app.name"), "the example product's name is flagged");
  assert.ok(suggestions.some((s) => s.kind === "music"), "the music can be the user's own song");
});

test("an edit renders a new version that points at the old one; bad edits are refused", async () => {
  const secret = createKey(studio.db, "edit", null).secret;
  const id = await finishedRender(secret);
  const edited = await api(secret, "POST", `/v1/renders/${id}/update`, { changes: [{ path: "app.name", value: "Company OS" }, { path: "payoff.word", value: "Approved" }] });
  assert.equal(edited.status, 202, JSON.stringify(await edited.clone().json()));
  const next = (await edited.json()) as { id: string; parent: string };
  assert.equal(next.parent, id);
  await studio.whenIdle();
  const input = inputs.get(next.id) as { app: { name: string }; payoff: { word: string; counts: number[] } };
  assert.deepEqual([input.app.name, input.payoff.word], ["Company OS", "Approved"]);
  assert.deepEqual(input.payoff.counts, (TEMPLATES["moment-cut"].example as { payoff: { counts: number[] } }).payoff.counts, "everything else is kept");
  assert.equal((await api(secret, "POST", `/v1/renders/${id}/update`, { changes: [{ path: "app.name", value: "x".repeat(200) }] })).status, 400, "a value the template refuses");
  assert.equal((await api(secret, "POST", `/v1/renders/${id}/update`, { changes: [{ path: "__proto__.x", value: 1 }] })).status, 400, "an unsafe path");
});

test("the scene board opens by its signed link and edits through it; a tampered link does nothing", async () => {
  const secret = createKey(studio.db, "board", null).secret;
  const id = await finishedRender(secret);
  const { url } = (await (await api(secret, "POST", `/v1/renders/${id}/board`)).json()) as { url: string };
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Scene board/);
  const query = new URL(url).search;
  const scenes = (await (await fetch(`${base}/v1/board/${id}/scenes${query}`)).json()) as { scenes: SceneView[]; video: string };
  assert.equal(scenes.scenes.length, 7);
  assert.equal((await fetch(scenes.video)).headers.get("content-type"), "video/mp4");
  const edit = await fetch(`${base}/v1/board/${id}/update${query}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ changes: [{ path: "laterA", value: "The next morning" }] }) });
  assert.equal(edit.status, 202);
  const { render, board } = (await edit.json()) as { render: { id: string; parent: string }; board: string };
  assert.equal(render.parent, id);
  assert.match(board, new RegExp(`/board/${render.id}\\?exp=`), "the new version has its own board");
  await studio.whenIdle();
  const done = (await (await fetch(`${base}/v1/board/${id}/status/${render.id}${query}`)).json()) as { status: string };
  assert.equal(done.status, "succeeded");
  const tampered = query.replace(/sig=[^&]+/, "sig=AAAA");
  assert.equal((await fetch(`${base}/board/${id}${tampered}`)).status, 403);
  assert.equal((await fetch(`${base}/v1/board/${id}/update${tampered}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 403);
});

test("get_scenes gives an agent a still of every scene", async () => {
  const secret = createKey(studio.db, "mcp", null).secret;
  const id = await finishedRender(secret);
  const rpc = async (rpcId: number, method: string, params: unknown) => {
    const response = await fetch(`${base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: rpcId, method, params }) });
    return (await response.json()) as { result: { content: { type: string }[] } };
  };
  await rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
  const result = await rpc(2, "tools/call", { name: "get_scenes", arguments: { render_id: id } });
  assert.equal(result.result.content.filter((c) => c.type === "image").length, 7, "one image per scene");
  assert.equal(result.result.content[0].type, "text");
});

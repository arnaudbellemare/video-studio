// Live smoke test with the real pipeline (Kokoro, ffmpeg, Remotion):
//   node scripts/smoke.ts [template] [input.json]
// Boots the service on a scratch data dir, creates a key, gets a preview frame
// over HTTP, then drives the stdio MCP server (a child process) to render a
// video and downloads it from the signed URL.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHandler } from "../server/api.ts";
import { openDb } from "../server/db.ts";
import { createKey } from "../server/keys.ts";
import { Studio } from "../server/service.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [templateId = "voiced-explainer", inputPath] = process.argv.slice(2);
const input = inputPath ? JSON.parse(await readFile(inputPath, "utf8")) : {};
const dataDir = await mkdtemp(path.join(os.tmpdir(), "studio-smoke-"));
const server = createServer();
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = (server.address() as { port: number }).port;
const base = `http://127.0.0.1:${port}`;
const studio = new Studio(openDb(dataDir), { dataDir, publicUrl: base, previewsPerHour: 10, urlTtlSeconds: 3600 });
server.on("request", createHandler(studio));
const { secret } = createKey(studio.db, "smoke", 5);
const log = (...parts: unknown[]) => console.log("•", ...parts);

// 1. Preview over HTTP.
let t = Date.now();
const preview = await fetch(`${base}/v1/previews`, { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: JSON.stringify({ template: templateId, input }) });
if (!preview.ok) throw new Error(`preview failed: ${preview.status} ${await preview.text()}`);
const previewPath = path.join(dataDir, "preview.jpg");
await writeFile(previewPath, Buffer.from(await preview.arrayBuffer()));
log(`preview ${preview.headers.get("x-seconds")}s of ${preview.headers.get("x-duration-seconds")}s in ${((Date.now() - t) / 1000).toFixed(1)}s -> ${previewPath}`);

// 2. MCP over stdio: list tools, render, poll.
const child = spawn(process.execPath, [path.join(root, "server/mcp-stdio.ts")], { env: { ...process.env, STUDIO_API_URL: base, STUDIO_API_KEY: secret }, stdio: ["pipe", "pipe", "inherit"] });
let buffer = "";
const waiting = new Map<number, (value: { result?: Record<string, unknown>; error?: unknown }) => void>();
child.stdout.on("data", (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
  }
});
let nextId = 1;
const rpc = (method: string, params: unknown) => new Promise<{ result?: Record<string, unknown>; error?: unknown }>((resolve) => {
  const id = nextId++;
  waiting.set(id, resolve);
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
});
const toolText = async (name: string, args: unknown) => {
  const reply = await rpc("tools/call", { name, arguments: args });
  const content = (reply.result?.content ?? []) as { text?: string }[];
  if (reply.result?.isError) throw new Error(`${name}: ${content[0]?.text}`);
  return JSON.parse(content[0]?.text ?? "null");
};

await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } });
child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
const tools = await rpc("tools/list", {});
log("mcp tools:", ((tools.result?.tools ?? []) as { name: string }[]).map((tool) => tool.name).join(", "));
t = Date.now();
const created = await toolText("render_video", { template: templateId, input });
log("render", created.id, created.status);
let status = created;
while (status.status === "queued" || status.status === "running") {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  status = await toolText("get_render", { render_id: created.id });
  process.stdout.write(`  ${status.stage} ${Math.round(status.progress * 100)}%\r`);
}
log(`\nrender ${status.status} in ${((Date.now() - t) / 1000).toFixed(0)}s, ${status.seconds?.toFixed(2)}s of video${status.error ? `: ${status.error}` : ""}`);
if (status.status === "succeeded") {
  const video = await fetch(status.files.video);
  const bytes = Buffer.from(await video.arrayBuffer());
  const out = path.join(dataDir, "downloaded.mp4");
  await writeFile(out, bytes);
  log(`downloaded ${bytes.length} bytes via signed URL -> ${out}`);
  log("usage:", JSON.stringify(await toolText("get_usage", {})));
}
child.kill();
await studio.whenIdle();
server.close();
process.exit(status.status === "succeeded" ? 0 : 1);

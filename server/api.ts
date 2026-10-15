// HTTP API (node:http, no framework) and the hosted MCP endpoint.
import { createReadStream, createWriteStream, readFileSync, statSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { authenticate, type ApiKey } from "./keys.ts";
import { buildMcpServer, type Backend } from "./mcp.ts";
import { boardPage } from "./board.ts";
import { listMedia } from "./library.ts";
import { tastePage } from "./taste-page.ts";
import { authWorker, finishJob, GpuError, hello, nextJob, putOutput, rotate, workerTasks } from "./gpu.ts";
import { GPU_LIMITS } from "../pipeline/gpu/protocol.ts";
import { FILES, type FileKind, REEL, Studio, StudioError } from "./service.ts";

const MAX_BODY = 256 * 1024;
const CONTENT_TYPES: Record<FileKind, string> = { video: "video/mp4", quicktime: "video/mp4", poster: "image/jpeg", captionsSrt: "application/x-subrip", captionsVtt: "text/vtt" };

function send(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text) }).end(text);
}
function fail(res: ServerResponse, error: unknown) {
  if (error instanceof StudioError) return send(res, error.status, { error: { code: error.code, message: error.message, details: error.details ?? null } });
  console.error(error);
  return send(res, 500, { error: { code: "internal", message: "internal error" } });
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new StudioError(413, "body_too_large", `request body over ${MAX_BODY} bytes`);
    chunks.push(chunk as Buffer);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new StudioError(400, "invalid_json", "request body is not valid JSON");
  }
}

/** The raw request body (a webhook must be verified byte for byte; a GPU output is checked against its sha256), at most `cap` bytes. */
async function readRaw(req: IncomingMessage, cap = MAX_BODY): Promise<Buffer> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > cap) throw new StudioError(413, "body_too_large", `request body over ${cap} bytes`);
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** The caller's address; behind a reverse proxy (STUDIO_TRUST_PROXY=1) the first X-Forwarded-For hop. */
function clientIp(req: IncomingMessage): string {
  const forwarded = process.env.STUDIO_TRUST_PROXY === "1" ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() : "";
  return forwarded || req.socket.remoteAddress || "unknown";
}

/** Videos (to make a reel like) can be large; pictures and songs are held to 25 MB after upload. */
const MAX_UPLOAD = 200 * 1024 * 1024;

/** Streams a raw request body to a file in a fresh temp folder, refusing more than MAX_UPLOAD bytes. */
async function readUpload(req: IncomingMessage): Promise<{ file: string; cleanup: () => Promise<void> }> {
  const declared = Number(req.headers["content-length"] ?? 0);
  if (declared > MAX_UPLOAD) throw new StudioError(413, "body_too_large", `uploads are limited to ${MAX_UPLOAD / 1024 / 1024} MB`);
  const dir = await mkdtemp(path.join(os.tmpdir(), "upload-"));
  const cleanup = () => rm(dir, { recursive: true, force: true });
  const file = path.join(dir, "upload.bin");
  try {
    const out = createWriteStream(file);
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_UPLOAD) {
        out.destroy();
        throw new StudioError(413, "body_too_large", `uploads are limited to ${MAX_UPLOAD / 1024 / 1024} MB`);
      }
      if (!out.write(chunk)) await new Promise<void>((resolve) => out.once("drain", () => resolve()));
    }
    await new Promise<void>((resolve, reject) => { out.once("error", reject); out.end(() => resolve()); });
    if (!size) throw new StudioError(400, "empty_upload", "the upload is empty");
    return { file, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

const STUDIO_PAGE = path.join(path.dirname(new URL(import.meta.url).pathname), "studio.html");
/** The page's CSP. Signed links point at the studio's public URL, which can be another origin than the page's (e.g. 127.0.0.1 vs localhost, or http in development). */
const studioCsp = (publicUrl: string) => {
  const own = new URL(publicUrl).origin;
  return `default-src 'self'; img-src 'self' ${own} data: https: blob:; media-src 'self' ${own} https: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'`;
};

function page(res: ServerResponse, status: number, html: string) {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "content-length": Buffer.byteLength(html) }).end(html);
}

function bearer(req: IncomingMessage): string | undefined {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
}

/** In-process MCP backend bound to one key. */
export function localBackend(studio: Studio, key: ApiKey): Backend {
  return {
    listTemplates: async () => studio.listTemplates(),
    account: async () => studio.account(key),
    playbook: async () => studio.playbook(),
    listMedia: async () => studio.listMedia(key),
    importMedia: async (source, name) => studio.importMedia(key, source, name),
    importRecording: async (name) => studio.importRecording(key, name),
    openRecorder: async () => studio.openRecorder(),
    fitMusic: async (request) => studio.fitMusic(key, request),
    openInTakeframe: async (request) => studio.openInTakeframe(key, request),
    getScenes: async (renderId) => {
      const { files, ...summary } = await studio.scenes(key, renderId);
      return { summary, images: files.map((file) => readFileSync(file).toString("base64")) };
    },
    reviewRender: async (renderId) => studio.review(key, renderId),
    updateRender: async (renderId, request) => {
      const result = await studio.updateRender(key, renderId, request);
      if ("jpeg" in result) {
        const { jpeg, ...meta } = result;
        return { jpegBase64: jpeg.toString("base64"), meta };
      }
      return { render: result };
    },
    openBoard: async (renderId) => studio.openBoard(key, renderId),
    capture: async (spec) => studio.capture(key, spec),
    analyzeSong: async (request) => studio.analyzeSong(key, request),
    planReel: async (request) => studio.planReel(key, request),
    analyzeVideo: async (request) => studio.analyzeVideo(key, request),
    listStyles: async () => ({ styles: studio.styles() }),
    planFromVideo: async (request) => studio.planFromVideo(key, request),
    planRecast: async (request) => studio.planRecast(key, request),
    quoteReel: async (plan) => studio.slopQuote(key, plan),
    approveReel: async (id, credits) => studio.slopApprove(key, id, credits),
    getReel: async (id) => studio.slopJob(key, id),
    getQa: async (id) => studio.slopQa(key, id),
    getSpend: async (id) => studio.slopSpend(key, id),
    gpuStatus: async () => studio.gpuStatus(key),
    tasteProfile: async () => studio.tasteProfile(key),
    tasteVerdict: async (verdict) => studio.tasteVerdict(key, verdict),
    tasteConfirm: async (version) => studio.tasteConfirm(key, { version }),
    planBoard: async (id) => studio.slopBoard(key, id),
    auditBoard: async (id, board) => studio.slopAuditBoard(key, id, board),
    makeVertical: async (id) => studio.slopVertical(key, id),
    getPostingCopy: async (id) => studio.slopPostingCopy(key, id),
    runQa: async (id) => studio.slopRunQa(key, id),
    takeSheet: async (id, scene, take) => studio.slopTakeSheetImage(key, id, scene, take),
    reviewTake: async (id, scene, take, review) => studio.slopReviewTake(key, id, scene, take, review),
    listReels: async () => studio.listReels(key),
    redoScene: async (id, scene, request) => studio.slopRedo(key, id, scene, request),
    recoverScene: async (id, scene, request) => studio.slopRecover(key, id, scene, request),
    selectTake: async (id, scene, take) => studio.slopSelect(key, id, scene, take),
    upgrade: async () => studio.checkout(key),
    getTemplate: async (id) => studio.getTemplate(id),
    createRender: async (template, input) => studio.createRender(key, template, input),
    createReel: async (reel) => studio.createRender(key, REEL, reel),
    script: async (template, input) => studio.script(template, input),
    getRender: async (id) => studio.getRender(key, id),
    preview: async (template, input, atSeconds) => {
      const { jpeg, ...meta } = await studio.preview(key, template, input, atSeconds);
      return { jpegBase64: jpeg.toString("base64"), meta };
    },
    usage: async () => studio.usage(key),
  };
}

function streamFile(req: IncomingMessage, res: ServerResponse, file: string, type: string, name: string) {
  const size = statSync(file).size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  const headers = { "content-type": type, "accept-ranges": "bytes", "content-disposition": `inline; filename="${name}"`, "cache-control": "private, max-age=300" };
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { "content-range": `bytes */${size}` }).end();
      return;
    }
    res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, "content-length": size });
  createReadStream(file).pipe(res);
}

export function createHandler(studio: Studio) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const parts = url.pathname.split("/").filter(Boolean);
    const method = req.method ?? "GET";
    try {
      if (method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true, service: "video-studio" });
      // The app for local installs (`video-studio init`), from `node scripts/pack-app.mjs` output in STUDIO_APP_DIST.
      if (method === "GET" && parts[0] === "download" && parts.length === 2 && process.env.STUDIO_APP_DIST) {
        const dist = process.env.STUDIO_APP_DIST;
        const manifest = JSON.parse(await readFile(path.join(dist, "app.json"), "utf8").catch(() => "null")) as { file?: string } | null;
        if (!manifest?.file) throw new StudioError(404, "not_found", "no app build is published here");
        if (parts[1] === "app.json") return send(res, 200, manifest);
        // Never a script or an archive to run: the studio serves no installer (GPU worker included).
        if (/\.(sh|ps1|zip|bat|cmd|exe)$/i.test(parts[1])) throw new StudioError(404, "not_found", "no such download");
        if (parts[1] === manifest.file) return streamFile(req, res, path.join(dist, manifest.file), "application/gzip", manifest.file);
        throw new StudioError(404, "not_found", "no such download");
      }
      // The studio is the home page; the API-key page for agents and scripts lives at /agents.
      if (method === "GET" && url.pathname === "/agents") return page(res, 200, landingPage(studio));
      // The taste feed: the studio page's own key, same origin (it shows nothing until the key's owner has a pool).
      if (method === "GET" && url.pathname === "/taste" && (process.env.STUDIO_TASTE ?? "").trim().toLowerCase() === "on") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": studioCsp(studio.options.publicUrl) });
        res.end(tastePage());
        return;
      }
      if (method === "GET" && (url.pathname === "/" || url.pathname === "/studio")) {
        const html = await readFile(STUDIO_PAGE, "utf8").catch(() => null);
        if (html === null) throw new StudioError(404, "not_found", "the studio page is not installed");
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": studioCsp(studio.options.publicUrl) });
        res.end(html);
        return;
      }
      if (method === "GET" && url.pathname === "/billing/success") return page(res, 200, notePage("You're subscribed", "Your renders are now unwatermarked. Go back to your agent or terminal and keep going."));
      if (method === "GET" && url.pathname === "/billing/cancel") return page(res, 200, notePage("Checkout cancelled", "Nothing was charged. Your free trial renders are still there."));

      // Sign-up and Stripe's webhook need no API key.
      if (method === "POST" && url.pathname === "/v1/signup") {
        const body = (await readJson(req)) as { email?: unknown };
        return send(res, 201, studio.signup(typeof body.email === "string" ? body.email : "", clientIp(req)));
      }
      if (method === "POST" && url.pathname === "/v1/billing/webhook") {
        const raw = await readRaw(req);
        return send(res, 200, studio.webhook(raw, typeof req.headers["stripe-signature"] === "string" ? req.headers["stripe-signature"] : undefined));
      }

      if (method === "GET" && url.pathname === "/v1/licence/public-key") return send(res, 200, studio.licencePublicKey());

      // The scene board and its routes: authorised by the board link's own signature.
      if ((parts[0] === "board" && parts.length === 2) || (parts[0] === "v1" && parts[1] === "board" && parts.length >= 4)) {
        const renderId = parts[0] === "board" ? parts[1] : parts[2];
        const boardKey = studio.boardKey(renderId, url.searchParams.get("exp") ?? "", url.searchParams.get("sig") ?? "");
        if (!boardKey) throw new StudioError(403, "bad_signature", "board link expired or invalid");
        if (parts[0] === "board" && method === "GET") {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'self'; img-src 'self' data: https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'" });
          res.end(boardPage());
          return;
        }
        const action = parts[3];
        if (method === "GET" && action === "scenes") {
          const { files: _files, ...summary } = await studio.scenes(boardKey, renderId);
          return send(res, 200, { ...summary, parent: studio.getRender(boardKey, renderId).parent ?? null, video: studio.signedUrl(renderId, "video") });
        }
        if (method === "GET" && action === "review") return send(res, 200, await studio.review(boardKey, renderId));
        if (method === "GET" && action === "media") return send(res, 200, { media: listMedia(studio.db, boardKey.id, 200).map((m) => ({ ref: m.ref, name: m.name, kind: m.kind })) });
        if (method === "GET" && action === "status" && parts.length === 5) return send(res, 200, studio.getRender(boardKey, parts[4]));
        if (method === "POST" && action === "update") {
          const result = await studio.updateRender(boardKey, renderId, await readJson(req));
          if ("jpeg" in result) return send(res, 200, { jpegBase64: result.jpeg.toString("base64"), seconds: result.seconds });
          return send(res, 202, { render: result, board: studio.boardLink(boardKey, result.id).url });
        }
        if (method === "POST" && action === "fit") {
          const body = (await readJson(req)) as Record<string, unknown>;
          return send(res, 201, await studio.fitMusic(boardKey, { ...body, video: renderId }));
        }
        if (method === "POST" && action === "takeframe") {
          const body = (await readJson(req)) as Record<string, unknown>;
          return send(res, 200, await studio.openInTakeframe(boardKey, { ...body, video: renderId, open: false }));
        }
        throw new StudioError(404, "not_found", `no board action ${method} ${action}`);
      }

      // Signed links (library files, Takeframe handoffs): the link is the capability, and
      // Takeframe fetches them from another origin.
      if (method === "GET" && parts[0] === "v1" && parts[1] === "signed" && parts.length === 4) {
        const found = studio.signedFile(parts[2], parts[3], url.searchParams.get("exp") ?? "", url.searchParams.get("sig") ?? "");
        if (!found) throw new StudioError(403, "bad_signature", "link expired or invalid");
        res.setHeader("access-control-allow-origin", "*");
        return streamFile(req, res, found.file, found.type, found.name);
      }

      // Signed downloads need no bearer: the URL is the capability.
      if (method === "GET" && parts[0] === "v1" && parts[1] === "files" && parts.length === 4) {
        res.setHeader("access-control-allow-origin", "*");
        const [, , id, kind] = parts;
        if (!studio.verifySignature(id, kind, url.searchParams.get("exp") ?? "", url.searchParams.get("sig") ?? "")) throw new StudioError(403, "bad_signature", "link expired or invalid");
        const file = studio.filePath(id, kind as FileKind);
        try {
          statSync(file);
        } catch {
          throw new StudioError(404, "file_not_found", "file not available");
        }
        return streamFile(req, res, file, CONTENT_TYPES[kind as FileKind], `${id}-${FILES[kind as FileKind]}`);
      }

      // The GPU worker's own routes: a pairing code, or the worker's token (scoped to /v1/gpu/*; never an API key).
      if (parts[0] === "v1" && parts[1] === "gpu" && ["hello", "next", "rotate", "jobs"].includes(parts[2] ?? "")) {
        const asStudio = async <T>(fn: () => T | Promise<T>): Promise<T> => {
          try {
            return await studio.gpu(fn);
          } catch (error) {
            if (error instanceof GpuError) throw new StudioError(error.status, error.code, error.message);
            throw error;
          }
        };
        if (method === "POST" && parts[2] === "hello" && parts.length === 3) return send(res, 201, await asStudio(async () => hello(studio.db, await readJson(req), clientIp(req))));
        const worker = studio.gpu(() => authWorker(studio.db, bearer(req)));
        if (!worker) throw new StudioError(401, "unauthorized", "missing or invalid GPU worker token");
        if (method === "POST" && parts[2] === "next" && parts.length === 3) return send(res, 200, { job: await asStudio(() => nextJob(studio.db, worker, Number(url.searchParams.get("wait") ?? 0), workerTasks(url.searchParams.get("tasks")))) });
        if (method === "POST" && parts[2] === "rotate" && parts.length === 3) return send(res, 200, await asStudio(() => rotate(studio.db, worker)));
        if (method === "PUT" && parts[2] === "jobs" && parts[4] === "out" && parts.length === 6) {
          const bytes = await readRaw(req, GPU_LIMITS.outputBytes);
          return send(res, 201, await asStudio(() => putOutput(studio.db, studio.options.dataDir, worker, parts[3], parts[5], bytes, String(req.headers["x-sha256"] ?? "") || undefined)));
        }
        if (method === "POST" && parts[2] === "jobs" && parts[4] === "done" && parts.length === 5) return send(res, 200, await asStudio(async () => finishJob(studio.db, worker, parts[3], await readJson(req))));
        throw new StudioError(404, "not_found", "no such route");
      }

      const key = authenticate(studio.db, bearer(req));
      if (!key) {
        res.setHeader("www-authenticate", 'Bearer realm="video-studio"');
        throw new StudioError(401, "unauthorized", "missing or invalid API key (Authorization: Bearer vs_...)");
      }
      // Local installs pick up (or renew) their licence from the hosted studio; a no-op elsewhere and when fresh.
      const buying = method === "POST" && (url.pathname === "/v1/renders" || url.pathname === "/v1/reels");
      await studio.syncLicence(buying || (method === "GET" && url.pathname === "/v1/account"));
      if (method === "POST" && url.pathname === "/v1/licence") return send(res, 200, studio.issueLicence(key));

      if (url.pathname === "/mcp") {
        if (method !== "POST") return send(res, 405, { error: { code: "method_not_allowed", message: "stateless MCP: POST only" } });
        const body = await readJson(req);
        const server = buildMcpServer(localBackend(studio, key));
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on("close", () => {
          void transport.close();
          void server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
        return;
      }

      if (parts[0] !== "v1") throw new StudioError(404, "not_found", "no such route");
      if (method === "GET" && parts[1] === "templates" && parts.length === 2) return send(res, 200, { templates: studio.listTemplates() });
      if (method === "GET" && parts[1] === "templates" && parts.length === 3) return send(res, 200, studio.getTemplate(parts[2]));
      if (method === "POST" && parts[1] === "renders" && parts.length === 2) {
        const body = (await readJson(req)) as { template?: unknown; input?: unknown };
        if (typeof body.template !== "string") throw new StudioError(400, "invalid_request", "body must be { template: string, input: object }");
        return send(res, 202, studio.createRender(key, body.template, body.input ?? {}));
      }
      if (method === "POST" && parts[1] === "scripts" && parts.length === 2) {
        const body = (await readJson(req)) as { template?: unknown; input?: unknown };
        if (typeof body.template !== "string") throw new StudioError(400, "invalid_request", "body must be { template: string, input: object }");
        return send(res, 200, studio.script(body.template, body.input ?? {}));
      }
      if (method === "POST" && parts[1] === "reels" && parts.length === 2) {
        const body = (await readJson(req)) as { reel?: unknown };
        if (!body.reel || typeof body.reel !== "object") throw new StudioError(400, "invalid_request", "body must be { reel: { title, chapters: [{ template, input, window?, narration? }] } }");
        return send(res, 202, studio.createRender(key, REEL, body.reel));
      }
      if (method === "GET" && parts[1] === "renders" && parts.length === 2) return send(res, 200, { renders: studio.listRenders(key, Number(url.searchParams.get("limit") ?? 20)) });
      if (method === "GET" && parts[1] === "renders" && parts.length === 3) return send(res, 200, studio.getRender(key, parts[2]));
      if (method === "GET" && parts[1] === "renders" && parts[3] === "scenes" && parts.length === 4) {
        const { files: _files, ...summary } = await studio.scenes(key, parts[2]);
        return send(res, 200, summary);
      }
      if (method === "GET" && parts[1] === "renders" && parts[3] === "review" && parts.length === 4) return send(res, 200, await studio.review(key, parts[2]));
      if (method === "POST" && parts[1] === "renders" && parts[3] === "board" && parts.length === 4) return send(res, 200, studio.openBoard(key, parts[2]));
      if (method === "POST" && parts[1] === "renders" && parts[3] === "update" && parts.length === 4) {
        const result = await studio.updateRender(key, parts[2], await readJson(req));
        if ("jpeg" in result) {
          res.writeHead(200, { "content-type": "image/jpeg", "content-length": result.jpeg.length, "x-seconds": result.seconds.toFixed(3) });
          res.end(result.jpeg);
          return;
        }
        return send(res, 202, result);
      }
      if (method === "POST" && parts[1] === "previews" && parts.length === 2) {
        const body = (await readJson(req)) as { template?: unknown; input?: unknown; atSeconds?: unknown };
        if (typeof body.template !== "string") throw new StudioError(400, "invalid_request", "body must be { template: string, input: object, atSeconds?: number }");
        const at = typeof body.atSeconds === "number" && body.atSeconds >= 0 ? body.atSeconds : undefined;
        const preview = await studio.preview(key, body.template, body.input ?? {}, at);
        res.writeHead(200, { "content-type": "image/jpeg", "content-length": preview.jpeg.length, "x-frame": String(preview.frame), "x-seconds": preview.seconds.toFixed(3), "x-duration-seconds": preview.durationSeconds.toFixed(3) });
        res.end(preview.jpeg);
        return;
      }
      if (method === "GET" && parts[1] === "usage" && parts.length === 2) return send(res, 200, studio.usage(key));
      if (method === "GET" && parts[1] === "account" && parts.length === 2) return send(res, 200, studio.account(key));
      if (method === "GET" && parts[1] === "playbook" && parts.length === 2) return send(res, 200, studio.playbook());
      if (method === "GET" && parts[1] === "media" && parts.length === 2) return send(res, 200, studio.listMedia(key));
      if (method === "POST" && parts[1] === "media" && parts[2] === "upload" && parts.length === 3) {
        const upload = await readUpload(req);
        try {
          return send(res, 201, studio.uploadMedia(key, upload.file, url.searchParams.get("name") ?? "upload"));
        } finally {
          await upload.cleanup();
        }
      }
      if (method === "GET" && parts[1] === "studio" && parts.length === 2) return send(res, 200, studio.studio(key));
      if (method === "GET" && parts[1] === "rights" && parts.length === 2) return send(res, 200, studio.rights(key));
      if (method === "GET" && parts[1] === "styles" && parts.length === 2) return send(res, 200, { styles: studio.styles() });
      if (method === "POST" && parts[1] === "rights" && parts.length === 2) {
        const body = (await readJson(req)) as { version?: unknown };
        return send(res, 200, studio.acceptRights(key, body.version, clientIp(req)));
      }
      if (method === "POST" && parts[1] === "recast" && parts[2] === "consent" && parts.length === 3) return send(res, 200, studio.consentToRecast(key, await readJson(req), clientIp(req)));
      if (method === "POST" && parts[1] === "credits" && parts[2] === "checkout" && parts.length === 3) {
        const body = (await readJson(req)) as { pack?: unknown };
        return send(res, 200, await studio.creditCheckout(key, body.pack));
      }
      if (method === "POST" && parts[1] === "slop" && parts[2] === "quotes" && parts.length === 3) {
        const body = (await readJson(req)) as { plan?: unknown };
        return send(res, 201, studio.slopQuote(key, body.plan));
      }
      if (method === "POST" && parts[1] === "slop" && parts[3] === "approve" && parts.length === 4) {
        const body = (await readJson(req)) as { credits?: unknown };
        return send(res, 202, studio.slopApprove(key, parts[2], body.credits));
      }
      if (method === "POST" && parts[1] === "slop" && parts[2] === "analyze" && parts.length === 3) return send(res, 200, await studio.analyzeSong(key, await readJson(req)));
      if (method === "POST" && parts[1] === "slop" && parts[2] === "plan" && parts.length === 3) return send(res, 200, await studio.planReel(key, await readJson(req)));
      if (method === "POST" && parts[1] === "slop" && parts[2] === "analyze-video" && parts.length === 3) return send(res, 200, await studio.analyzeVideo(key, await readJson(req)));
      if (method === "POST" && parts[1] === "slop" && parts[2] === "plan-from-video" && parts.length === 3) return send(res, 200, await studio.planFromVideo(key, await readJson(req)));
      if (method === "POST" && parts[1] === "slop" && parts[2] === "plan-recast" && parts.length === 3) return send(res, 200, await studio.planRecast(key, await readJson(req)));
      if (method === "GET" && parts[1] === "slop" && parts.length === 2) return send(res, 200, studio.listReels(key));
      if (method === "GET" && parts[1] === "slop" && parts.length === 3) return send(res, 200, studio.slopJob(key, parts[2]));
      if (method === "GET" && parts[1] === "slop" && parts[3] === "costs" && parts.length === 4) return send(res, 200, studio.slopCosts(key, parts[2]));
      if (method === "GET" && parts[1] === "slop" && parts[3] === "spend" && parts.length === 4) return send(res, 200, studio.slopSpend(key, parts[2]));
      if (method === "GET" && parts[1] === "slop" && parts[3] === "board" && parts.length === 4) return send(res, 200, await studio.slopBoard(key, parts[2]));
      if (method === "POST" && parts[1] === "slop" && parts[3] === "board" && parts[4] === "audit" && parts.length === 5) return send(res, 200, await studio.slopAuditBoard(key, parts[2], await readJson(req)));
      if (method === "POST" && parts[1] === "slop" && parts[3] === "vertical" && parts.length === 4) return send(res, 200, await studio.slopVertical(key, parts[2]));
      if (method === "GET" && parts[1] === "slop" && parts[3] === "copy" && parts.length === 4) return send(res, 200, studio.slopPostingCopy(key, parts[2]));
      if (method === "GET" && parts[1] === "slop" && parts[3] === "estimate" && parts.length === 4) return send(res, 200, studio.slopEstimate(key, parts[2]));
      if (method === "GET" && parts[1] === "slop" && parts[3] === "qa" && parts.length === 4) return send(res, 200, studio.slopQa(key, parts[2]));
      if (method === "POST" && parts[1] === "slop" && parts[3] === "qa" && parts[4] === "run" && parts.length === 5) return send(res, 200, await studio.slopRunQa(key, parts[2]));
      if (parts[1] === "slop" && parts[3] === "scenes" && /^\d{1,2}$/.test(parts[4] ?? "") && parts[5] === "takes" && /^\d{1,3}$/.test(parts[6] ?? "") && parts.length === 8) {
        const [scene, take] = [Number(parts[4]), Number(parts[6])];
        if (method === "GET" && parts[7] === "sheet") return send(res, 200, await studio.slopTakeSheet(key, parts[2], scene, take));
        if (method === "POST" && parts[7] === "review") return send(res, 201, await studio.slopReviewTake(key, parts[2], scene, take, await readJson(req)));
      }
      if (method === "POST" && parts[1] === "slop" && parts[3] === "scenes" && /^\d{1,2}$/.test(parts[4] ?? "") && parts.length === 6) {
        const scene = Number(parts[4]);
        if (parts[5] === "redo") return send(res, 202, studio.slopRedo(key, parts[2], scene, await readJson(req)));
        if (parts[5] === "recover") return send(res, 202, studio.slopRecover(key, parts[2], scene, await readJson(req)));
        if (parts[5] === "select") return send(res, 202, studio.slopSelect(key, parts[2], scene, ((await readJson(req)) as { take?: unknown }).take));
      }
      if (method === "POST" && parts[1] === "chat" && parts.length === 2) return send(res, 200, await studio.chat(key, await readJson(req)));
      if (parts[1] === "gpu") {
        if (method === "POST" && parts[2] === "pair-codes" && parts.length === 3) return send(res, 201, studio.gpuPairCode(key));
        if (method === "DELETE" && parts[2] === "workers" && parts.length === 4) return send(res, 200, studio.gpuRevoke(key, parts[3]));
        if (method === "GET" && parts[2] === "status" && parts.length === 3) return send(res, 200, studio.gpuStatus(key));
      }
      if (parts[1] === "taste") {
        const route = `${method} ${parts.slice(2).join("/")}`;
        if (route === "POST pool") return send(res, 201, await studio.tastePool(key, await readJson(req)));
        if (route === "PUT arena") return send(res, 200, studio.tasteArenaConnect(key, await readJson(req)));
        if (route === "DELETE arena") return send(res, 200, studio.tasteArenaDisconnect(key));
        if (route === "POST arena/import") return send(res, 201, await studio.tasteArenaImport(key, await readJson(req)));
        if (route === "GET feed/next") return send(res, 200, studio.tasteNext(key));
        if (route === "POST tap") return send(res, 201, studio.tasteTap(key, await readJson(req)));
        if (route === "POST verdict") return send(res, 201, studio.tasteVerdict(key, await readJson(req)));
        if (route === "GET profile") return send(res, 200, studio.tasteProfile(key));
        if (route === "POST profile") return send(res, 200, studio.tasteConfirm(key, await readJson(req)));
      }
      if (method === "POST" && parts[1] === "media" && parts[2] === "import" && parts.length === 3) {
        const body = (await readJson(req)) as { path?: unknown; url?: unknown; name?: unknown };
        const source = typeof body.path === "string" ? body.path : body.url;
        if (typeof source !== "string") throw new StudioError(400, "invalid_request", "body must be { path: string } or { url: <Takeframe share link> }, with an optional name");
        return send(res, 201, await studio.importMedia(key, source, typeof body.name === "string" ? body.name : undefined));
      }
      if (method === "POST" && parts[1] === "media" && parts[2] === "import-recording" && parts.length === 3) {
        const body = (await readJson(req).catch(() => ({}))) as { name?: unknown };
        return send(res, 201, studio.importRecording(key, typeof body?.name === "string" ? body.name : undefined));
      }
      if (method === "POST" && parts[1] === "recorder" && parts.length === 2) return send(res, 200, studio.openRecorder());
      if (method === "POST" && parts[1] === "music" && parts[2] === "fit" && parts.length === 3) return send(res, 201, await studio.fitMusic(key, await readJson(req)));
      if (method === "POST" && parts[1] === "takeframe" && parts[2] === "open" && parts.length === 3) return send(res, 200, await studio.openInTakeframe(key, await readJson(req)));
      if (method === "POST" && parts[1] === "media" && parts[2] === "capture" && parts.length === 3) return send(res, 201, await studio.capture(key, await readJson(req)));
      if (method === "POST" && parts[1] === "billing" && parts[2] === "checkout" && parts.length === 3) return send(res, 200, await studio.checkout(key));
      if (method === "POST" && parts[1] === "billing" && parts[2] === "portal" && parts.length === 3) return send(res, 200, await studio.portal(key));
      throw new StudioError(404, "not_found", "no such route");
    } catch (error) {
      if (!res.headersSent) fail(res, error);
      else res.destroy();
    }
  };
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const STYLE = `*{box-sizing:border-box}body{margin:0;font:17px/1.55 -apple-system,"Helvetica Neue",Arial,sans-serif;background:#f4f2ee;color:#16150f}
main{max-width:720px;margin:0 auto;padding:72px 24px}h1{font-size:44px;line-height:1.05;letter-spacing:-.03em;margin:0 0 16px}
h2{font-size:20px;margin:40px 0 10px}p{color:#4a4740}code,pre{font:14px ui-monospace,Menlo,monospace}
pre{background:#16150f;color:#f4f2ee;padding:16px 18px;border-radius:12px;overflow-x:auto}
form{display:flex;gap:10px;flex-wrap:wrap}input{flex:1;min-width:220px;padding:12px 14px;border:1px solid #d8d3ca;border-radius:10px;font:inherit}
button{padding:12px 18px;border:0;border-radius:10px;background:#16150f;color:#fff;font:inherit;font-weight:600;cursor:pointer}
#out{margin-top:14px}`;

function landingPage(studio: Studio): string {
  const base = studio.options.publicUrl;
  const trial = studio.plans.trialRenders;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Video Studio</title><style>${STYLE}</style></head><body><main>
<h1>Launch videos for what you built</h1>
<p>Templates that turn your product's copy into a finished video: voiceover, word-timed captions, sound design, montage and rendering, from your AI agent (MCP) or one API call. Formats for YouTube, X, Instagram Reels and Stories.</p>
<h2>Try it: ${trial} free renders</h2>
<p>Trial renders carry a small watermark. Subscribe any time for clean renders.</p>
<form id="f"><input id="e" type="email" required placeholder="you@company.com" autocomplete="email"><button>Get my API key</button></form>
<div id="out"></div>
<p><a href="/studio">Open the studio</a>: chat with the director, add your pictures and a song, and make a slop reel.</p>
<h2>One command for your agent</h2>
<pre>npx -y video-studio setup you@company.com --url ${escape(base)}</pre>
<p>It signs you up, saves your key, and prints the line that adds the studio to Claude Code, Claude Desktop or any MCP client. Or connect the hosted MCP endpoint directly: <code>${escape(base)}/mcp</code> with <code>Authorization: Bearer &lt;your key&gt;</code>.</p>
<script>
document.getElementById("f").addEventListener("submit", async (event) => {
  event.preventDefault();
  const out = document.getElementById("out");
  const response = await fetch("/v1/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: document.getElementById("e").value }) });
  const body = await response.json();
  out.textContent = "";
  if (!response.ok) { out.textContent = body.error ? body.error.message : "Something went wrong"; return; }
  const p = document.createElement("p"); p.textContent = "Your API key (shown once, keep it safe):"; out.append(p);
  const pre = document.createElement("pre"); pre.textContent = body.apiKey; out.append(pre);
});
</script>
</main></body></html>`;
}

function notePage(title: string, text: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>${STYLE}</style></head><body><main><h1>${escape(title)}</h1><p>${escape(text)}</p></main></body></html>`;
}

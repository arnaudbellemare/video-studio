// Local MCP server over stdio for desktop agents; a client of the HTTP API.
//   STUDIO_API_URL (http://127.0.0.1:3990)  STUDIO_API_KEY (vs_...)
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildMcpServer, type Backend } from "./mcp.ts";

const base = (process.env.STUDIO_API_URL ?? "http://127.0.0.1:3990").replace(/\/$/, "");
const key = process.env.STUDIO_API_KEY;
if (!key) throw new Error("set STUDIO_API_KEY to a video-studio API key");

async function call(method: string, route: string, body?: unknown): Promise<Response> {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as { error?: { message?: string; details?: unknown } } | null;
    const error = new Error(problem?.error?.message ?? `HTTP ${response.status}`) as Error & { details?: unknown };
    error.details = problem?.error?.details;
    throw error;
  }
  return response;
}
const get = async (route: string) => (await call("GET", route)).json();

const backend: Backend = {
  listTemplates: () => get("/v1/templates"),
  getTemplate: (id) => get(`/v1/templates/${encodeURIComponent(id)}`),
  createRender: async (template, input) => (await call("POST", "/v1/renders", { template, input })).json(),
  createReel: async (reel) => (await call("POST", "/v1/reels", { reel })).json(),
  script: async (template, input) => (await call("POST", "/v1/scripts", { template, input })).json(),
  getRender: (id) => get(`/v1/renders/${encodeURIComponent(id)}`),
  preview: async (template, input, atSeconds) => {
    const response = await call("POST", "/v1/previews", { template, input, atSeconds });
    return {
      jpegBase64: Buffer.from(await response.arrayBuffer()).toString("base64"),
      meta: { frame: Number(response.headers.get("x-frame")), seconds: Number(response.headers.get("x-seconds")), durationSeconds: Number(response.headers.get("x-duration-seconds")) },
    };
  },
  usage: () => get("/v1/usage"),
  account: () => get("/v1/account"),
  upgrade: async () => (await call("POST", "/v1/billing/checkout")).json(),
  playbook: () => get("/v1/playbook"),
  listMedia: () => get("/v1/media"),
  importMedia: async (source, name) => (await call("POST", "/v1/media/import", /^https?:/.test(source) ? { url: source, name } : { path: source, name })).json(),
  importRecording: async (name) => (await call("POST", "/v1/media/import-recording", { name })).json(),
  openRecorder: async () => (await call("POST", "/v1/recorder")).json(),
  fitMusic: async (request) => (await call("POST", "/v1/music/fit", request)).json(),
  openInTakeframe: async (request) => (await call("POST", "/v1/takeframe/open", request)).json(),
  getScenes: async (renderId) => {
    const summary = (await get(`/v1/renders/${encodeURIComponent(renderId)}/scenes`)) as { scenes: { thumbnail: string }[] };
    const images = await Promise.all(summary.scenes.map(async (s) => Buffer.from(await (await fetch(s.thumbnail)).arrayBuffer()).toString("base64")));
    return { summary, images };
  },
  reviewRender: (renderId) => get(`/v1/renders/${encodeURIComponent(renderId)}/review`),
  updateRender: async (renderId, request) => {
    const response = await call("POST", `/v1/renders/${encodeURIComponent(renderId)}/update`, request);
    if ((response.headers.get("content-type") ?? "").startsWith("image/")) return { jpegBase64: Buffer.from(await response.arrayBuffer()).toString("base64"), meta: { seconds: Number(response.headers.get("x-seconds")) } };
    return { render: await response.json() };
  },
  openBoard: async (renderId) => (await call("POST", `/v1/renders/${encodeURIComponent(renderId)}/board`)).json(),
  capture: async (spec) => (await call("POST", "/v1/media/capture", spec)).json(),
  analyzeSong: async (request) => (await call("POST", "/v1/slop/analyze", request)).json(),
  planReel: async (request) => (await call("POST", "/v1/slop/plan", request)).json(),
  analyzeVideo: async (request) => (await call("POST", "/v1/slop/analyze-video", request)).json(),
  listStyles: () => get("/v1/styles"),
  planFromVideo: async (request) => (await call("POST", "/v1/slop/plan-from-video", request)).json(),
  planRecast: async (request) => (await call("POST", "/v1/slop/plan-recast", request)).json(),
  quoteReel: async (plan) => (await call("POST", "/v1/slop/quotes", { plan })).json(),
  approveReel: async (id, credits) => (await call("POST", `/v1/slop/${encodeURIComponent(id)}/approve`, { credits })).json(),
  getReel: (id) => get(`/v1/slop/${encodeURIComponent(id)}`),
  getQa: (id) => get(`/v1/slop/${encodeURIComponent(id)}/qa`),
  getSpend: (id) => get(`/v1/slop/${encodeURIComponent(id)}/spend`),
  gpuStatus: () => get("/v1/gpu/status"),
  tasteProfile: () => get("/v1/taste/profile"),
  tasteVerdict: async (verdict) => (await call("POST", "/v1/taste/verdict", verdict)).json(),
  tasteConfirm: async (version) => (await call("POST", "/v1/taste/profile", { version })).json(),
  planBoard: (id) => get(`/v1/slop/${encodeURIComponent(id)}/board`),
  auditBoard: async (id, board) => (await call("POST", `/v1/slop/${encodeURIComponent(id)}/board/audit`, board)).json(),
  makeVertical: async (id) => (await call("POST", `/v1/slop/${encodeURIComponent(id)}/vertical`, {})).json(),
  getPostingCopy: (id) => get(`/v1/slop/${encodeURIComponent(id)}/copy`),
  runQa: async (id) => (await call("POST", `/v1/slop/${encodeURIComponent(id)}/qa/run`, {})).json(),
  takeSheet: async (id, scene, take) => {
    const { url, sha256 } = (await get(`/v1/slop/${encodeURIComponent(id)}/scenes/${scene}/takes/${take}/sheet`)) as { url: string; sha256: string };
    const image = await fetch(url);
    if (!image.ok) throw new Error(`the contact sheet could not be fetched (${image.status})`);
    return { url, sha256, jpegBase64: Buffer.from(await image.arrayBuffer()).toString("base64") };
  },
  reviewTake: async (id, scene, take, review) => (await call("POST", `/v1/slop/${encodeURIComponent(id)}/scenes/${scene}/takes/${take}/review`, review)).json(),
  listReels: () => get("/v1/slop"),
  redoScene: async (id, scene, request) => (await call("POST", `/v1/slop/${encodeURIComponent(id)}/scenes/${scene}/redo`, request)).json(),
  recoverScene: async (id, scene, request) => (await call("POST", `/v1/slop/${encodeURIComponent(id)}/scenes/${scene}/recover`, request)).json(),
  selectTake: async (id, scene, take) => (await call("POST", `/v1/slop/${encodeURIComponent(id)}/scenes/${scene}/select`, { take })).json(),
};

await buildMcpServer(backend).connect(new StdioServerTransport());

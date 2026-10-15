// slopacc.com's Worker: the thin API behind the studio page. The page and its assets are static files; every
// /v1 route lands here. Nothing here runs longer than a request: the browser drives the slow parts.
import { acceptRights, authenticate, type Key, requireRights, rightsStatement, signup } from "./auth.ts";
import { balance, grant } from "./credits.ts";
import { type Env, errorResponse, HttpError, json, readJson } from "./env.ts";
import { completeUpload, listMedia, serveFile, startUpload, uploadPart } from "./media.ts";
import { videoModel } from "./openrouter.ts";
import { approve, finish, listReels, pollScene, quote, reelView, startScene } from "./reels.ts";
import { STYLES } from "./styles.ts";

async function studio(env: Env, key: Key, origin: string) {
  const model = await videoModel(env);
  const multiplier = Number(env.PRICE_MULTIPLIER);
  return {
    account: { id: key.accountId },
    credits: {
      balance: key.accountId ? await balance(env, key.accountId) : 0,
      // Credits per second of a plain scene; cast scenes add a small per-picture fee. The quote is exact.
      perSecond: Math.round(((model.prices.clip * multiplier * 100) / Number(env.CENTS_PER_CREDIT)) * 10) / 10,
      multiplier,
      centsPerCredit: Number(env.CENTS_PER_CREDIT),
    },
    generation: { available: Boolean(env.OPENROUTER_API_KEY), durations: [5, 6, 7, 8, 9, 10], aspects: ["9:16", "16:9", "1:1"], maxScenes: 12 },
    rights: await rightsStatement(env, key),
    styles: STYLES.map(({ id, name, tagline, pace }) => ({ id, name, tagline, pace })),
    reels: await listReels(env, key, origin),
    media: await listMedia(env, key, origin),
  };
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const origin = url.origin;
  const parts = url.pathname.split("/").filter(Boolean);
  const method = request.method;
  const ip = request.headers.get("cf-connecting-ip") ?? "local";

  if (method === "GET" && url.pathname === "/v1/health") return json(200, { ok: true, service: "slopacc" });
  if (method === "POST" && url.pathname === "/v1/signup") {
    if (env.SIGNUPS_OPEN !== "true") throw new HttpError(503, "signups_closed", "slopacc is not open yet");
    return json(201, await signup(env, ((await readJson(request)) as { email?: unknown }).email, ip));
  }
  // Signed links carry their own capability: no key, so the page's <video> and the video models can read them.
  if (method === "GET" && parts[1] === "files" && parts.length === 3) return serveFile(env, request, parts[2]);
  if (method === "POST" && url.pathname === "/v1/admin/grant") {
    if (!env.OPERATOR_KEY || request.headers.get("authorization") !== `Bearer ${env.OPERATOR_KEY}`) throw new HttpError(401, "unauthorized", "operator only");
    const body = (await readJson(request)) as { email?: unknown; credits?: unknown; ref?: unknown };
    const account = await env.DB.prepare("SELECT id FROM accounts WHERE email = ?").bind(String(body.email ?? "").toLowerCase()).first<{ id: string }>();
    if (!account) throw new HttpError(404, "not_found", "no account with that email");
    const added = await grant(env, account.id, Number(body.credits), String(body.ref ?? `grant:${Date.now()}`));
    return json(200, { added, balance: await balance(env, account.id) });
  }

  const key = await authenticate(env, request);
  if (method === "GET" && url.pathname === "/v1/studio") return json(200, await studio(env, key, origin));
  if (method === "GET" && url.pathname === "/v1/rights") return json(200, await rightsStatement(env, key));
  if (method === "POST" && url.pathname === "/v1/rights") return json(200, await acceptRights(env, key, ((await readJson(request)) as { version?: unknown }).version));
  if (method === "GET" && url.pathname === "/v1/styles") return json(200, { styles: STYLES });
  if (method === "GET" && url.pathname === "/v1/media") return json(200, { media: await listMedia(env, key, origin) });
  if (method === "POST" && url.pathname === "/v1/media/uploads") { await requireRights(env, key); return json(201, await startUpload(env, key, await readJson(request))); }
  if (parts[1] === "media" && parts[2] === "uploads" && parts.length >= 4) {
    if (method === "PUT" && parts[4] === "parts" && parts.length === 6) return json(200, await uploadPart(env, key, parts[3], Number(parts[5]), request));
    if (method === "POST" && parts[4] === "complete" && parts.length === 5) return json(201, await completeUpload(env, key, parts[3], await readJson(request), origin));
  }
  if (method === "POST" && url.pathname === "/v1/reels/quote") return json(201, { reel: await quote(env, key, ((await readJson(request)) as { plan?: unknown }).plan, origin) });
  if (method === "GET" && url.pathname === "/v1/reels") return json(200, { reels: await listReels(env, key, origin) });
  if (parts[1] === "reels" && parts.length >= 3) {
    const id = parts[2];
    if (method === "GET" && parts.length === 3) return json(200, { reel: await reelView(env, key, id, origin) });
    if (method === "POST" && parts[3] === "approve" && parts.length === 4) return json(202, await approve(env, key, id, ((await readJson(request)) as { credits?: unknown }).credits, origin));
    if (method === "POST" && parts[3] === "finish" && parts.length === 4) return json(200, { reel: await finish(env, key, id, await readJson(request), origin) });
    if (method === "POST" && parts[3] === "scenes" && /^\d{1,2}$/.test(parts[4] ?? "") && parts.length === 6) {
      const scene = Number(parts[4]) - 1;
      if (parts[5] === "start") return json(202, { reel: await startScene(env, key, id, scene, await readJson(request), origin) });
      if (parts[5] === "poll") return json(200, { reel: await pollScene(env, key, id, scene, origin) });
    }
  }
  throw new HttpError(404, "not_found", `no route ${method} ${url.pathname}`);
}

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof HttpError) return errorResponse(error);
      console.error(error);
      return errorResponse(new HttpError(500, "internal", "something went wrong"));
    }
  },
} satisfies ExportedHandler<Env>;

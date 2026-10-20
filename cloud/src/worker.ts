// slopacc.com's Worker: the thin API behind the studio page. The page and its assets are static files; every
// /v1 route lands here. Nothing here runs longer than a request: the browser drives the slow parts.
import { acceptRights, authenticate, type Key, requestCode, requireRights, rightsStatement, verifyCode } from "./auth.ts";
import { billingReady, packList, purchases, startCheckout, stripeWebhook } from "./billing.ts";
import { usage } from "./budget.ts";
import { activity, balance, grant, recentEvents } from "./credits.ts";
import { CHAT_BODY_BYTES, chat, chatAvailability, directorConfig, settleStaleChats } from "./director.ts";
import { type Env, errorResponse, HttpError, json, readBytes, readJson } from "./env.ts";
import { completeUpload, listMedia, removeStaleUploads, serveFile, startUpload, uploadPart } from "./media.ts";
import { videoModel } from "./openrouter.ts";
import { DURATIONS, planReel } from "./reelplan.ts";
import { latestQa } from "./qa.ts";
import { approve, finish, listReels, plainPerSecond, pollScene, quote, reelView, reusableScenes, startScene, sweepReels } from "./reels.ts";
import { sceneCredits } from "./pricing.ts";
import { ANALYSIS_BODY_BYTES, getAnalysis, saveAnalysis } from "./songs.ts";
import { STYLES } from "./styles.ts";
import { reconcile, reelSpend } from "./spend.ts";
import { addRef, connectArena, deleteRef, disconnectArena, editRef, importArena, listRefs } from "./refs.ts";
import { editLyrics, getLyrics, putPiece, startLyrics, sweepLyrics, CHUNK_SECONDS } from "./lyrics.ts";
import { AVATAR_MAX_SECONDS, avatarEngine, avatarQuote, getAvatarConsent, giveAvatarConsent } from "./avatar.ts";
import { SCRIPT_MAX_CHARS, speak, TIERS, VOICES } from "./speech.ts";
import { AVATAR_CONSENT_TEXT, AVATAR_CONSENT_VERSION } from "../../server/statements.ts";
import { googleCallback, googleReady, googleStart } from "./google.ts";
import { mcpRoute } from "./mcp.ts";
import { accountDetail, giveCredits, listAccounts } from "./operator.ts";
import { getRecastConsent, giveRecastConsent, RECAST_MAX_SECONDS, recastQuote, restyleQuote } from "./recast.ts";
import { RECAST_CONSENT_TEXT, RECAST_CONSENT_VERSION } from "../../server/statements.ts";
import { listModels } from "./models.ts";
import { addStarterRef, listStarters, starterMedia } from "./starters.ts";
import { isOperatorAccount, listTemplates, setOwnPreview, setPreview, tryTemplate } from "./templates.ts";

async function studio(env: Env, key: Key, origin: string) {
  const model = await videoModel(env);
  const multiplier = Number(env.PRICE_MULTIPLIER);
  const account = key.accountId ? await env.DB.prepare("SELECT email FROM accounts WHERE id = ?").bind(key.accountId).first<{ email: string }>() : null;
  const have = key.accountId ? await balance(env, key.accountId) : null;
  const talk = chatAvailability(env, key, have);
  const generation = Boolean(env.OPENROUTER_API_KEY);
  return {
    account: { id: key.accountId, email: account?.email ?? null, operator: await isOperatorAccount(env, key) },
    credits: {
      balance: have ?? 0,
      // Credits per second of a plain scene; cast scenes add a small per-picture fee. The quote is exact.
      perSecond: plainPerSecond(env, model),
      multiplier,
      centsPerCredit: Number(env.CENTS_PER_CREDIT),
      // Added and spent per day for the last 14 days, and the latest ledger events, for the credits panel.
      activity: await activity(env, key.accountId ?? ""),
      events: key.accountId ? await recentEvents(env, key.accountId) : [],
    },
    billing: { available: billingReady(env), packs: packList(env) },
    generation: {
      available: generation,
      reason: generation ? null : "Video generation is not configured on this server yet.",
      provider: generation ? "openrouter" : null,
      model: generation ? model.id : null,
      durations: [...DURATIONS],
      aspects: ["9:16", "16:9", "1:1"],
      maxScenes: 12,
    },
    chat: { available: talk.available, reason: talk.reason, model: directorConfig(env).model },
    takeframe: { available: true },
    // Recasting: one new person (a photo, described in words for the edit model, or a description), up to 15 s,
    // at the flat credits per second; one resolution, no lip-fix.
    recast: env.OPENROUTER_API_KEY
      ? { available: true, maxSeconds: RECAST_MAX_SECONDS, seconds: { min: 1, max: RECAST_MAX_SECONDS }, maxPeople: 1, pictures: true, oneResolution: true, lipFix: false, perSecond: { "768P": Number(env.CREDITS_PER_SECOND), "1080P": Number(env.CREDITS_PER_SECOND) }, lipFixPerSecond: 0, consent: { version: RECAST_CONSENT_VERSION, text: RECAST_CONSENT_TEXT } }
      : { available: false, reason: "Recasting is not configured on this server." },
    // What a video attached in the composer can become here: recast (new people), restyle (new look), continue.
    videoModes: env.OPENROUTER_API_KEY ? ["recast", "restyle", "continue"] : ["continue"],
    // Talking avatars (UGC): a photo and a voice, up to a minute, at the flat credits per second.
    avatar: env.OPENROUTER_API_KEY ? { available: true, engine: avatarEngine(env), shotSeconds: 10, voices: VOICES, tiers: Object.fromEntries(Object.entries(TIERS).map(([k, t]) => [k, { name: t.name, cap: t.cap }])), maxChars: SCRIPT_MAX_CHARS, maxSeconds: AVATAR_MAX_SECONDS,
      perSecond: avatarEngine(env) === "hailuo" ? plainPerSecond(env, await videoModel(env)) : plainPerSecond(env, { id: "heygen/avatar-iv", resolution: "720p", prices: { clip: 0.05 } }),
      // On Hailuo each shot also carries its one cast picture (adaptive prices charge it); the quote has the exact sum.
      perShot: avatarEngine(env) === "hailuo" ? sceneCredits(env, { prompt: "x", seconds: 5, with: ["SPEAKER"] }, await videoModel(env)) - 5 * plainPerSecond(env, await videoModel(env)) : 0, consent: { version: AVATAR_CONSENT_VERSION, text: AVATAR_CONSENT_TEXT } } : { available: false },
    rights: await rightsStatement(env, key),
    styles: STYLES.map(({ id, name, tagline, pace }) => ({ id, name, tagline, pace })),
    reels: await listReels(env, key, origin),
    media: await listMedia(env, key, origin),
  };
}

/** Whether the request carries the operator key (compared in constant time, through digests). */
async function isOperator(env: Env, request: Request): Promise<boolean> {
  if (!env.OPERATOR_KEY) return false;
  const digest = async (text: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const [given, expected] = await Promise.all([digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${env.OPERATOR_KEY}`)]);
  return crypto.subtle.timingSafeEqual(given, expected);
}

/** Every few minutes: finish or refund takes nobody is polling, refund abandoned reels, drop stale uploads. */
export async function sweep(env: Env) {
  const reels = await sweepReels(env);
  const uploads = await removeStaleUploads(env);
  const chats = await settleStaleChats(env);
  const lyrics = await sweepLyrics(env);
  return { ...reels, staleUploads: uploads, settledChats: chats, refundedLyrics: lyrics };
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const origin = url.origin;
  const parts = url.pathname.split("/").filter(Boolean);
  const method = request.method;
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  // slopacc's MCP server (POST /mcp) signs in with the same keys, inside, so it can answer in JSON-RPC.
  if (url.pathname === "/mcp") return mcpRoute(env, request, origin);
  // Only /v1 is the API; anything else reaching the Worker is a file the site does not have.
  if (parts[0] !== "v1") return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });

  if (method === "GET" && url.pathname === "/v1/health") return json(200, { ok: true, service: "slopacc" });
  // What the page needs before anyone signs in.
  if (method === "GET" && url.pathname === "/v1/public") {
    return json(200, { signupsOpen: env.SIGNUPS_OPEN === "true", turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null, google: googleReady(env), welcome: { credits: googleReady(env) ? Math.max(0, Math.floor(Number(env.SIGNUP_CREDITS) || 0)) : 0, with: "google" }, billing: { available: billingReady(env), packs: packList(env) } });
  }
  // "Continue with Google": off to Google, and back with the person signed in (the key in the URL fragment).
  if (method === "GET" && url.pathname === "/v1/auth/google/start") return googleStart(env, origin, url.searchParams.get("n"));
  if (method === "GET" && url.pathname === "/v1/auth/google/callback") return googleCallback(env, request, origin, ip);
  if (method === "POST" && (url.pathname === "/v1/auth/code" || url.pathname === "/v1/auth/verify")) {
    if (env.SIGNUPS_OPEN !== "true") throw new HttpError(503, "signups_closed", "slopacc is not open yet");
    const body = (await readJson(request)) as Record<string, unknown>;
    if (url.pathname === "/v1/auth/code") return json(202, await requestCode(env, body, ip));
    return json(201, await verifyCode(env, body, ip));
  }
  // Stripe calls this with a signed event; the signature is the authentication.
  if (method === "POST" && url.pathname === "/v1/billing/webhook") return json(200, await stripeWebhook(env, request));
  // Signed links carry their own capability: no key, so the page's <video> and the video models can read them.
  if (method === "GET" && parts[1] === "files" && parts.length === 3) return serveFile(env, request, parts[2]);
  if (parts[1] === "admin" && !(await isOperator(env, request))) throw new HttpError(401, "unauthorized", "operator only");
  if (method === "GET" && url.pathname === "/v1/admin/usage") return json(200, await usage(env));
  if (method === "GET" && url.pathname === "/v1/admin/spend") return json(200, await reconcile(env));
  if (method === "GET" && /^\/v1\/admin\/reels\/slp_[0-9a-z]{20}\/spend$/.test(url.pathname)) return json(200, await reelSpend(env, parts[3]));
  if (method === "POST" && url.pathname === "/v1/admin/sweep") return json(200, await sweep(env));
  if (method === "PUT" && parts[1] === "admin" && parts[2] === "templates" && parts[4] === "preview" && parts.length === 5) return json(200, await setPreview(env, parts[3], (({ reel }) => (typeof reel === "string" ? reel : ""))(await readJson(request))));
  // No route mints a key for an email: a key is issued only to whoever proves the inbox (emailed code or Google),
  // so even a leaked operator key cannot take over an account.
  if (method === "POST" && url.pathname === "/v1/admin/grant") {
    // Accounts exist only for proven emails, so a grant by email reaches the inbox's owner. The reference is
    // required: a retried grant with the same reference adds nothing.
    const body = (await readJson(request)) as { email?: unknown; account?: unknown; credits?: unknown; ref?: unknown };
    if (typeof body.ref !== "string" || !body.ref.trim()) throw new HttpError(400, "invalid_ref", "give the grant a ref (a retry with the same ref adds nothing)");
    const account = typeof body.account === "string"
      ? await env.DB.prepare("SELECT id FROM accounts WHERE id = ?").bind(body.account).first<{ id: string }>()
      : await env.DB.prepare("SELECT id FROM accounts WHERE email = ?").bind((typeof body.email === "string" ? body.email : "").trim().toLowerCase()).first<{ id: string }>();
    if (!account) throw new HttpError(404, "not_found", "no such account");
    if (typeof body.credits !== "number") throw new HttpError(400, "invalid_credits", "credits must be a positive whole number");
    const added = await grant(env, account.id, body.credits, `grant:${body.ref.trim()}`);
    return json(200, { added, balance: await balance(env, account.id) });
  }

  const key = await authenticate(env, request);
  if (method === "GET" && url.pathname === "/v1/studio") return json(200, await studio(env, key, origin));
  if (method === "GET" && url.pathname === "/v1/rights") return json(200, await rightsStatement(env, key));
  if (method === "POST" && url.pathname === "/v1/rights") return json(200, await acceptRights(env, key, ((await readJson(request)) as { version?: unknown }).version));
  if (method === "GET" && url.pathname === "/v1/billing") return json(200, await purchases(env, key));
  // The admin page (operators signed in on the site): accounts, their history, and credits given with a reason.
  if (parts[1] === "operator" && parts[2] === "accounts") {
    if (method === "GET" && parts.length === 3) return json(200, await listAccounts(env, key, url));
    if (method === "GET" && parts.length === 4) return json(200, await accountDetail(env, key, parts[3]));
    if (method === "POST" && parts.length === 5 && parts[4] === "grant") return json(200, await giveCredits(env, key, parts[3], await readJson(request)));
  }
  if (method === "POST" && url.pathname === "/v1/billing/checkout") return json(201, await startCheckout(env, key, await readJson(request), origin));
  if (method === "GET" && url.pathname === "/v1/styles") return json(200, { styles: STYLES });
  if (method === "GET" && url.pathname === "/v1/media") return json(200, { media: await listMedia(env, key, origin) });
  // A starter as the person's own picture, or straight into their references: one request each.
  if (method === "POST" && url.pathname === "/v1/media/starter") return json(200, await starterMedia(env, key, ((await readJson(request)) as { id?: unknown }).id, origin));
  if (method === "POST" && url.pathname === "/v1/refs/starter") return json(201, await addStarterRef(env, key, ((await readJson(request)) as { id?: unknown }).id, origin));
  if (method === "POST" && url.pathname === "/v1/media/uploads") { await requireRights(env, key); return json(201, await startUpload(env, key, await readJson(request))); }
  if (parts[1] === "media" && parts[2] === "uploads" && parts.length >= 4) {
    if (method === "PUT" && parts[4] === "parts" && parts.length === 6) return json(200, await uploadPart(env, key, parts[3], Number(parts[5]), request));
    if (method === "POST" && parts[4] === "complete" && parts.length === 5) return json(201, await completeUpload(env, key, parts[3], await readJson(request), origin));
  }
  if (parts[1] === "media" && parts[3] === "analysis" && parts.length === 4) {
    if (method === "GET") return json(200, await getAnalysis(env, key, parts[2]));
    if (method === "POST") return json(201, await saveAnalysis(env, key, parts[2], await readJson(request, ANALYSIS_BODY_BYTES)));
  }
  // Templates (Melius-style "Try template"): the catalogue, and a recipe quoted from the person's inputs.
  if (method === "GET" && url.pathname === "/v1/templates") return json(200, { templates: await listTemplates(env), starters: listStarters() });
  if (method === "POST" && url.pathname === "/v1/templates/preview") return json(200, await setOwnPreview(env, key, String(((await readJson(request)) as { reel?: unknown }).reel ?? "")));
  if (method === "POST" && parts[1] === "templates" && parts[3] === "try" && parts.length === 4) return json(201, await tryTemplate(env, key, parts[2], await readJson(request), origin));
  // The reference bank (slop.cc's reference pool) and Are.na import into it.
  if (parts[1] === "refs") {
    if (method === "GET" && parts.length === 2) return json(200, await listRefs(env, key));
    if (method === "POST" && parts.length === 2) { await requireRights(env, key); return json(201, await addRef(env, key, await readJson(request))); }
    if (method === "POST" && parts[2] === "arena" && parts.length === 3) { await requireRights(env, key); return json(201, await importArena(env, key, await readJson(request))); }
    if (method === "PATCH" && parts.length === 3) return json(200, await editRef(env, key, parts[2], await readJson(request)));
    if (method === "DELETE" && parts.length === 3) return json(200, await deleteRef(env, key, parts[2]));
  }
  if (url.pathname === "/v1/arena" && method === "PUT") return json(200, await connectArena(env, key, await readJson(request)));
  if (url.pathname === "/v1/arena" && method === "DELETE") return json(200, await disconnectArena(env, key));
  // A song's words: the price, the person's yes, its pieces, and free corrections.
  if (parts[1] === "media" && parts[3] === "lyrics") {
    if (method === "GET" && parts.length === 4) return json(200, await getLyrics(env, key, parts[2], Number(url.searchParams.get("seconds") ?? 0) || null));
    if (method === "POST" && parts.length === 4) { await requireRights(env, key); return json(201, await startLyrics(env, key, parts[2], await readJson(request))); }
    if (method === "PATCH" && parts.length === 4) return json(200, await editLyrics(env, key, parts[2], await readJson(request, 2_000_000)));
    if (method === "PUT" && parts[4] === "pieces" && /^\d{1,2}$/.test(parts[5] ?? "") && parts.length === 6) {
      const cap = (CHUNK_SECONDS + 1) * 32_000 + 1024;
      if (Number(request.headers.get("content-length") ?? 0) > cap) throw new HttpError(413, "piece_too_long", `a piece is at most ${CHUNK_SECONDS} s`);
      const bytes = await readBytes(request.body, cap).catch(() => { throw new HttpError(413, "piece_too_long", `a piece is at most ${CHUNK_SECONDS} s`); });
      if (bytes.length > cap) throw new HttpError(413, "piece_too_long", `a piece is at most ${CHUNK_SECONDS} s`);
      return json(200, await putPiece(env, key, parts[2], Number(parts[5]), bytes));
    }
  }
  if (method === "POST" && url.pathname === "/v1/slop/plan") return json(200, await planReel(env, key, await readJson(request)));
  if (method === "POST" && url.pathname === "/v1/chat") return json(200, await chat(env, key, await readJson(request, CHAT_BODY_BYTES), origin));
  if (method === "POST" && url.pathname === "/v1/reels/quote") {
    const body = (await readJson(request)) as { plan?: unknown; model?: unknown };
    return json(201, { reel: await quote(env, key, body.plan, origin, typeof body.model === "string" ? body.model : null) });
  }
  if (method === "GET" && url.pathname === "/v1/models") return json(200, await listModels(env));
  // Finished scenes of the person's own reels, to put in a new plan as {reuse: {reel, scene}} (free).
  if (method === "GET" && url.pathname === "/v1/scenes") return json(200, await reusableScenes(env, key, origin));
  // Recasting: the person's consent per video (their own tick box), and a free quote.
  if (url.pathname === "/v1/recast/consent" && method === "GET") return json(200, await getRecastConsent(env, key, url.searchParams.get("video") ?? ""));
  if (url.pathname === "/v1/recast/consent" && method === "POST") return json(200, await giveRecastConsent(env, key, await readJson(request), ip));
  if (url.pathname === "/v1/recast/quote" && method === "POST") { await requireRights(env, key); return json(201, { reel: await recastQuote(env, key, await readJson(request), origin) }); }
  // Talking avatars: a script read aloud (or the person's own WAV), their consent per photo, and a free quote.
  if (url.pathname === "/v1/avatar/voices" && method === "GET") return json(200, { voices: VOICES, tiers: Object.fromEntries(Object.entries(TIERS).map(([k, t]) => [k, { name: t.name, cap: t.cap }])), maxChars: SCRIPT_MAX_CHARS });
  if (url.pathname === "/v1/avatar/speak" && method === "POST") return json(201, await speak(env, key, await readJson(request)));
  if (url.pathname === "/v1/avatar/consent" && method === "GET") return json(200, await getAvatarConsent(env, key, url.searchParams.get("photo") ?? ""));
  if (url.pathname === "/v1/avatar/consent" && method === "POST") return json(200, await giveAvatarConsent(env, key, await readJson(request), ip));
  if (url.pathname === "/v1/avatar/quote" && method === "POST") return json(201, { reel: await avatarQuote(env, key, await readJson(request), origin) });
  if (url.pathname === "/v1/restyle/quote" && method === "POST") return json(201, { reel: await restyleQuote(env, key, await readJson(request), origin) });
  if (method === "GET" && url.pathname === "/v1/reels") return json(200, { reels: await listReels(env, key, origin) });
  if (parts[1] === "reels" && parts.length >= 3) {
    const id = parts[2];
    if (method === "GET" && parts.length === 3) return json(200, { reel: await reelView(env, key, id, origin) });
    if (method === "GET" && parts[3] === "qa" && parts.length === 4) {
      if (!(await env.DB.prepare("SELECT 1 FROM reels WHERE id = ? AND key_id = ?").bind(id, key.id).first())) throw new HttpError(404, "not_found", `no reel ${id}`);
      return json(200, { qa: await latestQa(env, id) });
    }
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

// The same security headers web/_headers puts on the static pages: that file never reaches the Worker's responses.
const SECURITY_HEADERS: Record<string, string> = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "content-security-policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  "referrer-policy": "strict-origin-when-cross-origin",
};

function secured(response: Response): Response {
  // Responses passed through from R2 or ASSETS can have immutable headers, so copy before setting.
  const out = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(name)) out.headers.set(name, value);
  return out;
}

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return secured(await route(request, env));
    } catch (error) {
      if (error instanceof HttpError) return secured(errorResponse(error));
      console.error(error);
      return secured(errorResponse(new HttpError(500, "internal", "something went wrong")));
    }
  },
  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(sweep(env).then(
      (done) => console.log(JSON.stringify({ message: "sweep", ...done })),
      (error) => console.error(JSON.stringify({ message: "sweep failed", error: String(error) })),
    ));
  },
} satisfies ExportedHandler<Env>;

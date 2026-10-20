// slopacc as an MCP server: POST /mcp, Streamable HTTP without sessions (every request is one JSON-RPC message
// answered with JSON). It signs in with the customer's own slopacc key (Authorization: Bearer vs_…), so an AI app
// sees the same library, references, quotes and credits as their browser, through the same functions and checks.
// Quoting is free; only approve_reel spends credits, and only the exact quoted amount. A finished reel is cut
// together in the studio page (the browser assembles it), so here clips are made and their links handed back.
import { authenticate, type Key, requireRights } from "./auth.ts";
import { balance } from "./credits.ts";
import { type Env, HttpError, readText } from "./env.ts";
import { importMedia, listMedia } from "./media.ts";
import { listModels } from "./models.ts";
import { approve, pollScene, quote, reelView, reusableScenes, sceneImages, startScene } from "./reels.ts";
import { applyLookToImage } from "./image-looks.ts";
import { avatarQuote } from "./avatar.ts";
import { recastQuote, restyleQuote } from "./recast.ts";
import { speak, VOICES } from "./speech.ts";
import { addRef, listRefs } from "./refs.ts";
import { addStarterRef, listStarters, starterMedia } from "./starters.ts";
import { listTemplates, tryTemplate } from "./templates.ts";
import type { SlopPlan } from "../../server/prompt.ts";

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const ALLOWED_ORIGINS = ["https://slopacc.com", "https://www.slopacc.com"];
/** Room for an inline file (12 MB, base64) in upload_media; everything else is small. */
const MAX_BODY = 17_000_000;
/** A string argument, or "" for anything else (String() on a client's object can throw or run its toString). */
const asText = (value: unknown) => (typeof value === "string" ? value : "");

type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  run: (env: Env, key: Key, args: Record<string, unknown>, origin: string) => Promise<unknown>;
};

const obj = (properties: Record<string, unknown> = {}, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const str = (description: string) => ({ type: "string", description });
const reelId = (args: Record<string, unknown>) => {
  const id = asText(args.reel);
  if (!/^slp_[0-9a-z]{20}$/.test(id)) throw new HttpError(400, "invalid_request", "reel: give a reel id like slp_…");
  return id;
};

/** The pictures a scene is started with, from its plan: its cast in `with` order, then its own picture. */

const TOOLS: Tool[] = [
  {
    name: "studio_status", title: "Credits", description: "The customer's credit balance on slopacc.",
    inputSchema: obj(), annotations: { readOnlyHint: true },
    run: async (env, key) => ({ credits: key.accountId ? await balance(env, key.accountId) : 0 }),
  },
  {
    name: "list_templates", title: "Templates",
    description: "Ready-made slop and marketing video recipes (id, what inputs each needs, about how many credits), plus the starter cast: ready-made characters and clothes.",
    inputSchema: obj(), annotations: { readOnlyHint: true },
    run: async (env) => ({ templates: await listTemplates(env), starters: listStarters() }),
  },
  {
    name: "list_models", title: "Video models",
    description: "The video models a reel can be made with, the default first, with credits per second. Only the default takes reference pictures (cast); on the others a scene opens on its picture and songs are not sung.",
    inputSchema: obj(), annotations: { readOnlyHint: true },
    run: async (env) => listModels(env),
  },
  {
    name: "list_media", title: "Library", description: "The customer's uploaded pictures, songs and videos, with their refs (media:…) to use in plans and templates.",
    inputSchema: obj(), annotations: { readOnlyHint: true },
    run: async (env, key, _args, origin) => ({ media: await listMedia(env, key, origin) }),
  },
  {
    name: "upload_media", title: "Upload a file",
    description: "Adds a picture, song or video to the customer's library: either `url` (a public https link, up to 25 MB for pictures and songs, 200 MB for videos) or `data` (the file in base64, up to 12 MB). Its real type is checked. Returns its media ref (media:…) to use in templates, plans, recasts or references. Free; counts against their storage. Only files the customer has the rights to.",
    inputSchema: obj({ name: str("A file name, e.g. product.png"), url: str("Optional: a public https link to the file"), data: str("Optional: the file's bytes in base64") }, ["name"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    run: async (env, key, args, origin) => { await requireRights(env, key); return { media: await importMedia(env, key, args, origin) }; },
  },
  {
    name: "add_reference", title: "Add to Cast & references",
    description: "Names one of the customer's pictures as a reference: role character, place, wardrobe, prop or style. Then write @NAME in plans.",
    inputSchema: obj({ media: str("media ref of the picture"), name: str("The reference's name, e.g. MAYA or Red jacket"), role: { type: "string", enum: ["character", "place", "wardrobe", "prop", "style"] } }, ["media", "name", "role"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (env, key, args) => { await requireRights(env, key); return addRef(env, key, args); },
  },
  {
    name: "use_starter", title: "Use a starter character",
    description: "Copies one of the ready-made starter characters or clothes (ids from list_templates' starters) into the customer's pictures; with as_reference true, also adds it to their Cast & references under its name. Free.",
    inputSchema: obj({ starter: str("Starter id, e.g. plank or silver-puffer"), as_reference: { type: "boolean" } }, ["starter"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    run: async (env, key, args, origin) => args.as_reference ? addStarterRef(env, key, args.starter, origin) : starterMedia(env, key, args.starter, origin),
  },
  {
    name: "apply_look", title: "Apply a look to a picture",
    description: "Makes a new picture from one of the customer's pictures with a finishing look: pixel-sort (bright areas melt into sorted streaks), crt (curved old-TV screen, scanlines), rgb-split (red and blue pulled apart), or deep-fried (crushed, oversaturated meme). Saved as a new JPEG in their library (the original stays); returns its media ref to use like any picture. Free (no AI model); PNG, JPEG or WebP up to 4 megapixels, 50 a day.",
    inputSchema: obj({ media: str("The picture's media ref (media:…)"), look: { type: "string", enum: ["pixel-sort", "crt", "rgb-split", "deep-fried"], description: "Which look" } }, ["media", "look"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (env, key, args, origin) => { await requireRights(env, key); return applyLookToImage(env, key, args, origin); },
  },
  {
    name: "list_references", title: "Cast & references", description: "The customer's named references (people, places, wardrobe, props, looks) with their roles and media refs.",
    inputSchema: obj(), annotations: { readOnlyHint: true },
    run: async (env, key) => listRefs(env, key),
  },
  {
    name: "try_template", title: "Quote a template",
    description: "Turns a template and the customer's own media into a quote with its exact price. Spends nothing. inputs maps the template's input ids (character, product, outfit, song) to media refs.",
    inputSchema: obj({ template: str("Template id from list_templates"), inputs: { type: "object", additionalProperties: { type: "string" }, description: "Input id → media ref (media:…)" }, model: str("Optional video model id from list_models; the default when left out") }, ["template", "inputs"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (env, key, args, origin) => tryTemplate(env, key, asText(args.template), { inputs: args.inputs ?? {}, ...(args.model ? { model: args.model } : {}) }, origin),
  },
  {
    name: "quote_reel", title: "Quote a reel",
    description: "Prices a reel plan (title, aspect 9:16|16:9|1:1, optional song, cast [{name,image,kind}], scenes [{prompt, seconds, with?, image?}]) and saves it as a quote for 30 minutes. Spends nothing. A scene can instead be {reuse: {reel, scene}} (from list_scenes): a finished scene of the customer's own, used as it is, free and with no model call (same aspect only; it keeps its own length and does not sing).",
    inputSchema: obj({ plan: { type: "object", description: "The reel plan" }, model: str("Optional video model id from list_models") }, ["plan"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (env, key, args, origin) => ({ reel: await quote(env, key, args.plan, origin, typeof args.model === "string" ? args.model : null) }),
  },
  {
    name: "restyle_video", title: "Quote a restyle",
    description: "Free quote: the customer's own video (up to 15 s, from list_media) redone in another look, same motion, people, timing and sound. Give a style id (list_templates shows styles by name; the director's list_styles has ids) and/or a few words for the look.",
    inputSchema: obj({ video: str("media ref of the video"), style: str("Optional style id"), look: str("Optional: the look in a few words"), title: str("Optional title") }, ["video"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (env, key, args, origin) => ({ reel: await restyleQuote(env, key, args, origin) }),
  },
  {
    name: "recast_video", title: "Quote a recast",
    description: "Free quote: the customer's own video (up to 15 s, from list_media) redone with someone else in it, same motion, camera, timing and sound. Give the new person as a photo ref or a description. Needs the customer's own recast consent for that video, ticked on slopacc.com (you cannot give it). Never public figures, celebrities or politicians, or anyone who did not agree.",
    inputSchema: obj({ video: str("media ref of the video"), photo: str("Optional media ref of a photo of the new person"), description: str("Optional: the new person in words"), title: str("Optional title") }, ["video"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (env, key, args, origin) => ({ reel: await recastQuote(env, key, args, origin) }),
  },
  {
    name: "speak_script", title: "Voice a script",
    description: "SPENDS A FEW CREDITS: reads a script (up to 900 characters, about a minute) aloud in one of OpenAI's voices (nova, shimmer, alloy, echo, fable, onyx) and saves it as the customer's audio. quality standard costs at most 3 credits, studio (more natural) at most 30; charged at cost x 1.5 once the voice exists. The free voice is made in the browser on slopacc.com, not here. Returns the voice's media ref, a link to listen, its length and the credits charged.",
    inputSchema: obj({ text: str("The script, read exactly as written"), voice: { type: "string", enum: VOICES.map((v) => v.id) }, quality: { type: "string", enum: ["standard", "studio"] } }, ["text", "voice"]),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    run: async (env, key, args) => speak(env, key, args),
  },
  {
    name: "quote_talking_video", title: "Quote a talking avatar",
    description: "Free quote: a lip-synced talking video (UGC style) from one photo of a person and a voice (a ref from speak_script, or the customer's own WAV). Up to 60 s, priced per second of voice. Needs the customer's own avatar consent for that photo, ticked on slopacc.com (you cannot give it). Never a public figure or anyone who did not agree.",
    inputSchema: obj({ photo: str("media ref of the photo"), voice: str("media ref of the WAV voice"), motion: str("Optional: how they move, e.g. holds up the product and smiles"), title: str("Optional title"), aspect: { type: "string", enum: ["9:16", "16:9", "1:1"] } }, ["photo", "voice"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (env, key, args, origin) => ({ reel: await avatarQuote(env, key, args, origin) }),
  },
  {
    name: "get_reel", title: "Reel", description: "A reel's status, price, scenes and, once made, each scene's clip link.",
    inputSchema: obj({ reel: str("Reel id (slp_…)") }, ["reel"]), annotations: { readOnlyHint: true },
    run: async (env, key, args, origin) => ({ reel: await reelView(env, key, reelId(args), origin) }),
  },
  {
    name: "approve_reel", title: "Approve and pay",
    description: "SPENDS CREDITS: approves a quoted reel for exactly its quoted credits (pass that number). Only call this when the customer has said yes to that price. Then call make_scenes.",
    inputSchema: obj({ reel: str("Reel id (slp_…)"), credits: { type: "integer", description: "The quoted credits, exactly" } }, ["reel", "credits"]),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    run: async (env, key, args, origin) => { await requireRights(env, key); return approve(env, key, reelId(args), args.credits, origin); },
  },
  {
    name: "list_scenes", title: "Finished scenes to reuse",
    description: "The customer's finished scenes from their own reels, newest first: reel id, scene number, aspect, seconds, what happens in it, and a link to the clip. Put {reuse: {reel, scene}} in a plan's scene (quote_reel) to use one again for free.",
    inputSchema: obj(), annotations: { readOnlyHint: true },
    run: async (env, key, _args, origin) => reusableScenes(env, key, origin),
  },
  {
    name: "make_scenes", title: "Make the scenes",
    description: "Starts every scene of an approved reel that has not started yet (already paid by the approval). Singing scenes need the studio page, which slices the song. Then call check_reel until every scene is done.",
    inputSchema: obj({ reel: str("Reel id (slp_…)") }, ["reel"]), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: async (env, key, args, origin) => {
      const id = reelId(args);
      const plan = (await reelView(env, key, id, origin)) as unknown as SlopPlan;
      const started: number[] = [];
      const skipped: { scene: number; reason: string }[] = [];
      for (let i = 0; i < plan.scenes.length; i += 1) {
        if ((plan.scenes[i] as { reuse?: unknown }).reuse) { skipped.push({ scene: i + 1, reason: "reused: already made" }); continue; }
        if (plan.scenes[i].lipSync) { skipped.push({ scene: i + 1, reason: "sings: open slopacc.com to make it" }); continue; }
        try { await startScene(env, key, id, i, { images: sceneImages(plan, i) }, origin); started.push(i + 1); }
        catch (error) { if (error instanceof HttpError) skipped.push({ scene: i + 1, reason: error.message }); else throw error; }
      }
      return { started, skipped };
    },
  },
  {
    name: "check_reel", title: "Check progress",
    description: "Moves every running scene on (copies finished clips, refunds failed ones) and returns the reel with clip links. The final cut is assembled in the studio page at slopacc.com.",
    inputSchema: obj({ reel: str("Reel id (slp_…)") }, ["reel"]), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: async (env, key, args, origin) => {
      const id = reelId(args);
      const plan = (await reelView(env, key, id, origin)) as unknown as SlopPlan;
      for (let i = 0; i < plan.scenes.length; i += 1) await pollScene(env, key, id, i, origin).catch((e) => { if (!(e instanceof HttpError)) throw e; });
      return { reel: await reelView(env, key, id, origin) };
    },
  },
];

/** Site-relative links (files, posters, starters) made absolute, since an AI app is not on slopacc.com. */
function absolute(value: unknown, origin: string): unknown {
  if (typeof value === "string") return /^\/(v1\/files|templates|cast)\//.test(value) ? origin + value : value;
  if (Array.isArray(value)) return value.map((v) => absolute(v, origin));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, absolute(v, origin)]));
  return value;
}

type Rpc = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
const reply = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const send = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...(body === null ? {} : { "content-type": "application/json" }), "cache-control": "no-store", ...headers } });

/** POST /mcp: one JSON-RPC request or notification; GET and DELETE are not offered (no server-sent stream, no sessions). */
export async function mcpRoute(env: Env, request: Request, origin: string): Promise<Response> {
  const from = request.headers.get("origin");
  if (from && !ALLOWED_ORIGINS.includes(from) && from !== origin) return send(403, rpcError(null, -32600, "this origin may not call slopacc's MCP server"));
  if (request.method !== "POST") return send(405, null, { allow: "POST" });
  const key = await authenticate(env, request).catch((error) => {
    if (error instanceof HttpError && error.status === 401) return null;
    throw error;
  });
  if (!key) return send(401, rpcError(null, -32001, "send Authorization: Bearer <your slopacc key> (copy it from slopacc.com, Connect an AI app)"), { "www-authenticate": 'Bearer realm="slopacc"' });
  let text: string;
  try { text = await readText(request, MAX_BODY); } catch { return send(413, rpcError(null, -32600, "request too large")); }
  let msg: Rpc;
  try { msg = JSON.parse(text) as Rpc; } catch { return send(400, rpcError(null, -32700, "parse error")); }
  if (Array.isArray(msg) || !msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return send(400, rpcError(null, -32600, "send one JSON-RPC 2.0 message"));
  // Notifications and responses get no answer.
  if (msg.id === undefined || msg.id === null) return send(202, null);
  const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Record<string, unknown>;

  if (msg.method === "initialize") {
    const asked = asText(params.protocolVersion);
    return send(200, reply(msg.id, {
      protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "slopacc", title: "slop/acc", version: "1.0.0" },
      instructions: "slop/acc makes short AI videos (slop, memes, marketing). Look at list_templates and list_media, quote with try_template or quote_reel (free), tell the customer the price, approve_reel only after they agree, then make_scenes and check_reel. The final cut is assembled at slopacc.com.",
    }));
  }
  if (msg.method === "ping") return send(200, reply(msg.id, {}));
  if (msg.method === "tools/list") {
    return send(200, reply(msg.id, { tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) }));
  }
  if (msg.method === "tools/call") {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return send(200, rpcError(msg.id, -32602, `unknown tool ${asText(params.name).slice(0, 80)}`));
    const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
    try {
      const result = absolute(await tool.run(env, key, args, origin), origin);
      return send(200, reply(msg.id, { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result }));
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      // A refusal the model can read and act on (wrong price, not your picture, not approved…), not a protocol error.
      return send(200, reply(msg.id, { content: [{ type: "text", text: `${error.code}: ${error.message}` }], isError: true }));
    }
  }
  return send(200, rpcError(msg.id, -32601, `method ${msg.method} is not offered`));
}

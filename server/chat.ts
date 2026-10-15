// The /studio chat: a director that looks at the customer's pictures, talks through
// the idea, and writes a slop reel plan. Its one consequential tool makes a quote;
// it can never spend credit (approval is a person's click on the quote card).
//   ANTHROPIC_API_KEY   enables chat
//   STUDIO_CHAT_MODEL   default claude-opus-5-5
//   STUDIO_CHAT_PER_HOUR  turns per key per hour (default 60)
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { DEFAULT_DURATIONS } from "../pipeline/generate.ts";
import { run, settings } from "../pipeline/env.ts";
import { randomUUID } from "node:crypto";
import { charge, creditsForUsd } from "./credits.ts";
import { type Db, now } from "./db.ts";
import type { ApiKey } from "./keys.ts";
import { getMedia, listMedia, resolveMedia } from "./library.ts";
import { openRouterModel, OpenRouterError } from "./openrouter.ts";
import { planReel } from "./reelplan.ts";
import { plainRate } from "./pricing.ts";
import { planFromVideo, planRecast } from "./recipes.ts";
import { MAX_SCENES, type SlopJob, SlopError, type SlopJobs } from "./slop.ts";

type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type ContentBlock = Anthropic.Beta.Messages.BetaContentBlockParam;
type Message = Anthropic.Beta.Messages.BetaMessage;
type Tool = Anthropic.Beta.Messages.BetaTool;
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam;

/** The model call; replaceable so tests run without the network. */
export type ChatModel = (params: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming) => Promise<Message>;

/**
 * `usdPerMTok`: the model's price per million input/output tokens, to bill a reply when the provider does not
 * report its cost (OpenRouter does). `maxCreditsPerMessage` caps what one director message can cost a customer.
 */
export type ChatConfig = { model: string; perHour: number; call: ChatModel | null; usdPerMTok?: { input: number; output: number } | null; maxCreditsPerMessage?: number };

/** STUDIO_CHAT_USD_PER_MTOK="input,output", else Anthropic's list price for the default model (claude-opus-5-5: $4 / $20). */
function anthropicRates(model: string): { input: number; output: number } | null {
  const env = process.env.STUDIO_CHAT_USD_PER_MTOK?.split(",").map(Number);
  if (env && env.length === 2 && env.every((n) => n >= 0)) return { input: env[0], output: env[1] };
  return model === "claude-opus-5-5" ? { input: 4, output: 20 } : null;
}

/**
 * The director's model, paid by whoever runs the studio (customers never bring a key):
 *   Anthropic   ANTHROPIC_API_KEY (STUDIO_CHAT_MODEL defaults to claude-opus-5-5)
 *   OpenRouter  OPENROUTER_API_KEY + STUDIO_OPENROUTER_MODEL, an OpenRouter model id that takes tools and images
 * STUDIO_CHAT_PROVIDER=anthropic|openrouter picks one when both keys are set (default: Anthropic).
 * With neither, the page plans without a director.
 */
export function chatFromEnv(publicUrl?: string): ChatConfig {
  const anthropic = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  const openrouter = Boolean(process.env.OPENROUTER_API_KEY);
  const provider = process.env.STUDIO_CHAT_PROVIDER ?? (anthropic ? "anthropic" : openrouter ? "openrouter" : "none");
  const perHour = Number(process.env.STUDIO_CHAT_PER_HOUR ?? 60);
  const maxCreditsPerMessage = Number(process.env.STUDIO_CHAT_MAX_CREDITS ?? 25);
  if (provider === "openrouter" && openrouter) {
    // OpenRouter model ids change often; the operator names one rather than this code guessing.
    const model = process.env.STUDIO_OPENROUTER_MODEL ?? "";
    return { model: model || "(set STUDIO_OPENROUTER_MODEL)", perHour, maxCreditsPerMessage, usdPerMTok: null, call: model ? openRouterModel({ key: process.env.OPENROUTER_API_KEY as string, model, appUrl: publicUrl }) : null };
  }
  let client: Anthropic | null = null;
  const model = process.env.STUDIO_CHAT_MODEL || "claude-opus-5-5";
  return {
    model,
    perHour,
    maxCreditsPerMessage,
    usdPerMTok: anthropicRates(model),
    call: provider === "anthropic" && anthropic ? (params) => (client ??= new Anthropic()).beta.messages.create(params) : null,
  };
}

const MEDIA_REF = /^media:(med_[0-9a-f]{16})$/;
const MAX_TURNS = 40;
const MAX_TOOL_ROUNDS = 6;
const VISION_EDGE = 1024;

const requestSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    text: z.string().max(4000),
    attachments: z.array(z.string().regex(MEDIA_REF)).max(8).optional(),
  })).min(1).max(MAX_TURNS),
});

export function ensureChat(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_turns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_id TEXT NOT NULL REFERENCES api_keys(id),
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      outcome TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat_turns_by_key ON chat_turns (key_id, created_at);
  `);
  const columns = db.prepare("PRAGMA table_info(chat_turns)").all() as { name: string }[];
  if (!columns.some((c) => c.name === "cost_usd")) db.exec("ALTER TABLE chat_turns ADD COLUMN cost_usd REAL NOT NULL DEFAULT 0");
  if (!columns.some((c) => c.name === "credits")) db.exec("ALTER TABLE chat_turns ADD COLUMN credits INTEGER NOT NULL DEFAULT 0");
}

const TOOLS: Tool[] = [
  {
    name: "plan_from_video",
    description: "Free. When the customer attaches a video to make one like it: reads its shots and rhythm and returns a timed plan that re-creates its type with the customer's pictures or cast (and their song, or the video's own sound only if they say they own it), plus an image of the source's shots and one of the new scenes. Then rewrite each scene's prompt to describe what that source shot does (action, camera, framing) with the customer's people and details, and pass the plan to quote_reel (keep songStart, bpm and every cut).",
    input_schema: {
      type: "object",
      properties: {
        video: { type: "string", description: "media ref of the video to re-create." },
        pictures: { type: "array", items: { type: "string" }, description: "media refs of the customer's pictures (start frames, or with a cast the settings). May be empty with a cast." },
        cast: {
          type: ["array", "null"],
          items: { type: "object", properties: { name: { type: "string" }, image: { type: "string" }, kind: { type: "string", enum: ["character", "place", "prop", "style"] } }, additionalProperties: false, required: ["name", "image", "kind"] },
          description: "Named people to keep consistent; null for none.",
        },
        song: { type: ["string", "null"], description: "media ref of the customer's song to cut to instead, or null." },
        useSourceAudio: { type: "boolean", description: "true only if the customer says the video is theirs and wants its sound." },
        details: { type: "string", description: "What the customer wants changed or added, in a sentence." },
      },
      additionalProperties: false,
      required: ["video", "pictures", "cast", "song", "useSourceAudio", "details"],
    },
    strict: true,
  },
  {
    name: "recast_video",
    description: "Free; makes a quote card. When the customer wants THEIR video redone with different people (same motion, camera, timing and sound): recasts 5–30 s of it with one photo per new person, in the order they appear from left to right (up to 4). Needs the customer's recast consent for that video, which only they can give by ticking the box on the page; if it is missing, tell them to tick it and try again. With a song, mouths still follow the original sound unless lipFix is true (costs more); tell them the tradeoff the result gives.",
    input_schema: {
      type: "object",
      properties: {
        video: { type: "string", description: "media ref of the customer's video." },
        people: { type: "array", items: { type: "object", properties: { name: { type: "string" }, image: { type: "string" } }, additionalProperties: false, required: ["name", "image"] }, description: "One photo per new person, left to right as they appear in the video." },
        start: { type: ["number", "null"], description: "Where to start in the video, seconds; null for 0." },
        seconds: { type: ["integer", "null"], description: "How much to recast, 5–30; null for as much as fits up to 30." },
        resolution: { type: "string", enum: ["768P", "1080P"], description: "1080P unless they want it cheaper." },
        lipFix: { type: "boolean", description: "Re-sync mouths to the sound after recasting." },
        song: { type: ["string", "null"], description: "media ref of a song to play instead of the video's own sound, or null." },
        details: { type: "string", description: "Anything else to change (outfits, setting), or empty." },
      },
      additionalProperties: false,
      required: ["video", "people", "start", "seconds", "resolution", "lipFix", "song", "details"],
    },
    strict: true,
  },
  {
    name: "plan_reel",
    description: "Free. Plans a reel from the customer's pictures and song: finds the song's best window (opening on the drop), cuts scenes on its bar lines paced by energy, gives each scene a shot role and a starter prompt, and suggests lip-sync only where a voice is. Returns the timed plan (pass it to quote_reel, keeping songStart, bpm and each scene's cut) and a storyboard of the stills. Use it whenever there is a song.",
    input_schema: {
      type: "object",
      properties: {
        pictures: { type: "array", items: { type: "string" }, description: "media refs of pictures to use, one per scene in order (start frames, or with a cast the settings). May be empty when there is a cast." },
        cast: {
          type: ["array", "null"],
          description: "Named people (and places, props, a style) to keep the same in every scene, each with a picture; null for none.",
          items: {
            type: "object",
            properties: { name: { type: "string" }, image: { type: "string" }, kind: { type: "string", enum: ["character", "place", "prop", "style"] } },
            additionalProperties: false,
            required: ["name", "image", "kind"],
          },
        },
        song: { type: ["string", "null"], description: "media ref of the song, or null." },
        seconds: { type: "integer", description: "About how long the reel should run (5 to 60; 15 is a good default for Reels)." },
        aspect: { type: "string", enum: ["9:16", "16:9", "1:1"] },
        vibe: { type: "string", description: "The idea in one sentence; added to each starter prompt." },
        pace: { type: "string", enum: ["calm", "music", "hype"], description: "calm: long shots; music: fast when loud; hype: fast cuts." },
        style: { type: ["string", "null"], description: "A style id from the system prompt's list (its look goes into every scene), or null for none." },
      },
      additionalProperties: false,
      required: ["pictures", "cast", "song", "seconds", "aspect", "vibe", "pace", "style"],
    },
    strict: true,
  },
  {
    name: "list_library",
    description: "List the customer's uploaded pictures and songs (newest first) with their media refs. Use it when the customer refers to pictures or a song they uploaded earlier and did not attach to this message.",
    input_schema: { type: "object", properties: {}, additionalProperties: false, required: [] },
    strict: true,
  },
  {
    name: "view_pictures",
    description: "Look at up to 6 of the customer's pictures by media ref, to describe or plan around them. Pictures attached to the latest message are already visible to you.",
    input_schema: { type: "object", properties: { refs: { type: "array", items: { type: "string" }, description: "media:med_… refs of pictures" } }, additionalProperties: false, required: ["refs"] },
    strict: true,
  },
  {
    name: "quote_reel",
    description: "Price a slop reel plan. This charges nothing: it shows the customer a quote card with an Approve button, and only their click spends credit. Call it once the customer has agreed on the scenes, or when they ask you to just go.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short title, at most 80 characters." },
        aspect: { type: "string", enum: ["9:16", "16:9", "1:1"] },
        song: { type: ["string", "null"], description: "media ref of the customer's song, or null for a silent cut." },
        scenes: {
          type: "array",
          description: `1 to ${MAX_SCENES} scenes, in order.`,
          items: {
            type: "object",
            properties: {
              image: { type: ["string", "null"], description: "media ref of the scene's picture (its start frame, or with a cast its setting); null for a cast-only scene." },
              with: { type: ["array", "null"], items: { type: "string" }, description: "Cast names in this scene (kept consistent with their pictures); null for none." },
              singer: { type: ["string", "null"], description: "With lipSync and a cast: who sings this part. null otherwise." },
              prompt: { type: "string", description: "What happens on screen: subject, action, camera move, style. 1–3 sentences, at most 600 characters." },
              seconds: { type: "integer", description: "Allowed lengths are listed in the system prompt." },
              lipSync: { type: "boolean", description: "true: the person in the picture sings this scene's part of the song, mouth synced to it (needs a song; the prompt does not steer it). false: the prompt drives the scene." },
              cut: { type: ["number", "null"], description: "From plan_reel: how long the scene plays. null when not using a plan_reel timing." },
              line: { type: ["string", "null"], description: "From plan_reel or plan_from_video: the words sung while this scene plays. Keep it as given; null when none." },
            },
            additionalProperties: false,
            required: ["image", "with", "singer", "prompt", "seconds", "lipSync", "cut", "line"],
          },
        },
        cast: {
          type: ["array", "null"],
          description: "From plan_reel, or the customer's named people: [{ name, image, kind }]. null for none.",
          items: {
            type: "object",
            properties: { name: { type: "string" }, image: { type: "string" }, kind: { type: "string", enum: ["character", "place", "prop", "style"] } },
            additionalProperties: false,
            required: ["name", "image", "kind"],
          },
        },
        songStart: { type: ["number", "null"], description: "From plan_reel: where the reel starts in the song. null otherwise." },
        bpm: { type: ["number", "null"], description: "From plan_reel. null otherwise." },
        style: { type: ["string", "null"], description: "From plan_reel: the reel's style id. null for none." },
      },
      additionalProperties: false,
      required: ["title", "aspect", "song", "scenes", "cast", "songStart", "bpm", "style"],
    },
    strict: true,
  },
];

function systemPrompt(o: { durations: readonly number[]; perSecond: number; balance: number | null; generation: boolean; styles: { id: string; name: string; tagline: string }[] }): string {
  return `You are the director in Video Studio. Customers make short, playful AI music videos ("slop reels") from their own pictures: each scene starts from one of their pictures, a video model animates it for a few seconds from your prompt, and the clips are cut together over their song.

How a reel works:
- Each scene = one picture + one prompt + a length of ${o.durations.join(" or ")} seconds. At most ${MAX_SCENES} scenes. Aspect 9:16 (vertical, the default for Reels/TikTok/Shorts), 16:9 or 1:1.
- Price: from ${o.perSecond} credits per second of video (singing and cast scenes cost more; quote_reel gives the exact amount). ${o.balance === null ? "This customer is an operator account." : `The customer's balance is ${o.balance} credits.`}
- With a song, the cut follows its beat: the song starts on its first downbeat and each scene ends on the last bar line inside its clip, so the finished video can run a little shorter than the seconds generated (credit is for seconds generated). With no song the cut is silent.
${o.generation ? "" : "- Video generation is not configured on this server right now, so you can plan but a quote cannot be approved yet. Say so if they try.\n"}
How to work:
- Be brief and lively. Ask at most one question at a time, and only when you truly need the answer. When the customer has given pictures and an idea, propose a scene list (one line per scene: picture, what happens, seconds) and the total credits, then call quote_reel when they agree or say go.
- Lip-sync: a scene with lipSync true makes the person in its picture sing that scene's part of the song, mouth synced to the vocals. It needs a song, works best on a clear, front-facing face, and ignores the prompt (the singing drives the motion), so still write a one-line prompt describing the shot. Use it for the vocal moments (a chorus, a hook), not for instrumental parts, and offer it when the customer wants their pictures to sing.
- With a song, call plan_reel first: it finds the best part of the song and cuts on its bars, which makes the reel feel right. Then rewrite its starter prompts with the customer's idea and pass the plan to quote_reel unchanged otherwise (keep songStart, bpm and each cut).
- A video to copy: when the customer attaches a video and wants one like it, call plan_from_video with their pictures (or a cast). Look at the source's shots and rewrite each scene's prompt so it does what that shot does (action, camera move, framing, energy) with the customer's people and their details. Re-create the type of video; never copy logos, text, watermarks or recognisable people from the source. Only reuse its sound (useSourceAudio) when they say the video is theirs.
- Recast: when the customer wants their own video redone with other people in it (same moves, same sound), call recast_video with one photo per person, left to right as they appear. Never recast a video of, or put in the face of, a public figure, celebrity or politician, or anyone the customer does not say agreed; refuse instead. The customer must tick the recast consent on the page themselves; you cannot. With a new song, tell them mouths follow the original sound unless lip-fix is on.
- Consistent people: when the customer's pictures show the same people across scenes, or they name someone ("this is Maya"), make a cast: one clear front-facing picture per person, with a short name in capitals (MAYA). Pass it to plan_reel; scenes then list who is in them and keep their faces the same. Use the names in prompts ("MAYA spins, RICO laughs"). A singing scene with a cast names its singer.
${o.styles.length ? `- Styles: a reel can be made in one look. When the customer names a look or picks one (${o.styles.map((s) => `${s.id}: ${s.name}, ${s.tagline.toLowerCase()}`).join("; ")}), pass its id as plan_reel's style; the look is added to every scene, so do not repeat it in prompts. Keep the plan's style when you quote it.
` : ""}- Act out the song: a scene's \`line\` is what is sung while it plays. Unless the scene sings (lipSync), write its prompt to show what the line says with the customer's people: the place, action or feeling it describes (a line about being somewhere shows them there; a line about leaving shows them walking away), not someone singing at the camera. Keep each scene's own camera move and energy, and never put the words on screen.
- Write prompts the video model can act on: the subject from the picture, one clear action, a camera move, a style. Do not ask for text, logos or captions on screen.
- Use only media refs the customer gave you or that list_library returns. Never invent refs.
- You never spend credit and never start a render. After quote_reel, tell them to check the quote card and press Approve if it looks right.
- Refuse plans that put a real, identifiable person in a sexual, humiliating or deceptive scene, that depict minors in any sexual or harmful way, or that impersonate a public figure as if real. Pictures of the customer and friends having fun are fine.`;
}

/** A picture, scaled down for the model, as a base64 JPEG image block. */
async function imageBlock(file: string, work: string, n: number): Promise<ContentBlock> {
  const out = path.join(work, `view-${n}.jpg`);
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", file, "-frames:v", "1", "-vf", `scale='min(${VISION_EDGE},iw)':'min(${VISION_EDGE},ih)':force_original_aspect_ratio=decrease`, "-q:v", "4", out]);
  return { type: "image", source: { type: "base64", media_type: "image/jpeg", data: (await readFile(out)).toString("base64") } };
}

export type ChatDeps = {
  db: Db;
  dataDir: string;
  config: ChatConfig;
  slop: SlopJobs;
  /** The customer's balance (null for operator keys). */
  balance: (key: ApiKey) => number | null;
  /** Signs links to recipe stills. */
  signedUrl: (kind: "recipe", id: string) => string;
};

/** `credits`: what this message cost the customer (the model's cost times the price multiplier, capped). */
export type ChatReply = { reply: string; quote: SlopJob | null; credits: number };

export function chatAvailability(deps: ChatDeps, key: ApiKey): { available: boolean; reason: string | null; code: string | null } {
  if (!deps.config.call) return { available: false, reason: "Chat is not configured on this server yet.", code: "chat_unavailable" };
  const balance = deps.balance(key);
  if (balance !== null && balance <= 0) return { available: false, reason: "Add credit to start chatting with the director.", code: "chat_needs_credit" };
  return { available: true, reason: null, code: null };
}

export async function chat(deps: ChatDeps, key: ApiKey, body: unknown): Promise<ChatReply> {
  const availability = chatAvailability(deps, key);
  if (!availability.available) throw new SlopError(availability.code === "chat_needs_credit" ? 402 : 503, availability.code as string, availability.reason as string);
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = Number((deps.db.prepare("SELECT COUNT(*) AS n FROM chat_turns WHERE key_id = ? AND created_at >= ?").get(key.id, since) as { n: number }).n);
  if (recent >= deps.config.perHour) throw new SlopError(429, "chat_limit_reached", `at most ${deps.config.perHour} chat messages an hour`);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) throw new SlopError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const turns = parsed.data.messages;
  if (turns[0].role !== "user" || turns[turns.length - 1].role !== "user") throw new SlopError(400, "invalid_request", "the conversation must start and end with a user message");

  const work = await mkdtemp(path.join(os.tmpdir(), "chat-"));
  let quote: SlopJob | null = null;
  let usage = { input: 0, output: 0 };
  let costUsd = 0;
  let out: ChatReply | null = null;
  let outcome = "ok";
  try {
    // Pictures attached to the latest message are shown to the model; earlier ones are named, and it can look again with view_pictures.
    const messages: MessageParam[] = [];
    let pictures = 0;
    for (const [index, turn] of turns.entries()) {
      const latest = index === turns.length - 1;
      const content: ContentBlock[] = [];
      const names: string[] = [];
      for (const ref of turn.attachments ?? []) {
        const item = getMedia(deps.db, key.id, (MEDIA_REF.exec(ref) as RegExpExecArray)[1]);
        if (!item) continue;
        names.push(`${ref} (${item.kind}: ${item.name})`);
        if (latest && item.kind === "image") content.push(await imageBlock(resolveMedia(deps.db, deps.dataDir, key.id, ref) as string, work, pictures++));
      }
      const text = [turn.text.trim(), names.length ? `[attached: ${names.join(", ")}]` : ""].filter(Boolean).join("\n");
      content.push({ type: "text", text: text || "(no text)" });
      const previous = messages[messages.length - 1];
      if (previous && previous.role === turn.role) (previous.content as ContentBlock[]).push(...content);
      else messages.push({ role: turn.role, content });
    }

    const provider = deps.slop.deps.provider;
    const system = systemPrompt({ durations: provider?.durations ?? DEFAULT_DURATIONS, perSecond: plainRate(provider, deps.slop.deps.credits), balance: deps.balance(key), generation: Boolean(provider), styles: deps.slop.deps.styles ?? [] });
    const runTool = async (name: string, input: unknown): Promise<ToolResult["content"]> => {
      if (name === "list_library") {
        const items = listMedia(deps.db, key.id, 48).filter((m) => m.kind !== "video");
        return items.length ? items.map((m) => `${m.ref}  ${m.kind}  ${m.name}`).join("\n") : "The library is empty.";
      }
      if (name === "view_pictures") {
        const refs = ((input as { refs?: unknown }).refs as string[] | undefined ?? []).slice(0, 6);
        const blocks: ContentBlock[] = [];
        for (const ref of refs) {
          const m = MEDIA_REF.exec(ref);
          const item = m ? getMedia(deps.db, key.id, m[1]) : null;
          if (!item || item.kind !== "image") { blocks.push({ type: "text", text: `${ref}: not one of the customer's pictures` }); continue; }
          blocks.push({ type: "text", text: `${ref} (${item.name}):` }, await imageBlock(resolveMedia(deps.db, deps.dataDir, key.id, ref) as string, work, pictures++));
        }
        return blocks as ToolResult["content"];
      }
      if (name === "plan_from_video") {
        const request = { ...(input as Record<string, unknown>) };
        if (request.cast === null) delete request.cast;
        if (request.song === null) delete request.song;
        const out = await planFromVideo({ slop: deps.slop, dataDir: deps.dataDir, signedUrl: deps.signedUrl }, key, request);
        const { recipe } = out;
        return [
          { type: "text", text: JSON.stringify({ plan: out.plan, credits: out.credits, timing: out.timing, recipe: { duration: recipe.duration, aspect: recipe.aspect, audio: recipe.audio, shots: recipe.shots.map(({ stillUrl: _u, ...shot }) => shot) } }) },
          { type: "text", text: "The source video's shots, in order:" },
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: out.sourceSheetJpegBase64 } },
          { type: "text", text: "The new reel's scenes so far:" },
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: out.storyboardJpegBase64 } },
        ] as ToolResult["content"];
      }
      if (name === "recast_video") {
        const raw = input as Record<string, unknown>;
        const request = Object.fromEntries(Object.entries(raw).filter(([k, v]) => v !== null && !(k === "details" && v === "")));
        const out = await planRecast({ slop: deps.slop, dataDir: deps.dataDir, signedUrl: deps.signedUrl }, key, request);
        quote = deps.slop.quote(key, out.plan);
        return [
          { type: "text", text: JSON.stringify({ quote: quote.id, credits: quote.credits, window: out.window, lipFixCredits: out.lipFixCredits, tradeoff: out.tradeoff }) },
          { type: "text", text: "The source video's shots, in order (check nobody in it or in the photos is a public figure):" },
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: out.sourceSheetJpegBase64 } },
          { type: "text", text: "The customer now sees the quote card with an Approve button; the quote expires in 30 minutes." },
        ] as ToolResult["content"];
      }
      if (name === "plan_reel") {
        const request = { ...(input as Record<string, unknown>) };
        if (request.cast === null) delete request.cast;
        if (request.style === null) delete request.style;
        const { storyboardJpegBase64, song, plan, credits, scenes } = await planReel({ slop: deps.slop, dataDir: deps.dataDir }, key, request);
        return [
          { type: "text", text: JSON.stringify({ plan, credits, scenes, song: song && { bpm: song.bpm, drop: song.drop, window: song.window, sections: song.sections } }) },
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: storyboardJpegBase64 } },
        ] as ToolResult["content"];
      }
      if (name === "quote_reel") {
        // Strict tool schemas send nulls for the timing a plan does not have; the plan schema wants them absent.
        const raw = input as { songStart?: number | null; bpm?: number | null; style?: string | null; cast?: unknown[] | null; scenes?: Record<string, unknown>[] } & Record<string, unknown>;
        const plan = {
          ...raw,
          songStart: raw.songStart ?? undefined,
          bpm: raw.bpm ?? undefined,
          style: raw.style ?? undefined,
          cast: raw.cast?.length ? raw.cast : undefined,
          scenes: (raw.scenes ?? []).map((sc) => Object.fromEntries(Object.entries(sc).filter(([, v]) => v !== null && !(Array.isArray(v) && !v.length)))),
        };
        quote = deps.slop.quote(key, JSON.parse(JSON.stringify(plan)));
        return `Quote ${quote.id}: ${quote.seconds} s of video, ${quote.credits} credits. The customer now sees the quote card with an Approve button; the quote expires in 30 minutes.`;
      }
      throw new SlopError(400, "unknown_tool", `no tool ${name}`);
    };

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const response = await (deps.config.call as ChatModel)({
        model: deps.config.model,
        max_tokens: 16000,
        system,
        tools: TOOLS,
        messages,
        output_config: { effort: "low" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
      usage = { input: usage.input + response.usage.input_tokens, output: usage.output + response.usage.output_tokens };
      // OpenRouter reports what the reply cost; otherwise it is priced from the model's token rates.
      const reported = (response.usage as { cost?: unknown }).cost;
      costUsd += typeof reported === "number" ? reported : deps.config.usdPerMTok ? (response.usage.input_tokens * deps.config.usdPerMTok.input + response.usage.output_tokens * deps.config.usdPerMTok.output) / 1e6 : 0;
      if (response.stop_reason === "refusal") {
        outcome = "refusal";
        return (out = { reply: "I can't help make that one. Want to try a different idea?", quote, credits: 0 });
      }
      const text = response.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n").trim();
      const calls = response.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
      if (response.stop_reason !== "tool_use" || !calls.length) {
        outcome = response.stop_reason ?? "ok";
        return (out = { reply: text || (quote ? "Your quote is ready: check the card and press Approve if it looks right." : "…"), quote, credits: 0 });
      }
      messages.push({ role: "assistant", content: response.content });
      const results: ToolResult[] = [];
      for (const call of calls) {
        try {
          results.push({ type: "tool_result", tool_use_id: call.id, content: await runTool(call.name, call.input) });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          results.push({ type: "tool_result", tool_use_id: call.id, content: message, is_error: true });
        }
      }
      messages.push({ role: "user", content: results });
    }
    outcome = "tool_rounds_exhausted";
    return (out = { reply: quote ? "Your quote is ready: check the card and press Approve if it looks right." : "I got stuck working that out. Could you say it another way?", quote, credits: 0 });
  } catch (error) {
    outcome = "error";
    if (error instanceof SlopError) throw error;
    if (error instanceof Anthropic.RateLimitError || (error instanceof OpenRouterError && error.status === 429)) throw new SlopError(429, "chat_busy", "the director is busy; try again in a minute");
    if (error instanceof OpenRouterError) throw new SlopError(502, "chat_failed", `the model call failed (${error.status})`);
    if (error instanceof Anthropic.APIError) throw new SlopError(502, "chat_failed", `the model call failed (${error.status ?? "network"})`);
    throw error;
  } finally {
    // The customer pays what the director cost, times the multiplier, capped per message and never below zero.
    const credits = key.accountId && costUsd > 0 ? charge(deps.db, key.accountId, Math.min(deps.config.maxCreditsPerMessage ?? 25, creditsForUsd(costUsd, deps.slop.deps.credits)), `chat:${randomUUID()}`) : 0;
    if (out) out.credits = credits;
    deps.db.prepare("INSERT INTO chat_turns (key_id, model, input_tokens, output_tokens, outcome, created_at, cost_usd, credits) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(key.id, deps.config.model, usage.input, usage.output, outcome, now(), costUsd, credits);
    await rm(work, { recursive: true, force: true });
  }
}

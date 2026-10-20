// The studio's director chat on the Worker, ported from the Node studio (server/chat.ts with its OpenRouter
// adapter, server/openrouter.ts): a model on OpenRouter's chat completions that looks at the customer's pictures,
// talks through the idea, plans the reel and makes a quote. Its one consequential tool makes a quote; it can
// never spend reel credit (approval is a person's click on the quote card).
//
// Each message costs what the model cost times PRICE_MULTIPLIER, capped at DIRECTOR_MAX_CREDITS. The cap is
// held before the model is called, in one statement that only spends when the balance covers it (so no number of
// parallel messages can overdraw an account), and what the message did not cost is refunded when it settles.
// A message the Worker never got to settle (the request was cut off) is settled by the scheduled sweep.
//
// Not ported (they need ffmpeg or a public file host the Worker does not have): plan_from_video, recast_video,
// and pictures scaled down for the model (pictures under VIEW_BYTES are shown as uploaded, by signed link).
import { z } from "zod";
import { MAX_SCENES } from "../../server/prompt.ts";
import type { Key } from "./auth.ts";
import { balance, creditsForUsd, spendStatement } from "./credits.ts";
import { type Env, HttpError, newId, now } from "./env.ts";
import { fileLink, type MediaRow } from "./media.ts";
import { videoModel } from "./openrouter.ts";
import { recastQuote, restyleQuote } from "./recast.ts";
import { DURATIONS, planReel } from "./reelplan.ts";
import { plainPerSecond, quote, type reelView, reusableScenes } from "./reels.ts";
import { STYLES } from "./styles.ts";
import { bankForPlanning, SCENE_REFERENCES } from "./refs.ts";

const DEFAULT_MODEL = "anthropic/claude-sonnet-5.5";
const MEDIA_REF = /^media:(med_[0-9a-f]{16})$/;
const MAX_TURNS = 40;
const MAX_TOOL_ROUNDS = 6;
/** Pictures view_pictures may add to one message, across all its rounds. */
const MAX_TOOL_IMAGES = 8;
/** One call to the model; the whole message (every round) gets TURN_MS, inside the page's two minutes. */
const CALL_MS = 45_000;
const TURN_MS = 100_000;
/** Pictures larger than this are named to the model but not shown (providers refuse big images). */
const VIEW_BYTES = 5 * 1024 * 1024;
/** A message still running this long after it started was cut off; the sweep settles it. */
const STALE_MINUTES = 10;
/** Forty turns of up to 4,000 characters do not fit the API's usual JSON limit. */
export const CHAT_BODY_BYTES = 256 * 1024;
const READY = "Your quote is ready: check the card and press Approve if it looks right.";

export type DirectorConfig = { model: string; perHour: number; maxCredits: number; usdPerMTok: { input: number; output: number } | null };

export function directorConfig(env: Env): DirectorConfig {
  const setting = (value: string | undefined, fallback: number) => {
    const n = Number(value);
    return value !== undefined && value.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
  };
  const rates = env.DIRECTOR_USD_PER_MTOK?.split(",").map(Number);
  return {
    model: env.DIRECTOR_MODEL?.trim() || DEFAULT_MODEL,
    perHour: setting(env.DIRECTOR_PER_HOUR, 60),
    maxCredits: Math.max(1, setting(env.DIRECTOR_MAX_CREDITS, 25)),
    usdPerMTok: rates && rates.length === 2 && rates.every((n) => Number.isFinite(n) && n >= 0) ? { input: rates[0], output: rates[1] } : null,
  };
}

/** Whether the page can offer the director to this key, given its balance (null: no credit account). */
export function chatAvailability(env: Env, key: Key, have: number | null): { available: boolean; reason: string | null; code: string | null } {
  if (!env.OPENROUTER_API_KEY) return { available: false, reason: "Chat is not configured on this server yet.", code: "chat_unavailable" };
  if (!key.accountId || have === null) return { available: false, reason: "This key has no credit account.", code: "chat_unavailable" };
  const cap = directorConfig(env).maxCredits;
  if (have < cap) return { available: false, reason: `Add credit to chat with the director (a message can cost up to ${cap} credits).`, code: "chat_needs_credit" };
  return { available: true, reason: null, code: null };
}

const requestSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    text: z.string().max(4000),
    attachments: z.array(z.string().regex(MEDIA_REF)).max(8).optional(),
  })).min(1).max(MAX_TURNS),
  /** The video model the customer picked; quotes from this chat run on it (the default when absent). */
  model: z.string().max(100).nullish(),
});

// OpenRouter's chat completions speak OpenAI's message shapes.
type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type Message =
  | { role: "system"; content: string }
  | { role: "user"; content: Part[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

const castItems = {
  type: "object",
  properties: { name: { type: "string" }, image: { type: "string" }, kind: { type: "string", enum: ["character", "place", "wardrobe", "prop", "style"] } },
  additionalProperties: false,
  required: ["name", "image", "kind"],
};

const TOOLS = [
  {
    name: "plan_reel",
    description: "Free. Plans a reel from the customer's pictures (or cast) and song: finds the song's best window (opening on the drop), cuts scenes on its bar lines paced by energy, gives each scene a shot role and a starter prompt, and suggests singing only where a voice is and the scene has a cast. Returns the timed plan (pass it to quote_reel, keeping songStart, bpm and each scene's cut). Use it whenever there is a song.",
    parameters: {
      type: "object",
      properties: {
        pictures: { type: "array", items: { type: "string" }, description: "media refs of pictures to use, one per scene in order (start frames, or with a cast the settings). May be empty when there is a cast." },
        cast: { type: ["array", "null"], items: castItems, description: "The references to use from the customer's reference bank (people, places, wardrobe, props, styles), each with its picture; null for none." },
        song: { type: ["string", "null"], description: "media ref of the song, or null." },
        seconds: { type: "integer", description: "About how long the reel should run (5 to 60; 15 is a good default for Reels)." },
        aspect: { type: "string", enum: ["9:16", "16:9", "1:1"] },
        vibe: { type: "string", description: "The idea in one sentence; added to each starter prompt." },
        pace: { type: "string", enum: ["calm", "music", "hype"], description: "calm: long shots; music: fast when loud; hype: fast cuts." },
        style: { type: ["string", "null"], description: "A style id from list_styles or the system prompt (its look goes into every scene), or null for none." },
      },
      additionalProperties: false,
      required: ["pictures", "cast", "song", "seconds", "aspect", "vibe", "pace", "style"],
    },
  },
  {
    name: "restyle_video",
    description: "Free; makes a quote card. The customer's own video (up to 15 s) redone in another look (anime, claymation, 90s camcorder, oil painting…): same motion, people, timing and sound. Give a style id and/or a few words for the look.",
    parameters: {
      type: "object",
      properties: {
        video: { type: "string", description: "media ref of the customer's video." },
        style: { type: ["string", "null"], description: "A style id from list_styles, or null." },
        look: { type: ["string", "null"], description: "The look in a few words, or null when a style id says it." },
        title: { type: ["string", "null"], description: "Short title, or null." },
      },
      additionalProperties: false,
      required: ["video", "style", "look", "title"],
    },
  },
  {
    name: "recast_video",
    description: "Free; makes a quote card. The customer's own video (up to 15 s) redone with someone else in it: same motion, camera, timing and sound. Give the new person as a photo (media ref) or a description. Needs the customer's recast consent for that video, which only they can give with the tick box under the video on the page; if it is missing, tell them to tick it and ask again.",
    parameters: {
      type: "object",
      properties: {
        video: { type: "string", description: "media ref of the customer's video." },
        photo: { type: ["string", "null"], description: "media ref of a photo of the new person, or null." },
        description: { type: ["string", "null"], description: "The new person in words (looks, hair, clothes), or null to read it from the photo." },
        title: { type: ["string", "null"], description: "Short title, or null." },
      },
      additionalProperties: false,
      required: ["video", "photo", "description", "title"],
    },
  },
  {
    name: "quote_reel",
    description: "Price a reel plan. This charges nothing: it shows the customer a quote card with an Approve button, and only their click spends credit. Call it once the customer has agreed on the scenes, or when they ask you to just go.",
    parameters: {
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
              singer: { type: ["string", "null"], description: "With lipSync: who in `with` sings this part. null otherwise." },
              prompt: { type: "string", description: "What happens on screen: subject, action, camera move, style. 1–3 sentences, at most 600 characters." },
              seconds: { type: "integer", description: `Clip length: ${DURATIONS.join(", ")}.` },
              lipSync: { type: "boolean", description: "true: the scene's singer sings its part of the song, mouth synced (needs the song and a cast in the scene). false: the prompt drives the scene." },
              cut: { type: ["number", "null"], description: "From plan_reel: how long the scene plays. null when not using a plan_reel timing." },
              line: { type: ["string", "null"], description: "The words sung while this scene plays, when known; null when none." },
              reuse: {
                type: ["object", "null"],
                properties: { reel: { type: "string" }, scene: { type: "integer" } },
                additionalProperties: false,
                required: ["reel", "scene"],
                description: "From list_scenes: a finished scene of the customer's own, used as it is (free, no model call; its picture, prompt and length come from the original, so the other fields here are ignored). null for a new scene.",
              },
            },
            additionalProperties: false,
            required: ["image", "with", "singer", "prompt", "seconds", "lipSync", "cut", "line", "reuse"],
          },
        },
        cast: { type: ["array", "null"], items: castItems, description: "From plan_reel, or the customer's named people: [{ name, image, kind }]. null for none." },
        songStart: { type: ["number", "null"], description: "From plan_reel: where the reel starts in the song. null otherwise." },
        bpm: { type: ["number", "null"], description: "From plan_reel. null otherwise." },
        style: { type: ["string", "null"], description: "From plan_reel: the reel's style id. null for none." },
      },
      additionalProperties: false,
      required: ["title", "aspect", "song", "scenes", "cast", "songStart", "bpm", "style"],
    },
  },
  {
    name: "list_library",
    description: "List the customer's uploaded pictures and songs (newest first) with their media refs, and whether each song is ready to plan with. Use it when the customer refers to pictures or a song they uploaded earlier and did not attach to this message.",
    parameters: { type: "object", properties: {}, additionalProperties: false, required: [] },
  },
  {
    name: "list_reels",
    description: "List the customer's recent reels (newest first): id, title, status (quoted, approved, succeeded, failed, expired) and credits.",
    parameters: { type: "object", properties: {}, additionalProperties: false, required: [] },
  },
  {
    name: "list_scenes",
    description: "List the customer's finished scenes from their own reels (newest first): reel id, scene number, aspect, seconds and what happens in it. A scene put in quote_reel as {reuse: {reel, scene}} is free and needs no model call.",
    parameters: { type: "object", properties: {}, additionalProperties: false, required: [] },
  },
  {
    name: "list_styles",
    description: "List the looks a reel can be made in: id, name, tagline and the pace each suits.",
    parameters: { type: "object", properties: {}, additionalProperties: false, required: [] },
  },
  {
    name: "view_pictures",
    description: "Look at up to 6 of the customer's pictures by media ref, to describe or plan around them. Pictures attached to the latest message are already visible to you.",
    parameters: { type: "object", properties: { refs: { type: "array", items: { type: "string" }, description: "media:med_… refs of pictures" } }, additionalProperties: false, required: ["refs"] },
  },
].map(({ name, description, parameters }) => ({ type: "function" as const, function: { name, description, parameters } }));

function systemPrompt(o: { perSecond: number; balance: number; cap: number; generation: boolean; bank: { name: string; image: string; kind: string; lead: boolean; everywhere: boolean }[] }): string {
  return `You are the director at slopacc. Customers make short, playful AI music videos ("slop reels") from their own pictures: each scene starts from one of their pictures, a video model animates it for a few seconds from your prompt, and the clips are cut together over their song.

How a reel works:
- Each scene = one picture (or a cast) + one prompt + a length of ${DURATIONS.join(", ")} seconds. At most ${MAX_SCENES} scenes. Aspect 9:16 (vertical, the default for Reels/TikTok/Shorts), 16:9 or 1:1.
- Price: ${o.perSecond} credits per second of video, reference pictures included (quote_reel gives the exact amount). The customer's balance is ${o.balance} credits. Each of your replies costs them up to ${o.cap} credits, so be brief.
- With a song, the cut follows its beat: each scene ends on a bar line inside its clip, so the finished video can run a little shorter than the seconds generated (credit is for seconds generated). With no song the cut is silent.
${o.generation ? "" : "- Video generation is not configured on this server right now, so you can plan but a quote cannot be approved yet. Say so if they try.\n"}
How to work:
- Be brief and lively. Ask at most one question at a time, and only when you truly need the answer. When the customer has given pictures and an idea, propose a scene list (one line per scene: picture, what happens, seconds) and the total credits, then call quote_reel when they agree or say go.
- With a song, call plan_reel first: it finds the best part of the song and cuts on its bars, which makes the reel feel right. Then rewrite its starter prompts with the customer's idea and pass the plan to quote_reel unchanged otherwise (keep songStart, bpm and each cut). If plan_reel says the song has not been analysed yet, tell the customer the page is still reading the song and to try again in a moment.
- Singing: here a scene sings only through its cast. A scene with lipSync true makes its singer (a cast member in the scene) sing that scene's part of the song, mouth synced to the vocals; it needs the song, works best with a clear, front-facing face, and the singing drives the motion, so still write a one-line prompt describing the shot. Use it for the vocal moments, not instrumental parts.
- Consistent people: when the customer's pictures show the same people across scenes, or they name someone ("this is Maya"), make a cast: one clear front-facing picture per person, with a short name in capitals (MAYA). Pass it to plan_reel; scenes then list who is in them and keep their faces the same. Use the names in prompts ("MAYA spins, RICO laughs"). A singing scene names its singer.
- The customer's reference bank (their named pictures, each with a role): ${o.bank.length ? o.bank.map((r) => `@${r.name} (${r.kind === "character" ? "person" : r.kind === "place" ? "location" : r.kind}${r.lead ? ", lead" : ""}${r.everywhere ? ", in every scene" : ""}) ${r.image}`).join("; ") : "empty"}. Use these as the cast (kind = its role: character, place, wardrobe, prop or style), with their exact names and media refs, and give each scene only the references it needs, at most ${SCENE_REFERENCES} per scene (the scene's own picture counts). The lead is the main person: put them in most scenes, and they sing when a scene sings. A style reference sets the look of the scenes it is in; one marked "in every scene" goes in every scene. Wardrobe dresses whoever wears it. When the customer writes @NAME, they mean that reference: use it (cast name without the @), in the scenes they are talking about.
- Lyrics: when the song's words were found, plan_reel puts the words sung over each scene in its line; write those scenes around what is sung. If they were not found, plan on the beat; the customer can find the words on the song for a few credits.
- Styles: a reel can be made in one look (${STYLES.map((s) => `${s.id}: ${s.name}, ${s.tagline.toLowerCase()}`).join("; ")}). When the customer names or picks one, pass its id as plan_reel's style; the look is added to every scene, so do not repeat it in prompts. Keep the plan's style when you quote it.
- Write prompts the video model can act on: the subject from the picture, one clear action, a camera move, a style. Do not ask for text, logos or captions on screen.
- Use only media refs the customer gave you or that list_library returns. Never invent refs.
- Recast: when the customer wants their own video redone with someone else in it (same moves, same sound), call recast_video with their video and a photo or description of the new person. Videos up to 15 s. Never recast a video of, or put in the face of, a public figure, celebrity or politician, or anyone the customer does not say agreed; refuse instead. The customer must tick the recast consent under the video on the page themselves; you cannot.
- Restyle: when they want their own video in another look (same moves, same people, same sound), call restyle_video. Videos up to 15 s.
- Talking avatar (UGC): when they want a person talking to camera (an ad, a review, a hook), tell them to open the "Talking avatar" card in Templates: they pick a photo and a voice, type the script, hear it, and tick a consent box. You cannot make one from the chat.
- Continue: when they want their video to go on ("what happens next"), tell them to attach it and pick "Continue it" on the video button under the message box; the page grabs its last frame. You cannot continue it from the chat.
- Reuse: a finished scene of one of the customer's own reels can go into a new reel as it is, for free (no credits, no model call). list_scenes lists them; in quote_reel give that scene reuse: {reel, scene} (its picture, prompt and length come from the original). It must have the new reel's aspect, and it does not sing. When a message says [reuse: …], the customer picked that scene in the studio: put it in the plan where they say (first if they do not), and plan only the new scenes around it. With a song, call plan_reel for the new scenes, then add the reused ones to the quote. Suggest reusing a good scene when the customer wants another version of a video they made.
- You never spend credit and never start a render. After quote_reel, tell them to check the quote card and press Approve if it looks right.
- Refuse plans that put a real, identifiable person in a sexual, humiliating or deceptive scene, that depict minors in any sexual or harmful way, or that impersonate a public figure as if real. Pictures of the customer and friends having fun are fine.`;
}

type Completion = { content: string | null; calls: { id: string; name: string; arguments: string }[]; finish: string | null; usage: { input: number; output: number; cost: number | null } };

/** One chat completion at OpenRouter. The key goes only to OPENROUTER_BASE's origin: redirects are not followed. */
async function complete(env: Env, model: string, messages: Message[], ms: number): Promise<Completion> {
  const target = new URL(`${env.OPENROUTER_BASE}/api/v1/chat/completions`);
  if (target.origin !== new URL(env.OPENROUTER_BASE).origin) throw new HttpError(500, "chat_misconfigured", "the director's address is not on OpenRouter");
  let response: Response;
  let body: { id?: string; error?: { code?: number | string; message?: string }; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number }; choices?: { finish_reason?: string | null; message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] } | null;
  try {
    response = await fetch(target, {
      method: "POST",
      redirect: "manual",
      headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json", "X-Title": "slopacc" },
      body: JSON.stringify({ model, messages, max_tokens: 4096, tools: TOOLS, tool_choice: "auto", usage: { include: true } }),
      signal: AbortSignal.timeout(ms),
    });
    body = await response.json().catch(() => null) as typeof body;
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new HttpError(504, "chat_timeout", "the director took too long to answer; try again");
    throw new HttpError(502, "chat_failed", "the director could not be reached");
  }
  if (response.status === 429) throw new HttpError(429, "chat_busy", "the director is busy; try again in a minute");
  if (!response.ok || !body || body.error) throw new HttpError(502, "chat_failed", `the model call failed (${body?.error?.code ?? response.status})`);
  const choice = body.choices?.[0];
  if (!choice?.message || choice.finish_reason === "error") throw new HttpError(502, "chat_failed", "the model returned no answer");
  return {
    content: choice.message.content ?? null,
    calls: (choice.message.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function?.name ?? "", arguments: c.function?.arguments ?? "" })),
    finish: choice.finish_reason ?? null,
    usage: { input: body.usage?.prompt_tokens ?? 0, output: body.usage?.completion_tokens ?? 0, cost: typeof body.usage?.cost === "number" ? body.usage.cost : null },
  };
}

type Spend = { usd: number; known: boolean; input: number; output: number };

/**
 * Settles a message: it is charged what it cost (times the multiplier, rounded up, at most what it held; the
 * whole hold when its cost is unknown) and the rest of the hold comes back as a refund under the same ref.
 * Atomic, and once: only a running turn settles, and the refund's ref is unique. Returns the credits charged.
 */
async function settleTurn(env: Env, turn: { id: string; accountId: string; held: number }, spend: Spend, outcome: string, reply: string | null, quoteReel: string | null): Promise<number> {
  const charged = spend.known ? Math.min(turn.held, creditsForUsd(env, spend.usd)) : turn.held;
  const at = now();
  const [updated] = await env.DB.batch([
    env.DB.prepare("UPDATE chat_turns SET outcome = ?, credits = ?, reply = ?, quote_reel = ?, input_tokens = ?, output_tokens = ?, cost_usd = ?, cost_known = ?, finished_at = ? WHERE id = ? AND outcome = 'running'")
      .bind(outcome, charged, reply?.slice(0, 8000) ?? null, quoteReel, spend.input, spend.output, spend.usd, spend.known ? 1 : 0, at, turn.id),
    env.DB.prepare(
      `INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at)
       SELECT ?1, ?2, 'refund', ?3, ?4 WHERE ?2 > 0
         AND EXISTS (SELECT 1 FROM credit_events WHERE reason = 'spend' AND ref = ?3 AND account_id = ?1)
         AND EXISTS (SELECT 1 FROM chat_turns WHERE id = ?5 AND outcome <> 'running')`,
    ).bind(turn.accountId, turn.held - charged, `chat:${turn.id}`, at, turn.id),
  ]);
  if (updated.meta.changes === 1) return charged;
  const row = await env.DB.prepare("SELECT credits FROM chat_turns WHERE id = ?").bind(turn.id).first<{ credits: number }>();
  return row?.credits ?? charged;
}

/** The sweep: settles messages cut off mid-way (charged what they recorded, the rest of the hold refunded). */
export async function settleStaleChats(env: Env, limit = 20): Promise<number> {
  const before = new Date(Date.now() - STALE_MINUTES * 60_000).toISOString();
  const rows = (await env.DB.prepare("SELECT id, account_id, held, input_tokens, output_tokens, cost_usd, cost_known FROM chat_turns WHERE outcome = 'running' AND created_at < ? ORDER BY created_at LIMIT ?")
    .bind(before, limit).all<{ id: string; account_id: string | null; held: number; input_tokens: number; output_tokens: number; cost_usd: number; cost_known: number }>()).results;
  for (const row of rows) {
    if (!row.account_id) continue;
    await settleTurn(env, { id: row.id, accountId: row.account_id, held: row.held }, { usd: row.cost_usd, known: row.cost_known === 1, input: row.input_tokens, output: row.output_tokens }, "abandoned", null, null);
  }
  return rows.length;
}

/** `credits`: what this message cost the customer. `quote`: the reel the director quoted, if it made one. */
export type ChatReply = { reply: string; quote: Awaited<ReturnType<typeof reelView>> | null; credits: number };

/** Media rows of the key's ready files among `refs`, by id. */
async function ownRows(env: Env, key: Key, refs: string[]): Promise<Map<string, MediaRow>> {
  const ids = [...new Set(refs.map((r) => MEDIA_REF.exec(r)?.[1]).filter((id): id is string => Boolean(id)))];
  const rows = new Map<string, MediaRow>();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const found = (await env.DB.prepare(`SELECT * FROM media WHERE key_id = ? AND status = 'ready' AND id IN (${chunk.map(() => "?").join(", ")})`).bind(key.id, ...chunk).all<MediaRow>()).results;
    for (const row of found) rows.set(row.id, row);
  }
  return rows;
}

const withoutNulls = (value: Record<string, unknown>, keep: string[] = []) =>
  Object.fromEntries(Object.entries(value).filter(([k, v]) => v !== null || keep.includes(k)));

export async function chat(env: Env, key: Key, body: unknown, origin: string): Promise<ChatReply> {
  if (!env.OPENROUTER_API_KEY) throw new HttpError(503, "chat_unavailable", "Chat is not configured on this server yet.");
  if (!key.accountId) throw new HttpError(403, "chat_unavailable", "this key has no credit account");
  const accountId = key.accountId;
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const turns = parsed.data.messages;
  if (turns[0].role !== "user" || turns[turns.length - 1].role !== "user") throw new HttpError(400, "invalid_request", "the conversation must start and end with a user message");
  const config = directorConfig(env);

  // The hourly limit: the message is counted before anything is spent, in one statement, so parallel messages
  // cannot pass the limit together.
  const id = newId("chat", 20);
  const since = new Date(Date.now() - 3600_000).toISOString();
  const reserved = await env.DB.prepare(
    `INSERT INTO chat_turns (id, key_id, account_id, model, user_text, held, outcome, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'running', ?7 WHERE (SELECT COUNT(*) FROM chat_turns WHERE key_id = ?2 AND created_at >= ?8) < ?9`,
  ).bind(id, key.id, accountId, config.model, turns[turns.length - 1].text, config.maxCredits, now(), since, config.perHour).run();
  if (reserved.meta.changes !== 1) throw new HttpError(429, "chat_limit_reached", `at most ${config.perHour} chat messages an hour`);
  // The hold: the most this message can cost, spent only if the balance covers it.
  const held = await spendStatement(env, accountId, config.maxCredits, `chat:${id}`).run();
  if (held.meta.changes !== 1) {
    await env.DB.prepare("DELETE FROM chat_turns WHERE id = ?").bind(id).run();
    const have = await balance(env, accountId);
    throw new HttpError(402, "chat_needs_credit", `a director message can cost up to ${config.maxCredits} credits and the balance is ${have}; add credit to keep chatting`, { balance: have, needed: config.maxCredits });
  }

  const spend: Spend = { usd: 0, known: true, input: 0, output: 0 };
  let quoted: ChatReply["quote"] = null;
  let reply: string | null = null;
  let outcome = "error";
  let out: ChatReply | null = null;
  try {
    // Pictures attached to the latest message are shown to the model; earlier ones are named, and it can
    // look again with view_pictures.
    const rows = await ownRows(env, key, turns.flatMap((t) => t.attachments ?? []));
    const messages: Message[] = [];
    for (const [index, turn] of turns.entries()) {
      const latest = index === turns.length - 1;
      const names: string[] = [];
      const pictures: Part[] = [];
      for (const ref of turn.attachments ?? []) {
        const item = rows.get((MEDIA_REF.exec(ref) as RegExpExecArray)[1]);
        if (!item) continue;
        const shown = latest && item.kind === "image" && item.bytes <= VIEW_BYTES;
        names.push(`${ref} (${item.kind}: ${item.name}${latest && item.kind === "image" && !shown ? ", too large to show you" : ""})`);
        if (shown) pictures.push({ type: "image_url", image_url: { url: await fileLink(env, origin, item) } });
      }
      const text = [turn.text.trim(), names.length ? `[attached: ${names.join(", ")}]` : ""].filter(Boolean).join("\n") || "(no text)";
      const previous = messages[messages.length - 1];
      if (turn.role === "assistant") {
        if (previous?.role === "assistant") previous.content = `${previous.content ?? ""}\n${text}`;
        else messages.push({ role: "assistant", content: text });
      } else if (previous?.role === "user") {
        // Text before images, as OpenRouter recommends.
        previous.content = [...previous.content.filter((p) => p.type === "text"), { type: "text", text }, ...previous.content.filter((p) => p.type === "image_url"), ...pictures];
      } else {
        messages.push({ role: "user", content: [{ type: "text", text }, ...pictures] });
      }
    }
    const have = await balance(env, accountId);
    const model = await videoModel(env);
    messages.unshift({ role: "system", content: systemPrompt({ perSecond: plainPerSecond(env, model), balance: have, cap: config.maxCredits, generation: Boolean(env.OPENROUTER_API_KEY), bank: await bankForPlanning(env, key) }) });

    const runTool = async (name: string, input: Record<string, unknown>): Promise<{ text: string; images?: Part[] }> => {
      if (name === "list_library") {
        const items = (await env.DB.prepare(
          "SELECT m.id, m.kind, m.name, a.profile_json FROM media m LEFT JOIN song_analyses a ON a.media_id = m.id WHERE m.key_id = ? AND m.status = 'ready' AND m.source = 'upload' AND m.kind IN ('image', 'audio') ORDER BY m.created_at DESC LIMIT 48",
        ).bind(key.id).all<{ id: string; kind: string; name: string; profile_json: string | null }>()).results
          // The page stores its own song slices and finished cuts as uploads (slice-…, reel-…); they are not the customer's.
          .filter((m) => !/^(slice|reel)-/.test(m.name));
        const worded = new Set((await env.DB.prepare("SELECT media_id FROM lyrics WHERE key_id = ? AND status = 'ready'").bind(key.id).all<{ media_id: string }>()).results.map((r) => r.media_id));
        const state = (m: { id: string; kind: string; profile_json: string | null }) => m.kind !== "audio" ? "" : (m.profile_json === null ? "  (not analysed yet)" : m.profile_json === "null" ? "  (no steady beat: plans keep whole clips)" : "  (ready to plan)") + (worded.has(m.id) ? " (words found)" : "");
        return { text: items.length ? items.map((m) => `media:${m.id}  ${m.kind}  ${m.name}${state(m)}`).join("\n") : "The library is empty." };
      }
      if (name === "list_reels") {
        const reels = (await env.DB.prepare("SELECT id, title, status, credits, quote_expires_at, created_at FROM reels WHERE key_id = ? ORDER BY created_at DESC LIMIT 10")
          .bind(key.id).all<{ id: string; title: string; status: string; credits: number; quote_expires_at: string; created_at: string }>()).results;
        const status = (r: { status: string; quote_expires_at: string }) => (r.status === "quoted" && Date.parse(r.quote_expires_at) < Date.now() ? "expired" : r.status);
        return { text: reels.length ? reels.map((r) => `${r.id}  ${status(r)}  ${r.credits} credits  ${r.title}  (${r.created_at.slice(0, 10)})`).join("\n") : "No reels yet." };
      }
      if (name === "list_scenes") {
        const { scenes } = await reusableScenes(env, key, origin);
        return { text: scenes.length ? scenes.slice(0, 40).map((sc) => `reel ${sc.reel} scene ${sc.scene}  ${sc.aspect}  ${sc.seconds ?? "?"} s  "${sc.title}": ${sc.prompt.slice(0, 160)}`).join("\n") : "No finished scenes yet." };
      }
      if (name === "list_styles") return { text: STYLES.map((s) => `${s.id}  ${s.name}: ${s.tagline} (suits a ${s.pace} pace)`).join("\n") };
      if (name === "view_pictures") {
        const refs = (Array.isArray(input.refs) ? input.refs : []).filter((r): r is string => typeof r === "string").slice(0, 6);
        const found = await ownRows(env, key, refs);
        const lines: string[] = [];
        const images: Part[] = [];
        for (const ref of refs) {
          const item = found.get(MEDIA_REF.exec(ref)?.[1] ?? "");
          if (!item || item.kind !== "image") lines.push(`${ref}: not one of the customer's pictures`);
          else if (item.bytes > VIEW_BYTES) lines.push(`${ref} (${item.name}): too large to show you`);
          else {
            lines.push(`${ref} (${item.name}): image ${images.length + 1} below`);
            images.push({ type: "image_url", image_url: { url: await fileLink(env, origin, item) } });
          }
        }
        return { text: lines.join("\n") || "No refs given.", images };
      }
      if (name === "plan_reel") {
        // Tool calls send nulls for what a plan does not have; the planner wants them absent (a null song is fine).
        const out = await planReel(env, key, withoutNulls(input, ["song"]));
        return { text: JSON.stringify({ plan: out.plan, credits: out.credits, scenes: out.scenes, song: out.song && { bpm: out.song.bpm, drop: out.song.drop, window: out.song.window, sections: out.song.sections } }) };
      }
      if (name === "quote_reel") {
        const raw = input as { cast?: unknown[] | null; scenes?: unknown } & Record<string, unknown>;
        const plan = {
          ...withoutNulls(raw, ["song"]),
          ...(Array.isArray(raw.cast) && raw.cast.length ? { cast: raw.cast } : { cast: undefined }),
          scenes: (Array.isArray(raw.scenes) ? raw.scenes : []).map((sc) => {
            if (!sc || typeof sc !== "object") return sc;
            // A reused scene is the original as it is: only where it is from (and a shorter cut) is kept.
            const { reuse, cut } = sc as { reuse?: unknown; cut?: unknown };
            if (reuse && typeof reuse === "object") return typeof cut === "number" ? { reuse, cut } : { reuse };
            return Object.fromEntries(Object.entries(sc).filter(([, v]) => v !== null && !(Array.isArray(v) && !v.length)));
          }),
        };
        quoted = await quote(env, key, JSON.parse(JSON.stringify(plan)), origin, parsed.data.model ?? null);
        const seconds = quoted.scenes.reduce((total, s) => total + s.seconds, 0);
        return { text: `Quote ${quoted.id}: ${seconds} s of video, ${quoted.credits} credits. The customer now sees the quote card with an Approve button; the quote expires in 30 minutes.` };
      }
      if (name === "restyle_video") {
        quoted = await restyleQuote(env, key, withoutNulls(input as Record<string, unknown>, []), origin);
        return { text: `Quote ${quoted.id}: a ${quoted.scenes[0].seconds} s restyle, ${quoted.credits} credits. The customer now sees the quote card with an Approve button; the quote expires in 30 minutes.` };
      }
      if (name === "recast_video") {
        quoted = await recastQuote(env, key, withoutNulls(input as Record<string, unknown>, []), origin);
        return { text: `Quote ${quoted.id}: a ${quoted.scenes[0].seconds} s recast, ${quoted.credits} credits. The customer now sees the quote card with an Approve button; the quote expires in 30 minutes.` };
      }
      throw new HttpError(400, "unknown_tool", `no tool ${name}`);
    };

    const deadline = Date.now() + TURN_MS;
    // What the last model call cost: each round re-sends everything, so the next one costs at least as much.
    let lastRound = 0;
    let shownImages = 0;
    for (let round = 0; round < MAX_TOOL_ROUNDS && reply === null; round += 1) {
      const left = deadline - Date.now();
      if (left < 5_000) {
        outcome = "timeout";
        reply = quoted ? READY : "That took me too long to work out. Could you try again?";
        break;
      }
      // The hold is the most a message can charge, so the model is not called again once another round would cost
      // the studio more than the hold covers (or when what it costs is not known).
      if (round > 0 && (!spend.known || creditsForUsd(env, spend.usd + lastRound) > config.maxCredits)) {
        outcome = "budget";
        reply = quoted ? READY : "That was a lot to work through in one message. Could you split it up or say it more simply?";
        break;
      }
      const response = await complete(env, config.model, messages, Math.min(CALL_MS, left));
      spend.input += response.usage.input;
      spend.output += response.usage.output;
      // OpenRouter reports what the reply cost; otherwise it is priced from DIRECTOR_USD_PER_MTOK, else unknown
      // (and the message is charged its whole hold).
      const before = spend.usd;
      if (response.usage.cost !== null) spend.usd += response.usage.cost;
      else if (config.usdPerMTok) spend.usd += (response.usage.input * config.usdPerMTok.input + response.usage.output * config.usdPerMTok.output) / 1e6;
      else if (response.usage.input + response.usage.output > 0) spend.known = false;
      lastRound = spend.usd - before;
      // Recorded as it accrues, so a message cut off mid-way is still settled at what it cost.
      await env.DB.prepare("UPDATE chat_turns SET input_tokens = ?, output_tokens = ?, cost_usd = ?, cost_known = ? WHERE id = ? AND outcome = 'running'")
        .bind(spend.input, spend.output, spend.usd, spend.known ? 1 : 0, id).run();
      if (response.finish === "content_filter") {
        outcome = "refusal";
        reply = "I can't help make that one. Want to try a different idea?";
        break;
      }
      const text = (response.content ?? "").trim();
      if (!response.calls.length) {
        outcome = response.finish === "length" ? "max_tokens" : "ok";
        reply = text || (quoted ? READY : "…");
        break;
      }
      messages.push({ role: "assistant", content: response.content || null, tool_calls: response.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })) });
      const images: Part[] = [];
      for (const call of response.calls) {
        let content: string;
        try {
          let input: unknown;
          try { input = JSON.parse(call.arguments || "{}"); } catch { throw new HttpError(400, "invalid_arguments", "the tool's arguments were not valid JSON"); }
          if (!input || typeof input !== "object" || Array.isArray(input)) throw new HttpError(400, "invalid_arguments", "the tool's arguments must be an object");
          const out = await runTool(call.name, input as Record<string, unknown>);
          content = out.text;
          images.push(...(out.images ?? []));
        } catch (error) {
          if (!(error instanceof HttpError)) console.error(JSON.stringify({ message: "director tool failed", tool: call.name, error: String(error) }));
          content = `Error: ${error instanceof HttpError ? error.message : "the tool failed"}`;
        }
        messages.push({ role: "tool", tool_call_id: call.id, content });
      }
      // Pictures the tools return are re-sent every round after: at most MAX_TOOL_IMAGES in one message.
      const room = Math.max(0, MAX_TOOL_IMAGES - shownImages);
      const dropped = Math.max(0, images.length - room);
      if (dropped) images.splice(room);
      shownImages += images.length;
      if (images.length || dropped) messages.push({ role: "user", content: [{ type: "text", text: `Images returned by the tools above, in order:${dropped ? ` (the last ${dropped} not shown: one message can look at ${MAX_TOOL_IMAGES} at most)` : ""}` }, ...images] });
    }
    if (reply === null) {
      outcome = "tool_rounds_exhausted";
      reply = quoted ? READY : "I got stuck working that out. Could you say it another way?";
    }
    return (out = { reply, quote: quoted, credits: 0 });
  } finally {
    // Runs on success and failure alike: what the model cost is charged, the rest of the hold comes back.
    // If settling fails here, the turn stays running and the sweep settles it from what was recorded.
    try {
      const charged = await settleTurn(env, { id, accountId, held: config.maxCredits }, spend, outcome, reply, (quoted as ChatReply["quote"])?.id ?? null);
      if (out) (out as ChatReply).credits = charged;
    } catch (error) {
      console.error(JSON.stringify({ message: "director message not settled; the sweep will", turn: id, error: String(error) }));
      if (out) (out as ChatReply).credits = config.maxCredits;
    }
  }
}

// Recasting on slopacc: the person's own video with its people replaced (same motion, camera, timing and sound),
// through FLUX Video Edit on OpenRouter, as in the local studio's OpenRouter lane (pipeline/openrouter-video.ts).
// The model cannot see photos, so a new person is described in words: typed, or read from their photo by the chat
// model, which refuses public figures. Nothing is quoted without the person's own consent for that video (the
// page's tick box, recorded here; never given by the director or an AI app), and it is checked again at the start.
// A recast is a one-scene reel, priced at the studio's flat credits per second for the video's real length (read
// from the file), at most one model call of 15 s; the finished clip, with the source's sound, is the reel's video.
import { z } from "zod";
import type { SlopPlan } from "../../server/prompt.ts";
import { RECAST_CONSENT_TEXT, RECAST_CONSENT_VERSION } from "../../server/statements.ts";
import { type Key, requireRights } from "./auth.ts";
import { directorConfig } from "./director.ts";
import { type Env, HttpError, now, sha256Hex } from "./env.ts";
import { fileLink, type MediaRow, ownMedia, rangeReader } from "./media.ts";
import { mp4Seconds } from "./mp4.ts";
import { sceneCredits } from "./pricing.ts";
import { storeQuote } from "./reels.ts";
import { styleById } from "./styles.ts";

export const RECAST_MODEL = "black-forest-labs/flux-video-edit";
/** FLUX Video Edit's longest input, and the shortest video worth a call. */
export const RECAST_MAX_SECONDS = 15;
const RECAST_MIN_SECONDS = 1;
/** FLUX Video Edit's listed price per output second (one resolution), for the cost floor; the listing is checked by the spend guard. */
const RECAST_USD_PER_SECOND = 0.03;
const PUBLIC_FIGURE = "PUBLIC_FIGURE";

const ref = z.string().regex(/^media:med_[0-9a-f]{16}$/);
const consentInput = z.object({ video: ref, version: z.string() }).strict();
const restyleInput = z.object({
  video: ref,
  style: z.string().max(40).nullish(),
  look: z.string().trim().max(300).nullish(),
  title: z.string().trim().min(1).max(80).nullish(),
  aspect: z.enum(["9:16", "16:9", "1:1"]).nullish(),
}).strict();
const recastInput = z.object({
  video: ref,
  photo: ref.nullish(),
  description: z.string().trim().max(400).nullish(),
  title: z.string().trim().min(1).max(80).nullish(),
  aspect: z.enum(["9:16", "16:9", "1:1"]).nullish(),
}).strict();

const consentSha = () => sha256Hex(`${RECAST_CONSENT_VERSION}\n${RECAST_CONSENT_TEXT}`);

export async function recastConsented(env: Env, key: Key, mediaId: string): Promise<boolean> {
  return Boolean(await env.DB.prepare("SELECT 1 FROM recast_consents WHERE key_id = ? AND media_id = ? AND version = ? AND statement_sha256 = ?")
    .bind(key.id, mediaId, RECAST_CONSENT_VERSION, await consentSha()).first());
}

/** The consent for one video: its text and whether this person gave it. */
export async function getRecastConsent(env: Env, key: Key, video: string) {
  const media = await ownMedia(env, key, video, "video");
  return { video, version: RECAST_CONSENT_VERSION, text: RECAST_CONSENT_TEXT, consented: await recastConsented(env, key, media.id) };
}

/** The person ticks the consent for one of their videos (the current wording only). */
export async function giveRecastConsent(env: Env, key: Key, input: unknown, ip: string) {
  await requireRights(env, key);
  const parsed = consentInput.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", "send { video: media:…, version }");
  if (parsed.data.version !== RECAST_CONSENT_VERSION) throw new HttpError(409, "consent_changed", "the recast consent changed; read it again and tick it", { version: RECAST_CONSENT_VERSION, text: RECAST_CONSENT_TEXT });
  const media = await ownMedia(env, key, parsed.data.video, "video");
  await env.DB.prepare("INSERT OR IGNORE INTO recast_consents (key_id, media_id, version, statement_sha256, ip, accepted_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(key.id, media.id, RECAST_CONSENT_VERSION, await consentSha(), ip, now()).run();
  return { video: parsed.data.video, version: RECAST_CONSENT_VERSION, consented: true };
}

/** The video's length in seconds, read from its file in R2; null when it has no readable movie header. */
export async function videoSeconds(env: Env, media: Pick<MediaRow, "id" | "key_id" | "bytes">): Promise<number | null> {
  return mp4Seconds(rangeReader(env, media), Number(media.bytes));
}

/**
 * The new person in words, read from their photo by the chat model: looks, hair, clothes, no names. Null when the
 * chat finds a public figure (never recast) or gives nothing usable. Throws when the chat cannot be reached.
 */
async function askDescribe(env: Env, photo: Pick<MediaRow, "id" | "ext">, origin: string): Promise<string | null> {
  if (!env.OPENROUTER_API_KEY) throw new HttpError(503, "chat_unavailable", "describing a photo is not configured on this server");
  const response = await fetch(new URL(`${env.OPENROUTER_BASE}/api/v1/chat/completions`), {
    method: "POST",
    redirect: "manual",
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json", "X-Title": "slopacc" },
    body: JSON.stringify({
      model: directorConfig(env).model, max_tokens: 200,
      messages: [
        { role: "system", content: `You describe the person, animal or character in a photo so a video model can draw them in place of someone else. One sentence, under 60 words: apparent age range, build, skin tone, face, hair, clothes and any striking detail. Never a name, never a guess at who they are. If the photo shows a recognisable public figure, celebrity or politician, answer only ${PUBLIC_FIGURE}.` },
        { role: "user", content: [{ type: "text", text: "Describe them." }, { type: "image_url", image_url: { url: await fileLink(env, origin, photo) } }] },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await response.json().catch(() => null)) as { choices?: { message?: { content?: string | null } }[] } | null;
  if (!response.ok || !body) throw new HttpError(502, "provider_error", `describing the photo failed (${response.status})`);
  const text = (body.choices?.[0]?.message?.content ?? "").trim().replace(/\s+/g, " ");
  if (!text || text.toUpperCase().includes(PUBLIC_FIGURE)) return null;
  return text.slice(0, 400);
}

/**
 * Whether a typed description names or unmistakably points at a real person (a celebrity, politician or anyone by
 * name), asked of the same chat model as the photo check. Fails closed: an unreachable chat refuses the recast.
 */
async function askNamesReal(env: Env, text: string): Promise<boolean> {
  if (!env.OPENROUTER_API_KEY) throw new HttpError(503, "chat_unavailable", "checking a description is not configured on this server");
  const response = await fetch(new URL(`${env.OPENROUTER_BASE}/api/v1/chat/completions`), {
    method: "POST",
    redirect: "manual",
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json", "X-Title": "slopacc" },
    body: JSON.stringify({
      model: directorConfig(env).model, max_tokens: 10,
      messages: [
        { role: "system", content: `You check what someone typed to describe a person for a video edit. If it names a real person or unmistakably points at one (a celebrity, politician, public figure, or any specific person by name), answer only ${PUBLIC_FIGURE}. Otherwise answer only OK.` },
        { role: "user", content: text },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await response.json().catch(() => null)) as { choices?: { message?: { content?: string | null } }[] } | null;
  if (!response.ok || !body) throw new HttpError(502, "provider_error", `checking the description failed (${response.status})`);
  return (body.choices?.[0]?.message?.content ?? "").toUpperCase().includes(PUBLIC_FIGURE);
}

/** Paid checks a key can ask for in a day. */
export const CHECKS_PER_DAY = 60;

/**
 * A paid model check, metered: counted against the key's day before the model is called, in one statement, so
 * refused or repeated quotes cannot run up the studio's bill. (Answers are recorded, not reused: a check is asked
 * afresh each time.)
 */
async function metered(env: Env, key: Key, kind: string, subject: string, ask: () => Promise<string>): Promise<string> {
  const id = `chk_${crypto.randomUUID()}`;
  const claimed = await env.DB.prepare(
    `INSERT INTO model_checks (id, key_id, kind, subject, result, created_at)
     SELECT ?1, ?2, ?3, ?4, NULL, ?5 WHERE (SELECT COUNT(*) FROM model_checks WHERE key_id = ?2 AND kind IN ('describe', 'names') AND created_at > ?6) < ?7`,
  ).bind(id, key.id, kind, subject, now(), new Date(Date.now() - 86_400_000).toISOString(), CHECKS_PER_DAY).run();
  if (claimed.meta.changes !== 1) throw new HttpError(429, "too_many_checks", `at most ${CHECKS_PER_DAY} new photo or description checks a day; try again tomorrow`);
  const result = await ask();
  await env.DB.prepare("UPDATE model_checks SET result = ? WHERE id = ?").bind(result, id).run();
  return result;
}

/** describePhoto's answer for this photo (metered): its description, or null for a public figure or nothing usable. */
export async function describePhoto(env: Env, key: Key, photo: Pick<MediaRow, "id" | "ext">, origin: string): Promise<string | null> {
  const result = await metered(env, key, "describe", photo.id, async () => (await askDescribe(env, photo, origin)) ?? "");
  return result || null;
}

/** namesRealPerson's answer for these words (metered). */
export async function namesRealPerson(env: Env, key: Key, text: string): Promise<boolean> {
  return (await metered(env, key, "names", await sha256Hex(text), async () => ((await askNamesReal(env, text)) ? "1" : "0"))) === "1";
}

/** The edit prompt: the local studio's wording (pipeline/openrouter-video.ts). */
export const recastPrompt = (who: string) =>
  `Replace the person in this video with ${who.replace(/\.$/, "")}. Keep their exact body motion, gestures, head and mouth movement, timing, camera movement and the background unchanged; keep any on-screen caption text exactly as it is.`;

export const restylePrompt = (look: string) =>
  `Restyle this whole video as ${look.replace(/\.$/, "")}. Keep every motion, gesture, expression, timing, camera movement and the composition exactly the same, and keep each person recognisable; only the visual style changes. Keep any on-screen caption text exactly as it is.`;

/** The video's length, checked against what one edit call takes; billed to the nearest whole second. */
async function editableSeconds(env: Env, media: MediaRow): Promise<number> {
  const seconds = await videoSeconds(env, media);
  if (seconds === null) throw new HttpError(400, "invalid_video", "this video's length cannot be read; upload it as an MP4 or MOV");
  if (seconds > RECAST_MAX_SECONDS + 0.05) throw new HttpError(400, "video_too_long", `this takes videos up to ${RECAST_MAX_SECONDS} s; this one is ${seconds.toFixed(1)} s. Trim it and upload it again.`);
  if (seconds < RECAST_MIN_SECONDS) throw new HttpError(400, "video_too_short", "this video is too short");
  // Whole seconds, to the nearest (a 6.08 s video is 6 s), never under one.
  return Math.max(1, Math.round(seconds));
}

/** A one-scene FLUX edit of the person's video, stored as a quote at the flat credits per second. */
async function quoteEdit(env: Env, key: Key, plan: SlopPlan, origin: string) {
  const model = { id: RECAST_MODEL, resolution: "720p", prices: { clip: RECAST_USD_PER_SECOND } };
  return storeQuote(env, key, plan, { id: model.id, resolution: model.resolution, recast: true }, [sceneCredits(env, plan.scenes[0], model)], origin);
}

/**
 * The person's own video (up to 15 s) redone in another look: same motion, timing, camera and sound, through the
 * same edit model. Their video under the rights they accepted; nobody is replaced, so no recast consent is asked.
 */
export async function restyleQuote(env: Env, key: Key, input: unknown, origin: string) {
  await requireRights(env, key);
  const parsed = restyleInput.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".") || "restyle"}: ${i.message}`).join("; "));
  const { video, style, look, title, aspect } = parsed.data;
  const media = await ownMedia(env, key, video, "video");
  const preset = style ? styleById(style) : null;
  if (style && !preset) throw new HttpError(400, "invalid_request", `style: ${style} is not one of this studio's styles`);
  const wanted = [look?.trim() || null, preset ? `${preset.name}: ${preset.look}` : null].filter(Boolean).join("; ");
  if (!wanted) throw new HttpError(400, "invalid_request", "say which look: a style or a few words (anime, claymation, 90s camcorder…)");
  const billed = await editableSeconds(env, media);
  const plan = {
    title: title ?? (preset ? `${preset.name} version` : "Restyled"), aspect: aspect ?? "9:16", song: null,
    scenes: [{ prompt: restylePrompt(wanted), seconds: billed }],
    recast: { video, start: 0, people: [], resolution: "768P", lipFix: false, sound: "source", prompt: wanted, consent: "" },
    edit: "restyle",
  } as SlopPlan & { edit: "restyle" };
  return quoteEdit(env, key, plan, origin);
}

/** A recast quoted: free, and only with the person's consent for this video. */
export async function recastQuote(env: Env, key: Key, input: unknown, origin: string) {
  const parsed = recastInput.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".") || "recast"}: ${i.message}`).join("; "));
  const { video, photo, description, title, aspect } = parsed.data;
  const media = await ownMedia(env, key, video, "video");
  if (!(await recastConsented(env, key, media.id))) {
    throw new HttpError(428, "recast_consent_required", "the person must tick the recast consent for this video on the page first", { version: RECAST_CONSENT_VERSION, text: RECAST_CONSENT_TEXT, video });
  }
  const billed = await editableSeconds(env, media);
  const typed = description?.trim() || null;
  let who = typed;
  let people: { name: string; image: string }[] = [];
  if (photo) {
    // A photo is always checked, even with a description beside it.
    const picture = await ownMedia(env, key, photo, "image");
    people = [{ name: "NEW", image: photo }];
    const described = await describePhoto(env, key, picture, origin);
    if (!described) throw new HttpError(400, "photo_refused", "that photo cannot be used: no public figures, celebrities or politicians, and it has to show someone clearly");
    who = typed ?? described;
  }
  if (!who) throw new HttpError(400, "invalid_request", "say who goes in: a photo of them or a description");
  // Typed words get the same rule as photos: never a real, named or recognisable person.
  if (typed && (await namesRealPerson(env, key, typed))) throw new HttpError(400, "description_refused", "that description cannot be used: describe how they look, not who they are (no real or famous people)");
  const prompt = recastPrompt(who);
  const plan: SlopPlan = {
    title: title ?? "Recast", aspect: aspect ?? "9:16", song: null,
    scenes: [{ prompt, seconds: billed }],
    recast: { video, start: 0, people, resolution: "768P", lipFix: false, sound: "source", prompt: who, consent: RECAST_CONSENT_VERSION },
  };
  return quoteEdit(env, key, plan, origin);
}

/** The model request for a recast reel's one scene: the source video by link, and the edit prompt. */
export async function recastRequest(env: Env, origin: string, plan: SlopPlan, change: string | null) {
  const recast = plan.recast as NonNullable<SlopPlan["recast"]>;
  const id = /^media:(med_[0-9a-f]{16})$/.exec(recast.video)?.[1] ?? "";
  const media = await env.DB.prepare("SELECT id, ext FROM media WHERE id = ?").bind(id).first<{ id: string; ext: string }>();
  if (!media) throw new HttpError(409, "invalid_video", "the recast video is gone");
  const prompt = [plan.scenes[0].prompt, change ? `Change for this take: ${change}` : null].filter(Boolean).join("\n");
  return { prompt, body: { model: RECAST_MODEL, prompt, input_references: [{ type: "video_url", video_url: { url: await fileLink(env, origin, media) } }] } };
}

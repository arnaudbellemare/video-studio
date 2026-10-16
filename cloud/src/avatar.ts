// Talking avatars for UGC on slopacc: one photo and a voice become a lip-synced talking video, through HeyGen
// Avatar IV on OpenRouter. The voice is the person's own recording (WAV) or a script read aloud by a chat model's
// voice (speech.ts), stored as audio so it can be heard before anything is paid. Nothing is quoted without the
// person's consent for that photo (their own tick box, recorded per photo) and a check that it is not a public
// figure. Priced at the studio's flat credits per second for the voice's real length, read from the file; the
// finished clip is the reel's video.
import { z } from "zod";
import type { SlopPlan } from "../../server/prompt.ts";
import { AVATAR_CONSENT_TEXT, AVATAR_CONSENT_VERSION } from "../../server/statements.ts";
import { type Key, requireRights } from "./auth.ts";
import { type Env, HttpError, now, sha256Hex } from "./env.ts";
import { fileLink, type MediaRow, ownMedia } from "./media.ts";
import { wavSeconds } from "./mp4.ts";
import { sceneCredits } from "./pricing.ts";
import { describePhoto } from "./recast.ts";
import { quote, storeQuote } from "./reels.ts";

export const AVATAR_MODEL = "heygen/avatar-iv";
/** The longest voice a talking video takes here, and the shortest worth a call. */
export const AVATAR_MAX_SECONDS = 60;
const AVATAR_MIN_SECONDS = 2;
/** Avatar IV's listed price per output second, for the cost floor; the spend guard reads the listing. */
const AVATAR_USD_PER_SECOND = 0.05;

const ref = z.string().regex(/^media:med_[0-9a-f]{16}$/);
const consentInput = z.object({ photo: ref, version: z.string() }).strict();
const quoteInput = z.object({
  photo: ref,
  voice: ref,
  motion: z.string().trim().max(300).nullish(),
  title: z.string().trim().min(1).max(80).nullish(),
  aspect: z.enum(["9:16", "16:9", "1:1"]).nullish(),
}).strict();

const consentSha = () => sha256Hex(`${AVATAR_CONSENT_VERSION}\n${AVATAR_CONSENT_TEXT}`);

/** Consents share the recast table: one row per person, picture and wording version. */
export async function avatarConsented(env: Env, key: Key, mediaId: string): Promise<boolean> {
  return Boolean(await env.DB.prepare("SELECT 1 FROM recast_consents WHERE key_id = ? AND media_id = ? AND version = ? AND statement_sha256 = ?")
    .bind(key.id, mediaId, AVATAR_CONSENT_VERSION, await consentSha()).first());
}

export async function getAvatarConsent(env: Env, key: Key, photo: string) {
  const media = await ownMedia(env, key, photo, "image");
  return { photo, version: AVATAR_CONSENT_VERSION, text: AVATAR_CONSENT_TEXT, consented: await avatarConsented(env, key, media.id) };
}

/** The person ticks the avatar consent for one of their photos (the current wording only). */
export async function giveAvatarConsent(env: Env, key: Key, input: unknown, ip: string) {
  await requireRights(env, key);
  const parsed = consentInput.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", "send { photo: media:…, version }");
  if (parsed.data.version !== AVATAR_CONSENT_VERSION) throw new HttpError(409, "consent_changed", "the avatar consent changed; read it again and tick it", { version: AVATAR_CONSENT_VERSION, text: AVATAR_CONSENT_TEXT });
  const media = await ownMedia(env, key, parsed.data.photo, "image");
  await env.DB.prepare("INSERT OR IGNORE INTO recast_consents (key_id, media_id, version, statement_sha256, ip, accepted_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(key.id, media.id, AVATAR_CONSENT_VERSION, await consentSha(), ip, now()).run();
  return { photo: parsed.data.photo, version: AVATAR_CONSENT_VERSION, consented: true };
}

/** A WAV's length in seconds, read from its header in R2; null when it is not a readable WAV. */
export async function audioSeconds(env: Env, media: Pick<MediaRow, "id" | "bytes" | "ext">): Promise<number | null> {
  if (media.ext !== "wav") return null;
  return wavSeconds(async (offset, length) => {
    const object = await env.MEDIA.get(`media/${media.id}`, { range: { offset, length } });
    return object ? new Uint8Array(await object.arrayBuffer()) : null;
  }, Number(media.bytes));
}

/** A talking video quoted: free, with the person's consent for the photo, and never a public figure. */
export async function avatarQuote(env: Env, key: Key, input: unknown, origin: string) {
  await requireRights(env, key);
  const parsed = quoteInput.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".") || "avatar"}: ${i.message}`).join("; "));
  const { photo, voice, motion, title, aspect } = parsed.data;
  const picture = await ownMedia(env, key, photo, "image");
  const sound = await ownMedia(env, key, voice, "audio");
  if (!(await avatarConsented(env, key, picture.id))) {
    throw new HttpError(428, "avatar_consent_required", "the person must tick the avatar consent for this photo on the page first", { version: AVATAR_CONSENT_VERSION, text: AVATAR_CONSENT_TEXT, photo });
  }
  const seconds = await audioSeconds(env, sound);
  if (seconds === null) throw new HttpError(400, "invalid_voice", "the voice must be a WAV file (the page converts recordings)");
  if (seconds > AVATAR_MAX_SECONDS + 0.05) throw new HttpError(400, "voice_too_long", `a talking video takes up to ${AVATAR_MAX_SECONDS} s of voice; this one is ${seconds.toFixed(1)} s`);
  if (seconds < AVATAR_MIN_SECONDS) throw new HttpError(400, "voice_too_short", "the voice is too short");
  // On Hailuo the plan is a talking ("spoken") reel, and quote() checks its photo (consent, no public figure).
  if (avatarEngine(env) === "hailuo") return quote(env, key, hailuoPlan(seconds, { photo, voice, motion: motion?.trim() || null, title: title ?? null, aspect: aspect ?? null }), origin, null);
  // The same chat check as recasting: it refuses a recognisable public figure.
  if (!(await describePhoto(env, picture, origin))) throw new HttpError(400, "photo_refused", "that photo cannot be used: no public figures, celebrities or politicians, and it has to show someone clearly");
  const billed = Math.max(1, Math.round(seconds));
  const plan = {
    title: title ?? "Talking video", aspect: aspect ?? "9:16", song: null,
    scenes: [{ prompt: motion?.trim() || "Talks to the camera naturally, like a creator filming themselves.", seconds: billed }],
    avatar: { photo, voice, motion: motion?.trim() || null, consent: AVATAR_CONSENT_VERSION },
  } as SlopPlan & { avatar: AvatarSpec };
  const model = { id: AVATAR_MODEL, resolution: "720p", prices: { clip: AVATAR_USD_PER_SECOND } };
  return storeQuote(env, key, plan, { id: model.id, resolution: model.resolution, avatar: true }, [sceneCredits(env, plan.scenes[0], model)], origin);
}

/** Which model makes talking avatars: Hailuo through the singing path (the default, proven live) or HeyGen Avatar IV. */
export function avatarEngine(env: Env): "hailuo" | "heygen" {
  return (env.AVATAR_ENGINE ?? "").trim().toLowerCase() === "heygen" ? "heygen" : "hailuo";
}

/** Hailuo's longest clip used for a talking shot; longer voices are said over several shots, cut together. */
const SHOT_SECONDS = 10;

/**
 * A talking avatar as an ordinary reel on the singing path: the voice is the reel's song (said, not sung), the photo
 * the one cast member, and the voice is split into equal shots of at most 10 s, each generated at 5–10 s and cut
 * to its share, so the shots join into the whole voice.
 */
export function hailuoPlan(seconds: number, a: { photo: string; voice: string; motion: string | null; title: string | null; aspect: "9:16" | "16:9" | "1:1" | null }) {
  const shots = Math.max(1, Math.ceil(seconds / SHOT_SECONDS - 1e-9));
  const share = Math.round((seconds / shots) * 1000) / 1000;
  const angles = ["", " Slightly closer framing.", " A small change of angle, same setting.", " Back to the first framing."];
  return {
    title: a.title ?? "Talking video", aspect: a.aspect ?? "9:16", song: a.voice, songStart: 0, spoken: true, consentFor: a.photo,
    cast: [{ name: "SPEAKER", image: a.photo, kind: "character" as const }],
    scenes: Array.from({ length: shots }, (_, i) => ({
      prompt: `SPEAKER talks straight to the camera like a creator filming themselves${a.motion ? `; ${a.motion}` : ""}.${angles[i % angles.length]}`,
      seconds: Math.min(SHOT_SECONDS, Math.max(5, Math.ceil(share - 1e-9))), with: ["SPEAKER"], lipSync: true, singer: "SPEAKER", cut: Math.max(1, share),
    })),
  };
}

export type AvatarSpec = { photo: string; voice: string; motion: string | null; consent: string };

const mediaId = (ref: string) => /^media:(med_[0-9a-f]{16})$/.exec(ref)?.[1] ?? "";

/** Whether the photo's consent is still on record when the scene starts. */
export async function avatarStillConsented(env: Env, key: Key, spec: AvatarSpec) {
  return avatarConsented(env, key, mediaId(spec.photo));
}

/**
 * The model request: the photo and the voice by expiring links, the motion as the prompt. OpenRouter documents
 * input_references for images and audio and provider.options.heygen.parameters for HeyGen's own settings; the
 * exact Avatar IV shape is confirmed by the first real call (docs/failures.md E7).
 */
export async function avatarRequest(env: Env, origin: string, plan: SlopPlan, change: string | null) {
  const spec = (plan as SlopPlan & { avatar: AvatarSpec }).avatar;
  const row = async (ref: string) => {
    const media = await env.DB.prepare("SELECT id, ext FROM media WHERE id = ?").bind(mediaId(ref)).first<{ id: string; ext: string }>();
    if (!media) throw new HttpError(409, "invalid_media", "the avatar's photo or voice is gone");
    return fileLink(env, origin, media);
  };
  const prompt = [plan.scenes[0].prompt, change ? `Change for this take: ${change}` : null].filter(Boolean).join("\n");
  return {
    prompt,
    body: {
      model: AVATAR_MODEL, prompt, resolution: "720p", aspect_ratio: plan.aspect,
      input_references: [{ type: "image_url", image_url: { url: await row(spec.photo) } }, { type: "audio_url", audio_url: { url: await row(spec.voice) } }],
      provider: { options: { heygen: { parameters: { ...(spec.motion ? { motion_prompt: spec.motion } : {}), expressiveness: "medium", fit: "cover" } } } },
    },
  };
}

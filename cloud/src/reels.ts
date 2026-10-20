// Reels on the Worker: a plan is quoted (free), a person approves the exact credit (the only spend), then the
// browser starts each scene and asks about it until its clip is in R2. The browser cuts the reel from the
// clips and the song and hands it back. Prompts are compiled with the same code as the Node studio.
import { z } from "zod";
import { castPrompt, MAX_SCENES, type SceneContext, type SlopPlan, type SlopScene } from "../../server/prompt.ts";
import { type Key, requireRights } from "./auth.ts";
import { balance, refundStatement, spendStatement } from "./credits.ts";
import { type Env, HttpError, newId, now, readBytes } from "./env.ts";
import { deleteMedia, fileLink, type MediaRow, ownMedia, storeMedia } from "./media.ts";
import { resolveModel, routeScene } from "./models.ts";
import { AVATAR_MODEL, type AvatarSpec, avatarConsented, avatarRequest, avatarStillConsented } from "./avatar.ts";
import { describePhoto, RECAST_MODEL, recastConsented, recastRequest, videoSeconds } from "./recast.ts";
import { checkVideo, downloadVideo, submitVideo, type VideoModel, videoModel } from "./openrouter.ts";
import { sceneCredits } from "./pricing.ts";
import { classifyDecline, type DeclineKind, isDecline, type LadderAttempt, nextStep, recordAttempt } from "../../pipeline/moderation.ts";
import { ladderAuto, rewordPrompt } from "./moderation.ts";
import { latestQa, parseMeasurements, qaSummary, recordQa } from "./qa.ts";
import { noteJob, PriceRoseError, recordCall, settleStatement } from "./spend.ts";
import { REF_ROLES, SCENE_REFERENCES } from "./refs.ts";
import { styleById } from "./styles.ts";

const MEDIA_REF = /^media:(med_[0-9a-f]{16})$/;
const QUOTE_MINUTES = 30;
const QUOTES_PER_DAY = 100;
/** The longest video a continuation plays before its new scenes (the page cuts them together). */
const CONTINUE_MAX_SECONDS = 120;
/** A take still running this long after it started is given up and refunded (Hailuo takes minutes). */
const TAKE_MAX_MINUTES = 45;
/** A finished, paid-for clip that could not be stored yet is retried this long before its scene is refunded. */
const DELIVERED_MAX_MINUTES = 6 * 60;
/** A finished clip sent without its length is read into memory, up to this. */
const CLIP_MEMORY_BYTES = 80 * 1024 * 1024;
/** A claimed scene whose job id never got recorded (the submit failed mid-way) is given up after this. */
const CLAIM_MINUTES = 10;
/** Scenes of an approved reel not started this long after approval are refunded and closed. */
const ABANDONED_HOURS = 24;
const ref = z.string().regex(MEDIA_REF, "must be a media:med_… reference");
export const castName = z.string().trim().min(1).max(40).regex(/^[\p{L}\p{N}][\p{L}\p{N} '’._-]*$/u, "names are letters, numbers, spaces and ' . _ -");

const planSchema = z.object({
  title: z.string().trim().min(1).max(80),
  aspect: z.enum(["9:16", "16:9", "1:1"]),
  song: ref.nullable().optional(),
  scenes: z.array(z.object({
    image: ref.optional(),
    with: z.array(castName).max(SCENE_REFERENCES).optional(),
    singer: castName.optional(),
    prompt: z.string().trim().min(3).max(600),
    seconds: z.number().int().min(5).max(10),
    lipSync: z.boolean().optional(),
    cut: z.number().min(1).max(10).optional(),
    line: z.string().trim().max(300).optional(),
    /** A finished scene of one of the customer's own reels, used as it is: no model call, no credits. Its length
     *  and shot come from that scene; the reel's song (if any) plays over it. */
    reuse: z.object({ reel: z.string().regex(/^slp_[0-9a-z]{20}$/), scene: z.number().int().min(1).max(MAX_SCENES) }).strict().optional(),
  }).strict()).min(1).max(MAX_SCENES),
  cast: z.array(z.object({ name: castName, image: ref, kind: z.enum(REF_ROLES).optional() }).strict()).max(24).optional(),
  /** "Continue this clip": the person's own video plays first, then these scenes (the first opening on its last
   *  frame, which the page sends as that scene's picture). Only the new scenes are priced. */
  continues: ref.optional(),
  /** A talking avatar made through the singing path: the song is a voice, said to camera, not sung. */
  spoken: z.boolean().optional(),
  /** The photo whose avatar consent must be on record (checked at the quote and again at each start). */
  consentFor: ref.optional(),
  songStart: z.number().min(0).optional(),
  bpm: z.number().min(40).max(250).optional(),
  style: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
}).strict();

type ReelRow = { id: string; key_id: string; account_id: string | null; title: string; plan_json: string; model_json: string | null; credits: number; scene_credits_json: string; status: string; video_media: string | null; quote_expires_at: string; created_at: string; approved_at: string | null; finished_at: string | null };
type TakeRow = { reel_id: string; scene: number; take: number; status: string; model: string; job_id: string | null; poll_url: string | null; prompt: string; clip_media: string | null; credits: number; cost_usd: number | null; error: string | null; created_at: string; finished_at: string | null; decline_kind: DeclineKind | null; start_json: string | null };

export { plainPerSecond, sceneCredits } from "./pricing.ts";

/** Checks a plan against the key's files and the model, and stores it as a quote. Charges nothing. */
export async function quote(env: Env, key: Key, input: unknown, origin: string, modelId: string | null = null) {
  const parsed = planSchema.safeParse(withReusePlaceholders(input));
  if (!parsed.success) throw new HttpError(400, "invalid_plan", parsed.error.issues.map((i) => `${i.path.join(".") || "plan"}: ${i.message}`).join("; "));
  const plan: SlopPlan = { ...parsed.data, song: parsed.data.song ?? null };
  const fail = (message: string): never => { throw new HttpError(400, "invalid_plan", message); };
  const reused = await resolveReuse(env, key, plan, fail);
  if (plan.style && !styleById(plan.style)) fail(`style: ${plan.style} is not one of this studio's styles`);
  if (plan.song) await ownMedia(env, key, plan.song, "audio");
  const names = new Map<string, true>();
  for (const [k, member] of (plan.cast ?? []).entries()) {
    if (names.has(member.name.toLowerCase())) fail(`cast.${k}.name: ${member.name} is listed twice`);
    names.set(member.name.toLowerCase(), true);
    await ownMedia(env, key, member.image, "image");
  }
  for (const [i, scene] of plan.scenes.entries()) {
    if (reused[i]) continue;
    const cast = scene.with ?? [];
    if (!scene.image && !cast.length) fail(`scenes.${i}: give the scene a picture, a cast (with), or both`);
    if (scene.image) await ownMedia(env, key, scene.image, "image");
    const unknown = cast.find((n) => !names.has(n.toLowerCase()));
    if (unknown) fail(`scenes.${i}.with: ${unknown} is not in the cast`);
    if (cast.length + (scene.image ? 1 : 0) > SCENE_REFERENCES) fail(`scenes.${i}: at most ${SCENE_REFERENCES} references per scene`);
    if (scene.singer && !cast.some((n) => n.toLowerCase() === scene.singer?.toLowerCase())) fail(`scenes.${i}.singer: ${scene.singer} is not in this scene`);
    // Singing goes through the reference model with the scene's song slice, so it needs a song and a cast.
    if (scene.lipSync && !plan.song) fail(`scenes.${i}: a singing scene needs the reel's song`);
    if (scene.lipSync && !cast.length) fail(`scenes.${i}: here a scene sings through its cast; add who sings (with)`);
    if (scene.cut !== undefined && scene.cut > scene.seconds + 0.001) fail(`scenes.${i}.cut: a scene cannot play longer than the ${scene.seconds} s generated`);
  }
  // A singing scene makes the singer's face mouth words, like a talking video: whatever route quotes it, that face
  // gets the same check (never a public figure, celebrity or politician). Each photo is checked once (metered).
  const singers = new Set<string>();
  for (const [i, scene] of plan.scenes.entries()) {
    if (reused[i] || !scene.lipSync) continue;
    const who = (scene.singer ?? scene.with?.[0] ?? "").toLowerCase();
    const image = (plan.cast ?? []).find((c) => c.name.toLowerCase() === who)?.image;
    if (image && image !== parsed.data.consentFor) singers.add(image);
  }
  for (const image of singers) {
    const picture = await ownMedia(env, key, image, "image");
    if (!(await describePhoto(env, key, picture, origin))) throw new HttpError(400, "photo_refused", "a singing scene cannot use that photo: no public figures, celebrities or politicians, and it has to show someone clearly");
  }
  if (parsed.data.continues) {
    const source = await ownMedia(env, key, parsed.data.continues, "video");
    const seconds = await videoSeconds(env, source);
    if (seconds === null) fail("continues: this video's length cannot be read; upload it as an MP4 or MOV");
    if ((seconds as number) > CONTINUE_MAX_SECONDS) fail(`continues: the video to continue can be at most ${CONTINUE_MAX_SECONDS} s`);
    if (!plan.scenes[0].image) fail("scenes.0: a continuation opens on the video's last frame; send it as the first scene's picture");
    (plan as SlopPlan & { continuesSeconds?: number }).continuesSeconds = Math.round((seconds as number) * 1000) / 1000;
  }
  // A talking video ("spoken") is someone's face saying words: whichever route quotes it, its one photo needs the
  // person's avatar consent and must not be a public figure, and no other picture may appear in it.
  if (parsed.data.spoken && !parsed.data.consentFor) fail("a talking video needs the avatar consent for its photo (consentFor)");
  if (parsed.data.spoken) {
    const photo = parsed.data.consentFor as string;
    if ((plan.cast ?? []).some((c) => c.image !== photo) || plan.scenes.some((s) => s.image)) fail("a talking video shows only its consented photo");
  }
  if (parsed.data.consentFor) {
    const picture = await ownMedia(env, key, parsed.data.consentFor, "image");
    if (!(await avatarConsented(env, key, picture.id))) throw new HttpError(428, "avatar_consent_required", "the person must tick the avatar consent for this photo on the page first");
    if (!(await describePhoto(env, key, picture, origin))) throw new HttpError(400, "photo_refused", "that photo cannot be used: no public figures, celebrities or politicians, and it has to show someone clearly");
  }
  // A picked model makes every scene; with none picked, each scene gets its own (routeScene).
  const picked = modelId ? await resolveModel(env, modelId) : null;
  const models: VideoModel[] = [];
  for (const [i, scene] of plan.scenes.entries()) {
    if (reused[i]) { models.push(null as unknown as VideoModel); continue; }
    const model = picked ?? (await routeScene(env, plan.aspect, scene));
    if (model.references === false) fitScene(plan, i, model, fail);
    models.push(model);
  }
  // A reused scene runs on no model; it is listed under the reel's (or the default, when every scene is reused).
  const made = models.find(Boolean) ?? picked ?? (await videoModel(env));
  for (const [i] of models.entries()) if (!models[i]) models[i] = made;
  // A reused scene is already made: it costs nothing.
  const prices = plan.scenes.map((scene, i) => (reused[i] ? 0 : sceneCredits(env, scene, models[i])));
  const main = picked ?? models.find((m) => m.references !== false) ?? models[0];
  const stored = (m: VideoModel) => ({ id: m.id, resolution: m.resolution, ...(m.references === false ? { references: false } : {}), ...(m.name ? { name: m.name } : {}) });
  const mixed = models.some((m) => m.id !== main.id);
  return storeQuote(env, key, plan, { ...stored(main), ...(mixed ? { scenes: models.map(stored) } : {}) }, prices, origin);
}

/**
 * Each scene's reused clip (media id) or null: a reused scene must be a finished scene of one of the customer's own
 * reels in the same shape. It takes that scene's length, prompt and shot; it does not sing (its lips follow the song
 * it was made with, which may not be this reel's). The clips go in the plan (reusedClips) for approve().
 */
async function resolveReuse(env: Env, key: Key, plan: SlopPlan, fail: (message: string) => never): Promise<(string | null)[]> {
  const clips: (string | null)[] = [];
  for (const [i, scene] of plan.scenes.entries()) {
    const reuse = (scene as SlopScene & { reuse?: { reel: string; scene: number } }).reuse;
    if (!reuse) { clips.push(null); continue; }
    const source = await env.DB.prepare(
      `SELECT r.plan_json, t.clip_media FROM reels r JOIN takes t ON t.reel_id = r.id JOIN media m ON m.id = t.clip_media
       WHERE r.id = ? AND r.key_id = ? AND t.scene = ? AND t.status = 'succeeded' AND m.status = 'ready' ORDER BY t.take DESC LIMIT 1`,
    ).bind(reuse.reel, key.id, reuse.scene - 1).first<{ plan_json: string; clip_media: string }>();
    if (!source) fail(`scenes.${i}.reuse: scene ${reuse.scene} of ${reuse.reel} is not a finished scene of yours`);
    const from = JSON.parse((source as { plan_json: string }).plan_json) as SlopPlan;
    if (from.aspect !== plan.aspect) fail(`scenes.${i}.reuse: that scene is ${from.aspect} and this reel is ${plan.aspect}`);
    const original = from.scenes[reuse.scene - 1];
    // Its pictures are already in the clip, so it names no cast and no picture here.
    plan.scenes[i] = { prompt: original.prompt, seconds: original.seconds, cut: Math.min(scene.cut ?? original.cut ?? original.seconds, original.seconds), reuse } as SlopScene;
    clips.push((source as { clip_media: string }).clip_media);
  }
  if (clips.some(Boolean)) (plan as SlopPlan & { reusedClips?: (string | null)[] }).reusedClips = clips;
  return clips;
}

/** A reused scene needs no prompt or length of its own (both come from the original): stand-ins until resolveReuse. */
function withReusePlaceholders(input: unknown): unknown {
  const plan = input as { scenes?: unknown };
  if (!plan || typeof plan !== "object" || !Array.isArray(plan.scenes)) return input;
  return { ...plan, scenes: plan.scenes.map((scene) => (scene && typeof scene === "object" && "reuse" in scene ? { prompt: "reused scene", seconds: 5, ...(scene as object) } : scene)) };
}

/** The customer's finished scenes that a new reel can reuse (newest reels first): where each is, and its clip. */
export async function reusableScenes(env: Env, key: Key, origin: string) {
  const rows = (await env.DB.prepare(
    `SELECT r.id, r.title, r.plan_json, r.created_at, t.scene, t.clip_media, m.ext FROM reels r
     JOIN takes t ON t.reel_id = r.id AND t.status = 'succeeded' JOIN media m ON m.id = t.clip_media AND m.status = 'ready'
     WHERE r.key_id = ? AND r.status IN ('approved', 'succeeded') ORDER BY r.created_at DESC, t.scene LIMIT 120`,
  ).bind(key.id).all<{ id: string; title: string; plan_json: string; created_at: string; scene: number; clip_media: string; ext: string }>()).results;
  const seen = new Set<string>();
  const scenes = [];
  for (const row of rows) {
    const k = `${row.id}:${row.scene}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const plan = JSON.parse(row.plan_json) as SlopPlan;
    const scene = plan.scenes[row.scene];
    scenes.push({ reel: row.id, scene: row.scene + 1, title: row.title, aspect: plan.aspect, seconds: scene?.seconds ?? null, prompt: scene?.prompt ?? "", clip: await fileLink(env, origin, { id: row.clip_media, ext: row.ext }), reuse: { reel: row.id, scene: row.scene + 1 } });
  }
  return { scenes };
}

/** The model a scene runs on: its own when the router gave scenes different models, else the reel's. */
function sceneModel(modelJson: string | null, index: number): Pick<VideoModel, "id" | "resolution" | "references"> | null {
  if (!modelJson) return null;
  const parsed = JSON.parse(modelJson) as Pick<VideoModel, "id" | "resolution" | "references"> & { scenes?: Pick<VideoModel, "id" | "resolution" | "references">[] };
  return parsed.scenes?.[index] ?? parsed;
}

/** Stores a priced plan as a quote (30 minutes), within the day's quote limit. Charges nothing. */
export async function storeQuote(env: Env, key: Key, plan: SlopPlan, model: Record<string, unknown>, prices: number[], origin: string) {
  const id = newId("slp", 20);
  const at = new Date();
  // The quote keeps the model it was priced with: an approved reel always runs on what was approved. The day's
  // limit is counted in the same statement, so quotes asked for all at once cannot pass it.
  const stored = await env.DB.prepare(
    `INSERT INTO reels (id, key_id, account_id, title, plan_json, model_json, credits, scene_credits_json, status, quote_expires_at, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'quoted', ?9, ?10 WHERE (SELECT COUNT(*) FROM reels WHERE key_id = ?2 AND created_at > ?11) < ?12`,
  ).bind(id, key.id, key.accountId, plan.title, JSON.stringify(plan), JSON.stringify(model), prices.reduce((a, b) => a + b, 0), JSON.stringify(prices), new Date(at.getTime() + QUOTE_MINUTES * 60_000).toISOString(), at.toISOString(), new Date(at.getTime() - 86_400_000).toISOString(), QUOTES_PER_DAY).run();
  if (stored.meta.changes !== 1) throw new HttpError(429, "too_many_quotes", `at most ${QUOTES_PER_DAY} quotes a day`);
  return reelView(env, key, id, origin);
}

async function reelRow(env: Env, key: Key, id: string): Promise<ReelRow> {
  const row = await env.DB.prepare("SELECT * FROM reels WHERE id = ? AND key_id = ?").bind(id, key.id).first<ReelRow>();
  if (!row) throw new HttpError(404, "not_found", `no reel ${id}`);
  return row;
}

/** A person's approval of the exact quoted credit: the only spend. Atomic with the status change. */
export async function approve(env: Env, key: Key, id: string, credits: unknown, origin: string) {
  await requireRights(env, key);
  const row = await reelRow(env, key, id);
  if (row.status === "quoted" && Date.parse(row.quote_expires_at) < Date.now()) {
    await env.DB.prepare("UPDATE reels SET status = 'expired' WHERE id = ? AND status = 'quoted'").bind(id).run();
    throw new HttpError(410, "quote_expired", "this quote expired; ask for a new one");
  }
  if (row.status !== "quoted") throw new HttpError(409, "not_quoted", `this reel is already ${row.status}`);
  if (credits !== row.credits) throw new HttpError(409, "quote_changed", `approve exactly the quoted ${row.credits} credits`, { credits: row.credits });
  if (!key.accountId) throw new HttpError(403, "no_account", "this key has no credit account");
  // A reused scene's clip becomes its take in the same transaction, only if the approval went through and the
  // clip is still one of the customer's ready files.
  const plan = JSON.parse(row.plan_json) as SlopPlan & { reusedClips?: (string | null)[] };
  const at = now();
  const reusedTakes = (plan.reusedClips ?? []).flatMap((clip, scene) => clip ? [env.DB.prepare(
    `INSERT OR IGNORE INTO takes (reel_id, scene, take, status, model, prompt, clip_media, credits, created_at, finished_at)
     SELECT ?1, ?2, 1, 'succeeded', 'reuse', ?3, ?4, 0, ?5, ?5
     WHERE EXISTS (SELECT 1 FROM reels WHERE id = ?1 AND status = 'approved') AND EXISTS (SELECT 1 FROM media WHERE id = ?4 AND key_id = ?6 AND status = 'ready')`,
  ).bind(id, scene, plan.scenes[scene].prompt, clip, at, key.id)] : []);
  for (const clip of plan.reusedClips ?? []) {
    if (clip && !(await env.DB.prepare("SELECT 1 FROM media WHERE id = ? AND key_id = ? AND status = 'ready'").bind(clip, key.id).first()))
      throw new HttpError(409, "quote_changed", "a scene this video reuses is no longer in your library; ask for a new quote");
  }
  let spent: D1Result;
  try {
    [spent] = await env.DB.batch([
      spendStatement(env, key.accountId, row.credits, id),
      env.DB.prepare("UPDATE reels SET status = 'approved', approved_at = ? WHERE id = ? AND status = 'quoted' AND EXISTS (SELECT 1 FROM credit_events WHERE reason = 'spend' AND ref = ?)").bind(at, id, id),
      ...reusedTakes,
    ]);
  } catch (error) {
    // Two approvals at once: the other one spent under this reel's ref first (the ref is unique), so this one is late.
    if (/UNIQUE constraint failed/.test(String(error))) throw new HttpError(409, "not_quoted", "this reel is already approved");
    throw error;
  }
  if (spent.meta.changes !== 1) {
    const have = await balance(env, key.accountId);
    throw new HttpError(402, "insufficient_credits", `this needs ${row.credits} credits and the balance is ${have}`, { balance: have, needed: row.credits });
  }
  return { reel: await reelView(env, key, id, origin), balance: await balance(env, key.accountId) };
}

const startSchema = z.object({
  /** "Image 1"… in order: the scene's cast pictures in `with` order (prepared by the browser), then its own picture.
   *  None for a recast; how many each scene takes is checked against its plan. */
  images: z.array(ref).max(SCENE_REFERENCES),
  /** The scene's slice of the song (WAV): sung when the scene sings, else with the voice filtered out. */
  audio: ref.nullable().optional(),
  change: z.string().trim().max(400).optional(),
}).strict();

/**
 * Fits a plan to a picker model without reference pictures: no singing (that goes through references), a reel
 * shape it renders, and each scene generated at the shortest clip length it makes that covers the scene (a 5 s
 * scene on a 4/6/8 s model is made at 6 s, priced at 6 s, and cut back to 5 s).
 */
function fitScene(plan: SlopPlan, i: number, model: VideoModel, fail: (message: string) => never) {
  const name = model.name ?? model.id;
  if (model.aspects && !model.aspects.includes(plan.aspect)) fail(`${name} does not make ${plan.aspect} videos; pick ${model.aspects.join(" or ")}, or another model`);
  const scene = plan.scenes[i];
  if (scene.lipSync) fail(`scenes.${i}: singing scenes need the default model (Hailuo), which hears the song`);
  const lengths = model.durations ?? [];
  if (!lengths.length || lengths.includes(scene.seconds)) return;
  const made = lengths.find((d) => d >= scene.seconds) ?? lengths[lengths.length - 1];
  const plays = Math.min(scene.cut ?? scene.seconds, made);
  plan.scenes[i] = { ...scene, seconds: made, ...(plays < made ? { cut: plays } : {}) };
}

/** Starts a scene's clip at the video model. Take 1 of each scene is paid by the approval. */
export async function startScene(env: Env, key: Key, id: string, sceneIndex: number, input: unknown, origin: string) {
  const row = await reelRow(env, key, id);
  if (row.status !== "approved") throw new HttpError(409, "not_approved", `reel ${id} is ${row.status}`);
  const plan = JSON.parse(row.plan_json) as SlopPlan;
  const scene = plan.scenes[sceneIndex];
  if (!scene) throw new HttpError(404, "not_found", `reel ${id} has no scene ${sceneIndex + 1}`);
  // A reused scene is already made (its take came with the approval) and was priced at nothing: never generated.
  if ((scene as { reuse?: unknown }).reuse) throw new HttpError(409, "already_started", `scene ${sceneIndex + 1} is a reused scene; it is already made`);
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const cast = scene.with ?? [];
  const avatar = (plan as SlopPlan & { avatar?: AvatarSpec }).avatar;
  if (avatar) {
    if (!(await avatarStillConsented(env, key, avatar))) throw new HttpError(428, "avatar_consent_required", "the avatar consent for this photo is missing");
    if (parsed.data.images.length || parsed.data.audio) throw new HttpError(400, "invalid_request", "a talking video takes no pictures or sound here: its photo and voice are in the plan");
  }
  const consentFor = (plan as SlopPlan & { consentFor?: string }).consentFor;
  if (consentFor && !(await avatarConsented(env, key, /^media:(med_[0-9a-f]{16})$/.exec(consentFor)?.[1] ?? ""))) throw new HttpError(428, "avatar_consent_required", "the avatar consent for this photo is missing");
  if (plan.recast) {
    const video = /^media:(med_[0-9a-f]{16})$/.exec(plan.recast.video)?.[1] ?? "";
    // A restyle replaces nobody (the person's own video, under their rights); a recast needs its consent again.
    if ((plan as { edit?: string }).edit !== "restyle" && !(await recastConsented(env, key, video))) throw new HttpError(428, "recast_consent_required", "the recast consent for this video is missing");
    if (parsed.data.images.length || parsed.data.audio) throw new HttpError(400, "invalid_request", "a recast takes no pictures or sound: its video is the source");
  }
  // The pictures are the plan's own (checked and consented at the quote), never others swapped in at the start.
  const planned = plan.recast || avatar ? [] : sceneImages(plan, sceneIndex);
  if (parsed.data.images.length !== planned.length || parsed.data.images.some((image, i) => image !== planned[i])) {
    throw new HttpError(400, "invalid_request", `scene ${sceneIndex + 1} takes the plan's ${planned.length} picture(s): ${cast.length ? "its cast in order, then its own picture" : "its picture"}`);
  }
  const images: MediaRow[] = [];
  for (const image of parsed.data.images) images.push(await ownMedia(env, key, image, "image"));
  const audio = parsed.data.audio ? await ownMedia(env, key, parsed.data.audio, "audio") : null;
  if (audio && audio.ext !== "wav") throw new HttpError(400, "invalid_request", "the scene's audio must be a WAV slice");
  if (audio && !cast.length) throw new HttpError(400, "invalid_request", "only a scene with a cast hears its song slice");
  if (scene.lipSync && !audio) throw new HttpError(400, "invalid_request", `scene ${sceneIndex + 1} sings: send its song slice`);
  const model = sceneModel(row.model_json, sceneIndex) ?? await videoModel(env);
  const { prompt, body } = await sceneRequest(env, origin, plan, sceneIndex, images, audio, parsed.data.change ?? null, model, null);
  const shares = JSON.parse(row.scene_credits_json) as number[];
  // Claim the scene before paying the model: of any number of concurrent starts, exactly one inserts its take
  // and goes on to submit; the others stop here. The start input is kept so a reworded take can be rebuilt.
  const start: StoredStart = { ...parsed.data, origin };
  const claim = await env.DB.prepare("INSERT OR IGNORE INTO takes (reel_id, scene, take, status, model, prompt, credits, start_json, created_at) VALUES (?, ?, 1, 'running', ?, ?, ?, ?, ?)")
    .bind(id, sceneIndex, model.id, prompt, shares[sceneIndex], JSON.stringify(start), now()).run();
  if (claim.meta.changes !== 1) throw new HttpError(409, "already_started", `scene ${sceneIndex + 1} already has its take`);
  // The paid call goes in the spend ledger before it is made.
  let call: string;
  try {
    call = await recordCall(env, { accountId: row.account_id, reelId: id, scene: sceneIndex, take: 1, model: model.id, sceneSpec: avatar ? { ...scene, lipSync: true } : scene, credits: shares[sceneIndex], recast: Boolean(plan.recast) });
  } catch (error) {
    // The price rose since the quote: the scene is not made, and its credits come back with the failed take.
    if (!(error instanceof PriceRoseError)) throw error;
    await failTake(env, row, { scene: sceneIndex, take: 1, credits: shares[sceneIndex] }, error.message);
    throw new HttpError(409, "price_rose", error.message);
  }
  let job: Awaited<ReturnType<typeof submitVideo>>;
  try {
    job = await submitVideo(env, body);
  } catch (error) {
    // The model refused or could not be reached: release the claim so the scene can be started again. A filter
    // refusal says which kind it was.
    const kind = error instanceof HttpError ? classifyDecline(error.message) : "unknown";
    await env.DB.batch([
      env.DB.prepare("DELETE FROM takes WHERE reel_id = ? AND scene = ? AND take = 1 AND job_id IS NULL").bind(id, sceneIndex),
      settleStatement(env, { reelId: id, scene: sceneIndex, take: 1 }, isDecline(kind) ? "declined" : "failed", null),
    ]);
    if (error instanceof HttpError && isDecline(kind)) throw new HttpError(error.status, error.code, error.message, { ...(error.details as object | undefined), declineKind: kind });
    throw error;
  }
  await env.DB.prepare("UPDATE takes SET job_id = ?, poll_url = ? WHERE reel_id = ? AND scene = ? AND take = 1").bind(job.id, job.polling_url ?? null, id, sceneIndex).run();
  await noteJob(env, call, job.id);
  return reelView(env, key, id, origin);
}

type StoredStart = z.infer<typeof startSchema> & { origin: string };

/** A scene's pictures as its start sends them: its cast's photos in `with` order, then its own picture. */
export function sceneImages(plan: SlopPlan, index: number): string[] {
  const scene = plan.scenes[index];
  const cast = (scene.with ?? []).map((n) => plan.cast?.find((c) => c.name.toLowerCase() === n.toLowerCase())?.image).filter((x): x is string => Boolean(x));
  return [...cast, ...(scene.image ? [scene.image] : [])];
}

/** The video model's request for a scene; `text` (a reword) stands in for the scene's own prompt. */
async function sceneRequest(env: Env, origin: string, plan: SlopPlan, sceneIndex: number, images: MediaRow[], audio: MediaRow | null, change: string | null, model: Pick<VideoModel, "id" | "resolution" | "references">, text: string | null): Promise<{ prompt: string; body: Record<string, unknown> }> {
  if ((plan as SlopPlan & { avatar?: AvatarSpec }).avatar) return avatarRequest(env, origin, text ? { ...plan, scenes: [{ ...plan.scenes[0], prompt: text }] } : plan, change);
  if (plan.recast) return recastRequest(env, origin, text ? { ...plan, scenes: [{ ...plan.scenes[0], prompt: text }] } : plan, change);
  const scene = text ? { ...plan.scenes[sceneIndex], prompt: text } : plan.scenes[sceneIndex];
  const cast = scene.with ?? [];
  const look = styleById(plan.style)?.look ?? null;
  const links = await Promise.all(images.map((image) => fileLink(env, origin, image)));
  let prompt: string;
  let body: Record<string, unknown>;
  if (cast.length && model.references === false) {
    // No reference pictures on this model: the scene opens on its own picture (sent last) or its first cast
    // member's, and the prompt speaks of "the character" instead of names the model never saw.
    const role = (n: string) => ({ prop: "the product", wardrobe: "the outfit", place: "the place", style: "the look" } as Record<string, string>)[plan.cast?.find((c) => c.name.toLowerCase() === n.toLowerCase())?.kind ?? ""] ?? "the character";
    const names = new RegExp(`\\b(${cast.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})('s)?\\b`, "g");
    const said = scene.prompt.replace(names, (_m, n: string, s?: string) => role(n) + (s ? "'s" : ""));
    prompt = [said, change ? `Change for this take: ${change}` : null, look ? `Look: ${look}` : null].filter(Boolean).join("\n");
    const first = scene.image ? links[links.length - 1] : links[0];
    body = { model: model.id, resolution: model.resolution, generate_audio: false, prompt, duration: scene.seconds, aspect_ratio: plan.aspect, frame_images: [{ type: "image_url", image_url: { url: first }, frame_type: "first_frame" }] };
  } else if (cast.length) {
    const cuts = plan.scenes.map((s) => s.cut ?? s.seconds);
    const ctx: SceneContext = { index: sceneIndex, count: plan.scenes.length, songFrom: plan.song && plan.songStart !== undefined ? plan.songStart + cuts.slice(0, sceneIndex).reduce((a, b) => a + b, 0) : null, plays: cuts[sceneIndex], audio: audio ? (scene.lipSync ? ((plan as SlopPlan & { spoken?: boolean }).spoken ? "spoken" : "sung") : "bed") : null, cues: null, look };
    prompt = castPrompt(plan, scene, change, ctx);
    body = {
      model: model.id, resolution: model.resolution, generate_audio: false, prompt, duration: scene.seconds, aspect_ratio: plan.aspect,
      input_references: [...links.map((url) => ({ type: "image_url", image_url: { url } })), ...(audio ? [{ type: "audio_url", audio_url: { url: await fileLink(env, origin, audio) } }] : [])],
    };
  } else {
    prompt = [scene.prompt, change ? `Change for this take: ${change}` : null, look ? `Look: ${look}` : null].filter(Boolean).join("\n");
    body = { model: model.id, resolution: model.resolution, generate_audio: false, prompt, duration: scene.seconds, aspect_ratio: plan.aspect, frame_images: [{ type: "image_url", image_url: { url: links[0] }, frame_type: "first_frame" }] };
  }
  return { prompt, body };
}

/** Fails a running take and refunds its scene, in one transaction (the refund only lands if the take failed). */
async function failTake(env: Env, reel: Pick<ReelRow, "id" | "account_id">, take: Pick<TakeRow, "scene" | "take" | "credits">, reason: string, kind: DeclineKind | null = null): Promise<void> {
  const statements = [env.DB.prepare("UPDATE takes SET status = 'failed', error = ?, decline_kind = ?, finished_at = ? WHERE reel_id = ? AND scene = ? AND take = ? AND status = 'running'").bind(reason.slice(0, 1000), kind, now(), reel.id, take.scene, take.take)];
  if (reel.account_id) statements.push(refundStatement(env, reel.account_id, take.credits, `${reel.id}:scene${take.scene + 1}`, { reelId: reel.id, scene: take.scene, take: take.take }));
  statements.push(settleStatement(env, { reelId: reel.id, scene: take.scene, take: take.take }, kind ? "declined" : "failed", null));
  await env.DB.batch(statements);
}

const ageMinutes = (iso: string) => (Date.now() - Date.parse(iso)) / 60_000;

/**
 * Moves a running take on: copies a finished clip into R2, or fails and refunds a take the model failed, one
 * that never got its job id, or one running past TAKE_MAX_MINUTES. Used by the browser's poll and by the
 * scheduled sweep, so a closed tab never strands a clip or a credit. Safe to run concurrently: only the call
 * that moves the take out of 'running' keeps its clip.
 */
async function advanceTake(env: Env, reel: Pick<ReelRow, "id" | "key_id" | "account_id" | "title">, take: TakeRow): Promise<void> {
  if (take.status !== "running") return;
  if (!take.job_id) {
    if (ageMinutes(take.created_at) > CLAIM_MINUTES) await failTake(env, reel, take, "the video job could not be started");
    return;
  }
  // A job the provider finished has been paid for: storing its clip is retried for much longer before the scene is
  // given up and refunded (only an outage of the store itself keeps it out that long).
  let delivered = false;
  try {
    const job = await checkVideo(env, { id: take.job_id, poll_url: take.poll_url });
    if (job.status === "completed") {
      delivered = true;
      const clip = await downloadVideo(env, job);
      const declared = Number(clip.headers.get("content-length") ?? 0);
      // R2 takes a stream only when its length is known; a clip sent without one (chunked) is read into memory
      // first, up to what a Worker can hold.
      const read = declared > 0 ? null : await readBytes(clip.body, CLIP_MEMORY_BYTES);
      const body = read ? (read.buffer.slice(read.byteOffset, read.byteOffset + read.byteLength) as ArrayBuffer) : (clip.body as ReadableStream);
      const media = await storeMedia(env, reel.key_id, body, "mp4", "video", `${reel.title.slice(0, 80)} · scene ${take.scene + 1}.mp4`, "take", read ? read.byteLength : declared);
      const moved = await env.DB.prepare("UPDATE takes SET status = 'succeeded', clip_media = ?, cost_usd = ?, finished_at = ? WHERE reel_id = ? AND scene = ? AND take = ? AND status = 'running'")
        .bind(media, typeof job.usage?.cost === "number" ? job.usage.cost : null, now(), reel.id, take.scene, take.take).run();
      // Another poll got there first: its copy is the take's clip, this one goes.
      if (moved.meta.changes !== 1) await deleteMedia(env, media);
      else {
        await settleStatement(env, { reelId: reel.id, scene: take.scene, take: take.take }, "succeeded", typeof job.usage?.cost === "number" ? job.usage.cost : null).run();
        if (take.take > 1) await logReword(env, reel.id, take, "succeeded");
        if (take.model === RECAST_MODEL || take.model === AVATAR_MODEL) await env.DB.prepare("UPDATE reels SET status = 'succeeded', video_media = ?, finished_at = ? WHERE id = ? AND status = 'approved'").bind(media, now(), reel.id).run();
      }
      return;
    }
    if (["failed", "cancelled", "expired"].includes(job.status)) {
      const reason = job.error || `the video job ${job.status}`;
      const kind = job.status === "failed" ? classifyDecline(job.error) : "unknown";
      const declined = isDecline(kind) ? kind : null;
      if (declined && take.take === 1 && (await rewordTake(env, reel, take, declined, reason))) return;
      await failTake(env, reel, take, reason, declined);
      if (take.take > 1) await logReword(env, reel.id, take, declined ? "declined" : "failed");
      return;
    }
  } catch (error) {
    if (ageMinutes(take.created_at) <= (delivered ? DELIVERED_MAX_MINUTES : TAKE_MAX_MINUTES)) throw error;
  }
  if (ageMinutes(take.created_at) > (delivered ? DELIVERED_MAX_MINUTES : TAKE_MAX_MINUTES)) await failTake(env, reel, take, delivered ? "the finished clip could not be saved" : `the video job did not finish within ${TAKE_MAX_MINUTES} minutes`);
}

/**
 * A take 1 a filter refused, reworded once on its own (STUDIO_LADDER_AUTO): take 1 fails without a refund and take 2
 * starts under the same credit, in one batch, so of concurrent polls exactly one moves it on (and a crash before
 * the submit leaves take 2 to the claim timeout, which refunds). The scene's own text is reworded and the request is
 * rebuilt with fresh links; the pictures are the same, never altered. Returns false when the ladder offers no
 * automatic reword, and the caller fails and refunds the take as usual.
 */
async function rewordTake(env: Env, reel: Pick<ReelRow, "id" | "key_id" | "account_id">, take: TakeRow, kind: DeclineKind, reason: string): Promise<boolean> {
  if (ladderAuto(env) !== "reword" || !take.start_json || !env.OPENROUTER_API_KEY) return false;
  const row = await env.DB.prepare("SELECT plan_json, model_json, ladder_json FROM reels WHERE id = ?").bind(reel.id).first<{ plan_json: string; model_json: string | null; ladder_json: string | null }>();
  if (!row) return false;
  const plan = JSON.parse(row.plan_json) as SlopPlan;
  const scene = plan.scenes[take.scene];
  const tried = ((row.ladder_json ? (JSON.parse(row.ladder_json) as Record<string, LadderAttempt[]>) : {})[String(take.scene)] ?? []).map((a) => a.step);
  if (!scene || nextStep({ kind, sung: Boolean(scene.lipSync), tried, altProvider: false }) !== "reword") return false;
  const at = now();
  const [moved] = await env.DB.batch([
    env.DB.prepare("UPDATE takes SET status = 'failed', error = ?, decline_kind = ?, finished_at = ? WHERE reel_id = ? AND scene = ? AND take = 1 AND status = 'running'").bind(reason.slice(0, 1000), kind, at, reel.id, take.scene),
    env.DB.prepare("INSERT OR IGNORE INTO takes (reel_id, scene, take, status, model, prompt, credits, start_json, created_at) SELECT reel_id, scene, 2, 'running', model, '', credits, start_json, ? FROM takes WHERE reel_id = ? AND scene = ? AND take = 1 AND status = 'failed' AND decline_kind IS NOT NULL")
      .bind(at, reel.id, take.scene),
  ]);
  // Another poll moved it on first.
  if (moved.meta.changes !== 1) return true;
  const next = { scene: take.scene, take: 2, credits: take.credits };
  let text: string | null;
  try {
    text = await rewordPrompt(env, scene.prompt, kind);
  } catch {
    await failTake(env, reel, next, reason, kind);
    return true;
  }
  if (!text) {
    await failTake(env, reel, next, reason, kind);
    await logLadder(env, reel.id, take.scene, { step: "reword", take: 2, declineKind: kind, prompt: null, provider: "openrouter", imageSha256: scene.image ?? null, outcome: "needs_user", at: now() }, scene.image ?? null);
    return true;
  }
  try {
    const start = JSON.parse(take.start_json) as StoredStart;
    const media = async (ref: string) => {
      const row = await env.DB.prepare("SELECT * FROM media WHERE id = ? AND key_id = ? AND status = 'ready'").bind(ref.replace(/^media:/, ""), reel.key_id).first<MediaRow>();
      if (!row) throw new Error("a picture or song slice of this scene is gone");
      return row;
    };
    const images = await Promise.all(start.images.map(media));
    const audio = start.audio ? await media(start.audio) : null;
    const model = sceneModel(row.model_json, take.scene) ?? await videoModel(env);
    const { prompt, body } = await sceneRequest(env, start.origin, plan, take.scene, images, audio, start.change ?? null, model, text);
    await env.DB.prepare("UPDATE takes SET prompt = ? WHERE reel_id = ? AND scene = ? AND take = 2").bind(prompt, reel.id, take.scene).run();
    const call = await recordCall(env, { accountId: reel.account_id, reelId: reel.id, scene: take.scene, take: 2, model: model.id, sceneSpec: { ...scene, prompt: text }, credits: take.credits, recast: Boolean(plan.recast) });
    const job = await submitVideo(env, body);
    await env.DB.prepare("UPDATE takes SET job_id = ?, poll_url = ? WHERE reel_id = ? AND scene = ? AND take = 2").bind(job.id, job.polling_url ?? null, reel.id, take.scene).run();
    await noteJob(env, call, job.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const again = classifyDecline(message);
    await failTake(env, reel, next, message, isDecline(again) ? again : null);
    await logLadder(env, reel.id, take.scene, { step: "reword", take: 2, declineKind: kind, prompt: text, provider: "openrouter", imageSha256: scene.image ?? null, outcome: isDecline(again) ? "declined" : "failed", at: now() }, scene.image ?? null);
  }
  return true;
}

/** Logs how a reworded take ended. */
async function logReword(env: Env, reelId: string, take: TakeRow, outcome: LadderAttempt["outcome"]): Promise<void> {
  const row = await env.DB.prepare("SELECT r.plan_json, t.decline_kind FROM reels r JOIN takes t ON t.reel_id = r.id AND t.scene = ? AND t.take = 1 WHERE r.id = ?").bind(take.scene, reelId).first<{ plan_json: string; decline_kind: DeclineKind | null }>();
  const image = row ? ((JSON.parse(row.plan_json) as SlopPlan).scenes[take.scene]?.image ?? null) : null;
  await logLadder(env, reelId, take.scene, { step: "reword", take: take.take, declineKind: row?.decline_kind ?? "unknown", prompt: take.prompt || null, provider: "openrouter", imageSha256: image, outcome, at: now() }, image);
}

/** Appends a scene's attempt to the reel's ladder (the rules refuse a repeated step and any image change). */
async function logLadder(env: Env, reelId: string, scene: number, attempt: LadderAttempt, image: string | null): Promise<void> {
  const row = await env.DB.prepare("SELECT ladder_json FROM reels WHERE id = ?").bind(reelId).first<{ ladder_json: string | null }>();
  const all = row?.ladder_json ? (JSON.parse(row.ladder_json) as Record<string, LadderAttempt[]>) : {};
  try {
    all[String(scene)] = recordAttempt(all[String(scene)] ?? [], attempt, image);
  } catch (error) {
    console.error(JSON.stringify({ message: "ladder attempt not logged", reel: reelId, scene, error: String(error) }));
    return;
  }
  await env.DB.prepare("UPDATE reels SET ladder_json = ? WHERE id = ?").bind(JSON.stringify(all), reelId).run();
}

/** The browser asks about a scene's running take (see advanceTake). */
export async function pollScene(env: Env, key: Key, id: string, sceneIndex: number, origin: string) {
  const row = await reelRow(env, key, id);
  const take = await env.DB.prepare("SELECT * FROM takes WHERE reel_id = ? AND scene = ? ORDER BY take DESC LIMIT 1").bind(id, sceneIndex).first<TakeRow>();
  if (!take) throw new HttpError(404, "not_found", `scene ${sceneIndex + 1} has not started`);
  await advanceTake(env, row, take);
  return reelView(env, key, id, origin);
}

/**
 * The scheduled sweep: advances the oldest running takes (a few per run, to stay inside one invocation's
 * subrequests), and closes approved reels whose scenes were never started, refunding those scenes.
 */
export async function sweepReels(env: Env, limit = 5): Promise<{ advanced: number; abandoned: number }> {
  const running = (await env.DB.prepare(
    "SELECT t.*, r.key_id AS r_key_id, r.account_id AS r_account_id, r.title AS r_title FROM takes t JOIN reels r ON r.id = t.reel_id WHERE t.status = 'running' ORDER BY t.created_at LIMIT ?",
  ).bind(limit).all<TakeRow & { r_key_id: string; r_account_id: string | null; r_title: string }>()).results;
  for (const take of running) {
    try {
      await advanceTake(env, { id: take.reel_id, key_id: take.r_key_id, account_id: take.r_account_id, title: take.r_title }, take);
    } catch (error) {
      console.error(JSON.stringify({ message: "sweep could not advance a take", reel: take.reel_id, scene: take.scene, error: String(error) }));
    }
  }
  const before = new Date(Date.now() - ABANDONED_HOURS * 3600_000).toISOString();
  // Only reels with a scene still unstarted: one whose every scene has a take (made but never cut, say) stays
  // approved for good, and picking it again each run would hold back the refunds of the reels behind it.
  const stale = (await env.DB.prepare(
    `SELECT id, account_id, plan_json, model_json, scene_credits_json FROM reels
     WHERE status = 'approved' AND approved_at < ?
       AND json_array_length(scene_credits_json) > (SELECT COUNT(DISTINCT t.scene) FROM takes t WHERE t.reel_id = reels.id)
     ORDER BY approved_at LIMIT ?`,
  ).bind(before, limit).all<ReelRow>()).results;
  let abandoned = 0;
  for (const reel of stale) {
    const shares = JSON.parse(reel.scene_credits_json) as number[];
    const model = reel.model_json ? (JSON.parse(reel.model_json) as { id: string }).id : "none";
    const started = new Set((await env.DB.prepare("SELECT scene FROM takes WHERE reel_id = ?").bind(reel.id).all<{ scene: number }>()).results.map((t) => t.scene));
    for (const [scene, credits] of shares.entries()) {
      if (started.has(scene)) continue;
      // The failed take closes the scene (a start now finds it taken), and the refund lands only with it.
      const statements = [env.DB.prepare("INSERT OR IGNORE INTO takes (reel_id, scene, take, status, model, prompt, credits, error, created_at, finished_at) VALUES (?, ?, 1, 'failed', ?, '', ?, 'never started', ?, ?)").bind(reel.id, scene, model, credits, now(), now())];
      if (reel.account_id) statements.push(refundStatement(env, reel.account_id, credits, `${reel.id}:scene${scene + 1}`, { reelId: reel.id, scene, take: 1 }));
      await env.DB.batch(statements);
      abandoned += 1;
    }
    // Every scene now has a take; a reel whose scenes all failed is closed.
    await env.DB.prepare("UPDATE reels SET status = 'failed', finished_at = ? WHERE id = ? AND status = 'approved' AND NOT EXISTS (SELECT 1 FROM takes WHERE reel_id = ? AND status <> 'failed')").bind(now(), reel.id, reel.id).run();
  }
  // A reel whose every scene was started and failed (each refunded) has nothing to cut: it is closed too.
  await env.DB.prepare(
    `UPDATE reels SET status = 'failed', finished_at = ?1 WHERE status = 'approved' AND approved_at < ?2
       AND json_array_length(scene_credits_json) <= (SELECT COUNT(DISTINCT t.scene) FROM takes t WHERE t.reel_id = reels.id)
       AND NOT EXISTS (SELECT 1 FROM takes t WHERE t.reel_id = reels.id AND t.status <> 'failed')`,
  ).bind(now(), before).run();
  return { advanced: running.length, abandoned };
}

/** The browser's cut of the reel: every scene made or refunded, and the video one of the key's files. */
export async function finish(env: Env, key: Key, id: string, input: unknown, origin: string) {
  const row = await reelRow(env, key, id);
  if (row.status !== "approved") throw new HttpError(409, "not_approved", `reel ${id} is ${row.status}`);
  const given = (input as { video?: unknown })?.video;
  const video = await ownMedia(env, key, typeof given === "string" ? given : "", "video");
  const plan = JSON.parse(row.plan_json) as SlopPlan;
  // Every scene is settled: made, or failed and refunded (its time then holds a neighbour's frame in the cut), with at
  // least one made and none still running.
  const state = await env.DB.prepare(
    `SELECT COUNT(DISTINCT CASE WHEN status = 'succeeded' THEN scene END) AS made,
            COUNT(DISTINCT CASE WHEN status = 'running' THEN scene END) AS running,
            COUNT(DISTINCT scene) AS started
     FROM takes WHERE reel_id = ?`,
  ).bind(id).first<{ made: number; running: number; started: number }>();
  if (!state || state.running > 0 || state.made < 1 || state.started < plan.scenes.length) throw new HttpError(409, "not_ready", "every scene needs its clip (or to have failed and been refunded) before the reel is finished");
  const measured = parseMeasurements((input as { qa?: unknown })?.qa);
  await env.DB.prepare("UPDATE reels SET status = 'succeeded', video_media = ?, finished_at = ? WHERE id = ?").bind(video.id, now(), id).run();
  await recordQa(env, key, id, plan, measured);
  return reelView(env, key, id, origin);
}

export async function reelView(env: Env, key: Key, id: string, origin: string) {
  const row = await reelRow(env, key, id);
  const plan = JSON.parse(row.plan_json) as SlopPlan;
  const shares = JSON.parse(row.scene_credits_json) as number[];
  const takes = (await env.DB.prepare("SELECT * FROM takes WHERE reel_id = ? ORDER BY scene, take").bind(id).all<TakeRow>()).results;
  const linkOf = async (mediaId: string | null) => {
    if (!mediaId) return null;
    const media = await env.DB.prepare("SELECT id, ext FROM media WHERE id = ?").bind(mediaId).first<{ id: string; ext: string }>();
    // Same-origin paths for the page (see mediaView).
    return media ? fileLink(env, "", media) : null;
  };
  const reusedClips = (plan as SlopPlan & { reusedClips?: (string | null)[] }).reusedClips ?? [];
  const scenes = await Promise.all(plan.scenes.map(async (scene, i) => {
    const take = takes.filter((t) => t.scene === i).at(-1);
    // A reused scene shows its clip on the quote, before it has a take here.
    if (reusedClips[i]) return { ...scene, credits: shares[i], model: null, reusedClip: await linkOf(reusedClips[i]), take: take ? { take: take.take, status: take.status, error: take.error, declineKind: take.decline_kind ?? null, clip: await linkOf(take.clip_media) } : null };
    const runs = sceneModel(row.model_json, i) as { id: string; name?: string } | null;
    return { ...scene, credits: shares[i], model: runs ? { id: runs.id, name: runs.name ?? null } : null, take: take ? { take: take.take, status: take.status, error: take.error, declineKind: take.decline_kind ?? null, clip: await linkOf(take.clip_media) } : null };
  }));
  const style = styleById(plan.style);
  const status = row.status === "quoted" && Date.parse(row.quote_expires_at) < Date.now() ? "expired" : row.status;
  return {
    id: row.id, title: row.title, status, credits: row.credits, aspect: plan.aspect, song: plan.song, songStart: plan.songStart ?? null, bpm: plan.bpm ?? null,
    style: style ? { id: style.id, name: style.name } : null, cast: plan.cast ?? [], scenes,
    quoteExpiresAt: status === "quoted" ? row.quote_expires_at : null, createdAt: row.created_at, finishedAt: row.finished_at,
    video: await linkOf(row.video_media),
    qa: qaSummary(await latestQa(env, id)),
    templateId: (await env.DB.prepare("SELECT template_id FROM template_runs WHERE reel_id = ?").bind(id).first<{ template_id: string }>())?.template_id ?? null,
    // What the page needs to cut it: a continuation's source plays first; an edit says which kind it is.
    continues: (plan as { continues?: string }).continues ?? null,
    // Links to the song and the continued video, so the page can cut the reel even when they are no longer among the
    // newest files it lists.
    songUrl: plan.song ? await linkOf(/^media:(med_[0-9a-f]{16})$/.exec(plan.song)?.[1] ?? null) : null,
    continuesUrl: await linkOf(/^media:(med_[0-9a-f]{16})$/.exec((plan as { continues?: string }).continues ?? "")?.[1] ?? null),
    spoken: Boolean((plan as { spoken?: boolean }).spoken),
    continuesSeconds: (plan as { continuesSeconds?: number }).continuesSeconds ?? null,
    edit: plan.recast ? ((plan as { edit?: string }).edit ?? "recast") : (plan as { avatar?: unknown }).avatar ? "avatar" : null,
  };
}

export async function listReels(env: Env, key: Key, origin: string, limit = 20) {
  const rows = await env.DB.prepare("SELECT id FROM reels WHERE key_id = ? ORDER BY created_at DESC LIMIT ?").bind(key.id, limit).all<{ id: string }>();
  return Promise.all(rows.results.map((r) => reelView(env, key, r.id, origin)));
}

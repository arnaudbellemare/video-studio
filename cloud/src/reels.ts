// Reels on the Worker: a plan is quoted (free), a person approves the exact credit (the only spend), then the
// browser starts each scene and asks about it until its clip is in R2. The browser cuts the reel from the
// clips and the song and hands it back. Prompts are compiled with the same code as the Node studio.
import { z } from "zod";
import { castPrompt, MAX_SCENE_REFERENCES, MAX_SCENES, type SceneContext, type SlopPlan, type SlopScene } from "../../server/prompt.ts";
import { type Key, requireRights } from "./auth.ts";
import { balance, creditsForUsd, refundStatement, spendStatement } from "./credits.ts";
import { type Env, HttpError, newId, now } from "./env.ts";
import { deleteMedia, fileLink, type MediaRow, ownMedia, storeMedia } from "./media.ts";
import { checkVideo, downloadVideo, submitVideo, type VideoModel, videoModel } from "./openrouter.ts";
import { styleById } from "./styles.ts";

const MEDIA_REF = /^media:(med_[0-9a-f]{16})$/;
const QUOTE_MINUTES = 30;
const QUOTES_PER_DAY = 100;
/** A take still running this long after it started is given up and refunded (Hailuo takes minutes). */
const TAKE_MAX_MINUTES = 45;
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
    with: z.array(castName).max(MAX_SCENE_REFERENCES).optional(),
    singer: castName.optional(),
    prompt: z.string().trim().min(3).max(600),
    seconds: z.number().int().min(5).max(10),
    lipSync: z.boolean().optional(),
    cut: z.number().min(1).max(10).optional(),
    line: z.string().trim().max(300).optional(),
  }).strict()).min(1).max(MAX_SCENES),
  cast: z.array(z.object({ name: castName, image: ref, kind: z.enum(["character", "place", "prop", "style"]).optional() }).strict()).max(6).optional(),
  songStart: z.number().min(0).optional(),
  bpm: z.number().min(40).max(250).optional(),
  style: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
}).strict();

type ReelRow = { id: string; key_id: string; account_id: string | null; title: string; plan_json: string; model_json: string | null; credits: number; scene_credits_json: string; status: string; video_media: string | null; quote_expires_at: string; created_at: string; approved_at: string | null; finished_at: string | null };
type TakeRow = { reel_id: string; scene: number; take: number; status: string; model: string; job_id: string | null; poll_url: string | null; prompt: string; clip_media: string | null; credits: number; cost_usd: number | null; error: string | null; created_at: string; finished_at: string | null };

/** One scene's price: the model's per-second rate (with a cast, the reference rate and its per-picture fee) times the multiplier. */
export function sceneCredits(env: Env, scene: SlopScene, model: VideoModel): number {
  const cast = scene.with?.length ?? 0;
  const rate = cast ? model.prices.reference ?? model.prices.clip : model.prices.clip;
  const pictures = cast ? cast + (scene.image ? 1 : 0) : 0;
  return creditsForUsd(env, rate * scene.seconds + pictures * (model.prices.referenceImage ?? 0));
}

/** Credits per second of a plain scene (cast scenes add a small per-picture fee), to one decimal. */
export function plainPerSecond(env: Env, model: VideoModel): number {
  return Math.round(((model.prices.clip * Number(env.PRICE_MULTIPLIER) * 100) / Number(env.CENTS_PER_CREDIT)) * 10) / 10;
}

/** Checks a plan against the key's files and the model, and stores it as a quote. Charges nothing. */
export async function quote(env: Env, key: Key, input: unknown, origin: string) {
  const parsed = planSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_plan", parsed.error.issues.map((i) => `${i.path.join(".") || "plan"}: ${i.message}`).join("; "));
  const plan: SlopPlan = { ...parsed.data, song: parsed.data.song ?? null };
  const fail = (message: string): never => { throw new HttpError(400, "invalid_plan", message); };
  if (plan.style && !styleById(plan.style)) fail(`style: ${plan.style} is not one of this studio's styles`);
  if (plan.song) await ownMedia(env, key, plan.song, "audio");
  const names = new Map<string, true>();
  for (const [k, member] of (plan.cast ?? []).entries()) {
    if (names.has(member.name.toLowerCase())) fail(`cast.${k}.name: ${member.name} is listed twice`);
    names.set(member.name.toLowerCase(), true);
    await ownMedia(env, key, member.image, "image");
  }
  for (const [i, scene] of plan.scenes.entries()) {
    const cast = scene.with ?? [];
    if (!scene.image && !cast.length) fail(`scenes.${i}: give the scene a picture, a cast (with), or both`);
    if (scene.image) await ownMedia(env, key, scene.image, "image");
    const unknown = cast.find((n) => !names.has(n.toLowerCase()));
    if (unknown) fail(`scenes.${i}.with: ${unknown} is not in the cast`);
    if (cast.length + (scene.image ? 1 : 0) > MAX_SCENE_REFERENCES) fail(`scenes.${i}: at most ${MAX_SCENE_REFERENCES} references per scene`);
    if (scene.singer && !cast.some((n) => n.toLowerCase() === scene.singer?.toLowerCase())) fail(`scenes.${i}.singer: ${scene.singer} is not in this scene`);
    // Singing goes through the reference model with the scene's song slice, so it needs a song and a cast.
    if (scene.lipSync && !plan.song) fail(`scenes.${i}: a singing scene needs the reel's song`);
    if (scene.lipSync && !cast.length) fail(`scenes.${i}: here a scene sings through its cast; add who sings (with)`);
    if (scene.cut !== undefined && scene.cut > scene.seconds + 0.001) fail(`scenes.${i}.cut: a scene cannot play longer than the ${scene.seconds} s generated`);
  }
  const model = await videoModel(env);
  const prices = plan.scenes.map((scene) => sceneCredits(env, scene, model));
  const id = newId("slp", 20);
  const at = new Date();
  const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM reels WHERE key_id = ? AND created_at > ?").bind(key.id, new Date(at.getTime() - 86_400_000).toISOString()).first<{ n: number }>();
  if ((today?.n ?? 0) >= QUOTES_PER_DAY) throw new HttpError(429, "too_many_quotes", `at most ${QUOTES_PER_DAY} quotes a day`);
  // The quote keeps the model it was priced with: an approved reel always runs on what was approved.
  await env.DB.prepare("INSERT INTO reels (id, key_id, account_id, title, plan_json, model_json, credits, scene_credits_json, status, quote_expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'quoted', ?, ?)")
    .bind(id, key.id, key.accountId, plan.title, JSON.stringify(plan), JSON.stringify({ id: model.id, resolution: model.resolution }), prices.reduce((a, b) => a + b, 0), JSON.stringify(prices), new Date(at.getTime() + QUOTE_MINUTES * 60_000).toISOString(), at.toISOString()).run();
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
  const [spent] = await env.DB.batch([
    spendStatement(env, key.accountId, row.credits, id),
    env.DB.prepare("UPDATE reels SET status = 'approved', approved_at = ? WHERE id = ? AND status = 'quoted' AND EXISTS (SELECT 1 FROM credit_events WHERE reason = 'spend' AND ref = ?)").bind(now(), id, id),
  ]);
  if (spent.meta.changes !== 1) {
    const have = await balance(env, key.accountId);
    throw new HttpError(402, "insufficient_credits", `this needs ${row.credits} credits and the balance is ${have}`, { balance: have, needed: row.credits });
  }
  return { reel: await reelView(env, key, id, origin), balance: await balance(env, key.accountId) };
}

const startSchema = z.object({
  /** "Image 1"… in order: the scene's cast pictures in `with` order (prepared by the browser), then its own picture. */
  images: z.array(ref).min(1).max(MAX_SCENE_REFERENCES),
  /** The scene's slice of the song (WAV): sung when the scene sings, else with the voice filtered out. */
  audio: ref.nullable().optional(),
  change: z.string().trim().max(400).optional(),
}).strict();

/** Starts a scene's clip at the video model. Take 1 of each scene is paid by the approval. */
export async function startScene(env: Env, key: Key, id: string, sceneIndex: number, input: unknown, origin: string) {
  const row = await reelRow(env, key, id);
  if (row.status !== "approved") throw new HttpError(409, "not_approved", `reel ${id} is ${row.status}`);
  const plan = JSON.parse(row.plan_json) as SlopPlan;
  const scene = plan.scenes[sceneIndex];
  if (!scene) throw new HttpError(404, "not_found", `reel ${id} has no scene ${sceneIndex + 1}`);
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const cast = scene.with ?? [];
  const expected = cast.length ? cast.length + (scene.image ? 1 : 0) : 1;
  if (parsed.data.images.length !== expected) throw new HttpError(400, "invalid_request", `scene ${sceneIndex + 1} takes ${expected} picture(s): ${cast.length ? "its cast in order, then its own picture" : "its picture"}`);
  const images: MediaRow[] = [];
  for (const image of parsed.data.images) images.push(await ownMedia(env, key, image, "image"));
  const audio = parsed.data.audio ? await ownMedia(env, key, parsed.data.audio, "audio") : null;
  if (audio && audio.ext !== "wav") throw new HttpError(400, "invalid_request", "the scene's audio must be a WAV slice");
  if (audio && !cast.length) throw new HttpError(400, "invalid_request", "only a scene with a cast hears its song slice");
  if (scene.lipSync && !audio) throw new HttpError(400, "invalid_request", `scene ${sceneIndex + 1} sings: send its song slice`);
  const model = row.model_json ? (JSON.parse(row.model_json) as Pick<VideoModel, "id" | "resolution">) : await videoModel(env);
  const look = styleById(plan.style)?.look ?? null;
  const links = await Promise.all(images.map((image) => fileLink(env, origin, image)));
  let prompt: string;
  let body: Record<string, unknown>;
  if (cast.length) {
    const cuts = plan.scenes.map((s) => s.cut ?? s.seconds);
    const ctx: SceneContext = { index: sceneIndex, count: plan.scenes.length, songFrom: plan.song && plan.songStart !== undefined ? plan.songStart + cuts.slice(0, sceneIndex).reduce((a, b) => a + b, 0) : null, plays: cuts[sceneIndex], audio: audio ? (scene.lipSync ? "sung" : "bed") : null, cues: null, look };
    prompt = castPrompt(plan, scene, parsed.data.change ?? null, ctx);
    body = {
      model: model.id, resolution: model.resolution, generate_audio: false, prompt, duration: scene.seconds, aspect_ratio: plan.aspect,
      input_references: [...links.map((url) => ({ type: "image_url", image_url: { url } })), ...(audio ? [{ type: "audio_url", audio_url: { url: await fileLink(env, origin, audio) } }] : [])],
    };
  } else {
    prompt = [scene.prompt, parsed.data.change ? `Change for this take: ${parsed.data.change}` : null, look ? `Look: ${look}` : null].filter(Boolean).join("\n");
    body = { model: model.id, resolution: model.resolution, generate_audio: false, prompt, duration: scene.seconds, aspect_ratio: plan.aspect, frame_images: [{ type: "image_url", image_url: { url: links[0] }, frame_type: "first_frame" }] };
  }
  const shares = JSON.parse(row.scene_credits_json) as number[];
  // Claim the scene before paying the model: of any number of concurrent starts, exactly one inserts its take
  // and goes on to submit; the others stop here.
  const claim = await env.DB.prepare("INSERT OR IGNORE INTO takes (reel_id, scene, take, status, model, prompt, credits, created_at) VALUES (?, ?, 1, 'running', ?, ?, ?, ?)")
    .bind(id, sceneIndex, model.id, prompt, shares[sceneIndex], now()).run();
  if (claim.meta.changes !== 1) throw new HttpError(409, "already_started", `scene ${sceneIndex + 1} already has its take`);
  let job: Awaited<ReturnType<typeof submitVideo>>;
  try {
    job = await submitVideo(env, body);
  } catch (error) {
    // The model refused or could not be reached: release the claim so the scene can be started again.
    await env.DB.prepare("DELETE FROM takes WHERE reel_id = ? AND scene = ? AND take = 1 AND job_id IS NULL").bind(id, sceneIndex).run();
    throw error;
  }
  await env.DB.prepare("UPDATE takes SET job_id = ?, poll_url = ? WHERE reel_id = ? AND scene = ? AND take = 1").bind(job.id, job.polling_url ?? null, id, sceneIndex).run();
  return reelView(env, key, id, origin);
}

/** Fails a running take and refunds its scene, in one transaction (the refund only lands if the take failed). */
async function failTake(env: Env, reel: Pick<ReelRow, "id" | "account_id">, take: Pick<TakeRow, "scene" | "take" | "credits">, reason: string): Promise<void> {
  const statements = [env.DB.prepare("UPDATE takes SET status = 'failed', error = ?, finished_at = ? WHERE reel_id = ? AND scene = ? AND take = ? AND status = 'running'").bind(reason.slice(0, 1000), now(), reel.id, take.scene, take.take)];
  if (reel.account_id) statements.push(refundStatement(env, reel.account_id, take.credits, `${reel.id}:scene${take.scene + 1}`, { reelId: reel.id, scene: take.scene, take: take.take }));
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
  try {
    const job = await checkVideo(env, { id: take.job_id, poll_url: take.poll_url });
    if (job.status === "completed") {
      const clip = await downloadVideo(env, job);
      const declared = Number(clip.headers.get("content-length") ?? 0);
      const media = await storeMedia(env, reel.key_id, clip.body as ReadableStream, "mp4", "video", `${reel.title.slice(0, 80)} · scene ${take.scene + 1}.mp4`, "take", declared);
      const moved = await env.DB.prepare("UPDATE takes SET status = 'succeeded', clip_media = ?, cost_usd = ?, finished_at = ? WHERE reel_id = ? AND scene = ? AND take = ? AND status = 'running'")
        .bind(media, typeof job.usage?.cost === "number" ? job.usage.cost : null, now(), reel.id, take.scene, take.take).run();
      // Another poll got there first: its copy is the take's clip, this one goes.
      if (moved.meta.changes !== 1) await deleteMedia(env, media);
      return;
    }
    if (["failed", "cancelled", "expired"].includes(job.status)) {
      await failTake(env, reel, take, job.error || `the video job ${job.status}`);
      return;
    }
  } catch (error) {
    if (ageMinutes(take.created_at) <= TAKE_MAX_MINUTES) throw error;
  }
  if (ageMinutes(take.created_at) > TAKE_MAX_MINUTES) await failTake(env, reel, take, `the video job did not finish within ${TAKE_MAX_MINUTES} minutes`);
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
  const stale = (await env.DB.prepare("SELECT id, account_id, plan_json, model_json, scene_credits_json FROM reels WHERE status = 'approved' AND approved_at < ? ORDER BY approved_at LIMIT ?").bind(before, limit).all<ReelRow>()).results;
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
  return { advanced: running.length, abandoned };
}

/** The browser's cut of the reel: every scene must have its clip, and the video must be one of the key's files. */
export async function finish(env: Env, key: Key, id: string, input: unknown, origin: string) {
  const row = await reelRow(env, key, id);
  if (row.status !== "approved") throw new HttpError(409, "not_approved", `reel ${id} is ${row.status}`);
  const video = await ownMedia(env, key, String((input as { video?: unknown })?.video ?? ""), "video");
  const plan = JSON.parse(row.plan_json) as SlopPlan;
  const done = await env.DB.prepare("SELECT COUNT(DISTINCT scene) AS n FROM takes WHERE reel_id = ? AND status = 'succeeded'").bind(id).first<{ n: number }>();
  if ((done?.n ?? 0) < plan.scenes.length) throw new HttpError(409, "not_ready", "every scene needs its clip before the reel is finished");
  await env.DB.prepare("UPDATE reels SET status = 'succeeded', video_media = ?, finished_at = ? WHERE id = ?").bind(video.id, now(), id).run();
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
  const scenes = await Promise.all(plan.scenes.map(async (scene, i) => {
    const take = takes.filter((t) => t.scene === i).at(-1);
    return { ...scene, credits: shares[i], take: take ? { take: take.take, status: take.status, error: take.error, clip: await linkOf(take.clip_media) } : null };
  }));
  const style = styleById(plan.style);
  const status = row.status === "quoted" && Date.parse(row.quote_expires_at) < Date.now() ? "expired" : row.status;
  return {
    id: row.id, title: row.title, status, credits: row.credits, aspect: plan.aspect, song: plan.song, songStart: plan.songStart ?? null, bpm: plan.bpm ?? null,
    style: style ? { id: style.id, name: style.name } : null, cast: plan.cast ?? [], scenes,
    quoteExpiresAt: status === "quoted" ? row.quote_expires_at : null, createdAt: row.created_at, finishedAt: row.finished_at,
    video: await linkOf(row.video_media),
  };
}

export async function listReels(env: Env, key: Key, origin: string, limit = 20) {
  const rows = await env.DB.prepare("SELECT id FROM reels WHERE key_id = ? ORDER BY created_at DESC LIMIT ?").bind(key.id, limit).all<{ id: string }>();
  return Promise.all(rows.results.map((r) => reelView(env, key, r.id, origin)));
}

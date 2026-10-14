// A "recipe" is a video's structure, read once and cached per library video: length, shape, its
// shots (timing, motion, brightness, a still each) and its rhythm (tempo, the drop, whether cuts
// land on bars or beats). plan_from_video turns a recipe plus the user's pictures, cast, song and
// details into a timed plan that re-creates the video's type with new content: nothing from the
// source is put in the reel unless the user asks to reuse its sound.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { analyzeSong, bestWindow, type SongProfile, VOCAL_THRESHOLD } from "../pipeline/beats.ts";
import { run, settings } from "../pipeline/env.ts";
import { ASPECTS, type Aspect, DEFAULT_DURATIONS } from "../pipeline/generate.ts";
import { extractAudio, nearestAspect, readVideo, shotStills } from "../pipeline/videoread.ts";
import type { ApiKey } from "./keys.ts";
import { addMedia, getMedia, resolveMedia } from "./library.ts";
import { type PlanDeps, sceneBuilder, songFile, storyboard } from "./reelplan.ts";
import { type CastMember, MAX_SCENES, type SlopPlan, SlopError } from "./slop.ts";

const MEDIA_REF = /^media:(med_[0-9a-f]{16})$/;
/** Shorter shots are merged into a neighbour: every generated clip is at least 5 s, so very fast cutting costs a lot for little. */
const MIN_SCENE = 1.5;

export type RecipeShot = { index: number; start: number; end: number; length: number; motion: number; brightness: number };
export type Recipe = {
  video: string;
  duration: number;
  width: number;
  height: number;
  aspect: Aspect;
  fps: number;
  shots: RecipeShot[];
  /** The source's own sound, when it has one: tempo, the drop, and how its cuts sit on the music. */
  audio: { bpm: number; drop: number | null; rhythm: "bar" | "beat" | "free"; onBar: number; onBeat: number } | null;
};

const round = (t: number) => Math.round(t * 1000) / 1000;

function videoFile(deps: PlanDeps, key: ApiKey, ref: string): { id: string; file: string; name: string } {
  const m = MEDIA_REF.exec(ref);
  const item = m ? getMedia(deps.slop.deps.db, key.id, m[1]) : null;
  const file = item?.kind === "video" ? resolveMedia(deps.slop.deps.db, deps.dataDir, key.id, ref) : null;
  if (!item || !file) throw new SlopError(400, "invalid_request", `${ref} is not one of your videos`);
  return { id: item.id, file, name: item.name };
}

const recipeDir = (deps: PlanDeps, mediaId: string) => path.join(deps.dataDir, "recipes", mediaId);

/** Reads (or loads the cached) recipe of one of the key's videos. */
export async function recipeFor(deps: PlanDeps, key: ApiKey, ref: string): Promise<Recipe> {
  const video = videoFile(deps, key, ref);
  const dir = recipeDir(deps, video.id);
  const cached = path.join(dir, "recipe.json");
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, "utf8")) as Recipe;
  mkdirSync(dir, { recursive: true });
  const read = await readVideo(video.file);
  await shotStills(video.file, read.shots, dir);
  let audio: Recipe["audio"] = null;
  if (read.hasAudio) {
    const wav = path.join(dir, "sound.wav");
    await extractAudio(video.file, wav);
    const profile = await analyzeSong(wav).catch(() => null);
    if (profile) audio = { bpm: profile.grid.bpm, drop: profile.drop === null ? null : round(profile.drop), ...cutRhythm(profile, read.shots.slice(1).map((s) => s.start)) };
  }
  const recipe: Recipe = {
    video: `media:${video.id}`,
    duration: read.duration,
    width: read.width,
    height: read.height,
    aspect: nearestAspect(read.width, read.height),
    fps: Math.round(read.fps * 100) / 100,
    shots: read.shots.map((s, index) => ({ index, start: s.start, end: s.end, length: round(s.end - s.start), motion: s.motion, brightness: s.brightness })),
    audio,
  };
  writeFileSync(cached, JSON.stringify(recipe));
  return recipe;
}

/** How a video's cuts sit on its own music: on bar lines, on beats, or free. */
function cutRhythm(profile: SongProfile, cuts: number[]): { rhythm: "bar" | "beat" | "free"; onBar: number; onBeat: number } {
  if (!cuts.length) return { rhythm: "free", onBar: 0, onBeat: 0 };
  const near = (t: number, grid: number[], tol: number) => grid.some((g) => Math.abs(g - t) <= tol);
  const onBar = cuts.filter((t) => near(t, profile.grid.downbeats, 0.08)).length / cuts.length;
  const onBeat = cuts.filter((t) => near(t, profile.grid.beats, 0.08)).length / cuts.length;
  return { rhythm: onBar >= 0.6 ? "bar" : onBeat >= 0.6 ? "beat" : "free", onBar: Math.round(onBar * 100) / 100, onBeat: Math.round(onBeat * 100) / 100 };
}

/** The recipe's shot stills tiled in order, for a person or a model to see what the source does. */
export async function sourceSheet(deps: PlanDeps, recipe: Recipe): Promise<string> {
  const dir = recipeDir(deps, (MEDIA_REF.exec(recipe.video) as RegExpExecArray)[1]);
  const work = await mkdtemp(path.join(os.tmpdir(), "sheet-"));
  try {
    const shown = recipe.shots.slice(0, 16);
    const cols = Math.min(4, shown.length), rows = Math.ceil(shown.length / cols);
    const size = recipe.aspect === "9:16" ? "180:320" : recipe.aspect === "16:9" ? "320:180" : "240:240";
    for (const shot of shown) copyFileSync(path.join(dir, `shot-${shot.index}.jpg`), path.join(work, `s-${String(shot.index).padStart(2, "0")}.jpg`));
    const out = path.join(work, "sheet.jpg");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-framerate", "1", "-i", path.join(work, "s-%02d.jpg"), "-vf", `scale=${size}:force_original_aspect_ratio=decrease,pad=${size}:(ow-iw)/2:(oh-ih)/2:color=0x111317,tile=${cols}x${rows}:padding=6:margin=6:color=0x111317`, "-frames:v", "1", "-q:v", "4", out]);
    return readFileSync(out).toString("base64");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** The file behind a signed recipe link id (`med_….shot-3`). */
export function recipeFile(dataDir: string, id: string): { file: string; type: string; name: string } | null {
  const m = /^(med_[0-9a-f]{16})\.shot-(\d{1,3})$/.exec(id);
  if (!m) return null;
  const file = path.join(dataDir, "recipes", m[1], `shot-${m[2]}.jpg`);
  return existsSync(file) ? { file, type: "image/jpeg", name: `${m[1]}-shot-${m[2]}.jpg` } : null;
}

/**
 * The source's shots turned into scene lengths a reel can make: shots shorter than MIN_SCENE
 * merge into a neighbour, at most MAX_SCENES remain (the shortest neighbours merge first), and a
 * take longer than the longest clip is split.
 */
export function sceneLengths(shots: { start: number; end: number; motion: number; brightness: number }[], longest: number) {
  type Part = { start: number; end: number; motion: number; brightness: number };
  const len = (p: Part) => p.end - p.start;
  const merge = (a: Part, b: Part): Part => ({ start: a.start, end: b.end, motion: (a.motion * len(a) + b.motion * len(b)) / (len(a) + len(b)), brightness: (a.brightness * len(a) + b.brightness * len(b)) / (len(a) + len(b)) });
  let parts: Part[] = shots.map((s) => ({ ...s }));
  for (let i = 0; i < parts.length && parts.length > 1;) {
    if (len(parts[i]) >= MIN_SCENE) { i += 1; continue; }
    const j = i === 0 ? 1 : i === parts.length - 1 ? i - 1 : len(parts[i - 1]) <= len(parts[i + 1]) ? i - 1 : i + 1;
    const [a, b] = j < i ? [j, i] : [i, j];
    parts.splice(a, 2, merge(parts[a], parts[b]));
    i = Math.max(0, a);
  }
  const split: Part[] = [];
  for (const p of parts) {
    const pieces = Math.ceil(len(p) / longest - 1e-9);
    for (let k = 0; k < pieces; k += 1) split.push({ ...p, start: p.start + (len(p) * k) / pieces, end: p.start + (len(p) * (k + 1)) / pieces });
  }
  parts = split;
  while (parts.length > MAX_SCENES) {
    let best = 0;
    for (let k = 1; k < parts.length - 1; k += 1) if (len(parts[k]) + len(parts[k + 1]) < len(parts[best]) + len(parts[best + 1]) && len(parts[k]) + len(parts[k + 1]) <= longest) best = k;
    if (len(parts[best]) + len(parts[best + 1]) > longest) break;
    parts.splice(best, 2, merge(parts[best], parts[best + 1]));
  }
  return parts.map((p) => ({ ...p, start: round(p.start), end: round(p.end) }));
}

/** A starter direction for a re-created shot, from where it sits and how it moves and looks. */
export function describeShot(position: "first" | "middle" | "last", index: number, motion: number, brightness: number, length: number): string {
  const where = position === "first" ? "Opening shot" : position === "last" ? "Final shot" : `Shot ${index + 1}`;
  const move = motion >= 0.35 ? "fast, energetic movement with a moving camera" : motion >= 0.12 ? "steady movement, the camera gently following the subject" : "an almost still frame with a slow push-in on the subject";
  const light = brightness <= 0.25 ? ", dark and moody light" : brightness >= 0.65 ? ", bright high-key light" : "";
  return `${where}${length < 2 ? ", a quick cut" : ""}: ${move}${light}.`;
}

const fromVideoInput = z.object({
  video: z.string().regex(MEDIA_REF),
  pictures: z.array(z.string().regex(MEDIA_REF)).max(MAX_SCENES).optional(),
  cast: z.array(z.object({ name: z.string().trim().min(1).max(40), image: z.string().regex(MEDIA_REF), kind: z.enum(["character", "place", "prop", "style"]).optional() }).strict()).max(6).optional(),
  song: z.string().regex(MEDIA_REF).nullable().optional(),
  useSourceAudio: z.boolean().optional(),
  details: z.string().trim().max(300).optional(),
  aspect: z.enum(ASPECTS as [Aspect, ...Aspect[]]).optional(),
  title: z.string().trim().min(1).max(80).optional(),
}).strict();

export type VideoPlan = {
  plan: SlopPlan;
  credits: number;
  recipe: Omit<Recipe, "shots"> & { shots: (RecipeShot & { stillUrl: string })[] };
  /** How the reel is timed: the source's own shot lengths, or re-cut onto the user's song. */
  timing: "source" | "song-bars" | "song-beats";
  storyboardJpegBase64: string;
  sourceSheetJpegBase64: string;
};

/** Recipe + the user's pictures/cast/song/details -> a timed plan that re-creates the video's type. */
export async function planFromVideo(deps: PlanDeps & { signedUrl: (kind: "recipe", id: string) => string }, key: ApiKey, input: unknown): Promise<VideoPlan> {
  const parsed = fromVideoInput.safeParse(input);
  if (!parsed.success) throw new SlopError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".") || "plan"}: ${i.message}`).join("; "));
  const { video, pictures = [], cast = [], details = "", useSourceAudio = false } = parsed.data;
  if (!pictures.length && !cast.length) throw new SlopError(400, "invalid_request", "give pictures, a cast, or both: the reel re-creates the video with them");
  for (const ref of [...pictures, ...cast.map((c) => c.image)]) {
    if (getMedia(deps.slop.deps.db, key.id, (MEDIA_REF.exec(ref) as RegExpExecArray)[1])?.kind !== "image") throw new SlopError(400, "invalid_request", `${ref} is not one of your pictures`);
  }
  if (parsed.data.song && useSourceAudio) throw new SlopError(400, "invalid_request", "use either your song or the video's own sound, not both");
  const recipe = await recipeFor(deps, key, video);
  const durations = deps.slop.deps.provider?.durations ?? DEFAULT_DURATIONS;
  const longest = Math.max(...durations);
  const parts = sceneLengths(recipe.shots, longest);

  // Timing: the source's own lengths (silent, or with its sound), or snapped onto the user's song.
  let song: string | null = null, songStart: number | undefined, bpm: number | undefined, profile: SongProfile | null = null;
  let cuts = parts.map((p) => round(p.end - p.start));
  let timing: VideoPlan["timing"] = "source";
  if (parsed.data.song) {
    song = parsed.data.song;
    profile = await analyzeSong(songFile(deps, key, song));
    songStart = 0;
    if (profile) {
      const window = bestWindow(profile, recipe.duration);
      songStart = round(window.start);
      bpm = profile.grid.bpm;
      // Keep the source's rhythm: cuts that sat on bars go to the song's bar lines, others to its beats.
      const onBars = recipe.audio?.rhythm === "bar" || (!recipe.audio && profile.grid.downbeats.length > 1);
      const grid = (onBars ? profile.grid.downbeats : profile.grid.beats).map((t) => t - window.start).filter((t) => t > 0);
      timing = onBars ? "song-bars" : "song-beats";
      let cursor = 0;
      cuts = parts.map((p, i) => {
        const target = p.end - parts[0].start;
        const last = i === parts.length - 1;
        // Nearest grid line to where the source cut, never shorter than 1 s nor longer than a clip.
        const options = grid.filter((t) => t - cursor >= 1 && t - cursor <= longest);
        const end = last && !options.length ? cursor + Math.min(longest, p.end - p.start) : options.reduce((best, t) => (Math.abs(t - target) < Math.abs(best - target) ? t : best), options[0] ?? cursor + Math.min(longest, p.end - p.start));
        const length = round(end - cursor);
        cursor = end;
        return length;
      });
    }
  } else if (useSourceAudio) {
    if (!recipe.audio && !existsSync(path.join(recipeDir(deps, (MEDIA_REF.exec(video) as RegExpExecArray)[1]), "sound.wav"))) throw new SlopError(400, "invalid_request", "this video has no sound to reuse");
    // The user says they own the source; its sound becomes the reel's song, in sync with the source's cuts.
    const wav = path.join(recipeDir(deps, (MEDIA_REF.exec(video) as RegExpExecArray)[1]), "sound.wav");
    const name = getMedia(deps.slop.deps.db, key.id, (MEDIA_REF.exec(video) as RegExpExecArray)[1])?.name ?? "video";
    // Added to the library once per video; planning again reuses it.
    const existing = deps.slop.deps.db.prepare("SELECT id FROM media WHERE key_id = ? AND source = ? ORDER BY created_at LIMIT 1").get(key.id, `recipe-sound:${video}`) as { id: string } | undefined;
    song = existing ? `media:${existing.id}` : addMedia(deps.slop.deps.db, deps.dataDir, key.id, `recipe-sound:${video}`, wav, `${name.replace(/\.[^.]+$/, "")} (sound).wav`).ref;
    songStart = round(parts[0].start);
    bpm = recipe.audio?.bpm;
  }

  const build = sceneBuilder(pictures, cast as CastMember[], details);
  let at = songStart ?? 0;
  const scenes = parts.map((p, i) => {
    const cut = cuts[i];
    const seconds = durations.filter((d) => d >= cut - 0.001).sort((a, b) => a - b)[0] ?? longest;
    const bars = profile ? profile.bars.filter((b) => b.end > at && b.start < at + cut) : [];
    const vocal = bars.length ? bars.reduce((a, b) => a + b.vocal, 0) / bars.length >= VOCAL_THRESHOLD : false;
    at += cut;
    const position = i === 0 ? "first" : i === parts.length - 1 ? "last" : "middle";
    return build(i, seconds, describeShot(position, i, p.motion, p.brightness, cut), vocal, cut);
  });
  const name = getMedia(deps.slop.deps.db, key.id, (MEDIA_REF.exec(video) as RegExpExecArray)[1])?.name ?? "video";
  const plan: SlopPlan = {
    title: parsed.data.title ?? `Like ${name.replace(/\.[^.]+$/, "")}`.slice(0, 80),
    aspect: parsed.data.aspect ?? recipe.aspect,
    song,
    scenes,
    ...(cast.length ? { cast: cast as CastMember[] } : {}),
    ...(song ? { songStart: songStart ?? 0 } : {}),
    ...(bpm ? { bpm } : {}),
  };
  const mediaId = (MEDIA_REF.exec(video) as RegExpExecArray)[1];
  return {
    plan,
    credits: plan.scenes.reduce((sum, sc) => sum + sc.seconds, 0) * deps.slop.deps.credits.perSecond,
    recipe: { ...recipe, shots: recipe.shots.map((s) => ({ ...s, stillUrl: deps.signedUrl("recipe", `${mediaId}.shot-${s.index}`) })) },
    timing,
    storyboardJpegBase64: await storyboard(deps, key, plan),
    sourceSheetJpegBase64: await sourceSheet(deps, recipe),
  };
}

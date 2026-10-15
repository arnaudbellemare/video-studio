// Free planning for slop reels: read the song (tempo, bars, energy, likely vocals, the drop,
// the best window) and turn pictures + song + length + vibe into a timed plan that quote_reel
// accepts as is. Prompts are starters written from each scene's shot role; the agent or the
// customer rewrites them. Nothing here generates video or spends credit.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { analyzeSong, bestWindow, pacedScenes, type ShotRole, type SongProfile, VOCAL_THRESHOLD } from "../pipeline/beats.ts";
import { run, settings } from "../pipeline/env.ts";
import { sungLine } from "../pipeline/lyrics.ts";
import { cachedLyrics, lyricsFor } from "./lyrics.ts";
import { ASPECTS, type Aspect, prepareStill, DEFAULT_DURATIONS, type VideoProvider } from "../pipeline/generate.ts";
import type { ApiKey } from "./keys.ts";
import { getMedia, resolveMedia } from "./library.ts";
import { type CastMember, MAX_SCENE_REFERENCES, MAX_SCENES, type SlopJobs, type SlopPlan, SlopError } from "./slop.ts";

const MEDIA_REF = /^media:(med_[0-9a-f]{16})$/;

/** Starter camera direction per shot role (the vibe is appended). */
const DIRECTION: Record<ShotRole, string> = {
  hook: "Open mid-action: a fast push-in on the subject, already moving to the beat.",
  establish: "Wide establishing shot with a slow push-in as the scene comes alive.",
  build: "Tension builds: a slow orbit around the subject, light flickering, everything about to happen.",
  peak: "Handheld close-up, energetic movement, the camera punching in on the beat.",
  breathe: "A slow drift in soft light; the subject pauses and takes it in.",
  drop: "Everything bursts into motion on the drop: a whip-pan into the subject.",
  payoff: "Pull back to a wide shot as the moment lands, ending on a strong pose.",
};

const planInput = z.object({
  pictures: z.array(z.string().regex(MEDIA_REF)).max(MAX_SCENES).optional(),
  cast: z.array(z.object({
    name: z.string().trim().min(1).max(40),
    image: z.string().regex(MEDIA_REF),
    kind: z.enum(["character", "place", "prop", "style"]).optional(),
  }).strict()).max(6).optional(),
  song: z.string().regex(MEDIA_REF).nullable().optional(),
  seconds: z.number().min(5).max(60).optional(),
  aspect: z.enum(ASPECTS as [Aspect, ...Aspect[]]).optional(),
  vibe: z.string().trim().max(300).optional(),
  pace: z.enum(["calm", "music", "hype"]).optional(),
  title: z.string().trim().min(1).max(80).optional(),
  style: z.string().regex(/^[a-z0-9-]{1,40}$/).nullable().optional(),
}).strict();

export type SongSummary = {
  bpm: number;
  duration: number;
  drop: number | null;
  window: { start: number; end: number; hooksOnDrop: boolean } | null;
  bars: { start: number; end: number; energy: number; vocal: boolean }[];
  sections: { start: number; end: number; kind: "calm" | "build" | "high"; vocal: boolean }[];
};

/** Runs of bars with the same energy band and vocal state, for a readable overview of the song. */
function sections(profile: SongProfile): SongSummary["sections"] {
  const kind = (e: number) => (e >= 0.66 ? "high" : e < 0.4 ? "calm" : "build") as "calm" | "build" | "high";
  const out: SongSummary["sections"] = [];
  for (const bar of profile.bars) {
    const k = kind(bar.energy), v = bar.vocal >= VOCAL_THRESHOLD;
    const last = out[out.length - 1];
    if (last && last.kind === k && last.vocal === v) last.end = bar.end;
    else out.push({ start: bar.start, end: bar.end, kind: k, vocal: v });
  }
  return out.map((s) => ({ ...s, start: round(s.start), end: round(s.end) }));
}

const round = (t: number) => Math.round(t * 1000) / 1000;

function summary(profile: SongProfile, seconds?: number): SongSummary {
  const window = seconds ? bestWindow(profile, seconds) : null;
  return {
    bpm: profile.grid.bpm,
    duration: round(profile.duration),
    drop: profile.drop === null ? null : round(profile.drop),
    window: window && { start: round(window.start), end: round(window.end), hooksOnDrop: window.hooksOnDrop },
    bars: profile.bars.map((b) => ({ start: round(b.start), end: round(b.end), energy: b.energy, vocal: b.vocal >= VOCAL_THRESHOLD })),
    sections: sections(profile),
  };
}

export type PlanDeps = { slop: SlopJobs; dataDir: string };

/** Who can sing on this server: a lone picture needs a lip-sync model; a cast needs a reference model that takes audio. */
export type Singing = { picture: boolean; cast: boolean };
export function singingOn(provider: VideoProvider | null, publicLinks = true): Singing {
  // With no video model a plan is only quoted, and quotes allow both.
  if (!provider) return { picture: true, cast: true };
  const audioReachesModel = !provider.referenceAudioNeedsLinks || publicLinks;
  return { picture: Boolean(provider.lipSync), cast: Boolean(provider.reference) && provider.referenceAudio !== false && audioReachesModel };
}

/**
 * Builds plan scenes from pictures and/or a cast: each scene takes the next picture (start frame,
 * or with a cast its setting), the cast that fits in the free reference budget, a singer for
 * singing scenes, and a starter prompt from `direction` with the names in place of "the subject".
 * Singing is only suggested where `singing` says this server can do it, so the plan always quotes.
 */
export function sceneBuilder(pictures: string[], cast: CastMember[], vibe: string, singing: Singing = { picture: true, cast: true }) {
  // Characters first, styles last, so the people are always in.
  const named = cast.filter((c) => (c.kind ?? "character") !== "style").concat(cast.filter((c) => c.kind === "style"));
  const singer = cast.find((c) => (c.kind ?? "character") === "character")?.name;
  const castFor = () => named.slice(0, MAX_SCENE_REFERENCES - (pictures.length ? 1 : 0)).map((c) => c.name);
  const who = (names: string[]) => {
    const people = names.filter((n) => (cast.find((c) => c.name === n)?.kind ?? "character") === "character");
    return people.length ? (people.length === 1 ? people[0] : `${people.slice(0, -1).join(", ")} and ${people[people.length - 1]}`) : "the subject";
  };
  return (i: number, seconds: number, direction: string, lipSync: boolean, cut?: number) => {
    const names = cast.length ? castFor() : [];
    const sings = lipSync && (names.length ? Boolean(singer) && singing.cast : pictures.length > 0 && singing.picture);
    const base = sings ? "Close-up of the subject singing straight to the camera." : direction;
    const namedDirection = base.replaceAll("the subject", who(names));
    // Directions that never mention the subject still say who is in frame, so the names bind.
    const framed = names.length && !namedDirection.includes(who(names)) ? `${who(names)} in frame. ${namedDirection}` : namedDirection;
    return {
      ...(pictures.length ? { image: pictures[i % pictures.length] } : {}),
      ...(names.length ? { with: names } : {}),
      ...(sings && names.length && singer ? { singer } : {}),
      prompt: `${framed} ${vibe}`.trim().slice(0, 600),
      seconds,
      ...(cut === undefined ? {} : { cut }),
      ...(sings ? { lipSync: true } : {}),
    };
  };
}

export function songFile(deps: PlanDeps, key: ApiKey, ref: string): string {
  const m = MEDIA_REF.exec(ref);
  const item = m ? getMedia(deps.slop.deps.db, key.id, m[1]) : null;
  const file = item?.kind === "audio" ? resolveMedia(deps.slop.deps.db, deps.dataDir, key.id, ref) : null;
  if (!file) throw new SlopError(400, "invalid_request", `${ref} is not one of your songs`);
  return file;
}

/** The song bar by bar: tempo, energy, likely vocals, the drop, and (with `seconds`) the best window. */
export async function songOverview(deps: PlanDeps, key: ApiKey, input: unknown): Promise<SongSummary> {
  const parsed = z.object({ song: z.string().regex(MEDIA_REF), seconds: z.number().min(5).max(60).optional() }).strict().safeParse(input);
  if (!parsed.success) throw new SlopError(400, "invalid_request", "body must be { song: media:…, seconds? }");
  const profile = await analyzeSong(songFile(deps, key, parsed.data.song));
  if (!profile) throw new SlopError(422, "no_beat", "this song has no steady beat to cut to; plan_reel will keep whole clips");
  return summary(profile, parsed.data.seconds);
}

export type ReelPlan = {
  plan: SlopPlan;
  credits: number;
  scenes: { role: ShotRole | "scene"; start: number | null; cut: number | null; seconds: number; energy: number | null; vocal: boolean }[];
  /** `lyrics`: whether sung words timed the cuts ("used"), are being transcribed for next time, or this server cannot. */
  song: (SongSummary & { lyrics?: "used" | "transcribing" | "unavailable" }) | null;
  /** The scenes' stills in order, tiled, as a JPEG. */
  storyboardJpegBase64: string;
};

/** Pictures + optional song + length + vibe -> a timed plan ready for quote_reel. */
export async function planReel(deps: PlanDeps, key: ApiKey, input: unknown): Promise<ReelPlan> {
  const parsed = planInput.safeParse(input);
  if (!parsed.success) throw new SlopError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".") || "plan"}: ${i.message}`).join("; "));
  const { pictures = [], cast = [], song = null, seconds = 15, aspect = "9:16", vibe = "" } = parsed.data;
  // A style sets the look of every scene and, unless a pace is asked for, the pacing it suits.
  const style = parsed.data.style ? (deps.slop.deps.styles ?? []).find((s) => s.id === parsed.data.style) : null;
  if (parsed.data.style && !style) throw new SlopError(400, "invalid_request", `style: ${parsed.data.style} is not one of this studio's styles`);
  const pace = parsed.data.pace ?? style?.pace ?? "music";
  if (!pictures.length && !cast.length) throw new SlopError(400, "invalid_request", "give pictures, a cast, or both");
  for (const ref of [...pictures, ...cast.map((c) => c.image)]) {
    const item = getMedia(deps.slop.deps.db, key.id, (MEDIA_REF.exec(ref) as RegExpExecArray)[1]);
    if (!item || item.kind !== "image") throw new SlopError(400, "invalid_request", `${ref} is not one of your pictures`);
  }
  const durations = deps.slop.deps.provider?.durations ?? DEFAULT_DURATIONS;
  const build = sceneBuilder(pictures, cast as CastMember[], vibe, singingOn(deps.slop.deps.provider, deps.slop.deps.publicLinks));
  const sceneFor = (i: number, seconds: number, role: ShotRole | "scene", lipSync: boolean, cut?: number) =>
    build(i, seconds, role === "scene" ? "A lively shot of the subject, the camera moving with the music." : DIRECTION[role], lipSync, cut);
  const profile = song ? await analyzeSong(songFile(deps, key, song)) : null;
  // Lyrics are used when already transcribed (planning never waits); otherwise transcription starts for next time.
  const songId = song ? (MEDIA_REF.exec(song) as RegExpExecArray)[1] : null;
  const words = songId ? cachedLyrics(deps.dataDir, songId) : null;
  if (song && songId && !words) void lyricsFor(deps.dataDir, songId, songFile(deps, key, song)).catch(() => null);
  let plan: SlopPlan;
  let scenes: ReelPlan["scenes"];
  if (profile) {
    const window = bestWindow(profile, seconds);
    const paced = pacedScenes(profile, window, pace, durations, words ?? undefined).slice(0, MAX_SCENES);
    scenes = paced.map((s) => ({ role: s.role, start: round(s.start), cut: s.cut, seconds: s.seconds, energy: s.energy, vocal: s.lipSync }));
    plan = {
      title: parsed.data.title ?? "My reel",
      aspect,
      song,
      songStart: round(window.start),
      bpm: profile.grid.bpm,
      // Each scene carries the words sung while it plays, so its prompt can act them out.
      scenes: paced.map((s, i) => {
        const line = words ? sungLine(words, s.start, s.cut) : null;
        return { ...sceneFor(i, s.seconds, s.role, s.lipSync, s.cut), ...(line ? { line } : {}) };
      }),
      ...(cast.length ? { cast } : {}),
      ...(style ? { style: style.id } : {}),
    };
  } else {
    // No song, or no steady beat: even scenes that add up to about the length asked (about 6 s each,
    // each the shortest clip covering its share), opening, peaking and landing like a beat-cut reel.
    const count = Math.max(1, Math.min(MAX_SCENES, Math.round(seconds / 6)));
    const each = durations.find((d) => d >= seconds / count - 0.001) ?? durations[durations.length - 1];
    const roles: ShotRole[] = Array.from({ length: count }, (_, i) => (count === 1 ? "hook" : i === 0 ? "establish" : i === count - 1 ? "payoff" : i % 2 ? "peak" : "build"));
    scenes = roles.map((role) => ({ role, start: null, cut: null, seconds: each, energy: null, vocal: false }));
    plan = { title: parsed.data.title ?? "My reel", aspect, song, scenes: roles.map((role, i) => sceneFor(i, each, role, false)), ...(cast.length ? { cast } : {}), ...(style ? { style: style.id } : {}) };
  }
  return {
    plan,
    credits: deps.slop.price(plan),
    scenes,
    song: profile ? { ...summary(profile, seconds), lyrics: words ? "used" : settings().asrBin ? "transcribing" : "unavailable" } : null,
    storyboardJpegBase64: await storyboard(deps, key, plan),
  };
}

/** The scenes' stills, cropped to the reel's shape and tiled four across. */
export async function storyboard(deps: PlanDeps, key: ApiKey, plan: SlopPlan): Promise<string> {
  const work = await mkdtemp(path.join(os.tmpdir(), "storyboard-"));
  try {
    for (const [i, scene] of plan.scenes.entries()) {
      const ref = scene.image ?? (plan.cast ?? []).find((c) => c.name === scene.with?.[0])?.image as string;
      const file = resolveMedia(deps.slop.deps.db, deps.dataDir, key.id, ref) as string;
      await prepareStill(file, plan.aspect, path.join(work, `s-${String(i).padStart(2, "0")}.jpg`));
    }
    const cols = Math.min(4, plan.scenes.length), rows = Math.ceil(plan.scenes.length / cols);
    const size = plan.aspect === "9:16" ? "180:320" : plan.aspect === "16:9" ? "320:180" : "240:240";
    const out = path.join(work, "storyboard.jpg");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-framerate", "1", "-i", path.join(work, "s-%02d.jpg"), "-vf", `scale=${size},tile=${cols}x${rows}:padding=6:margin=6:color=0x111317`, "-frames:v", "1", "-q:v", "4", out]);
    return (await readFile(out)).toString("base64");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

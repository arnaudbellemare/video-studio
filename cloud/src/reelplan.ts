// Free planning for reels on the Worker, ported from the Node studio's server/reelplan.ts: pictures and/or a
// cast + a song + a length + a vibe become a timed plan that POST /v1/reels/quote accepts as is. With a song,
// the plan works from the song's stored analysis (sent by the browser, see songs.ts): the best window opening on
// the drop, scenes cut on its bar lines and paced by energy, a starter prompt per scene from its shot role, and
// singing suggested where a voice is. Not ported: sung lines (no lyrics transcription here) and the storyboard
// image (no still preparation here). Nothing here generates video or spends credit.
import { z } from "zod";
import { bestWindow, pacedScenes, type ShotRole, type SongProfile, VOCAL_THRESHOLD } from "../../pipeline/beats-core.ts";
import { type CastMember, MAX_SCENES, type SlopPlan, type SlopScene } from "../../server/prompt.ts";
import { REF_ROLES, SCENE_REFERENCES } from "./refs.ts";
import { readyWords, sceneLines } from "./lyrics.ts";
import type { Key } from "./auth.ts";
import { type Env, HttpError } from "./env.ts";
import { ownMedia } from "./media.ts";
import { videoModel } from "./openrouter.ts";
import { castName, sceneCredits } from "./reels.ts";
import { findAnalysis } from "./songs.ts";
import { styleById } from "./styles.ts";

/** The clip lengths the video model makes (and POST /v1/reels/quote accepts). */
export const DURATIONS = [5, 6, 7, 8, 9, 10] as const;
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

export const planInput = z.object({
  pictures: z.array(z.string().regex(MEDIA_REF)).max(MAX_SCENES).optional(),
  cast: z.array(z.object({
    name: castName,
    image: z.string().regex(MEDIA_REF),
    kind: z.enum(REF_ROLES).optional(),
  }).strict()).max(24).optional(),
  song: z.string().regex(MEDIA_REF).nullable().optional(),
  seconds: z.number().min(5).max(60).optional(),
  aspect: z.enum(["9:16", "16:9", "1:1"]).optional(),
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

const round = (t: number) => Math.round(t * 1000) / 1000;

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

/**
 * Builds plan scenes from pictures and/or a cast: each scene takes the next picture (start frame, or with a
 * cast its setting), the cast that fits in the free reference budget, a singer for singing scenes, and a starter
 * prompt from `direction` with the names in place of "the subject". On the Worker a scene sings only through
 * its cast (a lone picture has no lip-sync model here), so singing is suggested only where a cast can sing.
 */
function sceneBuilder(pictures: string[], cast: CastMember[], vibe: string) {
  // Characters first, styles last, so the people are always in.
  const named = cast.filter((c) => (c.kind ?? "character") !== "style").concat(cast.filter((c) => c.kind === "style"));
  const singer = cast.find((c) => (c.kind ?? "character") === "character")?.name;
  const castFor = () => named.slice(0, SCENE_REFERENCES - (pictures.length ? 1 : 0)).map((c) => c.name);
  const who = (names: string[]) => {
    const people = names.filter((n) => (cast.find((c) => c.name === n)?.kind ?? "character") === "character");
    return people.length ? (people.length === 1 ? people[0] : `${people.slice(0, -1).join(", ")} and ${people[people.length - 1]}`) : "the subject";
  };
  return (i: number, seconds: number, direction: string, lipSync: boolean, cut?: number): SlopScene => {
    const names = cast.length ? castFor() : [];
    const sings = lipSync && names.length > 0 && Boolean(singer) && names.includes(singer as string);
    const base = sings ? "Close-up of the subject singing straight to the camera." : direction;
    const namedDirection = base.replaceAll("the subject", who(names));
    // Directions that never mention the subject still say who is in frame, so the names bind.
    const framed = names.length && !namedDirection.includes(who(names)) ? `${who(names)} in frame. ${namedDirection}` : namedDirection;
    return {
      ...(pictures.length ? { image: pictures[i % pictures.length] } : {}),
      ...(names.length ? { with: names } : {}),
      ...(sings && singer ? { singer } : {}),
      prompt: `${framed} ${vibe}`.trim().slice(0, 600),
      seconds,
      ...(cut === undefined ? {} : { cut }),
      ...(sings ? { lipSync: true } : {}),
    };
  };
}

export type ReelPlan = {
  plan: SlopPlan;
  credits: number;
  scenes: { role: ShotRole | "scene"; start: number | null; cut: number | null; seconds: number; energy: number | null; vocal: boolean }[];
  /** `lyrics`: "ready" when the song's words were found (each scene then carries its sung `line`), else "none". */
  song: (SongSummary & { lyrics: "ready" | "none" }) | null;
  /** The Node studio's tiled stills; the Worker makes none. */
  storyboardJpegBase64: null;
};

/** Pictures and/or a cast + optional song + length + vibe -> a timed plan ready for POST /v1/reels/quote. */
export async function planReel(env: Env, key: Key, input: unknown): Promise<ReelPlan> {
  const parsed = planInput.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".") || "plan"}: ${i.message}`).join("; "));
  const { pictures = [], cast = [], song = null, seconds = 15, aspect = "9:16", vibe = "" } = parsed.data;
  // A style sets the look of every scene and, unless a pace is asked for, the pacing it suits.
  const style = parsed.data.style ? styleById(parsed.data.style) : null;
  if (parsed.data.style && !style) throw new HttpError(400, "invalid_request", `style: ${parsed.data.style} is not one of this studio's styles`);
  const pace = parsed.data.pace ?? style?.pace ?? "music";
  if (!pictures.length && !cast.length) throw new HttpError(400, "invalid_request", "give pictures, a cast, or both");
  const names = new Set<string>();
  for (const member of cast) {
    if (names.has(member.name.toLowerCase())) throw new HttpError(400, "invalid_request", `cast: ${member.name} is listed twice`);
    names.add(member.name.toLowerCase());
  }
  for (const ref of [...pictures, ...cast.map((c) => c.image)]) await ownMedia(env, key, ref, "image");
  let profile: SongProfile | null = null;
  if (song) {
    const analysis = await findAnalysis(env, key, song);
    if (!analysis) throw new HttpError(400, "song_not_analysed", `${song} has not been analysed yet: the studio page reads a song's beat after it is uploaded, so wait a moment (or add the song again) and plan again`);
    profile = analysis.profile;
  }
  const build = sceneBuilder(pictures, cast as CastMember[], vibe);
  const sceneFor = (i: number, length: number, role: ShotRole | "scene", lipSync: boolean, cut?: number) =>
    build(i, length, role === "scene" ? "A lively shot of the subject, the camera moving with the music." : DIRECTION[role], lipSync, cut);
  const title = parsed.data.title ?? "My reel";
  let plan: SlopPlan;
  let scenes: ReelPlan["scenes"];
  if (profile) {
    const window = bestWindow(profile, seconds);
    const paced = pacedScenes(profile, window, pace, DURATIONS).slice(0, MAX_SCENES);
    scenes = paced.map((s) => ({ role: s.role, start: round(s.start), cut: s.cut, seconds: s.seconds, energy: s.energy, vocal: s.lipSync }));
    plan = {
      title,
      aspect,
      song,
      songStart: round(window.start),
      bpm: profile.grid.bpm,
      scenes: paced.map((s, i) => sceneFor(i, s.seconds, s.role, s.lipSync, s.cut)),
      ...(cast.length ? { cast } : {}),
      ...(style ? { style: style.id } : {}),
    };
  } else {
    // No song, or no steady beat: even scenes that add up to about the length asked (about 6 s each, each
    // the shortest clip covering its share), opening, peaking and landing like a beat-cut reel.
    const count = Math.max(1, Math.min(MAX_SCENES, Math.round(seconds / 6)));
    const each = DURATIONS.find((d) => d >= seconds / count - 0.001) ?? DURATIONS[DURATIONS.length - 1];
    const roles: ShotRole[] = Array.from({ length: count }, (_, i) => (count === 1 ? "hook" : i === 0 ? "establish" : i === count - 1 ? "payoff" : i % 2 ? "peak" : "build"));
    scenes = roles.map((role) => ({ role, start: null, cut: null, seconds: each, energy: null, vocal: false }));
    plan = { title, aspect, song, scenes: roles.map((role, i) => sceneFor(i, each, role, false)), ...(cast.length ? { cast } : {}), ...(style ? { style: style.id } : {}) };
  }
  // The words sung over each scene, when the song's words were found.
  const words = song ? await readyWords(env, key, song) : null;
  if (words && plan.songStart !== undefined) {
    const lines = sceneLines(words, plan.songStart, plan.scenes.map((s) => s.cut ?? s.seconds));
    plan = { ...plan, scenes: plan.scenes.map((s, i) => (lines[i] ? { ...s, line: lines[i] as string } : s)) };
  }
  const model = await videoModel(env);
  return {
    plan,
    credits: plan.scenes.reduce((total, scene) => total + sceneCredits(env, scene, model), 0),
    scenes,
    song: profile ? { ...summary(profile, seconds), lyrics: words ? "ready" : "none" } : null,
    storyboardJpegBase64: null,
  };
}

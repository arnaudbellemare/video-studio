// Fitting a song to a finished video: where the song should start so its drop lands on
// the video's payoff and its beats land on the video's cuts, then the mix (faded, ducked
// under any voice) and the master. Works on any MP4: the video's hit points come from
// its picture (scene cuts), plus the exact scene starts when it is one of our renders.
import path from "node:path";
import { run, settings } from "./env.ts";
import { masterVideo, measureLoudness } from "./sound.ts";

export type TrackAnalysis = { duration: number; bpm: number; beats: number[]; drop: number | null };
export type Hit = { at: number; weight: number };
export type Fit = {
  /** Seconds into the song where the video starts. */
  trimStart: number;
  /** How long the music plays (the video's length). */
  duration: number;
  fadeIn: number;
  fadeOut: number;
  /** The song is shorter than the video and repeats. */
  loop: boolean;
  bpm: number;
  /** Where the song's drop lands in the video (seconds), or null. */
  dropAt: number | null;
  /** The payoff the drop was aimed at, or null. */
  payoffAt: number | null;
  /** Share of the video's hits (by weight) that land within 80 ms of a beat. */
  onBeat: number;
};

/** Beats, tempo and drop of a song (python/analyze_track.py). */
export async function analyzeTrack(file: string): Promise<TrackAnalysis> {
  const env = settings();
  const out = JSON.parse(await run(env.python, [path.join(env.root, "python/analyze_track.py"), file])) as { duration: number; bpm: number; beats: number[]; drop?: number | null };
  return { duration: out.duration, bpm: out.bpm, beats: out.beats, drop: typeof out.drop === "number" && Number.isFinite(out.drop) ? out.drop : null };
}

export async function mediaDuration(file: string): Promise<number> {
  const out = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(out.trim());
}

/**
 * The video's hit points: cuts and big changes in the picture (ffmpeg scene scores), at
 * least a quarter second apart, weighted by how big the change is. `extra` adds known
 * moments (a render's scene starts) at full weight.
 */
export async function videoHits(file: string, extra: number[] = [], threshold = 0.18): Promise<Hit[]> {
  const log = await runStderr(settings().ffmpeg, ["-hide_banner", "-i", file, "-vf", `select='gt(scene,${threshold})',metadata=print`, "-an", "-f", "null", "-"]);
  const hits: Hit[] = [];
  let pending: number | null = null;
  for (const line of log.split("\n")) {
    const time = /pts_time:([0-9.]+)/.exec(line);
    if (time) pending = Number(time[1]);
    const score = /lavfi\.scene_score=([0-9.]+)/.exec(line);
    if (score && pending !== null) {
      hits.push({ at: pending, weight: Math.min(1, Number(score[1])) });
      pending = null;
    }
  }
  for (const at of extra) hits.push({ at, weight: 1 });
  hits.sort((a, b) => a.at - b.at);
  const merged: Hit[] = [];
  for (const hit of hits) {
    const last = merged[merged.length - 1];
    if (last && hit.at - last.at < 0.25) last.weight = Math.max(last.weight, hit.weight);
    else merged.push({ ...hit });
  }
  return merged;
}

const nearest = (sorted: number[], x: number) => {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  const a = sorted[Math.max(0, lo - 1)];
  const b = sorted[lo];
  return Math.min(Math.abs(x - a), Math.abs(x - b));
};

/** The strongest hit between 30% and 85% of the video: where a payoff usually sits. */
export function guessPayoff(hits: Hit[], duration: number): number | null {
  const middle = hits.filter((h) => h.at >= duration * 0.3 && h.at <= duration * 0.85);
  if (!middle.length) return null;
  return middle.reduce((best, h) => (h.weight > best.weight ? h : best)).at;
}

/**
 * Where the song should start. Candidates: the song's start, every beat, the offset that
 * puts the drop on the payoff, and offsets that put the strongest hits on beats. Each is
 * scored by how many of the video's hits land on beats (weighted), with a large bonus for
 * the drop landing on the payoff; ties go to the earliest start.
 */
export function fitTrack(track: TrackAnalysis, videoDuration: number, hits: Hit[], payoffAt: number | null): Fit {
  const loop = track.duration < videoDuration;
  const maxTrim = loop ? 0 : Math.max(0, track.duration - videoDuration);
  const beats = track.beats.length ? track.beats : [0];
  const total = hits.reduce((a, h) => a + h.weight, 0) || 1;
  const candidates = new Set<number>([0]);
  for (const b of beats) if (b <= maxTrim) candidates.add(b);
  if (track.drop !== null && payoffAt !== null) candidates.add(track.drop - payoffAt);
  const strongest = [...hits].sort((a, b) => b.weight - a.weight).slice(0, 8);
  for (const hit of strongest) for (const b of beats) candidates.add(b - hit.at);
  const onBeatShare = (trim: number) => hits.reduce((a, h) => a + (nearest(beats, h.at + trim) <= 0.08 ? h.weight : 0), 0) / total;
  const score = (trim: number) => {
    let s = hits.reduce((a, h) => a + h.weight * Math.exp(-((nearest(beats, h.at + trim) / 0.06) ** 2)), 0);
    if (track.drop !== null && payoffAt !== null && Math.abs(track.drop - (payoffAt + trim)) < 0.08) s += total * 2;
    return s;
  };
  let best = 0;
  let bestScore = -Infinity;
  for (const trim of [...candidates].filter((c) => c >= 0 && c <= maxTrim + 1e-6).sort((a, b) => a - b)) {
    const s = score(trim);
    if (s > bestScore + 1e-6) {
      best = trim;
      bestScore = s;
    }
  }
  const dropAt = track.drop !== null && track.drop - best >= 0 && track.drop - best <= videoDuration ? +(track.drop - best).toFixed(3) : null;
  return {
    trimStart: +best.toFixed(3),
    duration: +videoDuration.toFixed(3),
    fadeIn: best > 0.05 ? 0.25 : 0,
    fadeOut: +Math.min(2, videoDuration * 0.12).toFixed(2),
    loop,
    bpm: track.bpm,
    dropAt,
    payoffAt,
    onBeat: +onBeatShare(best).toFixed(3),
  };
}

/**
 * Mixes the fitted song into the video (the picture is copied): trimmed, faded, looped
 * when short, ducked under the video's own sound when it has any (a voice stays clear),
 * then mastered to -14 LUFS / -1 dBTP like every render.
 */
export async function mixFitted(video: string, track: string, fit: Fit, output: string, options: { duck?: boolean } = {}): Promise<void> {
  const { ffmpeg } = settings();
  const own = await measureLoudness(video);
  const end = fit.trimStart + fit.duration;
  const music = `[1:a]atrim=start=${fit.trimStart}:end=${end.toFixed(3)},asetpts=PTS-STARTPTS${fit.fadeIn ? `,afade=t=in:st=0:d=${fit.fadeIn}` : ""},afade=t=out:st=${Math.max(0, fit.duration - fit.fadeOut).toFixed(3)}:d=${fit.fadeOut}`;
  const filter = !own
    ? `${music}[a]`
    : options.duck === false
      ? `${music},volume=0.5[m];[0:a][m]amix=inputs=2:normalize=0:duration=first[a]`
      : `${music},volume=0.45[m];[0:a]asplit=2[v1][v2];[m][v1]sidechaincompress=threshold=0.03:ratio=8:attack=15:release=350[md];[v2][md]amix=inputs=2:normalize=0:duration=first[a]`;
  await run(ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-i", video,
    ...(fit.loop ? ["-stream_loop", "-1"] : []), "-i", track,
    "-filter_complex", filter,
    "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "320k", "-t", String(fit.duration), "-movflags", "+faststart", output,
  ]);
  await masterVideo(output);
}

/** Where a song should sit on a video (nothing is mixed): analysis, hit points and the fit. */
export async function planFit(video: string, track: string, options: { payoffAt?: number | null; extraHits?: number[] } = {}): Promise<Fit & { hits: number }> {
  const [analysis, duration] = await Promise.all([analyzeTrack(track), mediaDuration(video)]);
  const hits = await videoHits(video, options.extraHits ?? []);
  const payoff = options.payoffAt === undefined ? guessPayoff(hits, duration) : options.payoffAt;
  return { ...fitTrack(analysis, duration, hits, payoff), hits: hits.length };
}

/** Analyse, fit and mix in one call; returns the fit that was used. */
export async function fitMusicToVideo(video: string, track: string, output: string, options: { payoffAt?: number | null; extraHits?: number[]; duck?: boolean } = {}): Promise<Fit & { hits: number }> {
  const fit = await planFit(video, track, options);
  await mixFitted(video, track, fit, output, { duck: options.duck });
  return fit;
}

/** Runs a command and returns its stderr (ffmpeg prints filter metadata there). */
async function runStderr(command: string, args: string[]): Promise<string> {
  const { spawn } = await import("node:child_process");
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(err) : reject(new Error(`${path.basename(command)} exited ${code}: ${err.trim().split("\n").slice(-4).join("\n")}`))));
  });
}

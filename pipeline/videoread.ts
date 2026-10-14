// Reads a video's structure (not its content) so a reel can be made "like" it: length, shape,
// where each shot starts and ends, how much each shot moves and how bright it is, a still per
// shot, and its audio track for rhythm analysis. Two ffmpeg passes at low resolution.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { run, settings } from "./env.ts";

export type Shot = { start: number; end: number; motion: number; brightness: number };
export type VideoRead = { duration: number; width: number; height: number; fps: number; hasAudio: boolean; shots: Shot[] };

/** A cut is a frame whose scene-change score is above this (ffmpeg's 0–1 histogram difference). */
const CUT_SCORE = 0.3;
/** Cuts closer than this are one cut (flashes, dissolves). */
const MIN_SHOT = 0.4;
/** Frame difference (0–255 luma) that counts as full motion. */
const FULL_MOTION = 12;

async function probe(file: string) {
  const out = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height,avg_frame_rate:format=duration", "-of", "json", file]);
  const info = JSON.parse(out) as { streams: { codec_type: string; width?: number; height?: number; avg_frame_rate?: string }[]; format: { duration?: string } };
  const video = info.streams.find((s) => s.codec_type === "video");
  if (!video) throw new Error("the file has no video stream");
  const [n, d] = (video.avg_frame_rate ?? "30/1").split("/").map(Number);
  return { duration: Number(info.format.duration ?? 0), width: video.width ?? 0, height: video.height ?? 0, fps: d ? n / d : 30, hasAudio: info.streams.some((s) => s.codec_type === "audio") };
}

/** `metadata=print:file=` output: one block per frame, "frame:N pts:… pts_time:T" then key=value lines. */
function frames(text: string): { t: number; values: Record<string, number> }[] {
  const out: { t: number; values: Record<string, number> }[] = [];
  for (const line of text.split("\n")) {
    const head = /pts_time:([\d.]+)/.exec(line);
    if (head) { out.push({ t: Number(head[1]), values: {} }); continue; }
    const kv = /^([\w.]+)=([-\d.]+)$/.exec(line.trim());
    if (kv && out.length) out[out.length - 1].values[kv[1]] = Number(kv[2]);
  }
  return out;
}

/** The video's shots, with motion (0 still – 1 busy) and brightness (0 dark – 1 bright) each. At most `maxSeconds` are read. */
export async function readVideo(file: string, maxSeconds = 120): Promise<VideoRead> {
  const info = await probe(file);
  const duration = Math.min(info.duration, maxSeconds);
  const work = await mkdtemp(path.join(os.tmpdir(), "videoread-"));
  try {
    const { ffmpeg } = settings();
    const cutsFile = path.join(work, "cuts.txt"), statsFile = path.join(work, "stats.txt");
    await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-t", String(duration), "-i", file, "-an", "-vf", `scale=160:-2,select='gt(scene,${CUT_SCORE})',metadata=print:file=${cutsFile}`, "-f", "null", "-"]);
    await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-t", String(duration), "-i", file, "-an", "-vf", `scale=160:-2,signalstats,metadata=print:file=${statsFile}`, "-f", "null", "-"]);
    const cuts: number[] = [];
    for (const f of frames(await readFile(cutsFile, "utf8").catch(() => ""))) {
      if (f.t > MIN_SHOT && duration - f.t > MIN_SHOT && (!cuts.length || f.t - cuts[cuts.length - 1] >= MIN_SHOT)) cuts.push(f.t);
    }
    const stats = frames(await readFile(statsFile, "utf8"));
    const edges = [0, ...cuts, duration];
    const shots: Shot[] = edges.slice(0, -1).map((start, i) => {
      const end = edges[i + 1];
      // The first frame of a shot differs from the last of the one before; skip it for motion.
      const inside = stats.filter((f) => f.t >= start && f.t < end);
      const moving = inside.slice(1);
      const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
      return {
        start: round(start),
        end: round(end),
        motion: round2(Math.min(1, mean(moving.map((f) => f.values["lavfi.signalstats.YDIF"] ?? 0)) / FULL_MOTION)),
        brightness: round2(Math.min(1, Math.max(0, (mean(inside.map((f) => f.values["lavfi.signalstats.YAVG"] ?? 0)) - 16) / 219))),
      };
    });
    return { ...info, duration: round(duration), shots };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** A still from the middle of each shot, as JPEGs `<prefix>-N.jpg` in `dir` (at most 540 px on the long side). */
export async function shotStills(file: string, shots: Shot[], dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const [i, shot] of shots.entries()) {
    const still = path.join(dir, `shot-${i}.jpg`);
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", ((shot.start + shot.end) / 2).toFixed(3), "-i", file, "-frames:v", "1", "-vf", "scale='min(540,iw)':'min(540,ih)':force_original_aspect_ratio=decrease", "-q:v", "4", still]);
    out.push(still);
  }
  return out;
}

/** The video's audio track as 44.1 kHz stereo WAV (for rhythm analysis, or as the reel's sound when the user owns it). */
export async function extractAudio(file: string, output: string, maxSeconds = 120): Promise<void> {
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-t", String(maxSeconds), "-i", file, "-vn", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", output]);
}

/** The reel shape closest to the video's. */
export function nearestAspect(width: number, height: number): "9:16" | "16:9" | "1:1" {
  const r = width / Math.max(1, height);
  return r < 0.8 ? "9:16" : r > 1.25 ? "16:9" : "1:1";
}

const round = (t: number) => Math.round(t * 1000) / 1000;
const round2 = (t: number) => Math.round(t * 100) / 100;

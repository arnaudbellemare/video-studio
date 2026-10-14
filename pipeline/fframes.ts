// The fframes engine: native/studio-fframes draws a template's frames as SVG with GPU
// shader layers (Skia) from a props file, instead of React in Chrome. The studio stages
// the props' media in a folder of their own, runs the binary, and muxes the soundtrack
// its sound stage made; mastering, the QuickTime copy and captions stay as for every film.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { run, settings } from "./env.ts";
import { MEDIA_KEYS } from "./media.ts";
import { InputError } from "./run.ts";

export class EngineUnavailable extends Error {}

export function fframesBin(): string {
  const bin = settings().fframesBin;
  if (!bin) throw new EngineUnavailable("this server has no fframes engine; build it with scripts/build-fframes.sh (or set STUDIO_FFRAMES_BIN)");
  return bin;
}

/** Bundled studio files (public/brand, public/examples, public/takes), as templates name them. */
const BUNDLED = /^(brand|examples|takes)\/[a-z0-9_\-/.]+$/i;
const DRAWABLE = new Set([".png", ".jpg", ".jpeg", ".svg"]);
const CONVERTIBLE = new Set([".webp", ".gif"]);

/**
 * Copies every image the props name (under a media key: a downloaded customer file from
 * `files`, or a bundled path) into `dir`, and returns the props naming each by its file
 * name there. WebP and GIF become PNG; the engine draws PNG, JPEG and SVG, and no video.
 */
export async function stageMedia(props: Record<string, unknown>, files: Map<string, string>, dir: string): Promise<Record<string, unknown>> {
  await mkdir(dir, { recursive: true });
  const { root, ffmpeg } = settings();
  const staged = new Map<string, string>();
  const stage = async (value: string): Promise<string> => {
    const known = staged.get(value);
    if (known) return known;
    const source = files.get(value) ?? (BUNDLED.test(value) && !value.includes("..") ? path.join(root, "public", value) : null);
    if (!source || !existsSync(source)) return value;
    const ext = path.extname(source).toLowerCase();
    const base = `m-${createHash("sha256").update(value).digest("hex").slice(0, 12)}`;
    let name: string;
    if (DRAWABLE.has(ext)) {
      name = `${base}${ext}`;
      await copyFile(source, path.join(dir, name));
    } else if (CONVERTIBLE.has(ext)) {
      name = `${base}.png`;
      await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", source, "-frames:v", "1", path.join(dir, name)]);
    } else {
      throw new InputError(`${value} is a ${ext || "file"}; this template draws images only (PNG, JPEG, SVG, WebP, GIF)`, [{ path: ["media"], message: "use an image" }]);
    }
    staged.set(value, name);
    return name;
  };
  const walk = async (value: unknown, underMedia: boolean): Promise<unknown> => {
    if (typeof value === "string") return underMedia ? stage(value) : value;
    if (Array.isArray(value)) return Promise.all(value.map((v) => walk(v, underMedia)));
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(value)) out[key] = await walk(child, underMedia || MEDIA_KEYS.test(key));
      return out;
    }
    return value;
  };
  return (await walk(props, false)) as Record<string, unknown>;
}

type Engine = { bin: string; base: string[] };

async function engine(props: Record<string, unknown>, mediaDir: string): Promise<Engine> {
  const bin = fframesBin();
  const file = path.join(path.dirname(mediaDir), `${path.basename(mediaDir)}.props.json`);
  await writeFile(file, JSON.stringify(props, null, 2));
  return { bin, base: ["--props", file, "--media", mediaDir] };
}

/** The film's length and frame rate, from the engine's own timeline. */
async function timeline(e: Engine): Promise<{ durationInFrames: number; fps: number }> {
  const report = JSON.parse(await run(e.bin, [...e.base, "--json", "timeline"])) as { duration_frames: number; fps: number };
  return { durationInFrames: report.duration_frames, fps: report.fps };
}

/** Renders frames (output frame indices) to JPEG files, in one engine run. */
async function stills(e: Engine, frames: number[], outputs: string[]): Promise<void> {
  const dir = `${outputs[0]}.frames`;
  await rm(dir, { recursive: true, force: true });
  const results = JSON.parse(await run(e.bin, [...e.base, "--json", "frame", frames.map(String).join(","), "-o", dir])) as { path: string }[];
  if (results.length !== frames.length) throw new Error(`fframes rendered ${results.length} of ${frames.length} frames`);
  for (let i = 0; i < frames.length; i += 1) {
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", results[i].path, "-q:v", "3", outputs[i]]);
  }
  await rm(dir, { recursive: true, force: true });
}

/** The sound stage's tracks (voiceover, music, effects) summed into one soundtrack; null when there are none. */
export async function mixTracks(tracks: string[], output: string): Promise<string | null> {
  if (tracks.length <= 1) return tracks[0] ?? null;
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...tracks.flatMap((t) => ["-i", t]),
    "-filter_complex", `amix=inputs=${tracks.length}:duration=longest:normalize=0`, "-ar", "48000", "-c:a", "pcm_f32le", output]);
  return output;
}

export type FFramesRenderRequest = {
  props: Record<string, unknown>;
  /** The staged media folder (stageMedia); the props file is written beside it. */
  mediaDir: string;
  outputPath: string;
  /** The finished soundtrack to mux, or null for a silent film. */
  soundtrack: string | null;
  posterPath?: string;
  posterFrame?: number;
  onProgress?: (progress: number) => void;
};

export async function renderFFramesFilm(req: FFramesRenderRequest): Promise<{ durationInFrames: number; fps: number }> {
  const e = await engine(req.props, req.mediaDir);
  const { durationInFrames, fps } = await timeline(e);
  req.onProgress?.(0);
  const silent = req.outputPath.replace(/\.mp4$/, "-silent.mp4");
  await run(e.bin, [...e.base, "render", "-o", silent]);
  req.onProgress?.(0.9);
  if (req.soundtrack) {
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", silent, "-i", req.soundtrack, "-map", "0:v", "-map", "1:a",
      "-c:v", "copy", "-c:a", "aac", "-b:a", "320k", "-t", (durationInFrames / fps).toFixed(3), "-movflags", "+faststart", req.outputPath]);
    await rm(silent, { force: true });
  } else {
    await rename(silent, req.outputPath);
  }
  if (req.posterPath) {
    const frame = Math.min(durationInFrames - 1, req.posterFrame ?? Math.floor(durationInFrames * 0.9));
    await stills(e, [frame], [req.posterPath]);
  }
  req.onProgress?.(1);
  return { durationInFrames, fps };
}

/** Several frames as JPEG (previews and filmstrips), without encoding the film. */
export async function renderFFramesFrames(props: Record<string, unknown>, mediaDir: string, frames: number[], outputs: string[]): Promise<void> {
  const e = await engine(props, mediaDir);
  const { durationInFrames } = await timeline(e);
  await stills(e, frames.map((f) => Math.max(0, Math.min(durationInFrames - 1, f))), outputs);
}


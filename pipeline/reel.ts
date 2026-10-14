// Reels: one film made of chapters, each rendered by a template with its own
// input, cut to a window (named scenes or seconds), snapped to the beat of one
// music bed, joined with hard cuts on the beat, and narrated as one piece: a
// chapter's own voice stays; a `narration` line is spoken over any chapter.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { TEMPLATES } from "../templates/registry.ts";
import { run, settings } from "./env.ts";
import { prepareMusic } from "./music.ts";
import { quicktimeCopy } from "./post.ts";
import { InputError, runRender, validate, type Progress, type RenderOptions, type RenderResult } from "./run.ts";
import { loudnorm } from "./sound.ts";
import { narrate } from "./voice.ts";

export type ReelChapter = {
  template: string;
  input: unknown;
  /** Named scenes of a voiced template (first to last), or seconds of the chapter render. */
  window?: { scenes?: string[]; from?: number; to?: number };
  /** A line spoken over this chapter (for chapters without their own voice). */
  narration?: string;
};
export type Reel = {
  title: string;
  voice: { voice: string; speed: number };
  bpm: number;
  music: "generated" | "none";
  /** The bed's drop lands where this chapter starts (plus `at` seconds). */
  dropAt?: { chapter: number; at?: number };
  /** Letterbox colour for chapters of another aspect ratio. */
  background?: string;
  chapters: ReelChapter[];
};

type Cut = { index: number; dir: string; video: string; from: number; to: number; hasAudio: boolean; padColor: string | null; captions: { start: number; end: number; text: string }[] };

/** The colour of a video's top-left corner at `at` seconds, as 0xRRGGBB for ffmpeg. */
function sampleCorner(video: string, at: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(settings().ffmpeg, ["-v", "error", "-ss", at.toFixed(3), "-i", video, "-frames:v", "1", "-vf", "crop=4:4:2:2,scale=1:1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], { encoding: "buffer" }, (err, out) => {
      if (err || out.length < 3) return reject(err ?? new Error("no pixel"));
      resolve(`0x${[...out.subarray(0, 3)].map((v) => v.toString(16).padStart(2, "0")).join("")}`);
    });
  });
}

const hashOf = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);

async function probe(file: string, entries: string): Promise<string> {
  return (await run("ffprobe", ["-v", "error", "-show_entries", entries, "-of", "csv=p=0", file])).trim();
}

function parseSrt(text: string) {
  const seconds = (s: string) => { const [h, m, rest] = s.split(":"); const [sec, ms] = rest.split(","); return +h * 3600 + +m * 60 + +sec + +ms / 1000; };
  return text.split(/\n\n+/).map((block) => block.trim().split("\n")).filter((lines) => lines.length >= 3).map((lines) => {
    const [a, b] = lines[1].split(" --> ");
    return { start: seconds(a), end: seconds(b), text: lines.slice(2).join(" ") };
  });
}

const stamp = (seconds: number, sep: string) => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  return `${String(Math.floor(ms / 3600000)).padStart(2, "0")}:${String(Math.floor(ms / 60000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}${sep}${String(ms % 1000).padStart(3, "0")}`;
};

export async function runReel(reel: Reel, outDir: string, log: (line: string) => void = () => {}, options: RenderOptions = {}): Promise<{ video: string; quicktime: string; poster: string; captions: string; seconds: number; chapters: { template: string; from: number; to: number; at: number }[] }> {
  const beat = 60 / reel.bpm;
  const work = path.join(outDir, "work");
  await mkdir(work, { recursive: true });

  // 1. Render every chapter (cached by template + input).
  const cuts: Cut[] = [];
  for (const [index, chapter] of reel.chapters.entries()) {
    const spec = TEMPLATES[chapter.template];
    if (!spec) throw new Error(`chapter ${index}: unknown template "${chapter.template}"`);
    // Keyed by template + input only, so a chapter reused elsewhere in the reel renders once.
    // The watermark is part of the key: a trial chapter must never be reused in a paid reel.
    const dir = path.join(outDir, "chapters", `${chapter.template}-${hashOf([chapter.template, chapter.input, options.watermark ?? null])}`);
    const video = path.join(dir, "video.mp4");
    if (!existsSync(video)) {
      log(`chapter ${index} ${chapter.template}: rendering`);
      await runRender(chapter.template, chapter.input, dir, undefined, options);
      await rm(path.join(dir, "work"), { recursive: true, force: true });
    } else log(`chapter ${index} ${chapter.template}: cached`);
    const manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as { seconds: number; inputProps: { timeline?: { fps: number; sceneStarts: number[]; sceneFrames: number[] } } };

    // 2. Window: named scenes (voiced templates) or seconds; then snap its length to whole beats.
    let from = chapter.window?.from ?? 0;
    let to = chapter.window?.to ?? manifest.seconds;
    if (chapter.window?.scenes?.length) {
      const ids = spec.scenes.map((s) => s.id);
      const timeline = manifest.inputProps.timeline;
      if (!timeline) throw new Error(`chapter ${index}: ${chapter.template} has no voiced timeline to cut scenes from`);
      const first = ids.indexOf(chapter.window.scenes[0]);
      const last = ids.indexOf(chapter.window.scenes[chapter.window.scenes.length - 1]);
      if (first < 0 || last < 0) throw new Error(`chapter ${index}: scenes must be among ${ids.join(", ")}`);
      from = timeline.sceneStarts[first] / timeline.fps;
      to = (timeline.sceneStarts[last] + timeline.sceneFrames[last]) / timeline.fps;
    }
    const beats = Math.max(2, Math.round((to - from) / beat));
    to = Math.min(manifest.seconds, from + beats * beat);
    const hasAudio = (await probe(video, "stream=codec_type")).includes("audio");
    // Letterbox with the chapter's own background (its top-left pixel at the cut), so a square take sits seamlessly.
    const padColor = await sampleCorner(video, from).catch(() => null);
    const srt = path.join(dir, "captions.srt");
    const captions = existsSync(srt) ? parseSrt(await readFile(srt, "utf8")).filter((c) => c.end > from && c.start < to) : [];
    cuts.push({ index, dir, video, from, to, hasAudio, padColor, captions });
  }
  const starts = cuts.map((_, i) => cuts.slice(0, i).reduce((a, c) => a + (c.to - c.from), 0));
  const total = starts[starts.length - 1] + (cuts[cuts.length - 1].to - cuts[cuts.length - 1].from);

  // 3. Narration lines, one scene per line.
  const lines = reel.chapters.map((c, i) => ({ i, text: c.narration })).filter((l): l is { i: number; text: string } => Boolean(l.text));
  const narrationFiles: { at: number; file: string; text: string; seconds: number }[] = [];
  if (lines.length) {
    const n = await narrate(lines.map((l) => ({ id: `c${l.i}`, sentences: [l.text], lead: 0, hold: 0 })), { voice: reel.voice.voice, speed: reel.voice.speed, fps: 30, lead: 0, hold: 0, closeHold: 0 }, path.join(work, "narration"));
    lines.forEach((l, k) => narrationFiles.push({ at: starts[l.i] + 0.3, file: n.sceneAudio[k], text: l.text, seconds: n.sentenceSeconds[k][0].end }));
  }

  // 4. Music bed on the reel's beat grid, its drop on the chosen chapter.
  let bed: string | null = null;
  if (reel.music === "generated") {
    const dropSeconds = reel.dropAt ? starts[reel.dropAt.chapter] + (reel.dropAt.at ?? 0) : 0;
    const info = await prepareMusic({ source: "generated", bpm: reel.bpm, beats: Math.ceil(total / beat), dropBeat: Math.round(dropSeconds / beat), tail: 2 }, work);
    bed = info.trackPath;
  }

  // 5. Picture: cut, fit (letterbox other aspect ratios), 30 fps, hard cuts. Sound: chapter audio in order.
  const bg = (reel.background ?? "#f4f2ee").replace("#", "0x");
  const inputs: string[] = [];
  const filters: string[] = [];
  cuts.forEach((cut, i) => {
    inputs.push("-i", cut.video);
    const d = (cut.to - cut.from).toFixed(4);
    filters.push(`[${i}:v]trim=start=${cut.from.toFixed(4)}:end=${cut.to.toFixed(4)},setpts=PTS-STARTPTS,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=${cut.padColor ?? bg},fps=30,setsar=1,format=yuv420p[v${i}]`);
    filters.push(cut.hasAudio
      ? `[${i}:a]atrim=start=${cut.from.toFixed(4)}:end=${cut.to.toFixed(4)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad=whole_dur=${d},afade=t=in:d=0.02,afade=t=out:st=${(+d - 0.03).toFixed(4)}:d=0.03[a${i}]`
      : `anullsrc=r=48000:cl=stereo,atrim=duration=${d}[a${i}]`);
  });
  filters.push(`${cuts.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${cuts.length}:v=1:a=1[vout][chapters]`);
  let next = cuts.length;
  const voiceLabels = ["[chapters]"];
  for (const [k, line] of narrationFiles.entries()) {
    inputs.push("-i", line.file);
    const ms = Math.round(line.at * 1000);
    filters.push(`[${next}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms}[n${k}]`);
    voiceLabels.push(`[n${k}]`);
    next += 1;
  }
  filters.push(`${voiceLabels.join("")}amix=inputs=${voiceLabels.length}:normalize=0:duration=first,asplit=2[voices][key]`);
  if (bed) {
    inputs.push("-i", bed);
    filters.push(`[${next}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${total.toFixed(4)},volume=0.55,afade=t=out:st=${(total - 1.2).toFixed(4)}:d=1.2[bedraw]`);
    filters.push(`[bedraw][key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350[bed]`);
    filters.push(`[voices][bed]amix=inputs=2:normalize=0:duration=first[mix]`);
  } else filters.push(`[voices]anull[mix]`);
  const picture = path.join(work, "picture.mp4");
  const mixRaw = path.join(work, "mix-raw.wav");
  log(`assembling ${cuts.length} chapters, ${total.toFixed(2)} s`);
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...inputs, "-filter_complex", filters.join(";"),
    "-map", "[vout]", "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart", picture,
    "-map", "[mix]", "-c:a", "pcm_s16le", mixRaw]);

  // 6. Loudness, mux, deliverables.
  const mix = path.join(work, "mix.wav");
  await loudnorm(mixRaw, mix, { I: -14, TP: -1, LRA: 11 });
  const video = path.join(outDir, "video.mp4");
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", picture, "-i", mix, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-shortest", "-movflags", "+faststart", video]);
  const quicktime = path.join(outDir, "video-quicktime.mp4");
  await quicktimeCopy(video, quicktime);
  const poster = path.join(outDir, "poster.jpg");
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", (total * 0.5).toFixed(2), "-i", video, "-frames:v", "1", "-q:v", "3", poster]);

  const cues = [
    ...cuts.flatMap((cut, i) => cut.captions.map((c) => ({ start: Math.max(0, c.start - cut.from) + starts[i], end: Math.min(cut.to, c.end) - cut.from + starts[i], text: c.text }))),
    ...narrationFiles.map((n) => ({ start: n.at, end: n.at + n.seconds + 0.15, text: n.text })),
  ].sort((a, b) => a.start - b.start);
  const captions = path.join(outDir, "captions.srt");
  await writeFile(captions, cues.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${c.text}\n`).join("\n"));
  const chapters = cuts.map((cut, i) => ({ template: reel.chapters[i].template, from: +cut.from.toFixed(3), to: +cut.to.toFixed(3), at: +starts[i].toFixed(3) }));
  await writeFile(path.join(outDir, "manifest.json"), JSON.stringify({ title: reel.title, seconds: total, bpm: reel.bpm, chapters }, null, 2));
  return { video, quicktime, poster, captions, seconds: total, chapters };
}

const ReelSchema = z.object({
  title: z.string().min(1).max(80),
  voice: z.object({ voice: z.string().min(2).max(20), speed: z.number().min(0.75).max(1.25) }).default({ voice: "af_heart", speed: 1 }),
  bpm: z.number().min(90).max(150).default(120),
  music: z.enum(["generated", "none"]).default("generated"),
  dropAt: z.object({ chapter: z.number().int().min(0), at: z.number().min(0).optional() }).optional(),
  background: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  chapters: z.array(z.object({
    template: z.string(),
    input: z.unknown(),
    window: z.object({ scenes: z.array(z.string()).min(1).max(12).optional(), from: z.number().min(0).optional(), to: z.number().min(0).optional() }).optional(),
    narration: z.string().min(2).max(160).optional(),
  })).min(2).max(24),
});

/** Validates a reel and every chapter's input against its template; throws InputError with the issues. */
export function validateReel(value: unknown): Reel {
  const parsed = ReelSchema.safeParse(value);
  if (!parsed.success) throw new InputError("reel does not match the reel schema", parsed.error.issues);
  const reel = parsed.data as Reel;
  if (reel.dropAt && reel.dropAt.chapter >= reel.chapters.length) throw new InputError("dropAt.chapter is out of range", [{ path: ["dropAt", "chapter"], message: `0..${reel.chapters.length - 1}` }]);
  reel.chapters.forEach((chapter, i) => {
    try {
      validate(chapter.template, chapter.input);
    } catch (error) {
      if (error instanceof InputError) throw new InputError(`chapter ${i} (${chapter.template}): ${error.message}`, error.issues);
      throw error;
    }
    const scenes = chapter.window?.scenes;
    if (scenes) {
      const ids = TEMPLATES[chapter.template].scenes.map((s) => s.id);
      const bad = scenes.find((id) => !ids.includes(id));
      if (bad) throw new InputError(`chapter ${i} (${chapter.template}): unknown scene "${bad}"`, [{ path: ["chapters", i, "window", "scenes"], message: `choose from ${ids.join(", ")}` }]);
    }
  });
  return reel;
}

/** A reel run shaped like a template render, for the service's queue. */
export async function runReelAsRender(value: unknown, outDir: string, onProgress: (p: Progress) => void = () => {}, options: RenderOptions = {}): Promise<RenderResult> {
  const reel = validateReel(value);
  let done = 0;
  const result = await runReel(reel, outDir, (line) => {
    if (line.includes(": rendering") || line.includes(": cached")) done += 1;
    onProgress({ stage: "render", progress: Math.min(0.95, done / (reel.chapters.length + 1)) });
  }, options);
  return {
    outputs: { video: result.video, quicktime: result.quicktime, poster: result.poster, captionsSrt: result.captions, captionsVtt: null, manifest: path.join(outDir, "manifest.json") },
    durationInFrames: Math.round(result.seconds * 30),
    fps: 30,
    seconds: result.seconds,
    wordTiming: null,
  };
}


// One render job, end to end: validate -> voice -> word timing -> sound ->
// render (Remotion, or the fframes engine) -> QuickTime copy, poster, captions, manifest.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { TEMPLATES } from "../templates/registry.ts";
import { quicktimeCopy, writeCaptions } from "./post.ts";
import { renderFilm, serveDir } from "./render.ts";
import { prepareMusic } from "./music.ts";
import { masterVideo, synthesize } from "./sound.ts";
import { narrateFromRecording } from "./recording.ts";
import { narrate, type Timeline } from "./voice.ts";
import { modelWords, timeWords, type WordTiming } from "./words.ts";
import { localizeMedia, swapMedia } from "./media.ts";
import { mixTracks, renderFFramesFilm, stageMedia } from "./fframes.ts";

export type Stage = "validate" | "voice" | "words" | "sound" | "render" | "finish";
export type Progress = { stage: Stage; progress: number };
/** Per-render options from the service: a trial render carries a watermark line. */
export type RenderOptions = { watermark?: string | null; resolveMedia?: (ref: string) => string | null };
export type RenderOutputs = {
  video: string;
  quicktime: string;
  poster: string;
  captionsSrt: string | null;
  captionsVtt: string | null;
  manifest: string;
};
export type RenderResult = {
  outputs: RenderOutputs;
  durationInFrames: number;
  fps: number;
  seconds: number;
  wordTiming: Omit<WordTiming, "words"> | null;
};

export class InputError extends Error {
  issues: unknown;
  constructor(message: string, issues: unknown) {
    super(message);
    this.issues = issues;
  }
}

/** Validates input against a template; throws InputError with the issues. */
export function validate(templateId: string, input: unknown): { spec: (typeof TEMPLATES)[string]; input: unknown } {
  const spec = TEMPLATES[templateId];
  if (!spec) throw new InputError(`unknown template "${templateId}"`, [{ path: ["template"], message: `choose one of: ${Object.keys(TEMPLATES).join(", ")}` }]);
  const parsed = spec.input.safeParse(input ?? {});
  if (!parsed.success) throw new InputError("input does not match the template", parsed.error.issues);
  return { spec, input: parsed.data };
}

export async function runRender(templateId: string, rawInput: unknown, outDir: string, onProgress: (p: Progress) => void = () => {}, options: RenderOptions = {}): Promise<RenderResult> {
  onProgress({ stage: "validate", progress: 0 });
  const { spec, input } = validate(templateId, rawInput);
  const plan = spec.plan(input);
  const work = path.join(outDir, "work");
  await mkdir(work, { recursive: true });

  let timeline: Timeline | null = null;
  let wordTiming: WordTiming | null = null;
  const audioFiles: Record<string, string | null> = {};
  if (plan.voice) {
    onProgress({ stage: "voice", progress: 0 });
    // Bring your own voice: the template's voice input carries a recording of the script.
    const recording = (input as { voice?: { recording?: string } } | null)?.voice?.recording;
    const recorded = recording ? await narrateFromRecording(plan.voice.scenes, plan.voice.options, recording, work) : null;
    const narration = recorded ?? await narrate(plan.voice.scenes, plan.voice.options, work);
    timeline = narration.timeline;
    audioFiles.voiceover = narration.voiceoverPath;
    onProgress({ stage: "words", progress: 0 });
    const timed = modelWords(plan.voice.scenes, timeline, narration.sentenceSeconds, narration.leads);
    wordTiming = await timeWords(plan.voice.scenes, timeline, narration.voiceoverPath, timed);
    if (recorded) wordTiming = { ...wordTiming, source: "asr", matched: recorded.matched, total: recorded.total };
  }

  onProgress({ stage: "sound", progress: 0 });
  const beat = plan.music ? await prepareMusic(plan.music, work) : undefined;
  const jobs = plan.sound(timeline, beat, wordTiming?.words);
  for (const job of jobs) audioFiles[job.name] = await synthesize(job, work);
  // A film's music or soundtrack the plan chose not to make plays nothing (not the original).
  for (const name of ["music", "soundtrack", "strikes"]) if (!(name in audioFiles)) audioFiles[name] = null;

  // Customer media is downloaded safely into the job folder before the renderer needs it.
  const media = await localizeMedia(input, work, undefined, options.resolveMedia);
  const video = path.join(outDir, "video.mp4");
  const poster = path.join(outDir, "poster.jpg");
  const posterFrame = plan.posterFrame(timeline, timeline?.durationInFrames ?? Math.round(spec.approxSeconds * spec.fps));
  const planProps = typeof plan.props === "function" ? plan.props(beat) : plan.props;
  let rendered: { durationInFrames: number; fps: number };
  let inputProps: Record<string, unknown>;
  let audioNames: string[];
  let served: Awaited<ReturnType<typeof serveDir>> | null = null;
  try {
    onProgress({ stage: "render", progress: 0 });
    if (spec.engine === "fframes") {
      // The engine reads its media from a folder of its own and gets the soundtrack muxed in afterwards.
      const mediaDir = path.join(work, "fframes-media");
      inputProps = { ...(await stageMedia(planProps, media, mediaDir)), watermark: options.watermark ?? null };
      const tracks = Object.values(audioFiles).filter((f): f is string => Boolean(f));
      audioNames = Object.entries(audioFiles).filter(([, f]) => f).map(([name]) => name);
      rendered = await renderFFramesFilm({
        props: inputProps,
        mediaDir,
        outputPath: video,
        soundtrack: await mixTracks(tracks, path.join(work, "fframes-soundtrack.wav")),
        posterPath: poster,
        posterFrame,
        onProgress: (progress) => onProgress({ stage: "render", progress }),
      });
    } else {
      served = await serveDir(work);
      const toUrl = served.url;
      const audio = Object.fromEntries(Object.entries(audioFiles).map(([name, file]) => [name, file ? toUrl(file) : null]));
      audioNames = Object.keys(audio);
      const props = swapMedia(planProps, media, toUrl);
      inputProps = { film: spec.film, ...props, ...(timeline ? { timeline } : {}), ...(wordTiming ? { words: wordTiming.words } : {}), audio, ...(options.watermark ? { watermark: options.watermark } : {}) };
      rendered = await renderFilm({
        compositionId: spec.compositionId,
        inputProps,
        outputPath: video,
        posterPath: poster,
        posterFrame,
        subframes: plan.subframes,
        onProgress: (progress) => onProgress({ stage: "render", progress }),
      });
    }
  } finally {
    await served?.close();
  }
  onProgress({ stage: "finish", progress: 0 });
  await masterVideo(video);
  const quicktime = path.join(outDir, "video-quicktime.mp4");
  await quicktimeCopy(video, quicktime);
  let captionsSrt: string | null = null;
  let captionsVtt: string | null = null;
  if (plan.voice && timeline) {
    captionsSrt = path.join(outDir, "captions.srt");
    captionsVtt = path.join(outDir, "captions.vtt");
    await writeCaptions(plan.voice.scenes, timeline, captionsSrt, captionsVtt);
  }
  const manifest = path.join(outDir, "manifest.json");
  const result: RenderResult = {
    outputs: { video, quicktime, poster, captionsSrt, captionsVtt, manifest },
    durationInFrames: rendered.durationInFrames,
    fps: rendered.fps,
    seconds: rendered.durationInFrames / rendered.fps,
    wordTiming: wordTiming ? { source: wordTiming.source, matched: wordTiming.matched, total: wordTiming.total } : null,
  };
  await writeFile(manifest, JSON.stringify({ template: spec.id, input, inputProps: { ...inputProps, audio: audioNames }, ...result }, null, 2));
  return result;
}

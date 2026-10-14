// Voice stage: script -> local narration per scene -> film timeline + one
// voiceover WAV. A port of the explainer project's generate-company-os-v3-voice.mjs,
// returning data instead of writing TypeScript modules.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { run, settings } from "./env.ts";
import { loudnorm } from "./sound.ts";

export type VoiceScene = {
  id: string;
  sentences: string[];
  lead?: number;
  hold?: number;
  /** Seconds of silence after each sentence but the last (default 0.28). */
  pauses?: number[];
};
export type VoiceOptions = {
  voice: string;
  speed: number;
  fps: number;
  /** Frames of picture before a scene's first word, unless the scene sets `lead`. */
  lead: number;
  /** Frames held after a scene's narration, unless the scene sets `hold`. */
  hold: number;
  /** Frames held after the last scene's narration. */
  closeHold: number;
};
export type Timeline = {
  fps: number;
  sceneFrames: number[];
  sceneStarts: number[];
  sentenceStarts: number[][];
  sentenceEnds: number[][];
  durationInFrames: number;
};
export type Narration = {
  timeline: Timeline;
  voiceoverPath: string;
  /** Per scene, per sentence: the sentence's audio span in seconds within the scene WAV,
   * and each word's start when the voice model reported durations. */
  sentenceSeconds: { start: number; end: number; words?: number[] }[][];
  sceneAudio: string[];
  voice: string;
  speed: number;
  /** Frames of lead before each scene's narration. */
  leads: number[];
};

/** Per-scene narration audio with sentence spans (and word starts when known), in seconds. */
export type SceneAudio = {
  voice: string;
  speed: number;
  scenes: { id: string; audioPath: string; narrationSeconds: number; sentenceTimings: { start: number; end: number; words?: number[] }[] }[];
};

export async function narrate(scenes: VoiceScene[], options: VoiceOptions, workDir: string): Promise<Narration> {
  const env = settings();
  const segmentDir = path.join(workDir, "voice");
  await mkdir(segmentDir, { recursive: true });
  const inputPath = path.join(workDir, "voice-input.json");
  const resultPath = path.join(workDir, "voice-result.json");
  await writeFile(inputPath, JSON.stringify({ scenes: scenes.map(({ id, sentences, pauses }) => ({ id, sentences, pauses })) }));
  if (options.voice === "paradee") {
    await run(env.paradeePython, [path.join(env.root, "python/paradee_tts.py"), inputPath, resultPath, segmentDir], {
      PARADEE_SPEED: String(options.speed),
    });
  } else {
    await run(env.python, [path.join(env.root, "python/kokoro_tts.py"), inputPath, resultPath, segmentDir], {
      KOKORO_ONNX_MODEL: env.kokoroModel,
      KOKORO_ONNX_VOICES: env.kokoroVoices,
      KOKORO_VOICE: options.voice,
      KOKORO_SPEED: String(options.speed),
      ...(env.kokoroTimestamped && process.env.STUDIO_TIMED_VOICE !== "0" ? { KOKORO_TIMESTAMPED_MODEL: env.kokoroTimestamped } : {}),
    });
  }
  const result = JSON.parse(await readFile(resultPath, "utf8")) as SceneAudio;
  return assembleNarration(scenes, options, result, workDir);
}

/**
 * Scene audio -> the film's timeline and one voiceover WAV. Shared by the synthetic
 * voice (Kokoro or Paradee) and customer recordings (pipeline/recording.ts).
 */
export async function assembleNarration(scenes: VoiceScene[], options: VoiceOptions, result: SceneAudio, workDir: string, normalize: "dynamic" | "linear" = "dynamic"): Promise<Narration> {
  const env = settings();

  const { fps } = options;
  const leadFor = (i: number) => scenes[i].lead ?? options.lead;
  const holdFor = (i: number) => scenes[i].hold ?? (i === scenes.length - 1 ? options.closeHold : options.hold);
  const sceneFrames = result.scenes.map((scene, i) => leadFor(i) + Math.ceil(scene.narrationSeconds * fps) + holdFor(i));
  const sentenceStarts = result.scenes.map((scene, i) => scene.sentenceTimings.map((t) => leadFor(i) + Math.round(t.start * fps)));
  const sentenceEnds = result.scenes.map((scene, i) => scene.sentenceTimings.map((t) => leadFor(i) + Math.round(t.end * fps)));
  const sceneStarts = sceneFrames.map((_, i) => sceneFrames.slice(0, i).reduce((a, b) => a + b, 0));
  const durationInFrames = sceneFrames.reduce((a, b) => a + b, 0);

  const voiceoverPath = path.join(workDir, "voiceover.wav");
  const inputs = result.scenes.flatMap((scene) => ["-i", scene.audioPath]);
  const chains = result.scenes.map((_, i) => {
    const seconds = (sceneFrames[i] / fps).toFixed(6);
    return `[${i}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round((leadFor(i) / fps) * 1000)}:all=1,apad,atrim=end=${seconds}[a${i}]`;
  });
  const level = normalize === "dynamic" ? ",loudnorm=I=-16:TP=-1.5:LRA=11" : "";
  const concat = `${result.scenes.map((_, i) => `[a${i}]`).join("")}concat=n=${result.scenes.length}:v=0:a=1${level},aresample=48000[out]`;
  const joined = normalize === "dynamic" ? voiceoverPath : path.join(workDir, "voiceover-raw.wav");
  await run(env.ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...inputs, "-filter_complex", `${chains.join(";")};${concat}`, "-map", "[out]", "-ac", "1", joined]);
  if (normalize === "linear") await loudnorm(joined, voiceoverPath, { I: -16, TP: -1.5, LRA: 11 });

  return {
    timeline: { fps, sceneFrames, sceneStarts, sentenceStarts, sentenceEnds, durationInFrames },
    voiceoverPath,
    sentenceSeconds: result.scenes.map((scene) => scene.sentenceTimings),
    sceneAudio: result.scenes.map((scene) => scene.audioPath),
    voice: result.voice,
    speed: result.speed,
    leads: scenes.map((_, i) => leadFor(i)),
  };
}

// Deliverables beyond the MP4: a QuickTime-friendly copy and captions.
import { writeFile } from "node:fs/promises";
import { run, settings } from "./env.ts";
import type { Timeline, VoiceScene } from "./voice.ts";

export async function quicktimeCopy(input: string, output: string): Promise<void> {
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-color_range", "tv", "-movflags", "+faststart", "-c:a", "copy", output]);
}

const stamp = (seconds: number, sep: "," | ".") => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000), m = Math.floor(ms / 60_000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}${sep}${String(ms % 1000).padStart(3, "0")}`;
};

/** One cue per spoken sentence, timed from the voice stage's measured spans. */
export function captionCues(scenes: VoiceScene[], timeline: Timeline): { start: number; end: number; text: string }[] {
  const { fps, sceneStarts, sentenceStarts, sentenceEnds } = timeline;
  return scenes.flatMap((scene, s) => scene.sentences.map((text, n) => ({
    start: (sceneStarts[s] + sentenceStarts[s][n]) / fps,
    end: (sceneStarts[s] + sentenceEnds[s][n]) / fps + 0.15,
    text,
  })));
}

export async function writeCaptions(scenes: VoiceScene[], timeline: Timeline, srtPath: string, vttPath: string): Promise<void> {
  const cues = captionCues(scenes, timeline);
  await writeFile(srtPath, cues.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${c.text}\n`).join("\n"));
  await writeFile(vttPath, `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, ".")} --> ${stamp(c.end, ".")}\n${c.text}\n`).join("\n")}`);
}

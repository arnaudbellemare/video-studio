// Sung words with their times, from the on-device speech recogniser (STUDIO_ASR_BIN, the same
// one recorded voiceovers use): no API key, nothing leaves the machine. Used to cue a singer's
// lines in a scene's prompt and to keep cuts out of the middle of a word. Without the recogniser
// (e.g. a Linux server) there are simply no lyrics.
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { run, settings } from "./env.ts";

export type LyricWord = { text: string; start: number; end: number };

/** The words heard in an audio file (first 10 minutes), or null when this machine has no recogniser. */
export async function transcribe(file: string): Promise<LyricWord[] | null> {
  const { asrBin, ffmpeg } = settings();
  if (!asrBin) return null;
  const work = await mkdtemp(path.join(os.tmpdir(), "lyrics-"));
  try {
    const wav = path.join(work, "song.wav");
    await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-t", "600", "-i", file, "-vn", "-ac", "1", "-ar", "16000", wav]);
    // The recogniser prints one JSON line. Core ML's runtime can print diagnostics to the same stdout after it
    // (flushed at exit, e.g. when several runs race on the compiled-model cache), so only the first line is read.
    const out = await run(asrBin, [wav]);
    const heard = JSON.parse(out.slice(0, out.indexOf("\n") + 1 || undefined)) as { words?: { text: string; start: number; end: number }[] };
    return (heard.words ?? [])
      .filter((w) => typeof w.text === "string" && w.text.trim() && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start)
      .map((w) => ({ text: w.text.trim(), start: Math.round(w.start * 1000) / 1000, end: Math.round(w.end * 1000) / 1000 }));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Whether `t` falls inside a word (with a little margin, so a cut on a word's edge is fine). */
export function insideWord(words: readonly LyricWord[], t: number, margin = 0.05): boolean {
  return words.some((w) => t > w.start + margin && t < w.end - margin);
}

/**
 * The words sung while a scene plays, as one line (a word belongs to the scene it starts in), or
 * null when nobody sings there. Planners put it on each scene so prompts can act out what is sung.
 */
export function sungLine(words: readonly LyricWord[], from: number, seconds: number, maxChars = 300): string | null {
  const line = words.filter((w) => w.start >= from - 0.05 && w.start < from + seconds - 0.05).map((w) => w.text).join(" ").trim();
  return line ? line.slice(0, maxChars) : null;
}

/**
 * The lines sung inside a clip, as prompt cues: words from `from` for `seconds`, grouped into
 * phrases at gaps over half a second, times in seconds from the clip's start.
 */
export function lyricCues(words: readonly LyricWord[], from: number, seconds: number, singer: string, maxChars = 700): string | null {
  const inClip = words.filter((w) => w.end > from && w.start < from + seconds);
  if (!inClip.length) return null;
  const phrases: LyricWord[][] = [];
  for (const w of inClip) {
    const last = phrases[phrases.length - 1];
    if (last && w.start - last[last.length - 1].end <= 0.5) last.push(w);
    else phrases.push([w]);
  }
  const t = (x: number) => `+${Math.max(0, x - from).toFixed(2)}`;
  const lines = ["Lyrics in Audio 1 (seconds from the start of this clip):"];
  for (const p of phrases) {
    const line = `${t(p[0].start)}–${t(p[p.length - 1].end)} ${singer}: <d>${p.map((w) => w.text).join(" ")}</d>`;
    if (lines.join("\n").length + line.length + 1 > maxChars) break;
    lines.push(line);
  }
  return lines.length > 1 ? lines.join("\n") : null;
}

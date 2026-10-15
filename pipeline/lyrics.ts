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
 * The words sung inside a clip as per-word cues for the one on-screen performer, in the shape slop.cc's compiler
 * sends to Hailuo 3: a header naming (S1), then "+1.240-+1.680s (S1) <d>word</d>" per word, times from the clip's
 * start. A word already under way when the clip starts is marked as a carry-in syllable, one running past its end
 * as cut off. Null when nothing is sung in the clip; stops before `maxChars`.
 */
export function wordCues(words: readonly LyricWord[], from: number, seconds: number, singer: string, maxChars = 2400): string | null {
  const inClip = words.filter((w) => w.end > from && w.start < from + seconds);
  if (!inClip.length) return null;
  const t = (x: number) => `+${Math.min(seconds, Math.max(0, x - from)).toFixed(3)}`;
  const lines = [`(S1) = ${singer}, the only on-screen performer; follow Audio 1. Times are seconds from the start of Audio 1:`];
  for (const w of inClip) {
    const carry = w.start < from ? " (carry-in syllable, already in progress; not a new onset)" : "";
    const cutoff = w.end > from + seconds ? " <cutoff> (continues beyond this scene)" : "";
    const line = `${t(w.start)}-${t(w.end)}s (S1) <d>${w.text.replace(/[<>\n]/g, "")}</d>${carry}${cutoff}`;
    if (lines.join("\n").length + line.length + 200 > maxChars) break;
    lines.push(line);
  }
  if (lines.length === 1) return null;
  lines.push("Keep boundary syllables continuous with Audio 1; do not repeat them or stretch these timings.");
  return lines.join("\n");
}

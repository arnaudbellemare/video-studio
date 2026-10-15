// Sung words with their times, from the on-device speech recogniser (STUDIO_ASR_BIN, the same
// one recorded voiceovers use): no API key, nothing leaves the machine. Used to cue a singer's
// lines in a scene's prompt and to keep cuts out of the middle of a word. Without the recogniser
// (e.g. a Linux server) there are simply no lyrics.
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { run, settings } from "./env.ts";

import type { LyricWord } from "./cues.ts";
export * from "./cues.ts";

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


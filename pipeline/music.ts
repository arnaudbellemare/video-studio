// Music stage for beat-driven templates: make or fetch the track and put the
// film on its beat grid. Generated tracks are ours (python/take_music.py);
// uploaded tracks are fetched safely and analysed (python/analyze_track.py) so
// the film's drop beat lands on the song's drop.
import { copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchToFile } from "./fetch.ts";
import { run, settings } from "./env.ts";
import { InputError } from "./run.ts";

export type MusicPlan =
  | { source: "generated"; bpm: number; beats: number; dropBeat: number; tail?: number }
  | { source: "upload"; url: string; beats: number; dropBeat: number | null }
  | { source: "none"; bpm: number };

/** The grid the film follows, and the track to mix (null: no music). */
export type BeatInfo = { bpm: number; trackPath: string | null; offset: number; analysis?: { bpm: number; drop: number } };

export async function prepareMusic(plan: MusicPlan, workDir: string): Promise<BeatInfo> {
  const env = settings();
  if (plan.source === "none") return { bpm: plan.bpm, trackPath: null, offset: 0 };
  if (plan.source === "generated") {
    const trackPath = path.join(workDir, "music-track.wav");
    await run(env.python, [path.join(env.root, "python/take_music.py"), trackPath, String(plan.bpm), String(plan.beats), String(plan.dropBeat), String(plan.tail ?? 1.5)], {}, path.join(env.root, "python"));
    return { bpm: plan.bpm, trackPath, offset: 0 };
  }
  const sourcePath = path.join(workDir, "music-upload");
  if (plan.url.startsWith("file://")) {
    // Local tools only (the same gate as file:// recordings); the hosted API takes https.
    if (process.env.STUDIO_ALLOW_FILE_URLS !== "1") throw new InputError("file:// music is only allowed for local tools", [{ path: ["music", "url"], message: "use an https URL" }]);
    await copyFile(fileURLToPath(plan.url), sourcePath);
  } else {
    await fetchToFile(plan.url, sourcePath);
  }
  // Decode whatever arrived (MP3, AAC/M4A, FLAC, OGG…) to PCM WAV once: the mixer reads with
  // libsndfile, which cannot open AAC, and the extension of an upload says nothing about its codec.
  const trackPath = path.join(workDir, "music-upload.wav");
  try {
    await run(env.ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", sourcePath, "-vn", "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le", trackPath]);
  } catch (error) {
    throw new InputError(`music could not be decoded: ${error instanceof Error ? error.message : String(error)}`, [{ path: ["music", "url"], message: "use an MP3, M4A/AAC, WAV, FLAC or OGG audio file" }]);
  }
  const analysis = JSON.parse(await run(env.python, [path.join(env.root, "python/analyze_track.py"), trackPath])) as { bpm: number; beats: number[]; drop: number; duration: number };
  const beat = 60 / analysis.bpm;
  // Start the song so its drop lands on the film's drop beat; with no drop, on a beat.
  const offset = plan.dropBeat === null ? analysis.beats[0] : analysis.drop - plan.dropBeat * beat;
  return { bpm: analysis.bpm, trackPath, offset, analysis: { bpm: analysis.bpm, drop: analysis.drop } };
}

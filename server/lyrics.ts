// Lyrics per song, transcribed once and cached in <data>/lyrics/<media id>.json. Transcription
// runs one song at a time in the background (it takes tens of seconds), started when a song is
// uploaded; planning reads whatever is ready, and generation waits for it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type LyricWord, transcribe } from "../pipeline/lyrics.ts";
import { settings } from "../pipeline/env.ts";

const running = new Map<string, Promise<LyricWord[] | null>>();
/** Set by the studio when a GPU worker may do the transcription first (null: not now, use the CPU). */
let offload: ((mediaId: string, songFile: string) => Promise<LyricWord[] | null>) | null = null;
export function setLyricsOffload(fn: typeof offload) {
  offload = fn;
}
let queue: Promise<unknown> = Promise.resolve();

const cacheFile = (dataDir: string, mediaId: string) => path.join(dataDir, "lyrics", `${mediaId}.json`);

/** Lyrics already transcribed for this song, or null (not yet, or no recogniser). */
export function cachedLyrics(dataDir: string, mediaId: string): LyricWord[] | null {
  const file = cacheFile(dataDir, mediaId);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as LyricWord[]) : null;
}

/** The song's lyrics, transcribing it first if needed (queued behind other songs). Null without a recogniser. */
export function lyricsFor(dataDir: string, mediaId: string, songFile: string): Promise<LyricWord[] | null> {
  const cached = cachedLyrics(dataDir, mediaId);
  if (cached) return Promise.resolve(cached);
  if (!settings().asrBin && !offload) return Promise.resolve(null);
  const pending = running.get(mediaId);
  if (pending) return pending;
  const job = queue.then(async () => {
    const words = (await offload?.(mediaId, songFile).catch(() => null)) ?? (await transcribe(songFile).catch(() => null));
    if (words) {
      mkdirSync(path.dirname(cacheFile(dataDir, mediaId)), { recursive: true });
      writeFileSync(cacheFile(dataDir, mediaId), JSON.stringify(words));
    }
    return words;
  }).finally(() => running.delete(mediaId));
  running.set(mediaId, job);
  queue = job.catch(() => null);
  return job;
}

/** Resolves once every transcription started so far has finished (tests, shutdown). */
export function lyricsIdle(): Promise<void> {
  return Promise.all([...running.values()]).then(() => undefined);
}

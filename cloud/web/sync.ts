// Sync repair in the browser, for reels cut on slopacc (the Worker has no ffmpeg): a sung clip's own sound is decoded
// and checked against its slice of the song with the same pure math as the Node studio (pipeline/sync-core.ts): how
// late it runs, and where it stops following the song.
import { checkSync, type SyncCheck } from "../../pipeline/sync-core.ts";
import { decodeSong } from "./audio.ts";

const RATE = 4000;
const MAX_SECONDS = 20;

/** `seconds` of `buffer` from `from`, mixed to mono at 4 kHz (silence past its end). */
async function mono(buffer: AudioBuffer, from: number, seconds: number): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, Math.max(1, Math.round(seconds * RATE)), RATE);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start(0, Math.max(0, from), seconds);
  return (await context.startRendering()).getChannelData(0);
}

/**
 * The sync check of a sung clip against the song from `from` for `seconds`, with `beats` on the scene's clock. Null
 * when the clip has no sound or the two do not clearly share a performance (the clip then plays as is).
 */
export async function measureSung(clipUrl: string, song: AudioBuffer, from: number, seconds: number, beats: readonly number[]): Promise<SyncCheck | null> {
  const response = await fetch(clipUrl);
  if (!response.ok) return null;
  let clip: AudioBuffer;
  try {
    clip = await decodeSong(await response.arrayBuffer());
  } catch {
    return null;
  }
  const [a, b] = await Promise.all([mono(clip, 0, Math.min(MAX_SECONDS, clip.duration)), mono(song, from, Math.min(MAX_SECONDS, seconds))]);
  return checkSync(a, b, RATE, beats);
}

/** The song's beats inside a scene, on the scene's clock, from the reel's tempo (empty without one). */
export function sceneBeats(songStart: number, bpm: number | null | undefined, from: number, seconds: number): number[] {
  if (!bpm || !(bpm > 0)) return [];
  const step = 60 / bpm;
  const first = Math.ceil((from - songStart) / step - 1e-6);
  const out: number[] = [];
  for (let k = Math.max(0, first); songStart + k * step <= from + seconds + 1e-6; k += 1) out.push(Math.round((songStart + k * step - from) * 1000) / 1000 || 0);
  return out;
}

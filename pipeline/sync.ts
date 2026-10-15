// Sync repair for sung clips. A model that performs an audio slice can return the performance a
// little early or late. Its clip's own soundtrack is that slice (or a re-render of it), so the
// lag where the two line up says how far to shift the picture so the lips land on the song, and where
// the clip stops following the song says where to leave it (the math is in sync-core.ts).
import { spawn } from "node:child_process";
import { settings } from "./env.ts";
import { bestLag, checkSync, MIN_CONFIDENCE, type SyncCheck, transients as transientsAt } from "./sync-core.ts";

export { bestLag } from "./sync-core.ts";

const RATE = 4000;

function decode(file: string, maxSeconds: number): Promise<Float32Array | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-t", String(maxSeconds), "-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"]);
    const chunks: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.stderr.on("data", (c) => { err += c; });
    child.on("error", reject);
    child.on("close", (code) => {
      // A clip without an audio stream has nothing to align.
      if (code !== 0) return /does not contain any stream|matches no streams|Output file.*does not contain/i.test(err) ? resolve(null) : reject(new Error(`ffmpeg exited ${code}: ${err.trim().split("\n").slice(-2).join(" ")}`));
      const raw = Buffer.concat(chunks);
      resolve(raw.length ? new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4)) : null);
    });
  });
}

/** Rising edges of the loudness envelope at 1 kHz (see sync-core.ts). */
export const transients = (samples: Float32Array, rate = RATE) => transientsAt(samples, rate);

/**
 * How far to shift a sung clip so its performance lines up with the song slice it was given:
 * null when the clip has no sound or the two do not clearly match (the clip then plays as is).
 */
export async function syncOffset(clip: string, slice: string): Promise<{ offset: number; confidence: number } | null> {
  const [a, b] = await Promise.all([decode(clip, 20), decode(slice, 20)]);
  if (!a || !b) return null;
  const { lag, confidence } = bestLag(transients(a), transients(b));
  if (confidence < MIN_CONFIDENCE) return null;
  return { offset: Math.round(lag * 1000) / 1000, confidence: Math.round(confidence * 100) / 100 };
}

/**
 * The full check for a sung clip against its slice: the shift, and where (on the slice's clock) the performance stops
 * following the song and the cut should leave the clip. `beats` are on the slice's clock. Null as for syncOffset.
 */
export async function syncCheck(clip: string, slice: string, beats: readonly number[]): Promise<SyncCheck | null> {
  const [a, b] = await Promise.all([decode(clip, 20), decode(slice, 20)]);
  if (!a || !b) return null;
  return checkSync(a, b, RATE, beats);
}

// Sync repair for sung clips. A model that performs an audio slice can return the performance a
// little early or late. Its clip's own soundtrack is that slice (or a re-render of it), so the
// lag where the two line up says how far to shift the picture so the lips land on the song.
import { spawn } from "node:child_process";
import { settings } from "./env.ts";

const RATE = 4000;
const ENVELOPE_HZ = 1000;
/** Search window either side, in seconds. */
const MAX_LAG = 0.5;
/** Below this normalised correlation the two do not share a performance, so nothing is shifted. */
const MIN_CONFIDENCE = 0.35;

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

/** Rising edges of the loudness envelope at 1 kHz: hits, syllables and notes, independent of level. */
export function transients(samples: Float32Array, rate = RATE): Float64Array {
  const step = Math.round(rate / ENVELOPE_HZ), smooth = Math.round(rate * 0.01);
  const env = new Float64Array(Math.floor(samples.length / step));
  let acc = 0;
  const abs = Float64Array.from(samples, Math.abs);
  for (let i = 0; i < abs.length; i += 1) {
    acc += abs[i] - (i >= smooth ? abs[i - smooth] : 0);
    if (i % step === 0 && i / step < env.length) env[i / step] = acc / smooth;
  }
  const rise = new Float64Array(env.length);
  for (let i = 1; i < env.length; i += 1) rise[i] = Math.max(0, env[i] - env[i - 1]);
  return rise;
}

/** The lag (seconds) at which `clip` best matches `reference`: positive when the clip runs late. */
export function bestLag(clip: Float64Array, reference: Float64Array, maxLag = MAX_LAG * ENVELOPE_HZ): { lag: number; confidence: number } {
  let best = { lag: 0, confidence: -1 };
  const n = Math.min(clip.length, reference.length);
  for (let lag = -maxLag; lag <= maxLag; lag += 1) {
    let dot = 0, ea = 0, eb = 0;
    for (let i = Math.max(0, -lag); i < n && i + lag < clip.length; i += 1) {
      const a = clip[i + lag], b = reference[i];
      dot += a * b; ea += a * a; eb += b * b;
    }
    const c = ea > 0 && eb > 0 ? dot / Math.sqrt(ea * eb) : 0;
    if (c > best.confidence) best = { lag, confidence: c };
  }
  return { lag: best.lag / ENVELOPE_HZ, confidence: best.confidence };
}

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

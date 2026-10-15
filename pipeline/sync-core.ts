// The math of sync repair for sung clips, pure so the Node studio and the browser share it. A model that performs an
// audio slice returns its performance a little early or late (the lag), and may stop following the song part-way
// (the divergence): past that point the lips no longer match the words, so the cut leaves the clip on the last beat
// or eighth before it and covers the rest.
//
// The divergence rule follows Claudia's avsync (MIT, see THIRD_PARTY_NOTICES.md): 10 ms frames, a local match over
// 100 ms (here: loudness moving together), and divergence = the first 300 ms stretch that is mostly sung (>= 60 % active) but barely matched (< 30 %)
// and never recovers with a 400 ms matched run. Claudia matches log-mel frames; this matches loudness envelopes.

export const ENVELOPE_HZ = 1000;
/** Search window either side, in seconds. */
export const MAX_LAG = 0.5;
/** Below this normalised correlation the two do not share a performance, so nothing is shifted. */
export const MIN_CONFIDENCE = 0.35;

const FRAME = 10; // envelope samples per 10 ms frame
const WINDOW = 50; // half of the 100 ms match window, in envelope samples
const STRETCH = 30; // 300 ms
const RECOVER = 40; // 400 ms
const MATCHED = 0.5; // local correlation that counts as following the song

/** The loudness envelope at 1 kHz (10 ms moving average of the rectified signal). */
export function envelope(samples: Float32Array, rate: number): Float64Array {
  const step = Math.round(rate / ENVELOPE_HZ), smooth = Math.round(rate * 0.01);
  const env = new Float64Array(Math.floor(samples.length / step));
  let acc = 0;
  const abs = Float64Array.from(samples, Math.abs);
  for (let i = 0; i < abs.length; i += 1) {
    acc += abs[i] - (i >= smooth ? abs[i - smooth] : 0);
    if (i % step === 0 && i / step < env.length) env[i / step] = acc / smooth;
  }
  return env;
}

/** Rising edges of the loudness envelope at 1 kHz: hits, syllables and notes, independent of level. */
export function transients(samples: Float32Array, rate: number): Float64Array {
  const env = envelope(samples, rate);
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

/** Whether 100 ms of the clip (shifted by `lag` samples) follows the reference around `centre`: loudness moving together. */
function follows(clip: Float64Array, reference: Float64Array, lag: number, centre: number): boolean {
  const from = Math.max(0, centre - WINDOW, -lag), to = Math.min(reference.length, centre + WINDOW, clip.length - lag);
  const n = to - from;
  if (n < WINDOW) return false;
  let sa = 0, sb = 0;
  for (let t = from; t < to; t += 1) { sa += clip[t + lag]; sb += reference[t]; }
  const ma = sa / n, mb = sb / n;
  let dot = 0, va = 0, vb = 0;
  for (let t = from; t < to; t += 1) {
    const a = clip[t + lag] - ma, b = reference[t] - mb;
    dot += a * b; va += a * a; vb += b * b;
  }
  // A held note: both steady (spread under a tenth of the level) is a match; one steady and one moving is not.
  const steady = (v: number, m: number) => m <= 0 || Math.sqrt(v / n) < 0.1 * m;
  if (steady(va, ma) || steady(vb, mb)) return steady(va, ma) && steady(vb, mb) && ma > 0 && mb > 0;
  return dot / Math.sqrt(va * vb) >= MATCHED;
}

/**
 * Where the clip stops following the reference, in seconds on the reference's clock, or null when it follows to the
 * end. `lag` is the clip's offset (from bestLag), in seconds.
 */
export function divergence(clipEnv: Float64Array, referenceEnv: Float64Array, lag: number): number | null {
  const shift = Math.round(lag * ENVELOPE_HZ);
  const frames = Math.floor(Math.min(referenceEnv.length, clipEnv.length - shift) / FRAME);
  if (frames < STRETCH) return null;
  const level = Array.from({ length: frames }, (_, k) => referenceEnv.subarray(k * FRAME, k * FRAME + FRAME).reduce((a, b) => a + b, 0) / FRAME);
  const loud = [...level].sort((a, b) => a - b)[Math.floor(frames * 0.9)];
  if (!(loud > 0)) return null;
  const active = level.map((v) => v >= 0.25 * loud);
  const matched = Array.from({ length: frames }, (_, k) => follows(clipEnv, referenceEnv, shift, k * FRAME + FRAME / 2));
  // The start of the last 400 ms matched run: a stretch must begin after it (it never recovers).
  let lastRun = -1;
  for (let k = 0, run = 0; k < frames; k += 1) {
    run = matched[k] ? run + 1 : 0;
    if (run >= RECOVER) lastRun = k - run + 1;
  }
  for (let s = Math.max(0, lastRun + 1); s + STRETCH <= frames; s += 1) {
    let on = 0, hit = 0;
    for (let k = s; k < s + STRETCH; k += 1) { if (active[k]) on += 1; if (matched[k]) hit += 1; }
    if (on >= 0.6 * STRETCH && hit < 0.3 * STRETCH) {
      // Where the clip let go: a moment of chance agreement can delay the stretch, so walk back (at most one stretch)
      // to the earliest unmatched frame from which, up to the stretch, less than half is matched.
      let at = s;
      for (let d = s - 1, hits = 0; d >= Math.max(0, s - STRETCH); d -= 1) {
        if (matched[d]) hits += 1;
        else if (hits < 0.5 * (s - d)) at = d;
      }
      while (at < frames && matched[at]) at += 1;
      return (at * FRAME) / ENVELOPE_HZ;
    }
  }
  return null;
}

/**
 * Where to cut a clip that stops following the song at `syncedUntil`: the last beat or eighth (halfway between two
 * beats) at or before it, on the same clock; with no beats, the synced-until point itself. 0 when none fits.
 */
export function cutPoint(syncedUntil: number, beats: readonly number[]): number {
  if (!beats.length) return Math.floor(syncedUntil * 100) / 100;
  const marks = [...beats];
  for (let i = 1; i < beats.length; i += 1) marks.push((beats[i - 1] + beats[i]) / 2);
  const fit = marks.filter((t) => t <= syncedUntil + 1e-6);
  return fit.length ? Math.max(...fit) : 0;
}

export type SyncCheck = { offset: number; confidence: number; syncedUntil: number; divergence: number | null; cutAt: number | null };

/**
 * The whole check on decoded audio: the lag, how sure it is, how long the clip follows the song, and where to cut it
 * when it stops (null when it follows to the end). `beats` are on the reference's clock (the scene's own time).
 * Null when the two do not clearly share a performance.
 */
export function checkSync(clip: Float32Array, reference: Float32Array, rate: number, beats: readonly number[]): SyncCheck | null {
  const { lag, confidence } = bestLag(transients(clip, rate), transients(reference, rate));
  if (confidence < MIN_CONFIDENCE) return null;
  const until = divergence(envelope(clip, rate), envelope(reference, rate), lag);
  const length = reference.length / rate;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    offset: round(lag),
    confidence: Math.round(confidence * 100) / 100,
    syncedUntil: round(until ?? length),
    divergence: until === null ? null : round(until),
    cutAt: until === null ? null : round(cutPoint(until, beats)),
  };
}

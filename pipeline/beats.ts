// Beat and bar grid of a song, in plain TypeScript (no numpy), so a slop reel can cut
// on the music. The method follows python/analyze_track.py: a spectral-flux onset
// envelope, tempo from its autocorrelation (70–180 BPM, folded into 90–150), then
// dynamic-programming beat tracking (Ellis 2007) so the grid follows small tempo drift
// instead of sliding off over a three-minute song. Bars are 4/4: the downbeat phase is
// the one whose beats carry the most low-end onset (kicks land on the one).
import { spawn } from "node:child_process";
import { settings } from "./env.ts";

export type BeatGrid = { bpm: number; beats: number[]; downbeats: number[]; duration: number; confidence: number };

const SR = 11_025;
const N = 1024;
const HOP = 128;
/** Below this, the onset envelope has no steady pulse worth cutting to (a drone, speech, silence). */
const MIN_CONFIDENCE = 0.15;
/**
 * The 99th-percentile onset over the median one: below this the "onsets" are ripple, not hits.
 * Measured 2026-10-14: a steady tone 1.3, a tone pulsing in volume 2.7, pink noise 1.2; a dense,
 * loudly mastered amapiano remix only 3.9–4.4 (its busy bed raises the median).
 */
const MIN_SPIKINESS = 3.5;

/** In-place iterative radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k += 1) {
        const cos = Math.cos(step * k), sin = Math.sin(step * k);
        const a = start + k, b = a + size / 2;
        const tr = re[b] * cos - im[b] * sin, ti = re[b] * sin + im[b] * cos;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
}

const standardize = (x: Float64Array) => {
  let mean = 0;
  for (const v of x) mean += v;
  mean /= x.length || 1;
  let sd = 0;
  for (const v of x) sd += (v - mean) ** 2;
  sd = Math.sqrt(sd / (x.length || 1));
  return { values: x.map((v) => (sd > 1e-9 ? (v - mean) / sd : 0)), sd };
};

type Frames = {
  /** Onset strength (half-wave rectified log-magnitude flux), full band and below 200 Hz. */
  full: Float64Array;
  low: Float64Array;
  /** Loudness (RMS of the windowed frame). */
  rms: Float64Array;
  /** Power below 200 Hz (kicks, bass): what makes the one of a bar. */
  lowPower: Float64Array;
  /** Share of the frame's power between 300 and 3,400 Hz, where a voice sits. */
  voiceShare: Float64Array;
  /** Spectral flatness in that band: near 0 for a tonal sound (a voice, a lead), near 1 for noise (hats, crowd). */
  voiceFlatness: Float64Array;
};

/** One FFT pass over the song: everything the beat grid and the song profile read. */
function onsets(samples: Float32Array): Frames {
  const frames = Math.max(0, 1 + Math.floor((samples.length - N) / HOP));
  const full = new Float64Array(frames), low = new Float64Array(frames);
  const rms = new Float64Array(frames), voiceShare = new Float64Array(frames), voiceFlatness = new Float64Array(frames), lowPower = new Float64Array(frames);
  const voiceFrom = Math.floor((300 * N) / SR), voiceTo = Math.ceil((3400 * N) / SR);
  const window = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const lowBins = Math.ceil((200 * N) / SR);
  let previous = new Float64Array(N / 2 + 1);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f += 1) {
    let power = 0;
    for (let i = 0; i < N; i += 1) { re[i] = samples[f * HOP + i] * window[i]; im[i] = 0; power += re[i] * re[i]; }
    rms[f] = Math.sqrt(power / N);
    fft(re, im);
    const mag = new Float64Array(N / 2 + 1);
    let all = 0, bass = 0, total = 0, band = 0, logSum = 0, lowSum = 0;
    for (let k = 0; k <= N / 2; k += 1) {
      const m = Math.hypot(re[k], im[k]);
      mag[k] = Math.log1p(m);
      const rise = f ? Math.max(0, mag[k] - previous[k]) : 0;
      all += rise;
      if (k < lowBins) { bass += rise; lowSum += m * m; }
      total += m * m;
      if (k >= voiceFrom && k <= voiceTo) { band += m * m; logSum += Math.log(m + 1e-9); }
    }
    full[f] = all; low[f] = bass; lowPower[f] = lowSum;
    voiceShare[f] = total > 1e-12 ? band / total : 0;
    const bins = voiceTo - voiceFrom + 1;
    const arithmetic = Math.sqrt(band / bins);
    voiceFlatness[f] = arithmetic > 1e-9 ? Math.exp(logSum / bins) / arithmetic : 1;
    previous = mag;
  }
  return { full, low, rms, voiceShare, voiceFlatness, lowPower };
}

/** The beat and bar grid of mono samples at 11,025 Hz, or null when there is no steady pulse. */
export function beatGrid(samples: Float32Array): BeatGrid | null {
  return gridFrom(onsets(samples), samples.length / SR);
}

function gridFrom(raw: Frames, duration: number): BeatGrid | null {
  const fps = SR / HOP;
  const { values: fullEnv, sd } = standardize(raw.full);
  const { values: lowEnv } = standardize(raw.low);
  if (sd < 1e-6 || fullEnv.length < fps * 4) return null;
  // Real beats are spikes: the loud onsets stand far above the typical frame. A steady tone's
  // frame-to-frame ripple is periodic too, but flat, so it is refused here.
  const sorted = Array.from(raw.full).sort((a, b) => a - b);
  const spikiness = sorted[Math.floor(sorted.length * 0.99)] / Math.max(1e-9, sorted[Math.floor(sorted.length * 0.5)]);
  if (spikiness < MIN_SPIKINESS) return null;
  // Kicks and snares sit on the beat and hats often sit off it, so the low band usually leads.
  let env = lowEnv.map((v, i) => v + 0.5 * fullEnv[i]);

  // Tempo: the autocorrelation peak between 70 and 180 BPM, refined between lags.
  const minLag = Math.floor((fps * 60) / 180), maxLag = Math.ceil((fps * 60) / 70);
  let energy = 0;
  for (const v of env) energy += v * v;
  const acOf = (e: ArrayLike<number>) => (lag: number) => {
    let s = 0;
    for (let i = 0; i + lag < e.length; i += 1) s += e[i] * e[i + lag];
    return s / (e.length - lag);
  };
  const peak = (ac: (lag: number) => number) => {
    let bestLag = minLag, bestValue = -Infinity;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      const v = ac(lag);
      if (v > bestValue) { bestValue = v; bestLag = lag; }
    }
    return { bestLag, bestValue };
  };
  let ac = acOf(env);
  let { bestLag, bestValue } = peak(ac);
  // A bass line repeating every 1.5 beats (a dotted or 3-3-2 pattern, as in amapiano) pulls the
  // low-led envelope to 2/3 of the tempo. An octave error cannot make a 3:2 ratio, so when the full
  // mix pulses exactly 1.5 times faster, its pulse is the beat and it leads the tracking too.
  const fullPeak = peak(acOf(fullEnv));
  if (Math.abs((bestLag / fullPeak.bestLag) / 1.5 - 1) < 0.03) {
    env = fullEnv.map((v, i) => v + 0.5 * lowEnv[i]);
    energy = 0;
    for (const v of env) energy += v * v;
    ac = acOf(env);
    bestLag = fullPeak.bestLag;
    bestValue = ac(bestLag);
  }
  const confidence = bestValue / (energy / env.length);
  if (confidence < MIN_CONFIDENCE) return null;
  const [l, c, r] = [ac(bestLag - 1), bestValue, ac(bestLag + 1)];
  const shift = l - 2 * c + r === 0 ? 0 : (0.5 * (l - r)) / (l - 2 * c + r);
  let bpm = (60 * fps) / (bestLag + Math.max(-0.5, Math.min(0.5, shift)));
  while (bpm < 90) bpm *= 2;
  while (bpm > 150) bpm /= 2;
  const period = (60 * fps) / bpm;

  // Beats: each frame's best score is its onset plus the best earlier beat about one period back.
  const tightness = 100;
  const score = new Float64Array(env.length), from = new Int32Array(env.length).fill(-1);
  for (let t = 0; t < env.length; t += 1) {
    let best = 0, arg = -1;
    for (let p = Math.max(0, Math.round(t - 2 * period)); p <= t - Math.round(period / 2); p += 1) {
      const v = score[p] - tightness * Math.log((t - p) / period) ** 2;
      if (arg < 0 || v > best) { best = v; arg = p; }
    }
    score[t] = env[t] + (arg >= 0 ? best : 0);
    from[t] = arg;
  }
  // Start from the best-scoring frame in the last period and walk back.
  let end = env.length - 1;
  for (let t = Math.max(0, env.length - Math.round(period)); t < env.length; t += 1) if (score[t] > score[end]) end = t;
  const frames: number[] = [];
  for (let t = end; t >= 0; t = from[t]) {
    frames.push(t);
    if (from[t] < 0) break;
  }
  frames.reverse();
  // Frame f's window starts at f·HOP; a hit registers once it is about a quarter of the way in
  // from the window's leading edge (measured on synthetic kicks: a half-window correction read
  // 27 ms early at every tempo, with 3 ms of spread).
  const beats = frames.map((f) => Math.max(0, (f * HOP + (3 * N) / 4) / SR));

  // Bars: the 4/4 phase whose beats hit hardest in the low end (the kick on the one). Energy just
  // after each beat is steadier than onset flux, which lossy encoding (AAC) can reshuffle.
  const hit = (f: number) => {
    let e = 0;
    for (let k = f; k < Math.min(raw.lowPower.length, f + 8); k += 1) e += raw.lowPower[k];
    return Math.log1p(e);
  };
  let phase = 0, phaseScore = -Infinity;
  for (let p = 0; p < 4; p += 1) {
    let s = 0, n = 0;
    for (let k = p; k < frames.length; k += 4) { s += hit(frames[k]); n += 1; }
    if (n && s / n > phaseScore) { phaseScore = s / n; phase = p; }
  }
  const downbeats = beats.filter((_, k) => k % 4 === phase);
  return { bpm: Math.round(bpm * 10) / 10, beats, downbeats, duration, confidence: Math.round(confidence * 1000) / 1000 };
}

/** Decodes any audio file to mono 11,025 Hz samples with ffmpeg and finds its grid (null: no steady pulse). */
export async function analyzeBeats(file: string, maxSeconds = 600): Promise<BeatGrid | null> {
  const raw = await runBinary(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-t", String(maxSeconds), "-i", file, "-vn", "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"]);
  return beatGrid(new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4)));
}

function runBinary(command: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg exited ${code}: ${err.trim().split("\n").slice(-3).join(" ")}`))));
  });
}

export type CutPlan = { songStart: number; lengths: number[]; snapped: boolean };

/**
 * Where each scene ends. Generated clips can only be trimmed, never stretched, so each
 * scene ends on the last bar line (else the last beat) that fits inside its clip, and no
 * sooner than half the clip. The song starts on its first downbeat when that comes within
 * the first four seconds, so the cut opens on the one. Without a grid the clips play whole.
 */
export function planCuts(grid: BeatGrid | null, clipSeconds: number[]): CutPlan {
  if (!grid || !grid.downbeats.length) return { songStart: 0, lengths: clipSeconds.slice(), snapped: false };
  const songStart = grid.downbeats[0] <= 4 ? grid.downbeats[0] : 0;
  const bars = grid.downbeats.map((t) => t - songStart).filter((t) => t > 0);
  const beats = grid.beats.map((t) => t - songStart).filter((t) => t > 0);
  const lengths: number[] = [];
  let cursor = 0;
  for (const seconds of clipSeconds) {
    const earliest = cursor + Math.max(1.5, seconds / 2), latest = cursor + seconds;
    const inWindow = (times: number[]) => times.filter((t) => t >= earliest - 1e-6 && t <= latest + 1e-6);
    const boundary = inWindow(bars).at(-1) ?? inWindow(beats).at(-1) ?? latest;
    lengths.push(Math.round((boundary - cursor) * 1000) / 1000);
    cursor = boundary;
  }
  return { songStart: Math.round(songStart * 1000) / 1000, lengths, snapped: true };
}

/** The sample rate beatGrid expects. */
export const ANALYSIS_RATE = SR;

export type Bar = {
  start: number;
  end: number;
  /** Loudness relative to the rest of the song, 0 (its quietest bars) to 1 (its loudest). */
  energy: number;
  /** How voice-like the bar sounds, 0 to 1: tonal energy in the voice band. A heuristic, not a vocal detector. */
  vocal: number;
};
export type SongProfile = { grid: BeatGrid; bars: Bar[]; drop: number | null; duration: number };

/** Above this a bar probably carries a voice (calibrated on synthetic voice and drum tracks only). */
export const VOCAL_THRESHOLD = 0.5;
const VOICE_REF = 0.35;

const percentile = (values: number[], q: number) => {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))] ?? 0;
};

/** The song bar by bar: loudness, how voice-like it is, and the drop (the biggest lasting jump in energy). */
export function songProfile(samples: Float32Array): SongProfile | null {
  const duration = samples.length / SR;
  const frames = onsets(samples);
  const grid = gridFrom(frames, duration);
  if (!grid || grid.downbeats.length < 2) return null;
  const barLength = grid.downbeats[1] - grid.downbeats[0];
  const edges = [...grid.downbeats, Math.min(duration, grid.downbeats[grid.downbeats.length - 1] + barLength)];
  const frameAt = (t: number) => Math.max(0, Math.min(frames.rms.length, Math.round((t * SR - (3 * N) / 4) / HOP)));
  const raw = edges.slice(0, -1).map((start, i) => {
    const end = edges[i + 1];
    let loud = 0, voice = 0, n = 0;
    for (let f = frameAt(start); f < frameAt(end); f += 1) {
      loud += frames.rms[f] ** 2;
      voice += frames.voiceShare[f] * (1 - frames.voiceFlatness[f]);
      n += 1;
    }
    return { start, end, db: 10 * Math.log10((n ? loud / n : 0) + 1e-12), voice: n ? voice / n : 0 };
  }).filter((b) => b.end - b.start > 0.25 * barLength);
  const lo = percentile(raw.map((b) => b.db), 0.1), hi = percentile(raw.map((b) => b.db), 0.95);
  const bars: Bar[] = raw.map((b) => ({
    start: b.start,
    end: b.end,
    energy: Math.round(Math.max(0, Math.min(1, hi - lo > 0.5 ? (b.db - lo) / (hi - lo) : 0.5)) * 100) / 100,
    vocal: Math.round(Math.max(0, Math.min(1, b.voice / VOICE_REF)) * 100) / 100,
  }));
  let drop: number | null = null, best = 0.3;
  for (let k = 2; k < bars.length; k += 1) {
    const before = bars.slice(Math.max(0, k - 4), k), after = bars.slice(k, k + 2);
    const jump = after.reduce((a, b) => a + b.energy, 0) / after.length - before.reduce((a, b) => a + b.energy, 0) / before.length;
    if (bars[k].energy >= 0.6 && jump > best) { best = jump; drop = k; }
  }
  return { grid, bars, drop: drop === null ? null : bars[drop].start, duration };
}

export async function analyzeSong(file: string, maxSeconds = 600): Promise<SongProfile | null> {
  const raw = await runBinary(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-t", String(maxSeconds), "-i", file, "-vn", "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"]);
  return songProfile(new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4)));
}

/**
 * The best stretch of the song for a reel of about `seconds`: whole bars, as loud as the song
 * gets, and opening on (or just before) the drop when there is one, so the reel hooks at once.
 */
export function bestWindow(profile: SongProfile, seconds: number): { start: number; end: number; firstBar: number; lastBar: number; hooksOnDrop: boolean } {
  const { bars, drop } = profile;
  const dropBar = drop === null ? -1 : bars.findIndex((b) => b.start === drop);
  let best = { score: -Infinity, first: 0, last: 0 };
  for (let first = 0; first < bars.length; first += 1) {
    let last = first;
    while (last + 1 < bars.length && bars[last + 1].end - bars[first].start <= seconds + 0.01) last += 1;
    const span = bars.slice(first, last + 1);
    const length = span[span.length - 1].end - span[0].start;
    if (length < Math.min(seconds, profile.duration) * 0.75) continue;
    const loud = span.reduce((a, b) => a + b.energy, 0) / span.length;
    const hook = dropBar >= first && dropBar <= first + 1 ? 0.3 : dropBar >= first && dropBar <= last ? 0.1 : 0;
    const score = loud + hook;
    if (score > best.score + 1e-9) best = { score, first, last };
  }
  return { start: bars[best.first].start, end: bars[best.last].end, firstBar: best.first, lastBar: best.last, hooksOnDrop: dropBar >= best.first && dropBar <= best.first + 1 };
}

export type Pace = "calm" | "music" | "hype";
export type ShotRole = "hook" | "establish" | "build" | "peak" | "breathe" | "drop" | "payoff";
export type PacedScene = { start: number; cut: number; seconds: number; bars: number; energy: number; vocal: number; role: ShotRole; lipSync: boolean };

/**
 * Scenes for a window of the song: each spans whole bars (calm: 4; music: 2 when loud, else 4;
 * hype: 2, or 1 when very loud), a scene always starts on the drop, and no scene outlasts the
 * longest clip. Each scene is generated at the shortest clip length that covers it.
 */
export function pacedScenes(profile: SongProfile, window: { firstBar: number; lastBar: number }, pace: Pace, durations: readonly number[], words?: readonly { text: string; start: number; end: number }[]): PacedScene[] {
  // With lyrics, no scene ends in the middle of a sung word (a bar line one either side is used instead),
  // and a scene counts as sung when it holds at least two words.
  const inWord = (t: number) => Boolean(words?.some((w) => t > w.start + 0.05 && t < w.end - 0.05));
  const sung = (from: number, to: number) => (words ?? []).filter((w) => w.end > from && w.start < to).length >= 2;
  const bars = profile.bars.slice(window.firstBar, window.lastBar + 1);
  const dropBar = profile.drop === null ? -1 : bars.findIndex((b) => b.start === profile.drop);
  const longest = Math.max(...durations);
  const want = (b: Bar) => pace === "calm" ? 4 : pace === "music" ? (b.energy >= 0.6 ? 2 : 4) : b.energy >= 0.85 && b.end - b.start >= 2 ? 1 : 2;
  const scenes: PacedScene[] = [];
  for (let i = 0; i < bars.length;) {
    let n = Math.max(1, Math.min(want(bars[i]), bars.length - i));
    if (dropBar > i && dropBar < i + n) n = dropBar - i;
    while (n > 1 && bars[i + n - 1].end - bars[i].start > longest) n -= 1;
    const endOf = (k: number) => bars[i + k - 1].end;
    if (words?.length && i + n < bars.length && inWord(endOf(n))) {
      if (n > 1 && !inWord(endOf(n - 1))) n -= 1;
      else if (i + n < bars.length && endOf(n + 1) - bars[i].start <= longest && !inWord(endOf(n + 1)) && !(dropBar > i && dropBar < i + n + 1)) n += 1;
    }
    // Don't leave a lone bar at the end; fold it in when it fits.
    if (bars.length - (i + n) === 1 && bars[bars.length - 1].end - bars[i].start <= longest) n += 1;
    const span = bars.slice(i, i + n);
    const cut = Math.round((span[span.length - 1].end - span[0].start) * 1000) / 1000;
    const energy = span.reduce((a, b) => a + b.energy, 0) / n, vocal = span.reduce((a, b) => a + b.vocal, 0) / n;
    const lipSync = words ? sung(span[0].start, span[span.length - 1].end) : vocal >= VOCAL_THRESHOLD;
    scenes.push({ start: span[0].start, cut, seconds: durations.filter((d) => d >= cut - 0.001).sort((a, b) => a - b)[0] ?? longest, bars: n, energy: Math.round(energy * 100) / 100, vocal: Math.round(vocal * 100) / 100, role: "build", lipSync });
    i += n;
  }
  scenes.forEach((scene, k) => {
    scene.role = k === 0 ? (scene.energy >= 0.6 ? "hook" : "establish")
      : scene.start === profile.drop ? "drop"
      : k === scenes.length - 1 ? "payoff"
      // The scene that leads into the drop is the build-up, however quiet it is.
      : scenes[k + 1]?.start === profile.drop ? "build"
      : scene.energy >= 0.6 ? "peak" : scene.energy < 0.4 ? "breathe" : "build";
  });
  return scenes;
}

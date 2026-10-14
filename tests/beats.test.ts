// Beat and bar grid on synthetic tracks with known tempo, phase and bar accents, and the
// cut planner that ends each scene on a bar line. One test decodes a real WAV through ffmpeg.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { analyzeBeats, ANALYSIS_RATE, beatGrid, bestWindow, pacedScenes, planCuts, songProfile, VOCAL_THRESHOLD, type BeatGrid, type SongProfile } from "../pipeline/beats.ts";

/** A drum loop: a kick on every beat (louder on the one), a hat on every off-beat, a quiet pad. */
function drumLoop({ bpm, seconds, offset, rate = ANALYSIS_RATE }: { bpm: number; seconds: number; offset: number; rate?: number }): { samples: Float32Array; beats: number[]; downbeats: number[] } {
  const samples = new Float32Array(Math.round(seconds * rate));
  let seed = 7;
  const noise = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  for (let i = 0; i < samples.length; i += 1) samples[i] = 0.02 * Math.sin((2 * Math.PI * 220 * i) / rate);
  const beats: number[] = [], downbeats: number[] = [];
  const period = 60 / bpm;
  for (let k = 0; offset + k * period < seconds - 0.2; k += 1) {
    const t = offset + k * period;
    beats.push(t);
    if (k % 4 === 0) downbeats.push(t);
    const gain = k % 4 === 0 ? 1 : 0.55;
    const start = Math.round(t * rate);
    for (let i = 0; i < rate * 0.15 && start + i < samples.length; i += 1) samples[start + i] += gain * Math.exp(-i / (rate * 0.04)) * Math.sin((2 * Math.PI * 55 * i) / rate);
    const hat = Math.round((t + period / 2) * rate);
    for (let i = 0; i < rate * 0.03 && hat + i < samples.length; i += 1) samples[hat + i] += 0.25 * Math.exp(-i / (rate * 0.008)) * noise();
  }
  return { samples, beats, downbeats };
}

const nearest = (t: number, truth: number[]) => Math.min(...truth.map((x) => Math.abs(x - t)));

test("a 100 BPM loop gives its tempo, beats within 30 ms, and bars on the accented kick", () => {
  const loop = drumLoop({ bpm: 100, seconds: 40, offset: 0.3 });
  const grid = beatGrid(loop.samples) as BeatGrid;
  assert.ok(grid, "a steady drum loop has a grid");
  assert.ok(Math.abs(grid.bpm - 100) < 1.5, `bpm ${grid.bpm}`);
  const inner = grid.beats.filter((t) => t > 1 && t < 39);
  assert.ok(inner.length >= 60, `found ${inner.length} beats`);
  const worst = Math.max(...inner.map((t) => nearest(t, loop.beats)));
  assert.ok(worst < 0.03, `worst beat error ${(worst * 1000).toFixed(1)} ms`);
  const bars = grid.downbeats.filter((t) => t > 1 && t < 39);
  assert.ok(bars.every((t) => nearest(t, loop.downbeats) < 0.03), "every bar line is on an accented kick");
});

test("the grid holds over a three-minute song at an awkward tempo", () => {
  const loop = drumLoop({ bpm: 127, seconds: 180, offset: 1.1 });
  const grid = beatGrid(loop.samples) as BeatGrid;
  assert.ok(Math.abs(grid.bpm - 127) < 1.5, `bpm ${grid.bpm}`);
  const late = grid.beats.filter((t) => t > 170 && t < 179);
  assert.ok(late.length > 10 && late.every((t) => nearest(t, loop.beats) < 0.03), "no drift by the end of the song");
});

/**
 * Amapiano-style: a shaker and a chord stab on every beat, a long, loud log-drum bass every 1.5
 * beats (a dotted ostinato), over a busy bed. The bass alone repeats at 2/3 of the tempo. The bed is
 * set so the onsets stand out about as much as in a loudly mastered remix (spikiness ≈ 4.3).
 */
function dottedBass({ bpm, seconds, offset, rate = ANALYSIS_RATE }: { bpm: number; seconds: number; offset: number; rate?: number }): { samples: Float32Array; beats: number[] } {
  const samples = new Float32Array(Math.round(seconds * rate));
  let seed = 11;
  const noise = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  for (let i = 0; i < samples.length; i += 1) samples[i] = 0.03 * noise() + 0.05 * Math.sin((2 * Math.PI * 330 * i) / rate);
  const period = 60 / bpm, beats: number[] = [];
  let previous = 0;
  for (let k = 0; offset + k * period < seconds - 0.3; k += 1) {
    const t = offset + k * period;
    beats.push(t);
    const at = Math.round(t * rate);
    // The shaker is differenced noise (highs only); the stab is a C–E dyad.
    for (let i = 0; i < rate * 0.04 && at + i < samples.length; i += 1) { const n = noise(); samples[at + i] += 0.06 * Math.exp(-i / (rate * 0.01)) * (n - previous); previous = n; }
    for (let i = 0; i < rate * 0.12 && at + i < samples.length; i += 1) samples[at + i] += 0.2 * Math.exp(-i / (rate * 0.05)) * (Math.sin((2 * Math.PI * 523 * i) / rate) + Math.sin((2 * Math.PI * 659 * i) / rate));
  }
  for (let t = offset; t < seconds - 0.3; t += 1.5 * period) {
    const at = Math.round(t * rate);
    for (let i = 0; i < rate * 0.3 && at + i < samples.length; i += 1) samples[at + i] += 2 * Math.exp(-i / (rate * 0.12)) * Math.sin((2 * Math.PI * 50 * i) / rate);
  }
  return { samples, beats };
}

test("a dotted bass line over a straight beat gives the beat's tempo, not the bass's", () => {
  const track = dottedBass({ bpm: 115, seconds: 40, offset: 0.4 });
  const grid = beatGrid(track.samples) as BeatGrid;
  assert.ok(grid, "a busy mix with a clear beat still has a grid");
  assert.ok(Math.abs(grid.bpm - 115) < 1.5, `bpm ${grid?.bpm} (the bass alone repeats at ${(115 / 1.5).toFixed(1)})`);
  const inner = grid.beats.filter((t) => t > 2 && t < 38);
  const worst = Math.max(...inner.map((t) => nearest(t, track.beats)));
  assert.ok(worst < 0.04, `beats land on the shaker, worst error ${(worst * 1000).toFixed(1)} ms`);
});

test("a steady tone has no pulse to cut to", () => {
  const tone = Float32Array.from({ length: ANALYSIS_RATE * 20 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / ANALYSIS_RATE));
  assert.equal(beatGrid(tone), null);
});

test("each scene ends on the last bar line inside its clip, and the song opens on the one", () => {
  const grid: BeatGrid = { bpm: 100, beats: Array.from({ length: 40 }, (_, k) => 0.3 + k * 0.6), downbeats: Array.from({ length: 10 }, (_, k) => 0.3 + k * 2.4), duration: 24, confidence: 0.5 };
  const plan = planCuts(grid, [6, 6, 10]);
  assert.equal(plan.songStart, 0.3);
  assert.deepEqual(plan.lengths, [4.8, 4.8, 9.6], "bars are 2.4 s at 100 BPM; a 6 s clip keeps two bars, a 10 s clip four");
  assert.ok(plan.lengths.every((len, i) => len <= [6, 6, 10][i]), "a clip is only ever trimmed");
  assert.deepEqual(planCuts(null, [6, 10]), { songStart: 0, lengths: [6, 10], snapped: false });
});

test("a scene too short for a bar line ends on a beat instead", () => {
  const grid: BeatGrid = { bpm: 60, beats: Array.from({ length: 30 }, (_, k) => k * 1), downbeats: Array.from({ length: 8 }, (_, k) => k * 4), duration: 30, confidence: 0.5 };
  assert.deepEqual(planCuts(grid, [3, 6]).lengths, [3, 5], "no bar line falls in 1.5–3 s, so the first scene ends on beat 3; the second on the bar at 8 s");
});

test("an uploaded WAV is decoded with ffmpeg and analysed", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "beats-"));
  try {
    const rate = 44_100;
    const { samples } = drumLoop({ bpm: 120, seconds: 20, offset: 0.5, rate });
    const pcm = Buffer.alloc(samples.length * 2);
    samples.forEach((v, i) => pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 20000))), i * 2));
    const header = Buffer.alloc(44);
    header.write("RIFF", 0); header.writeUInt32LE(36 + pcm.length, 4); header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(pcm.length, 40);
    const file = path.join(dir, "loop.wav");
    await writeFile(file, Buffer.concat([header, pcm]));
    const grid = await analyzeBeats(file);
    assert.ok(grid && Math.abs(grid.bpm - 120) < 1.5, `bpm ${grid?.bpm}`);
    assert.ok(Math.abs((grid as BeatGrid).downbeats[0] - 0.5) < 0.03, `first bar at ${(grid as BeatGrid).downbeats[0]}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/** 2 s bars at 120 BPM from 0.5 s: quiet drums, a drop to loud drums at bar 8, and a sung voice on bars 12–15. */
function arrangedSong(): Float32Array {
  const rate = ANALYSIS_RATE, seconds = 40, x = new Float32Array(seconds * rate);
  let seed = 3;
  const noise = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  const bar = (t: number) => Math.floor((t - 0.5) / 2);
  for (let k = 0; 0.5 + k * 0.5 < seconds - 0.2; k += 1) {
    const t = 0.5 + k * 0.5, loud = bar(t) >= 8 ? 1 : 0.3, start = Math.round(t * rate);
    for (let i = 0; i < rate * 0.15 && start + i < x.length; i += 1) x[start + i] += loud * (k % 4 ? 0.6 : 1) * Math.exp(-i / (rate * 0.04)) * Math.sin((2 * Math.PI * 55 * i) / rate);
    const hat = Math.round((t + 0.25) * rate);
    for (let i = 0; i < rate * 0.03 && hat + i < x.length; i += 1) x[hat + i] += 0.3 * loud * Math.exp(-i / (rate * 0.008)) * noise();
  }
  for (let i = 0; i < x.length; i += 1) {
    const t = i / rate, b = bar(t);
    if (b < 12 || b > 15) continue;
    const f0 = 220 * (1 + 0.01 * Math.sin(2 * Math.PI * 5 * t));
    let v = 0;
    for (let h = 1; h <= 8; h += 1) v += Math.sin(2 * Math.PI * f0 * h * t) / h;
    x[i] += 0.08 * v;
  }
  return x;
}

test("the song profile finds the drop and the bars that carry a voice", () => {
  const profile = songProfile(arrangedSong()) as SongProfile;
  assert.ok(profile, "the arranged song has a profile");
  assert.ok(profile.drop !== null && Math.abs(profile.drop - 16.5) < 0.05, `drop at ${profile.drop}`);
  const voiced = profile.bars.map((b, i) => [i, b.vocal >= VOCAL_THRESHOLD] as const).filter(([, v]) => v).map(([i]) => i);
  assert.deepEqual(voiced, [12, 13, 14, 15], `vocal bars ${JSON.stringify(profile.bars.map((b) => b.vocal))}`);
  assert.ok(profile.bars.slice(0, 8).every((b) => b.energy < 0.3) && profile.bars.slice(8, 18).every((b) => b.energy > 0.7), "energy follows the arrangement");
});

test("the best window opens on the drop", () => {
  const profile = songProfile(arrangedSong()) as SongProfile;
  const window = bestWindow(profile, 12);
  assert.ok(Math.abs(window.start - 16.5) < 0.05 && window.hooksOnDrop, `window starts at ${window.start}`);
  assert.ok(window.end - window.start <= 12.01 && window.end - window.start >= 11.9, "whole bars, as long as asked");
});

test("pacing follows energy, cuts at the drop, and suggests lip-sync only where a voice is", () => {
  const bar = (i: number, energy: number, vocal = 0) => ({ start: i * 2, end: i * 2 + 2, energy, vocal });
  const bars = [bar(0, 0.2), bar(1, 0.2), bar(2, 0.3), bar(3, 0.3), bar(4, 0.3), bar(5, 0.9, 0.8), bar(6, 0.9, 0.8), bar(7, 0.9), bar(8, 0.95), bar(9, 0.95)];
  const profile: SongProfile = { grid: { bpm: 120, beats: [], downbeats: bars.map((b) => b.start), duration: 20, confidence: 1 }, bars, drop: 10, duration: 20 };
  const all = { firstBar: 0, lastBar: 9 };
  const music = pacedScenes(profile, all, "music", [5, 6, 7, 8, 9, 10]);
  assert.deepEqual(music.map((s) => [s.start, s.cut, s.seconds, s.role, s.lipSync]), [
    [0, 8, 8, "establish", false], // calm: 4 bars
    [8, 2, 5, "build", false], // cut short so the next scene starts on the drop
    [10, 4, 5, "drop", true], // loud: 2 bars, sung
    [14, 6, 6, "payoff", false], // the lone last bar folds into the final scene
  ]);
  assert.ok(pacedScenes(profile, all, "calm", [5, 6, 7, 8, 9, 10]).every((s) => s.cut >= 2 && s.cut <= 10));
  assert.ok(pacedScenes(profile, all, "hype", [5, 6, 7, 8, 9, 10]).length > music.length, "hype cuts more often");
  assert.ok(music.every((s) => s.seconds === Math.max(5, Math.ceil(s.cut - 0.001))), "each scene is generated at the shortest allowed clip that covers it");
});

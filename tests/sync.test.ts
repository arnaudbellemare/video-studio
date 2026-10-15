// Sync repair: a sung clip's sound shows how far its performance ran off the song slice, and the
// cut shifts the clip by that much.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { run, settings } from "../pipeline/env.ts";
import { assemble } from "../pipeline/generate.ts";
import { syncCheck, syncOffset } from "../pipeline/sync.ts";
import { cutPoint } from "../pipeline/sync-core.ts";
import { writeFile } from "node:fs/promises";

const ff = (args: string[]) => run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args]);

test("a late, an early and a silent clip read +, - and nothing against their slice", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sync-"));
  try {
    const slice = path.join(dir, "slice.wav");
    // Kicks at irregular times so only one lag lines them up.
    await ff(["-f", "lavfi", "-i", "sine=frequency=60:duration=0.12", "-af", "afade=t=out:st=0:d=0.12", path.join(dir, "kick.wav")]);
    await ff(["-i", path.join(dir, "kick.wav"), "-filter_complex", "[0:a]asplit=4[a][b][c][d];[b]adelay=700[b2];[c]adelay=1900[c2];[d]adelay=3100[d2];[a][b2][c2][d2]amix=inputs=4:normalize=0,apad=whole_dur=5", "-t", "5", slice]);
    const clip = (name: string, audio: string[]) => ff(["-f", "lavfi", "-i", "color=c=gray:size=128x228:rate=24:duration=5", ...audio, "-c:v", "libx264", "-t", "5", path.join(dir, name)]);
    await clip("late.mp4", ["-i", slice, "-filter_complex", "[1:a]adelay=150[a]", "-map", "0:v", "-map", "[a]", "-c:a", "aac"]);
    await clip("early.mp4", ["-i", slice, "-filter_complex", "[1:a]atrim=start=0.09,asetpts=PTS-STARTPTS[a]", "-map", "0:v", "-map", "[a]", "-c:a", "aac"]);
    await clip("silent.mp4", []);
    const late = await syncOffset(path.join(dir, "late.mp4"), slice);
    const early = await syncOffset(path.join(dir, "early.mp4"), slice);
    assert.ok(late && Math.abs(late.offset - 0.15) < 0.01, `late ${JSON.stringify(late)}`);
    assert.ok(early && Math.abs(early.offset + 0.09) < 0.01, `early ${JSON.stringify(early)}`);
    assert.equal(await syncOffset(path.join(dir, "silent.mp4"), slice), null, "no sound, no shift");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the cut starts a late clip at its offset", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sync-cut-"));
  try {
    // Blue for 1 s, then red: started 1 s in, the scene is red from its first frame.
    await ff(["-f", "lavfi", "-i", "color=c=blue:size=216x384:rate=30:duration=1", "-f", "lavfi", "-i", "color=c=red:size=216x384:rate=30:duration=2", "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0,format=yuv420p[v]", "-map", "[v]", path.join(dir, "clip.mp4")]);
    const out = path.join(dir, "cut.mp4");
    await assemble({ clips: [{ file: path.join(dir, "clip.mp4"), seconds: 1, from: 1 }], aspect: "9:16", song: null, output: out });
    const red = await new Promise<number[]>((resolve, reject) => {
      const child = spawn(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", "0.2", "-i", out, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
      const chunks: Buffer[] = [];
      child.stdout.on("data", (c: Buffer) => chunks.push(c));
      child.on("error", reject);
      child.on("close", () => resolve([...Buffer.concat(chunks)]));
    });
    assert.ok(red[0] > 150 && red[2] < 100, `the shifted scene shows the red part (rgb ${red})`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/** Syllable onsets at irregular times (120-300 ms apart), from a seed. */
function syllables(seed: number, seconds: number): number[] {
  const out: number[] = [];
  let t = 0.05, x = seed;
  while (t < seconds) {
    out.push(t);
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    t += 0.12 + (x / 0x7fffffff) * 0.18;
  }
  return out;
}

/**
 * A mono 16-bit WAV of `seconds` at 24 kHz: a 220 Hz voice whose syllables start sharply at irregular times. From
 * `followFor` on it sings other syllables (a performance that stopped following the song); `late` delays it all.
 */
async function voice(file: string, seconds: number, opts: { followFor?: number; late?: number } = {}) {
  const rate = 24000, n = Math.round(seconds * rate), late = opts.late ?? 0;
  const cut = opts.followFor ?? Infinity;
  const onsets = [...syllables(11, seconds).filter((o) => o < cut), ...syllables(97, seconds).filter((o) => o >= cut)];
  const pcm = Buffer.alloc(44 + n * 2);
  for (let i = 0; i < n; i += 1) {
    const t = i / rate - late;
    let loud = 0;
    for (const o of onsets) if (t >= o && t - o < 1) loud += Math.exp(-(t - o) / 0.12) * (1 - Math.exp(-(t - o) / 0.005));
    const v = t < 0 ? 0 : 0.5 * Math.min(1.5, loud) * (Math.sin(2 * Math.PI * 220 * t) + 0.4 * Math.sin(2 * Math.PI * 440 * t));
    pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), 44 + i * 2);
  }
  pcm.write("RIFF", 0); pcm.writeUInt32LE(36 + n * 2, 4); pcm.write("WAVEfmt ", 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(rate, 24); pcm.writeUInt32LE(rate * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write("data", 36); pcm.writeUInt32LE(n * 2, 40);
  await writeFile(file, pcm);
}

test("a clip that follows the song for 2 s and then stops is cut on the last beat before it", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sync-diverge-"));
  try {
    const slice = path.join(dir, "slice.wav");
    await voice(slice, 5);
    const clip = async (name: string, opts: { followFor?: number; late?: number }) => {
      await voice(path.join(dir, `${name}.wav`), 5, opts);
      await ff(["-f", "lavfi", "-i", "color=c=gray:size=128x228:rate=24:duration=5", "-i", path.join(dir, `${name}.wav`), "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-c:a", "aac", "-t", "5", path.join(dir, `${name}.mp4`)]);
      return path.join(dir, `${name}.mp4`);
    };
    // Beats at 0.6, 1.6, 2.6, 3.6 s (eighths between them): the last mark at or before 2.0 s is the 1.6 s beat.
    const beats = [0.6, 1.6, 2.6, 3.6];
    const drifting = await syncCheck(await clip("drift", { followFor: 2 }), slice, beats);
    assert.ok(drifting && drifting.divergence !== null && Math.abs(drifting.divergence - 2) <= 0.05, `divergence ${JSON.stringify(drifting)}`);
    assert.equal(drifting?.cutAt, 1.6, "cut on the last beat before the divergence");
    assert.equal(drifting?.syncedUntil, drifting?.divergence);

    const whole = await syncCheck(await clip("whole", {}), slice, beats);
    assert.ok(whole, "a clip that follows the song is measured");
    assert.deepEqual([whole.divergence, whole.cutAt], [null, null], "it follows to the end: nothing to cut");
    assert.ok(Math.abs(whole.syncedUntil - 5) < 0.01);

    // A late performance that stops following 2 s into the song: the divergence is on the song's clock.
    const lateDrift = await syncCheck(await clip("late", { followFor: 2, late: 0.15 }), slice, beats);
    assert.ok(lateDrift && Math.abs(lateDrift.offset - 0.15) < 0.01, `late ${JSON.stringify(lateDrift)}`);
    assert.ok(lateDrift.divergence !== null && Math.abs(lateDrift.divergence - 2) <= 0.05, `late divergence ${JSON.stringify(lateDrift)}`);
    // A moment of chance agreement after the clip lets go does not push the divergence later.
    const other = await syncCheck(await clip("other", { followFor: 2.15, late: 0.15 }), slice, beats);
    assert.ok(other?.divergence != null && Math.abs(other.divergence - 2.15) <= 0.05, `divergence ${JSON.stringify(other)}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the cut point is the last beat or eighth at or before the synced-until point", () => {
  assert.equal(cutPoint(2.0, [0.6, 1.6, 2.6]), 1.6);
  assert.equal(cutPoint(2.2, [0.6, 1.6, 2.6]), 2.1, "the eighth between 1.6 and 2.6");
  assert.equal(cutPoint(0.3, [0.6, 1.6]), 0, "nothing fits: the whole scene is covered");
  assert.equal(cutPoint(1.237, []), 1.23, "no beats: cut where it stops following");
});

/** The average colour of the frame at `at` seconds. */
function colourAt(file: string, at: number): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", String(at), "-i", file, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const chunks: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", reject);
    child.on("close", () => resolve([...Buffer.concat(chunks)]));
  });
}

test("the cut leaves a take at its cut point and covers the rest of the scene with its picture", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sync-cover-"));
  try {
    const take = path.join(dir, "take.mp4"), picture = path.join(dir, "still.jpg");
    // Red for 1.5 s, then green: what plays past the cut point shows.
    await ff(["-f", "lavfi", "-i", "color=c=red:size=216x384:rate=30:duration=1.5", "-f", "lavfi", "-i", "color=c=green:size=216x384:rate=30:duration=1.5", "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0,format=yuv420p[v]", "-map", "[v]", take]);
    await ff(["-f", "lavfi", "-i", "color=c=blue:size=216x384", "-frames:v", "1", picture]);
    const red = (c: number[]) => c[0] > 150 && c[2] < 100, blue = (c: number[]) => c[2] > 150 && c[0] < 100;
    const covered = path.join(dir, "covered.mp4");
    assert.deepEqual(await assemble({ clips: [{ file: take, seconds: 3, until: 1.5, cover: picture }], aspect: "9:16", song: null, output: covered }), { seconds: 3 });
    assert.ok(red(await colourAt(covered, 0.5)), "the take plays up to its cut point");
    assert.ok(blue(await colourAt(covered, 2.5)), "its picture covers the rest");
    const all = path.join(dir, "all.mp4");
    await assemble({ clips: [{ file: take, seconds: 3, until: 0, cover: picture }], aspect: "9:16", song: null, output: all });
    assert.ok(blue(await colourAt(all, 0.3)), "a take that never followed the song is covered from the start");
    const held = path.join(dir, "held.mp4");
    await assemble({ clips: [{ file: take, seconds: 3, until: 1.4 }], aspect: "9:16", song: null, output: held });
    assert.ok(red(await colourAt(held, 2.5)), "with no picture the frame at the cut point holds (the green part never plays)");
    const whole = path.join(dir, "whole.mp4");
    await assemble({ clips: [{ file: take, seconds: 3 }], aspect: "9:16", song: null, output: whole });
    assert.ok(!red(await colourAt(whole, 2.5)), "without a cut point the take plays through");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("on slopacc a clip's frame holds from its cut point, and the scene's beats come from the reel's tempo", async () => {
  const { sourceTime } = await import("../cloud/web/project.ts");
  const { sceneBeats } = await import("../cloud/web/sync.ts");
  const clip = { id: "s0", name: "Scene 1", url: "", duration: 6, trimIn: 0.15, trimOut: 4.15, holdFrom: 1.5 };
  assert.deepEqual([0, 1, 1.5, 2, 3.9].map((t) => Math.round(sourceTime(clip, t) * 1000) / 1000), [0.15, 1.15, 1.65, 1.65, 1.65], "plays to 1.5 s in, then holds");
  assert.equal(sourceTime({ ...clip, holdFrom: undefined }, 3.9), 4.05, "without a hold it plays through");
  // 100 BPM from 0.3 s: beats every 0.6 s. A scene from 2.1 s for 2 s holds the beats at 2.1, 2.7, 3.3, 3.9.
  assert.deepEqual(sceneBeats(0.3, 100, 2.1, 2), [0, 0.6, 1.2, 1.8]);
  assert.deepEqual(sceneBeats(0, null, 0, 4), [], "no tempo, no beats");
});

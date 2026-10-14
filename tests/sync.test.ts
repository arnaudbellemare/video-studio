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
import { syncOffset } from "../pipeline/sync.ts";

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

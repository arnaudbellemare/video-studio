// Reading a video's structure: shot cuts, motion and brightness on a synthetic video with known
// shots, and the rules that turn shots into scenes a reel can make.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { run, settings } from "../pipeline/env.ts";
import { nearestAspect, readVideo } from "../pipeline/videoread.ts";
import { describeShot, sceneLengths } from "../server/recipes.ts";

test("a video's shots are found where it cuts, with motion and brightness each", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "videoread-"));
  try {
    const file = path.join(dir, "src.mp4");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", "color=c=red:size=540x960:rate=30:duration=2",
      "-f", "lavfi", "-i", "testsrc2=size=540x960:rate=30:duration=3",
      "-f", "lavfi", "-i", "color=c=navy:size=540x960:rate=30:duration=2.5",
      "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0,format=yuv420p[v]", "-map", "[v]", file]);
    const read = await readVideo(file);
    assert.equal(read.shots.length, 3, JSON.stringify(read.shots));
    assert.ok(Math.abs(read.shots[1].start - 2) < 0.05 && Math.abs(read.shots[2].start - 5) < 0.05, "cuts at 2 s and 5 s");
    assert.ok(read.shots[1].motion > 0.05 && read.shots[0].motion < 0.02 && read.shots[2].motion < 0.02, "only the moving pattern moves");
    assert.ok(read.shots[2].brightness < read.shots[0].brightness, "navy is darker than red");
    assert.equal(nearestAspect(read.width, read.height), "9:16");
    assert.equal(read.hasAudio, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("shots become scenes: flashes merge, long takes split, at most twelve", () => {
  const shot = (start: number, end: number) => ({ start, end, motion: 0.2, brightness: 0.5 });
  const merged = sceneLengths([shot(0, 3), shot(3, 3.5), shot(3.5, 7)], 10);
  assert.deepEqual(merged.map((p) => [p.start, p.end]), [[0, 3.5], [3.5, 7]], "a 0.5 s flash joins its shorter neighbour");
  const split = sceneLengths([shot(0, 25)], 10);
  assert.deepEqual(split.map((p) => Math.round((p.end - p.start) * 100) / 100), [8.33, 8.33, 8.33], "a 25 s take becomes three clips");
  const many = sceneLengths(Array.from({ length: 30 }, (_, i) => shot(i * 2, i * 2 + 2)), 10);
  assert.ok(many.length <= 12 && Math.abs(many[many.length - 1].end - 60) < 0.01, "thirty shots fit in twelve scenes and keep the length");
});

test("a shot's starter direction follows where it sits and how it moves and looks", () => {
  assert.equal(describeShot("first", 0, 0.5, 0.8, 1.2), "Opening shot, a quick cut: fast, energetic movement with a moving camera, bright high-key light.");
  assert.equal(describeShot("middle", 2, 0.05, 0.1, 4), "Shot 3: an almost still frame with a slow push-in on the subject, dark and moody light.");
});

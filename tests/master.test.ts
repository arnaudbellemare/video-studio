// Delivery loudness: every finished render is mastered to -14 LUFS under a -1 dBTP ceiling.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { run, settings } from "../pipeline/env.ts";
import { masterVideo, measureLoudness } from "../pipeline/sound.ts";

/** A 6 s video whose soundtrack is a tone at `volume` with a loud click (a peak the gain would push over the ceiling). */
async function toneVideo(dir: string, volume: number, click = 0.5): Promise<string> {
  const file = path.join(dir, "tone.mp4");
  await run(settings().ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "color=c=white:s=320x180:r=30:d=6",
    "-f", "lavfi", "-i", `sine=frequency=220:duration=6,volume=${volume},aeval='val(0)+if(between(t,3,3.01),${click},0)'`,
    "-shortest", "-c:v", "libx264", "-c:a", "aac", "-b:a", "192k", file,
  ]);
  return file;
}

test("a quiet render is mastered to -14 LUFS without passing -1 dBTP", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "master-"));
  try {
    const video = await toneVideo(dir, 0.05);
    const before = await measureLoudness(video);
    assert.ok(before && before.I < -20, `the fixture starts quiet (got ${before?.I} LUFS)`);
    const result = await masterVideo(video);
    const after = await measureLoudness(video);
    assert.ok(result && result.gain > 5, `a gain was applied (got ${result?.gain} dB)`);
    assert.ok(after && Math.abs(after.I + 14) <= 0.5, `integrated loudness lands on -14 LUFS (got ${after?.I})`);
    assert.ok(after && after.TP <= -0.9, `true peak stays under the ceiling (got ${after?.TP} dBTP)`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a render already at -14 LUFS but with peaks over the ceiling is still limited", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "master-"));
  try {
    // Find the tone level that measures -14 LUFS, then add a click that peaks near full scale:
    // the loudness is already on target, so only the ceiling is wrong (a take's pre-normalised mix).
    const probe = await measureLoudness(await toneVideo(dir, 0.1, 0));
    assert.ok(probe, "the probe has audio");
    const volume = 0.1 * Math.pow(10, (-14 - probe.I) / 20);
    const video = await toneVideo(dir, volume, 0.97 - volume);
    const before = await measureLoudness(video);
    assert.ok(before && Math.abs(before.I + 14) < 0.2, `the fixture is already at -14 LUFS (got ${before?.I})`);
    assert.ok(before && before.TP > -1, `the fixture peaks over -1 dBTP (got ${before?.TP})`);
    await masterVideo(video);
    const after = await measureLoudness(video);
    assert.ok(after && after.TP <= -0.9, `true peak is brought under the ceiling (got ${after?.TP} dBTP)`);
    assert.ok(after && Math.abs(after.I + 14) <= 0.5, `loudness stays on -14 LUFS (got ${after?.I})`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

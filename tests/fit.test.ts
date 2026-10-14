// Fitting a song to a video: the choice of where the song starts (pure), and the whole
// path on real files (a generated video with cuts and a generated song with a drop).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { run, settings } from "../pipeline/env.ts";
import { fitMusicToVideo, fitTrack, mediaDuration, type Hit } from "../pipeline/fit.ts";
import { measureLoudness } from "../pipeline/sound.ts";

const grid = (bpm: number, seconds: number, phase = 0) => Array.from({ length: Math.floor((seconds - phase) * bpm / 60) }, (_, i) => +(phase + (i * 60) / bpm).toFixed(3));

test("the song starts where its drop lands on the video's payoff", () => {
  const track = { duration: 60, bpm: 120, beats: grid(120, 60), drop: 32 };
  const hits: Hit[] = [1, 3, 5, 8, 11].map((at) => ({ at, weight: 0.5 }));
  const fit = fitTrack(track, 14, hits, 8);
  assert.equal(fit.trimStart, 24, "32 s drop - 8 s payoff");
  assert.equal(fit.dropAt, 8);
  assert.equal(fit.loop, false);
});

test("without a drop, the start puts the video's cuts on the song's beats", () => {
  // Beats every 0.5 s from 0.2 s; cuts every second at x.0 s: an offset of 0.2 (or 0.7, ...) lines them up.
  const track = { duration: 40, bpm: 120, beats: grid(120, 40, 0.2), drop: null };
  const hits: Hit[] = [1, 2, 3, 4, 5, 6].map((at) => ({ at, weight: 1 }));
  const fit = fitTrack(track, 8, hits, null);
  assert.ok(fit.onBeat >= 0.99, `every cut lands on a beat (got ${fit.onBeat})`);
  assert.ok(Math.abs(((fit.trimStart - 0.2) % 0.5 + 0.5) % 0.5) < 0.01, `the start is a beat offset (got ${fit.trimStart})`);
});

test("a song shorter than the video loops from its start", () => {
  const fit = fitTrack({ duration: 10, bpm: 100, beats: grid(100, 10), drop: 4 }, 30, [{ at: 12, weight: 1 }], 12);
  assert.deepEqual([fit.loop, fit.trimStart, fit.duration], [true, 0, 30]);
});

const python = settings().python;
test("a song is fitted, mixed and mastered onto a real video", { skip: existsSync(python) ? false : "no Python environment for the track analysis" }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "fit-"));
  try {
    const ffmpeg = settings().ffmpeg;
    // 12 s of video that cuts colour every 2 s (hard cuts at 2, 4, 6, 8, 10), silent.
    const video = path.join(dir, "cuts.mp4");
    const colors = ["red", "blue", "green", "white", "black", "yellow"];
    await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...colors.flatMap((c) => ["-f", "lavfi", "-t", "2", "-i", `color=c=${c}:s=320x180:r=30`]),
      "-filter_complex", `${colors.map((_, i) => `[${i}:v]`).join("")}concat=n=${colors.length}:v=1:a=0[v]`, "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", video]);
    // 40 s of music at 120 BPM: a sustained chord and ticks, then from 24 s a heavy kick on every beat (the drop).
    const song = path.join(dir, "song.wav");
    await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
      "aevalsrc='0.08*(sin(2*PI*220*t)+sin(2*PI*277*t)+sin(2*PI*330*t)) + 0.15*sin(2*PI*880*t)*exp(-60*mod(t,0.5)) + if(gte(t,24), 0.7*sin(2*PI*55*t)*exp(-12*mod(t,0.5)), 0)':s=44100:d=40", song]);
    const out = path.join(dir, "fitted.mp4");
    const fit = await fitMusicToVideo(video, song, out, { payoffAt: 6 });
    assert.ok(fit.hits >= 4, `the colour cuts are found (got ${fit.hits})`);
    assert.ok(Math.abs(await mediaDuration(out) - 12) < 0.2, "the video keeps its length");
    assert.ok(fit.dropAt !== null && Math.abs(fit.dropAt - 6) < 0.15, `the drop lands on the payoff (got ${fit.dropAt}, bpm ${fit.bpm})`);
    const level = await measureLoudness(out);
    assert.ok(level && Math.abs(level.I + 14) <= 0.6 && level.TP <= -0.9, `mastered (got ${level?.I} LUFS, ${level?.TP} dBTP)`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

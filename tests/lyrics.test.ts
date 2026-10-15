// Lyrics: cue formatting, keeping cuts out of sung words, and (where this machine has the
// on-device recogniser and macOS `say`) a real transcription with times.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pacedScenes, type SongProfile } from "../pipeline/beats.ts";
import { run, settings } from "../pipeline/env.ts";
import { insideWord, sungLine, transcribe, wordCues } from "../pipeline/lyrics.ts";

const words = [
  { text: "dancing", start: 1.0, end: 1.5 }, { text: "in", start: 1.55, end: 1.7 }, { text: "neon", start: 1.75, end: 2.2 },
  { text: "light", start: 3.9, end: 4.3 },
];

test("vocal cues time each word from the clip's start, marking words that cross its edges", () => {
  assert.equal(wordCues(words, 0.5, 5, "MAYA"), [
    "(S1) = MAYA, the only on-screen performer; follow Audio 1. Times are seconds from the start of Audio 1:",
    "+0.500-+1.000s (S1) <d>dancing</d>", "+1.050-+1.200s (S1) <d>in</d>", "+1.250-+1.700s (S1) <d>neon</d>", "+3.400-+3.800s (S1) <d>light</d>",
    "Keep boundary syllables continuous with Audio 1; do not repeat them or stretch these timings.",
  ].join("\n"));
  const edges = wordCues(words, 1.1, 2.9, "MAYA") ?? "";
  assert.match(edges, /\+0\.000-\+0\.400s \(S1\) <d>dancing<\/d> \(carry-in syllable/, "a word already under way is a carry-in, timed from 0");
  assert.match(edges, /<d>light<\/d> <cutoff>/, "a word running past the end is cut off");
  assert.equal(wordCues(words, 10, 5, "MAYA"), null, "no words in the clip, no cues");
  assert.ok(insideWord(words, 2.0) && !insideWord(words, 2.21) && !insideWord(words, 3.0));
});

test("a scene's line is the words that start while it plays", () => {
  assert.equal(sungLine(words, 0.9, 0.8), "dancing in", "'neon' starts at 1.75, after the scene ends at 1.7");
  assert.equal(sungLine(words, 1.7, 3.0), "neon light");
  assert.equal(sungLine(words, 5, 3), null, "nothing sung, no line");
});

test("pacing moves a cut off a sung word to the nearest clear bar line, and sings where the words are", () => {
  const bar = (i: number) => ({ start: i * 2, end: i * 2 + 2, energy: 0.9, vocal: 0 });
  const bars = Array.from({ length: 6 }, (_, i) => bar(i));
  const profile: SongProfile = { grid: { bpm: 120, beats: [], downbeats: bars.map((b) => b.start), duration: 12, confidence: 1 }, bars, drop: null, duration: 12 };
  // "holding" is sung across the bar line at 4 s; the loud bars want 2-bar (4 s) scenes.
  const sung = [{ text: "we", start: 2.5, end: 2.8 }, { text: "keep", start: 3.0, end: 3.4 }, { text: "holding", start: 3.7, end: 4.6 }];
  const plain = pacedScenes(profile, { firstBar: 0, lastBar: 5 }, "music", [5, 6, 7, 8, 9, 10]);
  assert.equal(plain[0].cut, 4, "without lyrics the first scene ends at the bar line at 4 s");
  const timed = pacedScenes(profile, { firstBar: 0, lastBar: 5 }, "music", [5, 6, 7, 8, 9, 10], sung);
  assert.equal(timed[0].cut, 2, "with lyrics it ends one bar early, before 'holding' starts");
  assert.ok(timed.every((s, k) => k === timed.length - 1 || !insideWord(sung, s.start + s.cut)), "no cut inside a word");
  assert.deepEqual(timed.map((s) => s.lipSync), timed.map((s) => sung.filter((w) => w.end > s.start && w.start < s.start + s.cut).length >= 2), "a scene sings where it holds words");
});

const haveSay = (() => { try { execFileSync("which", ["say"]); return true; } catch { return false; } })();
test("the on-device recogniser hears the words and when they are sung", { skip: settings().asrBin && haveSay ? false : "needs the on-device recogniser (scripts/build-asr.sh) and macOS say", timeout: 180_000 }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lyrics-"));
  try {
    execFileSync("say", ["-o", path.join(dir, "line.aiff"), "dancing in the neon light we never stop tonight"]);
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", path.join(dir, "line.aiff"), "-af", "adelay=1500", path.join(dir, "line.wav")]);
    const heard = await transcribe(path.join(dir, "line.wav"));
    assert.ok(heard && heard.length >= 6, JSON.stringify(heard));
    const neon = heard.find((w) => w.text.toLowerCase().startsWith("neon"));
    assert.ok(neon && neon.start > 1.5 && neon.end > neon.start, `"neon" heard after the 1.5 s of silence: ${JSON.stringify(neon)}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// Core ML's runtime (E5RT) prints cache-race diagnostics into libc's buffered stdout, flushed at exit after the JSON line.
const E5RT_TRAILER = "E5RT encountered an STL exception. msg = filesystem error: in rename: Directory not empty [\\\"/tmp/a.bundle\\\"].";

test("a transcript is read from the recogniser's JSON line even when the runtime prints after it", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lyrics-"));
  const saved = process.env.STUDIO_ASR_BIN;
  try {
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "1", path.join(dir, "quiet.wav")]);
    const json = JSON.stringify({ text: "neon light", duration: 1, words: [{ text: "neon", start: 0.2, end: 0.5, confidence: 1 }, { text: "light", start: 0.6, end: 0.9, confidence: 1 }] });
    const fake = path.join(dir, "fake-asr.sh");
    await writeFile(fake, `#!/bin/sh\nprintf '%s\\n%s' '${json}' '${E5RT_TRAILER}'\n`);
    await chmod(fake, 0o755);
    process.env.STUDIO_ASR_BIN = fake;
    assert.deepEqual(await transcribe(path.join(dir, "quiet.wav")), [{ text: "neon", start: 0.2, end: 0.5 }, { text: "light", start: 0.6, end: 0.9 }]);
  } finally {
    if (saved === undefined) delete process.env.STUDIO_ASR_BIN; else process.env.STUDIO_ASR_BIN = saved;
    await rm(dir, { recursive: true, force: true });
  }
});

test("the recogniser's stdout holds only its JSON line, even when several run at once", { skip: settings().asrBin && haveSay ? false : "needs the on-device recogniser (scripts/build-asr.sh) and macOS say", timeout: 300_000 }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lyrics-"));
  try {
    execFileSync("say", ["-o", path.join(dir, "line.aiff"), "dancing in the neon light"]);
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", path.join(dir, "line.aiff"), "-ac", "1", "-ar", "16000", path.join(dir, "line.wav")]);
    // Concurrent runs race on the compiled-model cache, which is what makes the runtime complain.
    const outs = await Promise.all(Array.from({ length: 3 }, () => run(settings().asrBin as string, [path.join(dir, "line.wav")])));
    for (const out of outs) {
      assert.equal(out.endsWith("\n") && out.indexOf("\n") === out.length - 1, true, `one line on stdout, got: ${JSON.stringify(out.slice(-200))}`);
      assert.ok(Array.isArray((JSON.parse(out) as { words: unknown[] }).words));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

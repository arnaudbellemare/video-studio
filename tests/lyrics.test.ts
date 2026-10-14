// Lyrics: cue formatting, keeping cuts out of sung words, and (where this machine has the
// on-device recogniser and macOS `say`) a real transcription with times.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pacedScenes, type SongProfile } from "../pipeline/beats.ts";
import { run, settings } from "../pipeline/env.ts";
import { insideWord, lyricCues, transcribe } from "../pipeline/lyrics.ts";

const words = [
  { text: "dancing", start: 1.0, end: 1.5 }, { text: "in", start: 1.55, end: 1.7 }, { text: "neon", start: 1.75, end: 2.2 },
  { text: "light", start: 3.9, end: 4.3 },
];

test("lyric cues group words into phrases, timed from the clip's start", () => {
  assert.equal(lyricCues(words, 0.5, 5, "MAYA"), "Lyrics in Audio 1 (seconds from the start of this clip):\n+0.50–+1.70 MAYA: <d>dancing in neon</d>\n+3.40–+3.80 MAYA: <d>light</d>");
  assert.equal(lyricCues(words, 10, 5, "MAYA"), null, "no words in the clip, no cues");
  assert.ok(insideWord(words, 2.0) && !insideWord(words, 2.21) && !insideWord(words, 3.0));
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

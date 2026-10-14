// Uploaded music: whatever codec arrives must reach the mixer as audio it can read.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { run, settings } from "../pipeline/env.ts";
import { prepareMusic } from "../pipeline/music.ts";

/** 12 s of a 120 BPM click over a tone, AAC-encoded but named .mp3 (as tracks from download sites often are). */
async function aacNamedMp3(dir: string): Promise<string> {
  const file = path.join(dir, "song.mp3");
  await run(settings().ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "sine=frequency=110:duration=12,volume=0.2,aeval='val(0)+if(lt(mod(t,0.5),0.02),0.6,0)'",
    "-c:a", "aac", "-b:a", "128k", "-f", "mp4", file,
  ]);
  return file;
}

test("an AAC track named .mp3 is decoded so the take mixer can read it", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "music-"));
  const allowed = process.env.STUDIO_ALLOW_FILE_URLS;
  process.env.STUDIO_ALLOW_FILE_URLS = "1";
  try {
    const song = await aacNamedMp3(dir);
    const beat = await prepareMusic({ source: "upload", url: pathToFileURL(song).href, beats: 16, dropBeat: 4 }, dir);
    assert.ok(beat.trackPath, "an uploaded track is returned");
    // The real consumer: mix_take.py reads the track with libsndfile (which cannot open AAC).
    const out = path.join(dir, "mix.wav");
    const config = { duration: 6, sfxDir: path.join(settings().root, "assets/sfx"), music: { path: beat.trackPath, offset: 0, gain: 0.5 }, events: [] };
    await run(settings().python, [path.join(settings().root, "python/mix_take.py"), out, JSON.stringify(config)], {}, path.join(settings().root, "python"));
    const probe = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]);
    assert.ok(Number(probe.trim()) > 5, `the mix has the film's length (got ${probe.trim()} s)`);
  } finally {
    if (allowed === undefined) delete process.env.STUDIO_ALLOW_FILE_URLS; else process.env.STUDIO_ALLOW_FILE_URLS = allowed;
    await rm(dir, { recursive: true, force: true });
  }
});

test("a file:// track is refused unless local tools allow it", async () => {
  const allowed = process.env.STUDIO_ALLOW_FILE_URLS;
  delete process.env.STUDIO_ALLOW_FILE_URLS;
  try {
    await assert.rejects(prepareMusic({ source: "upload", url: "file:///etc/hosts", beats: 16, dropBeat: 4 }, tmpdir()), /only allowed for local tools/);
  } finally {
    if (allowed !== undefined) process.env.STUDIO_ALLOW_FILE_URLS = allowed;
  }
});

// Beat and song analysis from audio files: ffmpeg decodes to mono samples at ANALYSIS_RATE, and the pure
// analysis in beats-core.ts (shared with the browser) does the rest.
import { spawn } from "node:child_process";
import { ANALYSIS_RATE, beatGrid, type BeatGrid, songProfile, type SongProfile } from "./beats-core.ts";
import { settings } from "./env.ts";

export * from "./beats-core.ts";

const SR = ANALYSIS_RATE;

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

export async function analyzeSong(file: string, maxSeconds = 600): Promise<SongProfile | null> {
  const raw = await runBinary(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-t", String(maxSeconds), "-i", file, "-vn", "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"]);
  return songProfile(new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4)));
}


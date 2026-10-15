// Process-wide settings and a subprocess helper for the pipeline stages.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Settings = {
  root: string;
  dataDir: string;
  python: string;
  paradeePython: string;
  ffmpeg: string;
  /** ffprobe, for the QA gates that read stream tags. */
  ffprobe: string;
  kokoroModel: string;
  kokoroVoices: string;
  /** Kokoro export with a durations output: word timing from the voice itself; optional. */
  kokoroTimestamped: string | null;
  /** On-device ASR CLI printing {words:[{text,start,end}]} JSON; optional. */
  asrBin: string | null;
  /** The fframes engine (native/studio-fframes: SVG films with GPU shader layers); optional. */
  fframesBin: string | null;
};

export function settings(): Settings {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const kokoroHome = process.env.KOKORO_HOME ?? path.join(os.homedir(), ".cache/kokoro-onnx");
  const asr = process.env.STUDIO_ASR_BIN ?? path.join(root, "native/studio-asr/.build/release/studio-asr");
  const fframes = process.env.STUDIO_FFRAMES_BIN ?? path.join(root, "native/studio-fframes/bin/studio-fframes");
  return {
    root,
    dataDir: process.env.STUDIO_DATA_DIR ?? path.join(root, "data"),
    python: process.env.STUDIO_PYTHON ?? path.join(kokoroHome, "venv/bin/python"),
    paradeePython: process.env.PARADEE_PYTHON ?? path.join(os.homedir(), ".cache/paradee/venv/bin/python"),
    ffmpeg: process.env.STUDIO_FFMPEG ?? "ffmpeg",
    ffprobe: process.env.STUDIO_FFPROBE ?? "ffprobe",
    kokoroModel: process.env.KOKORO_ONNX_MODEL ?? path.join(kokoroHome, "kokoro-v1.0.onnx"),
    kokoroVoices: process.env.KOKORO_ONNX_VOICES ?? path.join(kokoroHome, "voices-v1.0.bin"),
    kokoroTimestamped: [process.env.KOKORO_TIMESTAMPED_MODEL ?? path.join(kokoroHome, "kokoro-v1.0-timestamped-q8.onnx")].find((f) => f && existsSync(f)) ?? null,
    asrBin: asr && existsSync(asr) ? asr : null,
    fframesBin: fframes && existsSync(fframes) ? fframes : null,
  };
}

/** Runs a command; resolves with stdout, rejects with the tail of stderr. */
export function run(command: string, args: string[], env: Record<string, string> = {}, cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(`${path.basename(command)} exited ${code}: ${err.trim().split("\n").slice(-6).join("\n")}`));
    });
  });
}

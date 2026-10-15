// ffprobe for the QA gates: one call, parsed. Throws QaToolError when the tool is missing or fails, so a gate can
// turn that into a fail with the reason (a gate that cannot run never passes).
import { spawn } from "node:child_process";
import { settings } from "../env.ts";

export class QaToolError extends Error {}

export type Probe = {
  streams: { codec_type: string; width?: number; height?: number; r_frame_rate?: string; avg_frame_rate?: string; nb_frames?: string; duration?: string; color_primaries?: string; color_transfer?: string; color_space?: string; color_range?: string }[];
  format: { duration?: string };
};

export function probe(file: string, ffprobe = settings().ffprobe): Promise<Probe> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffprobe, ["-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", file]);
    let out = "", err = "";
    child.stdout.on("data", (c) => { out += c; });
    child.stderr.on("data", (c) => { err += c; });
    child.on("error", (e) => reject(new QaToolError(`ffprobe could not run: ${e.message}`)));
    child.on("close", (code) => {
      if (code !== 0) return reject(new QaToolError(`ffprobe failed (${code}): ${err.trim().split("\n").slice(-1)[0] ?? ""}`));
      try { resolve(JSON.parse(out) as Probe); } catch { reject(new QaToolError("ffprobe printed something that is not JSON")); }
    });
  });
}

/** "30000/1001" -> 29.97; null when unreadable. */
export function rate(value: string | undefined): number | null {
  const [n, d] = (value ?? "").split("/").map(Number);
  return n > 0 && d > 0 ? n / d : null;
}

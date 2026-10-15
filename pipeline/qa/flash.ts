// The flash gate (photosensitivity) on a file: ffmpeg decodes its frames as 96x54 grey and the shared counter
// (flash-core.ts, method after Claudia, MIT) does the rest.
import { spawn } from "node:child_process";
import { settings } from "../env.ts";
import { probe, QaToolError, rate } from "./probe.ts";
import { FLASH_H as H, FLASH_W as W, type FlashCount, flashCounter, flashVerdict } from "./flash-core.ts";
import { fail, type GateResult, QA } from "./types.ts";

export { type FlashCount, flashCounter } from "./flash-core.ts";

/** Decodes the video's frames as 96x54 grey and counts flashes. Throws QaToolError when ffmpeg cannot run. */
export async function countFlashes(file: string): Promise<FlashCount> {
  const info = await probe(file);
  const video = info.streams.find((s) => s.codec_type === "video");
  if (!video) throw new QaToolError("the file has no video stream");
  const fps = rate(video.avg_frame_rate) ?? rate(video.r_frame_rate) ?? 30;
  const counter = flashCounter(fps);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", file, "-an", "-vf", `scale=${W}:${H},format=gray`, "-f", "rawvideo", "-"]);
    let carry = Buffer.alloc(0), err = "";
    child.stdout.on("data", (chunk: Buffer) => {
      carry = Buffer.concat([carry, chunk]);
      while (carry.length >= W * H) { counter.push(new Uint8Array(carry.subarray(0, W * H))); carry = carry.subarray(W * H); }
    });
    child.stderr.on("data", (c) => { err += c; });
    child.on("error", (e) => reject(new QaToolError(`ffmpeg could not run: ${e.message}`)));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new QaToolError(`ffmpeg failed (${code}): ${err.trim().split("\n").slice(-1)[0] ?? ""}`))));
  });
  return counter.result();
}

export async function flashGate(file: string, max: number = QA.maxFlashesPerS): Promise<GateResult> {
  try {
    return flashVerdict(await countFlashes(file), max);
  } catch (error) {
    return fail("flash", error instanceof QaToolError ? error.message : `the flash check could not run: ${String(error)}`);
  }
}

// The flash gate (photosensitivity): no more than QA.maxFlashesPerS flashes in any one-second window.
// Method after Claudia's slop/render/flash.py (MIT, see THIRD_PARTY_NOTICES.md), rewritten here: frames are read
// as 96x54 luminance; a transition is a frame change where at least QA.flashArea of the picture moves by at least
// QA.flashDelta and the darker side is below QA.flashDarkSide; a flash is a pair of opposing transitions (bright
// then dark, or dark then bright).
import { spawn } from "node:child_process";
import { settings } from "../env.ts";
import { probe, QaToolError, rate } from "./probe.ts";
import { fail, type GateResult, pass, QA } from "./types.ts";

const W = 96, H = 54;

export type FlashCount = { transitions: number; flashes: number[]; worstPerSecond: number; worstAt: number | null };

/** Streams luminance frames (0-255, W*H each) at `fps` and counts transitions and flashes. Pure core. */
export function flashCounter(fps: number) {
  const n = W * H;
  let previous: Uint8Array | null = null;
  let index = 0;
  let transitions = 0;
  let pending: number | null = null; // direction of an unpaired transition
  const flashes: number[] = [];
  return {
    push(frame: Uint8Array) {
      if (previous) {
        let changed = 0, before = 0, after = 0;
        for (let i = 0; i < n; i += 1) {
          if (Math.abs(frame[i] - previous[i]) >= QA.flashDelta * 255) { changed += 1; before += previous[i]; after += frame[i]; }
        }
        if (changed >= QA.flashArea * n) {
          const darker = Math.min(before, after) / changed / 255;
          if (darker < QA.flashDarkSide) {
            transitions += 1;
            const direction = after > before ? 1 : -1;
            if (pending !== null && pending !== direction) { flashes.push(index / fps); pending = null; } else pending = direction;
          }
        }
      }
      previous = frame;
      index += 1;
    },
    result(): FlashCount {
      let worst = 0, worstAt: number | null = null;
      for (let i = 0, j = 0; i < flashes.length; i += 1) {
        while (flashes[j] <= flashes[i] - 1) j += 1;
        if (i - j + 1 > worst) { worst = i - j + 1; worstAt = flashes[j]; }
      }
      return { transitions, flashes, worstPerSecond: worst, worstAt };
    },
  };
}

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
    const c = await countFlashes(file);
    const metrics = { transitions: c.transitions, flashes: c.flashes.length, worstPerSecond: c.worstPerSecond, maxPerSecond: max };
    if (c.worstPerSecond > max) {
      return fail("flash", `${c.worstPerSecond} flashes in one second (the limit is ${max})`, metrics, [{ t: c.worstAt ?? undefined, note: `the busiest second starts at ${(c.worstAt ?? 0).toFixed(2)} s` }]);
    }
    return pass("flash", metrics);
  } catch (error) {
    return fail("flash", error instanceof QaToolError ? error.message : `the flash check could not run: ${String(error)}`);
  }
}

// The flash counter's pure core, shared by the Node gate (frames from ffmpeg) and the browser export (frames from
// its canvas). Method after Claudia's slop/render/flash.py (MIT, see THIRD_PARTY_NOTICES.md): 96x54 luminance; a
// transition is a frame change where at least QA.flashArea of the picture moves by at least QA.flashDelta and the
// darker side is below QA.flashDarkSide; a flash is a pair of opposing transitions.
import { fail, type GateResult, pass, QA } from "./types.ts";

export const FLASH_W = 96, FLASH_H = 54;

export type FlashCount = { transitions: number; flashes: number[]; worstPerSecond: number; worstAt: number | null };

/** Streams luminance frames (0-255, FLASH_W*FLASH_H each) at `fps` and counts transitions and flashes. */
export function flashCounter(fps: number) {
  const n = FLASH_W * FLASH_H;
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

/** The gate from a count: fails above `max` flashes in any one second. */
export function flashVerdict(c: FlashCount, max: number = QA.maxFlashesPerS): GateResult {
  const metrics = { transitions: c.transitions, flashes: c.flashes.length, worstPerSecond: c.worstPerSecond, maxPerSecond: max };
  if (c.worstPerSecond > max) {
    return fail("flash", `${c.worstPerSecond} flashes in one second (the limit is ${max})`, metrics, [{ t: c.worstAt ?? undefined, note: `the busiest second starts at ${(c.worstAt ?? 0).toFixed(2)} s` }]);
  }
  return pass("flash", metrics);
}

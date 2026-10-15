// The broadcast master and the vertical cut's rules (after Claudia's master/publish notes, MIT). Pure: the loudness
// target is the one masterVideo already masters to (pipeline/sound.ts), and the safe zones are where platform UI
// sits on a 9:16 screen.

/** Integrated loudness (LUFS) and true peak (dBTP) of a master; the same target masterVideo applies. */
export const MASTER = { loudness: { I: -14, TP: -1, toleranceLU: 1 }, colour: { primaries: "bt709", transfer: "bt709", matrix: "bt709", range: "tv" } } as const;

/** The vertical cut: 1080x1920, a 15-60 s hook. */
export const VERTICAL = { width: 1080, height: 1920, minSeconds: 15, maxSeconds: 60 } as const;

/** Platform UI on a 9:16 screen, as shares of the frame: keep captions and key action out of these. */
export const SAFE_ZONES = { top: 0.1, bottom: 0.2, right: 0.12 } as const;

export type Box = { x: number; y: number; w: number; h: number };

/** Whether a box (in pixels of a `width` x `height` frame) stays clear of the platform UI. */
export function insideSafeZone(box: Box, width: number = VERTICAL.width, height: number = VERTICAL.height): boolean {
  return box.y >= height * SAFE_ZONES.top - 1e-6 && box.y + box.h <= height * (1 - SAFE_ZONES.bottom) + 1e-6 && box.x + box.w <= width * (1 - SAFE_ZONES.right) + 1e-6 && box.x >= -1e-6;
}

/** Whether measured loudness meets the master's target. */
export function loudnessVerdict(measured: { I: number; TP: number } | null): { pass: boolean; reason: string | null } {
  if (!measured) return { pass: false, reason: "the loudness could not be measured" };
  const { I, TP, toleranceLU } = MASTER.loudness;
  if (Math.abs(measured.I - I) > toleranceLU) return { pass: false, reason: `integrated loudness ${measured.I.toFixed(1)} LUFS, target ${I} ±${toleranceLU}` };
  if (measured.TP > TP + 0.1) return { pass: false, reason: `true peak ${measured.TP.toFixed(1)} dBTP, ceiling ${TP}` };
  return { pass: true, reason: null };
}

/** The hook window for the vertical cut: from the reel's start, at most 60 s; flagged when shorter than 15 s. */
export function hookWindow(totalSeconds: number): { start: number; seconds: number; short: boolean } {
  return { start: 0, seconds: Math.min(totalSeconds, VERTICAL.maxSeconds), short: totalSeconds < VERTICAL.minSeconds };
}

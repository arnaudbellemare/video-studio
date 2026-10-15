// The cut-to-beat gate: every cut between scenes lands within a tolerance of a beat. Pure.
import { fail, type GateResult, pass, QA } from "./types.ts";

/**
 * `cuts` are the times (seconds, on the song's clock) where one scene gives way to the next; the reel's own start
 * and end are not cuts. Fails without a beat grid: a gate that cannot run is a fail.
 */
export function cutsOnBeat(cuts: readonly number[], beats: readonly number[], tolerance: number = QA.cutToleranceS): GateResult {
  if (!beats.length) return fail("cuts_on_beat", "there is no beat grid to check the cuts against", { cuts: cuts.length });
  const sorted = [...beats].sort((a, b) => a - b);
  const offenders = [];
  let worst = 0;
  for (const [i, t] of cuts.entries()) {
    // Nearest beat by binary search.
    let lo = 0, hi = sorted.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < t) lo = mid + 1; else hi = mid; }
    const off = Math.min(Math.abs(sorted[lo] - t), lo > 0 ? Math.abs(sorted[lo - 1] - t) : Infinity);
    worst = Math.max(worst, off);
    if (off > tolerance + 1e-9) offenders.push({ t, note: `cut ${i + 1} at ${t.toFixed(3)} s is ${off.toFixed(3)} s off the nearest beat` });
  }
  const metrics = { cuts: cuts.length, worstOffsetS: Math.round(worst * 1000) / 1000, toleranceS: tolerance };
  return offenders.length ? fail("cuts_on_beat", `${offenders.length} of ${cuts.length} cuts miss the beat by more than ${tolerance} s`, metrics, offenders) : pass("cuts_on_beat", metrics);
}

// The lip-sync gate: every scene that sings has its in-cut take measured against its song slice. A take whose
// sync could not be measured (no sound back from the model, or no shared performance) fails: an unmeasured sync is
// not a pass. A take that stops following the song part-way is left on its cut point in the cut (its picture covers
// the rest), so it passes, and the gate counts it. Pure; the offsets come from pipeline/sync.ts.
import { fail, type GateResult, pass } from "./types.ts";

export type SungTake = { scene: number; take: number; offset: number | null; cutAt?: number | null };

export function lipsyncGate(sung: readonly SungTake[]): GateResult {
  const offenders = sung.filter((t) => t.offset === null).map((t) => ({ scene: t.scene, take: t.take, note: `scene ${t.scene + 1} take ${t.take}: the performance could not be matched to the song` }));
  const worst = Math.max(0, ...sung.filter((t) => t.offset !== null).map((t) => Math.abs(t.offset as number)));
  const metrics = { sungScenes: sung.length, unmeasured: offenders.length, worstOffsetS: Math.round(worst * 1000) / 1000, coveredScenes: sung.filter((t) => t.cutAt != null).length };
  return offenders.length ? fail("lipsync", `${offenders.length} of ${sung.length} singing scenes have no measured sync`, metrics, offenders) : pass("lipsync", metrics);
}

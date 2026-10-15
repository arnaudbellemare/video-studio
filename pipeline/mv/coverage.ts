// How much of each sung scene keeps its lips on the song, and what to put over the rest (after Claudia's lip-sync
// coverage, MIT). Pure. Proposals only: the person (or their agent, with their yes for any credit) decides.
export type SungTake = { scene: number; seconds: number; cutAt: number | null };

export type CoverProposal = { scene: number; from: number; to: number; options: ("another_take" | "motion_insert")[]; note: string };

/** Each sung scene's share of its length that follows the song (1 when it follows to the end). */
export function sungCoverage(takes: readonly SungTake[]): { scene: number; coverage: number }[] {
  return takes.map((t) => ({ scene: t.scene, coverage: t.cutAt === null ? 1 : Math.round(Math.max(0, Math.min(1, t.cutAt / t.seconds)) * 1000) / 1000 }));
}

/**
 * What could cover the part of a sung scene after its cut point: another sung take (which may follow longer), or a
 * motion insert (a cutaway with the mouth out of shot). The cut already shows the scene's picture there.
 */
export function proposeCovers(takes: readonly SungTake[]): CoverProposal[] {
  return takes.filter((t) => t.cutAt !== null && t.cutAt < t.seconds - 0.05).map((t) => ({
    scene: t.scene,
    from: t.cutAt as number,
    to: t.seconds,
    options: ["another_take", "motion_insert"],
    note: `scene ${t.scene + 1} follows the song for ${(t.cutAt as number).toFixed(2)} of ${t.seconds} s; its picture covers the rest`,
  }));
}

// What a paid video call should cost, before it runs (after Claudia's spend ledger, MIT, see THIRD_PARTY_NOTICES.md).
// Pure, shared by the Node studio and the Worker. These are the same sums the credit prices are built from
// (server/pricing.ts, cloud/src/pricing.ts), without the multiplier; credit prices themselves are not computed here.
import type { RecastResolution, VideoPrices } from "./types.ts";

export type SpendKind = "clip" | "lip_sync" | "reference" | "recast";
export type SpendStatus = "submitted" | "succeeded" | "failed" | "declined" | "refunded";

/** A scene as priced: its length, whether it sings, its cast and its own picture. */
export type CostedScene = { seconds: number; lipSync?: boolean; with?: readonly string[]; image?: string };

/** The kind of call a take is, from how it is made. */
export function spendKind(scene: CostedScene, lipSync: boolean, recast: boolean): SpendKind {
  return recast ? "recast" : scene.with?.length ? "reference" : lipSync ? "lip_sync" : "clip";
}

/** The provider's listed price for one take of a scene, in USD; null when it publishes no prices. */
export function sceneCostUsd(scene: CostedScene, lipSync: boolean, prices: VideoPrices | null | undefined): number | null {
  if (!prices) return null;
  const rate = scene.with?.length ? prices.reference ?? prices.clip : lipSync ? prices.lipSync ?? prices.clip : prices.clip;
  const pictures = scene.with?.length ? scene.with.length + (scene.image ? 1 : 0) : 0;
  return round(rate * scene.seconds + pictures * (prices.referenceImage ?? 0));
}

/** The listed price of recasting `seconds` at a resolution (plus lip-fix), in USD; null when it is not published. */
export function recastCostUsd(seconds: number, resolution: RecastResolution, lipFix: boolean, prices: VideoPrices | null | undefined): number | null {
  const rate = prices?.recast?.[resolution];
  if (rate === undefined) return null;
  return round((rate + (lipFix ? prices?.lipFix ?? 0 : 0)) * seconds);
}

/**
 * Whether a call would cost more than the credits approved for it are worth (prices rose between the quote and the
 * run). Such a call is refused before anything is paid (the owner's decision, 2026-10-15), unless the guard is "warn".
 */
export function drifted(estUsd: number | null, credits: number, centsPerCredit: number): boolean {
  return estUsd !== null && credits > 0 && estUsd > (credits * centsPerCredit) / 100 + 1e-9;
}

/** The price guard: "enforce" (the default) refuses a call whose price rose; "warn" only flags it. */
export function spendGuard(value: string | undefined): "enforce" | "warn" {
  return (value ?? "").trim().toLowerCase() === "warn" ? "warn" : "enforce";
}

/** What the person is told when a call is refused because its price rose. */
export function priceRoseMessage(scene: number, estUsd: number, credits: number): string {
  return `scene ${scene}: the video model's price rose to $${estUsd.toFixed(2)}, more than the ${credits} credits approved for it; it was not made and its credits come back`;
}

const round = (usd: number) => Math.round(usd * 10000) / 10000;

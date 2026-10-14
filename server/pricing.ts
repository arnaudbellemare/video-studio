// What a scene costs the customer: the video provider's own price for that kind of scene (a plain
// clip, a lip-synced one, one with a cast) times the price multiplier, in whole credits. A provider
// that publishes no prices falls back to the flat STUDIO_CREDITS_PER_SECOND.
import type { VideoProvider } from "../pipeline/generate.ts";
import { type CreditConfig, creditsForUsd } from "./credits.ts";

export type PricedScene = { seconds: number; lipSync?: boolean; with?: string[]; image?: string };

/** USD per second the provider charges for this kind of scene, or null when it publishes no prices. */
export function providerRate(scene: PricedScene, provider: VideoProvider | null): number | null {
  const prices = provider?.prices;
  if (!prices) return null;
  return scene.with?.length ? prices.reference ?? prices.clip : scene.lipSync ? prices.lipSync ?? prices.clip : prices.clip;
}

export function sceneCredits(scene: PricedScene, provider: VideoProvider | null, credits: CreditConfig): number {
  const rate = providerRate(scene, provider);
  if (rate === null) return scene.seconds * credits.perSecond;
  // A cast scene sends its pictures as references; a provider that charges per reference picture passes that on.
  const pictures = scene.with?.length ? scene.with.length + (scene.image ? 1 : 0) : 0;
  return creditsForUsd(rate * scene.seconds + pictures * (provider?.prices?.referenceImage ?? 0), credits);
}

/** Credits per second of a plain scene, for showing a starting rate. */
export function plainRate(provider: VideoProvider | null, credits: CreditConfig): number {
  const prices = provider?.prices;
  return prices ? Math.round(((prices.clip * credits.multiplier * 100) / credits.centsPerCredit) * 10) / 10 : credits.perSecond;
}

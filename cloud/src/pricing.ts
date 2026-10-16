// What a scene costs in credits. Pure (no bindings, no bundled data), so it is tested directly.
import type { SlopScene } from "../../server/prompt.ts";
import type { Env } from "./env.ts";
import type { VideoModel } from "./openrouter.ts";

/** Below this multiple of the model's cost a scene is never sold, whatever the flat price says. */
const MIN_COST_MULTIPLE = 1.3;

/**
 * One scene's price: the flat CREDITS_PER_SECOND for every generated second, reference pictures included.
 * If the model's list price ever rises so far that the flat price would earn less than MIN_COST_MULTIPLE
 * times the cost (pictures included), the scene is priced at that floor instead of at a loss.
 */
export function sceneCredits(env: Env, scene: SlopScene, model: VideoModel): number {
  if (priceMode(env) === "adaptive") return adaptiveSceneCredits(env, scene, model);
  const cast = scene.with?.length ?? 0;
  const rate = cast ? model.prices.reference ?? model.prices.clip : model.prices.clip;
  const pictures = cast ? cast + (scene.image ? 1 : 0) : 0;
  const costUsd = rate * scene.seconds + pictures * (model.prices.referenceImage ?? 0);
  const floor = Math.ceil((costUsd * MIN_COST_MULTIPLE * 100) / Number(env.CENTS_PER_CREDIT) - 1e-9);
  return Math.max(Number(env.CREDITS_PER_SECOND) * scene.seconds, floor);
}

/** The price per second the studio shows: the flat rate (or the cost floor, should the model cost more). */
export function plainPerSecond(env: Env, model: VideoModel): number {
  if (priceMode(env) === "adaptive") return modelRate(env, model);
  const floor = (model.prices.clip * MIN_COST_MULTIPLE * 100) / Number(env.CENTS_PER_CREDIT);
  return Math.max(Number(env.CREDITS_PER_SECOND), Math.ceil(floor * 10) / 10);
}

/*
 * Adaptive pricing (PRICE_MODE=adaptive; the flat rate above stays the default until the owner switches it):
 * each model's seconds cost what that model costs us times PRICE_MARKUP, rounded up to a clean rate, never under
 * MIN_CREDITS_PER_SECOND; reference pictures add their own cost times the same markup. Cheap models and edits
 * get cheaper for people, pricey ones stop being sold near cost, and a provider's price change moves ours with it
 * (quotes keep the price they were made at; the spend guard stops a run whose price rose).
 */

/** The clean credits-per-second rates a price is rounded up to (above the last, to the next ten). */
export const PRICE_STEPS = [4, 5, 6, 8, 10, 12, 15, 18, 20, 22, 25, 28, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100];

export function priceMode(env: Env): "flat" | "adaptive" {
  return (env.PRICE_MODE ?? "").trim().toLowerCase() === "adaptive" ? "adaptive" : "flat";
}

/** The markup on our cost, never under the 1.3x floor. */
export function priceMarkup(env: Env): number {
  const n = Number(env.PRICE_MARKUP);
  return Number.isFinite(n) && n >= MIN_COST_MULTIPLE ? n : 2;
}

/**
 * Features priced on their value rather than our cost, where the market pays far more than the model costs us:
 * video edits (recast, restyle: Runway's video-to-video runs $0.44–0.67 a second) and talking avatars (UGC tools
 * run $1–11 a minute). A fixed rate per second, never under 1.3x the cost; unset, they follow the markup.
 */
const VALUE_RATES: Record<string, keyof Env> = {
  "black-forest-labs/flux-video-edit": "EDIT_CREDITS_PER_SECOND",
  "heygen/avatar-iv": "AVATAR_CREDITS_PER_SECOND",
};

function valueRate(env: Env, model: VideoModel): number | null {
  const name = VALUE_RATES[model.id];
  const n = name ? Number(env[name]) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(Math.ceil(n), Math.ceil((model.prices.clip * MIN_COST_MULTIPLE * 100) / Number(env.CENTS_PER_CREDIT) - 1e-9));
}

/** The credits a second a model is sold at in adaptive mode: its value rate, or its cost × markup. */
export function modelRate(env: Env, model: VideoModel, cast = false): number {
  return valueRate(env, model) ?? adaptiveRate(env, cast ? model.prices.reference ?? model.prices.clip : model.prices.clip);
}

/** Credits a second for a model that costs `usdPerSecond`: cost × markup, rounded up to a clean step. */
export function adaptiveRate(env: Env, usdPerSecond: number): number {
  const raw = (usdPerSecond * priceMarkup(env) * 100) / Number(env.CENTS_PER_CREDIT);
  const floor = Math.max(1, Number(env.MIN_CREDITS_PER_SECOND) || 6);
  const step = PRICE_STEPS.find((s) => s >= raw - 1e-9) ?? Math.ceil(raw / 10) * 10;
  return Math.max(floor, step);
}

function adaptiveSceneCredits(env: Env, scene: SlopScene, model: VideoModel): number {
  const cast = scene.with?.length ?? 0;
  const rate = modelRate(env, model, cast > 0);
  const pictures = cast ? cast + (scene.image ? 1 : 0) : 0;
  const perPicture = Math.ceil(((model.prices.referenceImage ?? 0) * priceMarkup(env) * 100) / Number(env.CENTS_PER_CREDIT) - 1e-9);
  return rate * scene.seconds + pictures * perPicture;
}

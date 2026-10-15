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
  const cast = scene.with?.length ?? 0;
  const rate = cast ? model.prices.reference ?? model.prices.clip : model.prices.clip;
  const pictures = cast ? cast + (scene.image ? 1 : 0) : 0;
  const costUsd = rate * scene.seconds + pictures * (model.prices.referenceImage ?? 0);
  const floor = Math.ceil((costUsd * MIN_COST_MULTIPLE * 100) / Number(env.CENTS_PER_CREDIT) - 1e-9);
  return Math.max(Number(env.CREDITS_PER_SECOND) * scene.seconds, floor);
}

/** The price per second the studio shows: the flat rate (or the cost floor, should the model cost more). */
export function plainPerSecond(env: Env, model: VideoModel): number {
  const floor = (model.prices.clip * MIN_COST_MULTIPLE * 100) / Number(env.CENTS_PER_CREDIT);
  return Math.max(Number(env.CREDITS_PER_SECOND), Math.ceil(floor * 10) / 10);
}

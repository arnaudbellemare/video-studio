// Scene prices: a flat rate per generated second, reference pictures included, never below 1.3x the model's
// cost (so a pricier model can never be sold at a loss).
import assert from "node:assert/strict";
import { test } from "node:test";
import { plainPerSecond, sceneCredits } from "../src/pricing.ts";
import type { Env } from "../src/env.ts";

const env = { CREDITS_PER_SECOND: "20", CENTS_PER_CREDIT: "1", PRICE_MULTIPLIER: "1.5" } as unknown as Env;
const hailuo = { id: "minimax/hailuo-3", resolution: "2K", prices: { clip: 0.13, reference: 0.13, referenceImage: 0.04 } };

test("every generated second costs the flat rate, pictures included", () => {
  assert.equal(sceneCredits(env, { prompt: "x", seconds: 5, image: "media:med_0000000000000001" }, hailuo), 100);
  assert.equal(sceneCredits(env, { prompt: "x", seconds: 8, with: ["A", "B"], image: "media:med_0000000000000001" }, hailuo), 160);
  assert.equal(plainPerSecond(env, hailuo), 20);
});

test("a model that costs more than the flat rate allows is priced at 1.3x its cost", () => {
  const pricey = { ...hailuo, prices: { clip: 0.3, reference: 0.3, referenceImage: 0.04 } };
  // 5 s x $0.30 x 1.3 = $1.95 → 195 credits, above the flat 100.
  assert.equal(sceneCredits(env, { prompt: "x", seconds: 5, image: "media:med_0000000000000001" }, pricey), 195);
  assert.equal(plainPerSecond(env, pricey), 39);
});

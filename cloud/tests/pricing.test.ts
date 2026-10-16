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

// Adaptive pricing (PRICE_MODE=adaptive): each model's seconds at its cost × the markup, rounded up to a clean rate.
const adaptive = { ...env, PRICE_MODE: "adaptive", PRICE_MARKUP: "2", MIN_CREDITS_PER_SECOND: "6" } as unknown as Env;
const model = (clip: number, referenceImage?: number) => ({ id: "m", resolution: "720p", prices: { clip, reference: clip, ...(referenceImage ? { referenceImage } : {}) } });

test("adaptive: a cheap model gets cheap, a pricey one is never sold near cost, rates are clean steps", () => {
  assert.equal(plainPerSecond(adaptive, model(0.03)), 6, "FLUX edit: $0.03 × 2 = 6");
  assert.equal(plainPerSecond(adaptive, model(0.05)), 10, "Avatar IV / Veo Lite: $0.05 × 2 = 10");
  assert.equal(plainPerSecond(adaptive, model(0.084)), 18, "Kling 3: 16.8 → 18");
  assert.equal(plainPerSecond(adaptive, model(0.13)), 28, "Hailuo 3: 26 → 28");
  assert.equal(plainPerSecond(adaptive, model(0.25)), 50);
  assert.equal(plainPerSecond(adaptive, model(0.01)), 6, "never under the minimum");
  assert.equal(plainPerSecond(adaptive, model(0.6)), 120, "past the last step, to the next ten");
});

test("adaptive: reference pictures add their own cost × markup; the flat mode is unchanged when not switched on", () => {
  const hailuo3 = model(0.13, 0.04);
  assert.equal(sceneCredits(adaptive, { prompt: "x", seconds: 5, image: "media:med_0000000000000001" }, hailuo3), 140, "no cast: 5 × 28");
  assert.equal(sceneCredits(adaptive, { prompt: "x", seconds: 5, with: ["A", "B"] }, hailuo3), 156, "2 cast pictures: 140 + 2 × 8");
  assert.equal(sceneCredits(env, { prompt: "x", seconds: 5, with: ["A", "B"] }, hailuo3), 100, "flat mode: still 20 a second");
  const tooLow = { ...adaptive, PRICE_MARKUP: "1.1" } as unknown as Env;
  assert.equal(plainPerSecond(tooLow, model(0.13)), 28, "a markup under the 1.3 floor falls back to 2");
});

test("adaptive: edits and avatars can be priced on their value, never under 1.3x their cost", () => {
  const valued = { ...adaptive, EDIT_CREDITS_PER_SECOND: "12", AVATAR_CREDITS_PER_SECOND: "10" } as unknown as Env;
  const flux = { id: "black-forest-labs/flux-video-edit", resolution: "720p", prices: { clip: 0.03 } };
  const avatar = { id: "heygen/avatar-iv", resolution: "720p", prices: { clip: 0.05 } };
  assert.equal(plainPerSecond(valued, flux), 12);
  assert.equal(sceneCredits(valued, { prompt: "x", seconds: 8 }, flux), 96);
  assert.equal(sceneCredits(valued, { prompt: "x", seconds: 10, lipSync: true }, avatar), 100);
  assert.equal(plainPerSecond(adaptive, flux), 6, "unset: cost × markup");
  const silly = { ...adaptive, AVATAR_CREDITS_PER_SECOND: "1" } as unknown as Env;
  assert.equal(plainPerSecond(silly, avatar), 7, "never under 1.3x the cost ($0.05 → 6.5 → 7)");
});

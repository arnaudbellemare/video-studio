// The spend ledger's rules, without a studio: the estimate is the same sum the credit prices are built from, a call
// recorded twice is one row, a call settles once, a refusal settles at 0, and an unreported cost stays unknown.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { drifted, recastCostUsd, sceneCostUsd, spendKind } from "../pipeline/spend-core.ts";
import { creditsForUsd } from "../server/credits.ts";
import { sceneCredits } from "../server/pricing.ts";
import { ensureSpend, nextRequestId, recordCall, settleCall, spendOf } from "../server/spend.ts";
import type { VideoProvider } from "../pipeline/generate.ts";

const prices = { clip: 0.1, lipSync: 0.25, reference: 0.12, referenceImage: 0.04, recast: { "768P": 0.2, "1080P": 0.3 }, lipFix: 0.05 } as VideoProvider["prices"];
const provider = { name: "fake", model: "fake/i2v", durations: [5, 6], prices, clip: async () => undefined } as VideoProvider;
const credits = { perSecond: 25, centsPerCredit: 1, multiplier: 1.5, packs: [] };

test("the estimate is the listed price the credit price is built from", () => {
  const scenes = [{ seconds: 6 }, { seconds: 5, lipSync: true }, { seconds: 8, with: ["MAYA", "RICO"], image: "media:med_0000000000000001" }];
  for (const scene of scenes) {
    const usd = sceneCostUsd(scene, Boolean(scene.lipSync), prices) as number;
    assert.equal(creditsForUsd(usd, credits), sceneCredits(scene, provider, credits), JSON.stringify(scene));
  }
  assert.equal(sceneCostUsd({ seconds: 8, with: ["MAYA", "RICO"], image: "x" }, false, prices), 0.12 * 8 + 3 * 0.04, "cast pictures are priced per picture");
  assert.equal(recastCostUsd(5, "768P", true, prices), 1.25);
  assert.equal(sceneCostUsd({ seconds: 6 }, false, undefined), null, "no published prices, no estimate");
  assert.deepEqual([spendKind({ seconds: 5 }, false, false), spendKind({ seconds: 5 }, true, false), spendKind({ seconds: 5, with: ["A"] }, true, false), spendKind({ seconds: 5 }, true, true)], ["clip", "lip_sync", "reference", "recast"]);
  assert.equal(drifted(0.6, 90, 1), false, "90 credits are worth $0.90");
  assert.equal(drifted(1.2, 90, 1), true, "a $1.20 call on $0.90 of credit lost money");
  assert.equal(drifted(null, 90, 1), false, "an unknown price is not drift");
});

test("a call recorded twice is one row, settles once, and an unreported cost stays unknown", () => {
  const db = new DatabaseSync(":memory:");
  ensureSpend(db);
  const call = (take: number) => ({ requestId: nextRequestId(db, "slop_1", 0, take), accountId: null, jobId: "slop_1", scene: 0, take, provider: "fake", model: "m", kind: "clip" as const, estUsd: 0.6, credits: 90, priceSource: "fake listed prices", drift: false });
  const first = call(1);
  assert.equal(first.requestId, "slop_1:0:1:1");
  recordCall(db, first, "t0");
  recordCall(db, first, "t0");
  assert.equal(spendOf(db, "slop_1").calls.length, 1, "the same request is one row");
  settleCall(db, first.requestId, "succeeded", null, "t1");
  settleCall(db, first.requestId, "succeeded", 9.99, "t2");
  const [row] = spendOf(db, "slop_1").calls;
  assert.deepEqual([row.status, row.actualUsd, row.settledAt], ["succeeded", null, "t1"], "settled once; no report means unknown, not 0");
  const retry = call(1);
  assert.equal(retry.requestId, "slop_1:0:1:2", "a retry is its own paid call");
  recordCall(db, retry, "t3");
  settleCall(db, retry.requestId, "declined", 0.5, "t4");
  const refused = spendOf(db, "slop_1");
  assert.equal(refused.calls[1].actualUsd, 0, "a refused call settles at 0");
  assert.deepEqual([refused.totals.estimatedUsd, refused.totals.actualUsd, refused.totals.actualKnownFor], [1.2, 0, "1 of 2 calls"]);
});

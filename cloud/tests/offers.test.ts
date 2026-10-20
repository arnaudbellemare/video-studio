// Offers the owner can switch on without touching prices in code: a one-time welcome grant for new accounts
// (SIGNUP_CREDITS) and bonus credits on bigger packs (PACK_BONUSES), both off by default.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";

let on: Awaited<ReturnType<typeof startWorker>>;
let off: Awaited<ReturnType<typeof startWorker>>;
const quiet = async () => new Response("unexpected", { status: 500 });
before(async () => {
  on = await startWorker(quiet, { SIGNUP_CREDITS: "100", PACK_BONUSES: "creator:5,studio:10,label:15" });
  off = await startWorker(quiet);
});
after(async () => { await on.mf.dispose(); await off.mf.dispose(); });

test("an emailed-code sign-up gets no welcome credits (they come with Google: tests/welcome.test.ts)", async () => {
  const first = await on.signIn("new@example.com");
  assert.equal((await on.call("GET", "/v1/billing", first)).body.balance, 0);
  const again = await on.signIn("new@example.com");
  assert.equal((await on.call("GET", "/v1/billing", again)).body.balance, 0, "nor on a later sign-in");
  const plain = await off.signIn("new@example.com");
  assert.equal((await off.call("GET", "/v1/billing", plain)).body.balance, 0, "off by default");
});

test("bigger packs carry their bonus credits; none by default", async () => {
  const key = await on.signIn("packs@example.com");
  const packs = (await on.call("GET", "/v1/studio", key)).body.billing.packs as { id: string; credits: number; bonusPercent: number }[];
  assert.deepEqual(packs.map((p) => [p.id, p.credits, p.bonusPercent]), [["starter", 1000, 0], ["creator", 2625, 5], ["studio", 5500, 10], ["label", 11500, 15]]);
  const plain = (await off.call("GET", "/v1/studio", await off.signIn("p@example.com"))).body.billing.packs as { credits: number }[];
  assert.deepEqual(plain.map((p) => p.credits), [1000, 2500, 5000, 10000]);
});

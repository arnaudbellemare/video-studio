// The welcome credits: once per inbox (Gmail dots and +tags, googlemail.com, and +tags anywhere fold together),
// and at most a few new accounts a day from one network address get them.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => { w = await startWorker(async () => new Response("unexpected", { status: 500 }), { SIGNUP_CREDITS: "100" }); });
after(async () => { await w.mf.dispose(); });

const credits = async (key: string) => (await w.call("GET", "/v1/billing", key)).body.balance as number;

test("one inbox gets the welcome credits once, however its address is spelled", async () => {
  const got = [];
  for (const email of ["jane.doe@gmail.com", "janedoe@gmail.com", "jane.doe+1@gmail.com", "j.a.n.e.d.o.e+promo@googlemail.com"]) got.push(await credits(await w.signIn(email)));
  assert.deepEqual(got, [100, 0, 0, 0]);
  const elsewhere = [await credits(await w.signIn("sam@example.com")), await credits(await w.signIn("sam+again@example.com")), await credits(await w.signIn("s.am@example.com"))];
  assert.deepEqual(elsewhere, [100, 0, 100], "+tags fold everywhere; dots only at Gmail");
});

test("one network address gets the welcome credits for at most three new accounts a day", async () => {
  const got = [];
  for (let i = 0; i < 5; i += 1) got.push(await credits(await w.signIn(`farm${i}@example.org`, "203.0.113.7")));
  assert.deepEqual(got, [100, 100, 100, 0, 0]);
  assert.equal(await credits(await w.signIn("neighbour@example.org", "203.0.113.8")), 100, "another address is not held back");
});

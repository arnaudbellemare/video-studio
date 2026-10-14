// Chrome launch resilience: a render step whose browser was too slow to connect is
// retried once; any other failure surfaces immediately. Replaced seam: the step itself
// (a real launch needs Chrome and is exactly the slow, nondeterministic part).
import assert from "node:assert/strict";
import { test } from "node:test";
import { withBrowser, withBrowserRetry } from "../pipeline/render.ts";

const CONNECT_TIMEOUT = "Timed out after 25000 ms while trying to connect to the browser! Chrome logged the following:";

test("a step whose browser was slow to connect is retried once and succeeds", async () => {
  let calls = 0;
  const result = await withBrowserRetry(async () => {
    calls += 1;
    if (calls === 1) throw new Error(CONNECT_TIMEOUT);
    return "rendered";
  });
  assert.equal(result, "rendered");
  assert.equal(calls, 2, "exactly one retry");
});

test("other failures, and a second connect timeout, are not retried again", async () => {
  let calls = 0;
  await assert.rejects(withBrowserRetry(async () => { calls += 1; throw new Error("composition not found"); }), /composition not found/);
  assert.equal(calls, 1, "a real error is not retried");
  calls = 0;
  await assert.rejects(withBrowserRetry(async () => { calls += 1; throw new Error(CONNECT_TIMEOUT); }), /connect to the browser/);
  assert.equal(calls, 2, "gives up after one retry");
});

test("the render's browser is closed whether the work succeeds or fails", async () => {
  const closed: string[] = [];
  const fake = (name: string) => async () => ({ close: async () => { closed.push(name); } }) as unknown as Parameters<Parameters<typeof withBrowser>[0]>[0];
  assert.equal(await withBrowser(async () => "done", fake("ok")), "done");
  await assert.rejects(withBrowser(async () => { throw new Error("render failed"); }, fake("failed")), /render failed/);
  assert.deepEqual(closed, ["ok", "failed"], "no Chrome outlives a render, even a failed one");
});

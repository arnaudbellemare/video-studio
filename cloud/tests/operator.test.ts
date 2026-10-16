// The admin page's API: only the studio's operators (OPERATOR_EMAILS, signed in on the site) see accounts and
// give credits; each grant carries a reason, lands once per nonce, never on another account, and has a ceiling.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => { w = await startWorker(async () => new Response("unexpected", { status: 500 }), { OPERATOR_EMAILS: "Boss@Example.com", SIGNUP_CREDITS: "100" }); });
after(async () => { await w.mf.dispose(); });

// One sign-in per person (sign-in codes are rate limited per email and per address).
const keys = new Map<string, string>();
async function as(email: string) {
  if (!keys.has(email)) keys.set(email, await w.signIn(email));
  return keys.get(email) as string;
}
let n = 0;
const nonce = () => `test-nonce-${++n}-${Date.now()}`;

test("an operator sees accounts newest first, how they signed in, and can search by email", async () => {
  const boss = await as("boss@example.com");
  await as("first.person@example.com");
  await as("second.person@example.com");
  const list = (await w.call("GET", "/v1/operator/accounts", boss)).body;
  const emails = list.accounts.map((a: { email: string }) => a.email);
  assert.deepEqual(emails.slice(0, 2), ["second.person@example.com", "first.person@example.com"], "newest first");
  const first = list.accounts.find((a: { email: string }) => a.email === "first.person@example.com");
  assert.deepEqual([first.via, first.balance, first.paidCents, typeof first.lastSignIn], ["email", 100, 0, "string"]);
  assert.ok(list.totals.accounts >= 3 && list.totals.today >= 3);
  const found = (await w.call("GET", "/v1/operator/accounts?q=SECOND", boss)).body.accounts;
  assert.deepEqual(found.map((a: { email: string }) => a.email), ["second.person@example.com"]);
  assert.deepEqual((await w.call("GET", "/v1/operator/accounts?q=%25", boss)).body.accounts, [], "a % is a character, not a wildcard");
});

test("credits given with a reason land once, show in the account's history, and never on another account", async () => {
  const boss = await as("boss@example.com");
  await as("tryout@example.com");
  const target = (await w.call("GET", "/v1/operator/accounts?q=tryout", boss)).body.accounts[0];
  const other = (await w.call("GET", "/v1/operator/accounts?q=first.person", boss)).body.accounts[0];
  const once = nonce();
  const given = await w.call("POST", `/v1/operator/accounts/${target.id}/grant`, boss, { credits: 250, note: "for trying it out", nonce: once });
  assert.equal(given.status, 200, JSON.stringify(given.body));
  assert.deepEqual(given.body, { added: true, balance: 350 });
  const again = await w.call("POST", `/v1/operator/accounts/${target.id}/grant`, boss, { credits: 250, note: "for trying it out", nonce: once });
  assert.deepEqual(again.body, { added: false, balance: 350 }, "a double-click adds nothing");
  const elsewhere = await w.call("POST", `/v1/operator/accounts/${other.id}/grant`, boss, { credits: 250, note: "x", nonce: once });
  assert.equal(elsewhere.body.added, false, "a used nonce cannot land on another account");
  const detail = (await w.call("GET", `/v1/operator/accounts/${target.id}`, boss)).body;
  assert.equal(detail.account.balance, 350);
  assert.deepEqual(detail.grants.map((g: { credits: number; note: string; byEmail: string }) => [g.credits, g.note, g.byEmail]), [[250, "for trying it out", "boss@example.com"]]);
  assert.ok(detail.events.some((e: { reason: string; delta: number }) => e.reason === "grant" && e.delta === 250));
  const studio = (await w.call("GET", "/v1/studio", await as("tryout@example.com"))).body;
  assert.equal(studio.credits.balance, 350, "the person sees it");
});

test("a grant needs a whole amount under the ceiling, a reason and a nonce", async () => {
  const boss = await as("boss@example.com");
  const id = (await w.call("GET", "/v1/operator/accounts?q=first.person", boss)).body.accounts[0].id;
  const give = (b: Record<string, unknown>) => w.call("POST", `/v1/operator/accounts/${id}/grant`, boss, { credits: 10, note: "ok", nonce: nonce(), ...b });
  assert.equal((await give({ credits: 5001 })).body.error.code, "invalid_credits");
  assert.equal((await give({ credits: 0 })).body.error.code, "invalid_credits");
  assert.equal((await give({ credits: 2.5 })).body.error.code, "invalid_credits");
  assert.equal((await give({ credits: "10" })).body.error.code, "invalid_credits");
  assert.equal((await give({ note: "  " })).body.error.code, "invalid_note");
  assert.equal((await give({ nonce: "x" })).body.error.code, "invalid_nonce");
  assert.equal((await w.call("POST", "/v1/operator/accounts/acct_nope/grant", boss, { credits: 10, note: "ok", nonce: nonce() })).status, 404);
});

test("nobody else sees accounts or gives credits, whatever they send", async () => {
  const person = await as("first.person@example.com");
  const boss = await as("boss@example.com");
  const id = (await w.call("GET", "/v1/operator/accounts?q=first.person", boss)).body.accounts[0].id;
  assert.equal((await w.call("GET", "/v1/operator/accounts", person)).status, 403);
  assert.equal((await w.call("GET", `/v1/operator/accounts/${id}`, person)).status, 403);
  const self = await w.call("POST", `/v1/operator/accounts/${id}/grant`, person, { credits: 5000, note: "me", nonce: nonce() });
  assert.equal(self.status, 403);
  assert.equal((await w.call("GET", "/v1/operator/accounts", null)).status, 401);
  assert.equal((await w.call("GET", "/v1/studio", person)).body.credits.balance, 100, "unchanged");
});

test("one operator gives at most 20,000 credits a day in all", async () => {
  const boss = await as("boss@example.com");
  const id = (await w.call("GET", "/v1/operator/accounts?q=second.person", boss)).body.accounts[0].id;
  const statuses = [];
  for (let i = 0; i < 5; i += 1) statuses.push((await w.call("POST", `/v1/operator/accounts/${id}/grant`, boss, { credits: 5000, note: "bulk", nonce: nonce() })).status);
  // 250 were given earlier in this file, so the fourth 5000 already passes 20,000.
  assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
});

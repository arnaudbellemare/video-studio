// Sign-in by emailed code: an account belongs to whoever reads the inbox, codes are single-use and allow a few
// guesses, the bot check and the limits sit in front of the mail, and nothing reveals which emails have
// accounts. Grants reach only proven accounts and need a reference.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => { w = await startWorker(() => new Response("no outbound expected", { status: 500 })); });
after(async () => { await w.mf.dispose(); });

const askCode = (email: string, ip: string, turnstile = "turnstile-ok") => w.call("POST", "/v1/auth/code", null, { email, turnstile }, undefined, { "cf-connecting-ip": ip });
const verify = (email: string, code: string | null) => w.call("POST", "/v1/auth/verify", null, { email, code });

test("an account exists only once its email's code comes back", async () => {
  const sent = await askCode("Ana@Example.com", "10.1.0.1");
  assert.deepEqual([sent.status, sent.body.sent], [202, true]);
  assert.equal(w.mail.at(-1)?.to, "ana@example.com");
  assert.equal(w.mail.at(-1)?.from.email, "hello@slopacc.com");
  const before = await w.db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE email = 'ana@example.com'").first<{ n: number }>();
  assert.equal(before?.n, 0, "asking for a code creates nothing");
  const signedIn = await verify("ana@example.com", w.codeFor("ana@example.com"));
  assert.deepEqual([signedIn.status, signedIn.body.created], [201, true]);
  assert.equal((await w.call("GET", "/v1/studio", signedIn.body.apiKey)).status, 200);
  assert.equal((await verify("ana@example.com", w.codeFor("ana@example.com"))).status, 400, "a code works once");
  // Signing in again reaches the same account with a new key; the old key keeps working.
  await askCode("ana@example.com", "10.1.0.1");
  const again = await verify("ana@example.com", w.codeFor("ana@example.com"));
  assert.deepEqual([again.body.created, again.body.account.id], [false, signedIn.body.account.id]);
  assert.equal((await w.call("GET", "/v1/studio", signedIn.body.apiKey)).status, 200);
});

test("a code allows five guesses, even in parallel", async () => {
  await askCode("bo@example.com", "10.1.0.2");
  const real = w.codeFor("bo@example.com") as string;
  const wrong = real === "000000" ? "111111" : "000000";
  const guesses = await Promise.all(Array.from({ length: 8 }, () => verify("bo@example.com", wrong)));
  assert.ok(guesses.every((g) => g.status === 400));
  assert.equal((await verify("bo@example.com", real)).status, 400, "the right code is dead after five wrong guesses");
});

test("the bot check and the limits come before any mail", async () => {
  const sentBefore = w.mail.length;
  assert.equal((await askCode("cy@example.com", "10.1.0.3", "forged")).status, 400);
  w.turnstile.hostname = "evil.example";
  assert.equal((await askCode("cy@example.com", "10.1.0.3")).status, 400, "a token made for another site is refused");
  w.turnstile.hostname = "localhost";
  w.turnstile.action = "newsletter";
  assert.equal((await askCode("cy@example.com", "10.1.0.3")).status, 400, "a token made for another form is refused");
  w.turnstile.action = "signin";
  assert.equal(w.mail.length, sentBefore, "nothing was sent");
  // Three codes an hour per email, whatever the address asking.
  for (const ip of ["10.1.1.1", "10.1.1.2"]) assert.equal((await askCode("di@example.com", ip)).status, 202);
  assert.equal((await askCode("di@example.com", "10.1.1.3")).status, 202);
  assert.equal((await askCode("di@example.com", "10.1.1.4")).status, 429);
  // Five requests an hour per address, whatever the email; failed bot checks count too.
  const answers = [];
  for (let i = 0; i < 6; i += 1) answers.push((await askCode(`e${i}@example.com`, "10.1.2.1", i === 0 ? "forged" : "turnstile-ok")).status);
  assert.deepEqual(answers, [400, 202, 202, 202, 202, 429]);
  // Bad bot checks naming someone's email never use up that email's codes.
  for (const ip of ["10.1.3.1", "10.1.3.2", "10.1.3.3", "10.1.3.4"]) assert.equal((await askCode("fi@example.com", ip, "forged")).status, 400);
  assert.equal((await askCode("fi@example.com", "10.1.3.5")).status, 202, "the owner can still sign in");
});

test("asking for a code says the same thing whether or not the email has an account", async () => {
  await w.signIn("fa@example.com");
  const known = await askCode("fa@example.com", "10.1.3.1");
  const unknown = await askCode("nobody-yet@example.com", "10.1.3.2");
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
});

test("grants reach proven accounts by email or id and need a reference", async () => {
  const key = await w.signIn("gi@example.com");
  const account = (await w.call("GET", "/v1/studio", key)).body.account.id as string;
  assert.equal((await w.operator("POST", "/v1/admin/grant", { email: "gi@example.com", credits: 50 })).status, 400, "no reference, no grant");
  assert.equal((await w.operator("POST", "/v1/admin/grant", { email: "never-proven@example.com", credits: 50, ref: "a" })).status, 404);
  assert.equal((await w.operator("POST", "/v1/admin/grant", { account, credits: 50, ref: "b" })).body.balance, 50);
  assert.equal((await w.operator("POST", "/v1/admin/grant", { account, credits: 50, ref: "b" })).body.balance, 50, "a retried grant adds nothing");
  assert.equal((await w.call("POST", "/v1/admin/grant", key, { account, credits: 50, ref: "c" })).status, 401);
});

test("sign-in stays closed before launch", async () => {
  const closed = await startWorker(() => new Response(null, { status: 500 }), { SIGNUPS_OPEN: "false" });
  try {
    assert.equal((await closed.call("POST", "/v1/auth/code", null, { email: "x@example.com", turnstile: "turnstile-ok" })).status, 503);
    assert.equal((await closed.call("POST", "/v1/signup", null, { email: "x@example.com" })).status, 401, "the old open signup is gone");
  } finally {
    await closed.mf.dispose();
  }
});

test("paths outside the API are plain 404s, not sign-in errors", async () => {
  for (const path of ["/favicon.ico", "/anything/files/x.png", "/v2/studio"]) {
    const response = await w.mf.dispatchFetch(`http://localhost${path}`);
    assert.equal(response.status, 404, path);
  }
});

test("not even the operator key can mint a key for an email", async () => {
  const key = await w.signIn("owner@example.com");
  const before = await w.db.prepare("SELECT COUNT(*) AS n FROM api_keys").first<{ n: number }>();
  const minted = await w.operator("POST", "/v1/admin/keys", { email: "owner@example.com" });
  assert.notEqual(minted.status, 201);
  assert.equal(minted.body?.apiKey, undefined, "no key in the answer");
  assert.equal((await w.operator("POST", "/v1/admin/keys", { email: "someone-new@example.com" })).body?.apiKey, undefined);
  assert.deepEqual(await w.db.prepare("SELECT COUNT(*) AS n FROM api_keys").first<{ n: number }>(), before, "no key was made");
  assert.equal((await w.db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE email = 'someone-new@example.com'").first<{ n: number }>())?.n, 0, "no account was made");
  assert.equal((await w.call("POST", "/v1/admin/keys", key, { email: "x@example.com" })).status, 401);
});

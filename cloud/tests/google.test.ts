// "Continue with Google": the flow in a signed cookie, PKCE and a nonce, the ID token's claims checked, people
// known by Google's `sub` (linked to the account with their verified email), the key handed back in the fragment.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";

const CLIENT = "test-client.apps.googleusercontent.com";
type Claims = Record<string, unknown>;
let claims: (nonce: string) => Claims = () => ({});
const tokenCalls: URLSearchParams[] = [];
let lastChallenge = "";

const b64url = (s: string) => Buffer.from(s).toString("base64url");
const jwt = (c: Claims) => `${b64url(JSON.stringify({ alg: "RS256" }))}.${b64url(JSON.stringify(c))}.sig`;

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.href === "https://oauth2.googleapis.com/token" && request.method === "POST") {
      const form = new URLSearchParams(await request.text());
      tokenCalls.push(form);
      const verifierOk = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url") === lastChallenge;
      if (form.get("client_secret") !== "g-secret" || form.get("code") !== "good-code" || !verifierOk) return Response.json({ error: "invalid_grant" }, { status: 400 });
      return Response.json({ id_token: jwt(claims(pendingNonce)), access_token: "at", token_type: "Bearer" });
    }
    return new Response("unexpected", { status: 500 });
  }, { GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: "g-secret", SIGNUP_CREDITS: "100" });
});
after(async () => { await w.mf.dispose(); });

let pendingNonce = "";
/** The page's one-time token for the sign-in, which must come back beside the key. */
const PAGE = "page-token-0123456789abcdef";
const go = (path: string, cookie?: string) => w.mf.dispatchFetch(`http://localhost${path}`, { redirect: "manual", headers: cookie ? { cookie } : {} });

/** Starts a sign-in and returns the cookie, Google's authorize URL and the state. */
async function start() {
  const r = await go(`/v1/auth/google/start?n=${PAGE}`);
  assert.equal(r.status, 302);
  const to = new URL(r.headers.get("location") as string);
  const cookie = (r.headers.get("set-cookie") as string).split(";")[0];
  pendingNonce = to.searchParams.get("nonce") as string;
  lastChallenge = to.searchParams.get("code_challenge") as string;
  return { to, cookie, state: to.searchParams.get("state") as string };
}
const fragment = (r: Response) => new URLSearchParams(new URL(r.headers.get("location") as string).hash.slice(1));
const good = (sub: string, email: string, extra: Claims = {}) => (nonce: string): Claims => ({ ...extra, iss: "https://accounts.google.com", aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 600, nonce, sub, email, email_verified: true });

test("off to Google with PKCE, a nonce and select_account; the flow lives only in a signed, short-lived cookie", async () => {
  const { to, cookie } = await start();
  assert.equal(to.origin + to.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.deepEqual([to.searchParams.get("client_id"), to.searchParams.get("redirect_uri"), to.searchParams.get("response_type"), to.searchParams.get("scope"), to.searchParams.get("code_challenge_method"), to.searchParams.get("prompt")],
    [CLIENT, "http://localhost/v1/auth/google/callback", "code", "openid email profile", "S256", "select_account"]);
  assert.match(cookie, /^__Host-slopacc-google=[\w-]+\.[\w-]+$/);
  assert.equal((await (await w.mf.dispatchFetch("http://localhost/v1/public")).json() as { google: boolean }).google, true);
});

test("a new person signs in with Google: an account, the welcome credits, and a key in the fragment only", async () => {
  claims = good("google-sub-1", "New.Person@Gmail.com");
  const { cookie, state } = await start();
  const back = await go(`/v1/auth/google/callback?code=good-code&state=${state}`, cookie);
  assert.equal(back.status, 302);
  assert.equal(new URL(back.headers.get("location") as string).pathname, "/", "back to the page");
  const key = fragment(back).get("signin") as string;
  assert.match(key, /^vs_/);
  assert.equal(fragment(back).get("n"), PAGE, "the page's own token comes back beside the key");
  assert.match(back.headers.get("set-cookie") as string, /Max-Age=0/, "the flow cookie is cleared");
  const studio = (await w.call("GET", "/v1/studio", key)).body;
  assert.equal(studio.account.email, "new.person@gmail.com");
  assert.equal((await w.call("GET", "/v1/billing", key)).body.balance, 100);
  assert.equal(tokenCalls.at(-1)?.get("grant_type"), "authorization_code");
});

test("Google's sub, not the email, is who they are; an emailed-code account with the same verified email is the same account", async () => {
  const codeKey = await w.signIn("both@gmail.com");
  const codeAccount = (await w.call("GET", "/v1/studio", codeKey)).body.account.email;
  claims = good("google-sub-2", "both@gmail.com");
  let { cookie, state } = await start();
  const viaGoogle = fragment(await go(`/v1/auth/google/callback?code=good-code&state=${state}`, cookie)).get("signin") as string;
  assert.equal((await w.call("GET", "/v1/studio", viaGoogle)).body.account.email, codeAccount, "linked to the existing account");
  // Their address at Google changes later: the same sub still signs into the same account.
  claims = good("google-sub-2", "renamed@example.com");
  ({ cookie, state } = await start());
  const later = fragment(await go(`/v1/auth/google/callback?code=good-code&state=${state}`, cookie)).get("signin") as string;
  assert.equal((await w.call("GET", "/v1/studio", later)).body.account.email, "both@gmail.com");
});

test("anything off is refused: wrong state, a tampered or missing cookie, a bad code, a wrong nonce or audience, an unverified email", async () => {
  claims = good("google-sub-3", "x@example.com");
  const { cookie, state } = await start();
  const err = async (path: string, c?: string) => fragment(await go(path, c)).get("signin_error");
  assert.equal(await err(`/v1/auth/google/callback?code=good-code&state=other`, cookie), "google_expired");
  assert.equal(await err(`/v1/auth/google/callback?code=good-code&state=${state}`), "google_expired", "no cookie");
  assert.equal(await err(`/v1/auth/google/callback?code=good-code&state=${state}`, cookie.replace(/.$/, (c) => (c === "A" ? "B" : "A"))), "google_expired", "a tampered cookie");
  assert.equal(await err(`/v1/auth/google/callback?code=bad-code&state=${state}`, cookie), "google_refused");
  assert.equal(await err(`/v1/auth/google/callback?error=access_denied&state=${state}`, cookie), "google_cancelled");
  claims = (nonce) => ({ ...good("s", "x@example.com")(nonce), nonce: "someone-elses" });
  assert.equal(await err(`/v1/auth/google/callback?code=good-code&state=${state}`, cookie), "google_invalid");
  claims = (nonce) => ({ ...good("s", "x@example.com")(nonce), aud: "another-app" });
  assert.equal(await err(`/v1/auth/google/callback?code=good-code&state=${state}`, cookie), "google_invalid");
  claims = (nonce) => ({ ...good("s", "x@example.com")(nonce), email_verified: false });
  assert.equal(await err(`/v1/auth/google/callback?code=good-code&state=${state}`, cookie), "google_unverified_email");
});

test("a sign-in not started by the page's own token is refused before Google, so no key is ever handed to a link", async () => {
  for (const path of ["/v1/auth/google/start", "/v1/auth/google/start?n=short", "/v1/auth/google/start?n=bad%20token%20with%20spaces%20here"]) {
    const r = await go(path);
    assert.equal(r.status, 302, path);
    const to = new URL(r.headers.get("location") as string);
    assert.equal(to.origin, "http://localhost", `${path} stays on the site`);
    assert.equal(new URLSearchParams(to.hash.slice(1)).get("signin_error"), "google_expired", path);
  }
});

test("Google opens an account by email only where it owns the address: Gmail, or the Workspace domain itself", async () => {
  const signInAs = async (c: (nonce: string) => Claims) => {
    claims = c;
    const { cookie, state } = await start();
    return fragment(await go(`/v1/auth/google/callback?code=good-code&state=${state}`, cookie));
  };
  const owner = await w.signIn("boss@corp.example");
  const ownerAccount = (await w.call("GET", "/v1/studio", owner)).body.account.id;
  const stale = await signInAs(good("google-sub-stale", "boss@corp.example"));
  assert.deepEqual([stale.get("signin"), stale.get("signin_error")], [null, "google_use_email"], "a Google account that only once checked this address gets nothing");
  const workspace = await signInAs(good("google-sub-workspace", "boss@corp.example", { hd: "corp.example" }));
  const key = workspace.get("signin") as string;
  assert.equal((await w.call("GET", "/v1/studio", key)).body.account.id, ownerAccount, "the domain's own Workspace account is the owner");
  const other = await signInAs(good("google-sub-other", "someone@corp.example", { hd: "elsewhere.example" }));
  assert.equal(other.get("signin_error"), "google_use_email", "a Workspace claim for another domain does not count");
});

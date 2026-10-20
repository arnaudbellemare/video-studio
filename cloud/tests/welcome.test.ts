// The welcome credits: given only on a Google sign-in (an emailed code proves an inbox, and inboxes on one's own
// domain or throwaway mail cost nothing to make by the hundred), once per account and per inbox (Gmail dots and
// +tags fold together), at most a few a day from one network, and at most WELCOME_PER_DAY for the whole studio.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";

const CLIENT = "test-client.apps.googleusercontent.com";
const b64url = (s: string) => Buffer.from(s).toString("base64url");
let pending: { sub: string; email: string } = { sub: "", email: "" };
let nonce = "";

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    if (request.url === "https://oauth2.googleapis.com/token") {
      await request.text();
      const claims = { iss: "https://accounts.google.com", aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 600, nonce, sub: pending.sub, email: pending.email, email_verified: true };
      return Response.json({ id_token: `${b64url("{}")}.${b64url(JSON.stringify(claims))}.sig`, access_token: "at", token_type: "Bearer" });
    }
    return new Response("unexpected", { status: 500 });
  }, { GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: "g-secret", SIGNUP_CREDITS: "100", WELCOME_PER_DAY: "12" });
});
after(async () => { await w.mf.dispose(); });

let subs = 0;
/** A whole "Continue with Google" round trip from `ip`; returns the key it hands back. */
async function google(email: string, ip = `198.51.100.${++subs}`, sub = `sub-${email}`): Promise<string> {
  const go = (path: string, cookie?: string) => w.mf.dispatchFetch(`http://localhost${path}`, { redirect: "manual", headers: { "cf-connecting-ip": ip, ...(cookie ? { cookie } : {}) } });
  const start = await go("/v1/auth/google/start?n=page-token-0123456789abcdef");
  const to = new URL(start.headers.get("location") as string);
  nonce = to.searchParams.get("nonce") as string;
  pending = { sub, email };
  const back = await go(`/v1/auth/google/callback?code=good-code&state=${to.searchParams.get("state")}`, (start.headers.get("set-cookie") as string).split(";")[0]);
  const key = new URLSearchParams(new URL(back.headers.get("location") as string).hash.slice(1)).get("signin");
  assert.ok(key, `signed in: ${back.headers.get("location")}`);
  return key as string;
}
const credits = async (key: string) => (await w.call("GET", "/v1/billing", key)).body.balance as number;

test("an emailed code gives no free credits; the same person's first Google sign-in does, once", async () => {
  const byCode = await w.signIn("maya@gmail.com");
  assert.equal(await credits(byCode), 0, "throwaway inboxes cannot farm them");
  const byGoogle = await google("maya@gmail.com");
  assert.equal(await credits(byGoogle), 100, "the same account, with its free credits");
  assert.equal(await credits(await google("maya@gmail.com")), 100, "not again on the next sign-in");
  assert.equal(await credits(await w.signIn("maya@gmail.com")), 100, "nor by code afterwards");
});

test("one inbox gets them once, however its address is spelled, even from different Google accounts", async () => {
  const got = [];
  for (const email of ["jane.doe@gmail.com", "janedoe@gmail.com", "jane.doe+1@gmail.com"]) got.push(await credits(await google(email)));
  assert.deepEqual(got, [100, 0, 0]);
});

test("one network gets them for at most three new accounts a day", async () => {
  const got = [];
  for (let i = 0; i < 5; i += 1) got.push(await credits(await google(`farm${i}@gmail.com`, "203.0.113.7")));
  assert.deepEqual(got, [100, 100, 100, 0, 0]);
});

test("the whole studio gives at most WELCOME_PER_DAY a day, whoever asks", async () => {
  const given = await w.db.prepare("SELECT COUNT(*) AS n FROM welcome_grants").first<{ n: number }>();
  const left = 12 - Number(given?.n ?? 0);
  const got = [];
  for (let i = 0; i < left + 2; i += 1) got.push(await credits(await google(`many${i}@gmail.com`)));
  assert.deepEqual(got, [...Array(left).fill(100), 0, 0]);
});

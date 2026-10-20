// "Continue with Google": OpenID Connect's authorization-code flow with PKCE (endpoints from Google's discovery
// document, https://accounts.google.com/.well-known/openid-configuration). The sign-in starts with a short-lived
// cookie, HMAC-signed with SIGNING_SECRET, that holds the state, the PKCE verifier and the nonce, so nothing is
// stored until Google answers. The ID token comes straight from Google's token endpoint over HTTPS with the client
// secret, which Google's guide says makes it trustworthy without a signature check; its issuer, audience, expiry,
// nonce and verified email are still checked. People are known by Google's stable `sub`, never by email alone; the
// first sign-in links `sub` to the account with that verified email (created when new, under the same rules and
// welcome credits as an emailed code). The page gets its key in the URL fragment, which no server or log sees,
// with the one-time token the page made when it started, so the page takes only a key it asked for.
import { issueKey } from "./auth.ts";
import { type Env, HttpError, now } from "./env.ts";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const COOKIE = "__Host-slopacc-google";
const FLOW_SECONDS = 600;

export const googleReady = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.SIGNING_SECRET);

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

async function hmac(env: Env, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`google-flow:${env.SIGNING_SECRET}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text))));
}

type Flow = { state: string; verifier: string; nonce: string; exp: number; page: string };

/** The page's one-time token for this sign-in (kept in that tab's sessionStorage), echoed back with the key. */
const PAGE_TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

async function sealFlow(env: Env, flow: Flow): Promise<string> {
  const body = b64url(new TextEncoder().encode(JSON.stringify(flow)));
  return `${body}.${await hmac(env, body)}`;
}

async function openFlow(env: Env, cookie: string | null): Promise<Flow | null> {
  const raw = cookie?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [body, sig] = raw.split(".");
  if (!body || !sig) return null;
  const expected = new TextEncoder().encode(await hmac(env, body));
  const given = new TextEncoder().encode(sig);
  if (given.byteLength !== expected.byteLength || !crypto.subtle.timingSafeEqual(given, expected)) return null;
  const flow = JSON.parse(new TextDecoder().decode(fromB64url(body))) as Flow;
  return flow.exp > Math.floor(Date.now() / 1000) ? flow : null;
}

const redirectUri = (origin: string) => `${origin}/v1/auth/google/callback`;
const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
const back = (origin: string, fragment: string, cookie = clearCookie) =>
  new Response(null, { status: 302, headers: { location: `${origin}/#${fragment}`, "set-cookie": cookie, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

/** GET /v1/auth/google/start: off to Google's consent page, with the flow in a signed cookie. */
export async function googleStart(env: Env, origin: string, page: string | null): Promise<Response> {
  if (!googleReady(env)) return back(origin, "signin_error=google_unavailable");
  if (env.SIGNUPS_OPEN !== "true") return back(origin, "signin_error=signups_closed");
  // Started from the page, which keeps this token: the key it gets back must come with it, so a link someone
  // else made (#signin=their key) cannot sign this browser into their account.
  if (!page || !PAGE_TOKEN.test(page)) return back(origin, "signin_error=google_expired");
  const flow: Flow = { state: random(), verifier: random(48), nonce: random(), exp: Math.floor(Date.now() / 1000) + FLOW_SECONDS, page };
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(flow.verifier))));
  const target = new URL(AUTHORIZE);
  for (const [k, v] of Object.entries({ client_id: env.GOOGLE_CLIENT_ID as string, redirect_uri: redirectUri(origin), response_type: "code", scope: "openid email profile", state: flow.state, nonce: flow.nonce, code_challenge: challenge, code_challenge_method: "S256", prompt: "select_account" })) target.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { location: target.href, "set-cookie": `${COOKIE}=${await sealFlow(env, flow)}; Path=/; Max-Age=${FLOW_SECONDS}; HttpOnly; Secure; SameSite=Lax`, "cache-control": "no-store" } });
}

type Claims = { iss?: string; aud?: string; exp?: number; nonce?: string; sub?: string; email?: string; email_verified?: boolean | string; hd?: string };

/**
 * Whether Google is the authority for this address: its own mail (gmail.com, googlemail.com), or a Workspace
 * domain it hosts (the hd claim, for that same domain). For any other address "verified" may only mean it was
 * checked once, long ago (a former employee, a re-registered domain), so it never opens an account by email.
 */
export function googleOwnsEmail(claims: Pick<Claims, "email" | "hd">): boolean {
  const domain = (claims.email ?? "").toLowerCase().split("@")[1] ?? "";
  return domain === "gmail.com" || domain === "googlemail.com" || (typeof claims.hd === "string" && claims.hd.toLowerCase() === domain);
}

/** The claims of an ID token as Google's token endpoint returned it (payload only; see the header comment). */
export function idClaims(idToken: string): Claims {
  const part = idToken.split(".")[1];
  if (!part) throw new HttpError(502, "google_error", "Google sent no usable ID token");
  return JSON.parse(new TextDecoder().decode(fromB64url(part))) as Claims;
}

/** GET /v1/auth/google/callback: Google's answer checked, the person signed in, the key handed to the page. */
export async function googleCallback(env: Env, request: Request, origin: string, ip = "unknown"): Promise<Response> {
  const url = new URL(request.url);
  if (url.searchParams.get("error")) return back(origin, "signin_error=google_cancelled");
  const flow = await openFlow(env, request.headers.get("cookie"));
  const code = url.searchParams.get("code");
  if (!flow || !code || url.searchParams.get("state") !== flow.state) return back(origin, "signin_error=google_expired");
  const response = await fetch(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID as string, client_secret: env.GOOGLE_CLIENT_SECRET as string, redirect_uri: redirectUri(origin), grant_type: "authorization_code", code_verifier: flow.verifier }),
    signal: AbortSignal.timeout(15_000),
  });
  const token = (await response.json().catch(() => null)) as { id_token?: string } | null;
  if (!response.ok || !token?.id_token) return back(origin, "signin_error=google_refused");
  const claims = idClaims(token.id_token);
  const verified = claims.email_verified === true || claims.email_verified === "true";
  if (!ISSUERS.includes(claims.iss ?? "") || claims.aud !== env.GOOGLE_CLIENT_ID || !(Number(claims.exp) > Date.now() / 1000) || claims.nonce !== flow.nonce || !claims.sub) return back(origin, "signin_error=google_invalid");
  if (!verified || !claims.email) return back(origin, "signin_error=google_unverified_email");
  // Known by `sub` first (their email at Google may have changed since); else the account with this verified email.
  const linked = await env.DB.prepare("SELECT a.email FROM identities i JOIN accounts a ON a.id = i.account_id WHERE i.provider = 'google' AND i.subject = ?").bind(claims.sub).first<{ email: string }>();
  // A first Google sign-in reaches an account by email only where Google owns that address; otherwise the
  // emailed code is the way in (it proves the inbox today).
  if (!linked && !googleOwnsEmail(claims)) return back(origin, "signin_error=google_use_email");
  const issued = await issueKey(env, linked?.email ?? claims.email, ip, "google");
  await env.DB.prepare("INSERT INTO identities (provider, subject, account_id, email, created_at, last_seen_at) VALUES ('google', ?, ?, ?, ?, ?) ON CONFLICT (provider, subject) DO UPDATE SET email = excluded.email, last_seen_at = excluded.last_seen_at")
    .bind(claims.sub, issued.account.id, claims.email.toLowerCase(), now(), now()).run();
  return back(origin, `signin=${issued.apiKey}&n=${flow.page}`);
}

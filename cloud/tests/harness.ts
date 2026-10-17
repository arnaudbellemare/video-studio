// The Worker in Miniflare (Cloudflare's local runtime) with real D1 and R2, every migration applied, and a fake
// for each outside service the test supplies (OpenRouter, Stripe, Turnstile, the mail relay). Tests talk to it
// only through HTTP, as the browser and the cron would.
import fs from "node:fs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Miniflare } from "miniflare";

const root = path.resolve(import.meta.dirname, "..");

export type Outbound = (request: Request) => Promise<Response> | Response;

/** The sign-in mail the Worker sent, newest last (the relay stands in for Cloudflare Email Service). */
export type SentMail = { from: { email: string }; to: string; subject: string; text: string };

export async function startWorker(outbound: Outbound, bindings: Record<string, string> = {}) {
  const mail: SentMail[] = [];
  const turnstile: { pass: boolean; hostname: string; action: string } = { pass: true, hostname: "localhost", action: "signin" };
  const mf = new Miniflare({
    modules: true,
    scriptPath: path.join(root, "dist/worker.js"),
    // The image codecs (src/wasm, copied to dist/wasm by the build) load as compiled modules, as wrangler bundles them.
    modulesRules: [{ type: "CompiledWasm", include: ["**/*.wasm"] }],
    // Miniflare 4's runtime (2026-07-30) refuses later dates; nothing here depends on newer behaviour.
    compatibilityDate: "2026-07-01",
    d1Databases: { DB: "test-db" },
    // The site's static files (starter cast, posters), as the ASSETS binding serves them.
    serviceBindings: {
      ASSETS: async (request: Request) => {
        const file = path.join(root, "web", decodeURIComponent(new URL(request.url).pathname));
        if (!file.startsWith(path.join(root, "web")) || !fs.existsSync(file)) return new Response("Not found", { status: 404 });
        const bytes = fs.readFileSync(file);
        return new Response(bytes, { headers: { "content-type": file.endsWith(".webp") ? "image/webp" : "application/octet-stream", "content-length": String(bytes.length) } });
      },
    },
    r2Buckets: { MEDIA: "test-media" },
    bindings: { MAIL_RELAY_URL: "https://mail.test/send", TURNSTILE_SECRET: "turnstile-test-secret", TURNSTILE_HOSTNAMES: "localhost", SIGNING_SECRET: "test-secret", OPENROUTER_API_KEY: "sk-or-test", OPENROUTER_BASE: "https://openrouter.test", SIGNUPS_OPEN: "true", CREDITS_PER_SECOND: "20", PRICE_MULTIPLIER: "1.5", CENTS_PER_CREDIT: "1", OPERATOR_KEY: "op-test", STRIPE_BASE: "https://stripe.test", STRIPE_SECRET_KEY: "sk_test_fake", STRIPE_WEBHOOK_SECRET: "whsec_test", ...bindings },
    outboundService: async (request: Request) => {
      const url = new URL(request.url);
      if (url.href === "https://mail.test/send") {
        mail.push((await request.json()) as SentMail);
        return new Response(null, { status: 202 });
      }
      if (url.href === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
        const body = (await request.json()) as { secret: string; response: string };
        const ok = turnstile.pass && body.secret === "turnstile-test-secret" && body.response === "turnstile-ok";
        return Response.json({ success: ok, hostname: turnstile.hostname, action: turnstile.action, "error-codes": ok ? [] : ["invalid-input-response"] });
      }
      return outbound(request);
    },
  });
  const db = await mf.getD1Database("DB");
  for (const file of readdirSync(path.join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    for (const statement of readFileSync(path.join(root, "migrations", file), "utf8").replace(/--[^\n]*\n/g, "\n").split(";").map((s) => s.trim()).filter(Boolean)) {
      await db.prepare(statement).run();
    }
  }

  const call = async (method: string, route: string, key: string | null, body?: unknown, raw?: BodyInit, headers: Record<string, string> = {}) => {
    const response = await mf.dispatchFetch(`http://localhost${route}`, {
      method,
      headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as Record<string, any> };
  };

  /** Uploads `bytes` as one file through the multipart routes and returns the finished media item. */
  const upload = async (key: string, name: string, bytes: Uint8Array) => {
    const started = await call("POST", "/v1/media/uploads", key, { name, bytes: bytes.length });
    if (started.status !== 201) return started;
    const parts = [];
    for (let n = 1; n <= started.body.parts; n += 1) {
      const chunk = bytes.slice((n - 1) * started.body.partBytes, n * started.body.partBytes);
      const part = await call("PUT", `/v1/media/uploads/${started.body.id}/parts/${n}`, key, undefined, chunk);
      assert.equal(part.status, 200, JSON.stringify(part.body));
      parts.push(part.body);
    }
    return call("POST", `/v1/media/uploads/${started.body.id}/complete`, key, { parts });
  };

  const operator = (method: string, route: string, body?: unknown) => call(method, route, "op-test", body);

  /** The code in the newest sign-in mail to `email`. */
  const codeFor = (email: string) => /\b(\d{6})\b/.exec(mail.filter((m) => m.to === email).at(-1)?.text ?? "")?.[1] ?? null;

  /** Signs in by emailed code (from its own address unless `ip` is given) and returns the new key. */
  let addresses = 0;
  const signIn = async (email: string, ip = `10.9.${Math.floor(++addresses / 250)}.${addresses % 250}`) => {
    const sent = await call("POST", "/v1/auth/code", null, { email, turnstile: "turnstile-ok" }, undefined, { "cf-connecting-ip": ip });
    assert.equal(sent.status, 202, JSON.stringify(sent.body));
    const verified = await call("POST", "/v1/auth/verify", null, { email, code: codeFor(email) }, undefined, { "cf-connecting-ip": ip });
    assert.equal(verified.status, 201, JSON.stringify(verified.body));
    return verified.body.apiKey as string;
  };

  return { mf, db, call, upload, operator, mail, turnstile, codeFor, signIn };
}

export const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Uint8Array(500).fill(1)]);
export const wav = (size: number) => { const b = new Uint8Array(size); b.set(new TextEncoder().encode("RIFF\0\0\0\0WAVEfmt "), 0); return b; };
export const mp4 = (size = 4000, brand = "isom") => new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode(`ftyp${brand}`), ...new Uint8Array(size).fill(7)]);

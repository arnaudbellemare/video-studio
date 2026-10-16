// Every Worker response (JSON, errors, redirects) carries the same security headers web/_headers gives the pages.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => { w = await startWorker(async () => new Response("unexpected", { status: 500 }), { GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s" }); });
after(async () => { await w.mf.dispose(); });

const expected = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "content-security-policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  "referrer-policy": "strict-origin-when-cross-origin",
};

test("a JSON answer, an error and a redirect all carry the security headers", async () => {
  for (const [path, status] of [["/v1/public", 200], ["/v1/studio", 401], ["/v1/auth/google/start?n=page-token-0123456789abcdef", 302]] as const) {
    const r = await w.mf.dispatchFetch(`http://localhost${path}`, { redirect: "manual" });
    assert.equal(r.status, status, path);
    for (const [name, value] of Object.entries(expected)) assert.equal(r.headers.get(name), value, `${path} ${name}`);
    await r.arrayBuffer();
  }
});

test("the static pages' header file says the same thing", async () => {
  const { readFile } = await import("node:fs/promises");
  const file = (await readFile(new URL("../web/_headers", import.meta.url), "utf8")).toLowerCase();
  for (const [name, value] of Object.entries(expected)) assert.ok(file.includes(`${name}: ${value.toLowerCase()}`), name);
});

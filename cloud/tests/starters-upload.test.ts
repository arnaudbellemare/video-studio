// Starters copied server-side in one request (and reused), straight into references in one more; and the MCP
// server's uploads: a file by https link or inline base64, checked by its real type, then named as a reference.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { png, startWorker } from "./harness.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.hostname === "files.test" && url.pathname === "/product.png") return new Response(png(), { headers: { "content-type": "image/png" } });
    if (url.hostname === "files.test" && url.pathname === "/moved") return new Response(null, { status: 302, headers: { location: "https://files.test/product.png" } });
    if (url.hostname === "files.test" && url.pathname === "/plain") return new Response(null, { status: 302, headers: { location: "http://files.test/product.png" } });
    if (url.hostname === "files.test" && url.pathname === "/notes.txt") return new Response("just some text, not a picture");
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

let n = 0;
async function person(rights = true) {
  const email = `starter${++n}@example.com`;
  const key = await w.signIn(email);
  if (rights) {
    const { version } = (await w.call("GET", "/v1/rights", key)).body;
    await w.call("POST", "/v1/rights", key, { version });
  }
  return key;
}
let ids = 0;
async function tool(key: string, name: string, args: Record<string, unknown>) {
  const r = await w.call("POST", "/mcp", key, { jsonrpc: "2.0", id: ++ids, method: "tools/call", params: { name, arguments: args } });
  const result = r.body.result as { content: { text: string }[]; structuredContent?: Record<string, any>; isError?: boolean };
  return { error: result.isError ? result.content[0].text : null, data: result.structuredContent ?? null };
}

test("a starter becomes the person's picture in one request, and the same copy is reused after", async () => {
  const key = await person();
  const first = await w.call("POST", "/v1/media/starter", key, { id: "plank" });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.copied, true);
  assert.match(first.body.media.ref, /^media:med_/);
  assert.equal(first.body.media.kind, "image");
  const again = await w.call("POST", "/v1/media/starter", key, { id: "plank" });
  assert.deepEqual([again.body.copied, again.body.media.ref], [false, first.body.media.ref], "no second copy");
  assert.equal((await w.call("POST", "/v1/media/starter", key, { id: "nope" })).status, 404);
  assert.equal((await w.call("POST", "/v1/media/starter", await person(false), { id: "plank" })).status, 428, "the rights statement first");
});

test("a starter goes straight into Cast & references under its name and role", async () => {
  const key = await person();
  const added = await w.call("POST", "/v1/refs/starter", key, { id: "silver-puffer" });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  const refs = (await w.call("GET", "/v1/refs", key)).body.refs as { name: string; role: string }[];
  assert.deepEqual(refs.map((r) => [r.name, r.role]), [["Silver puffer", "wardrobe"]]);
  assert.equal((await w.call("POST", "/v1/refs/starter", key, { id: "silver-puffer" })).status, 409, "already there");
});

test("an AI app uploads a file by link or inline, checked by its real type, then names it as a reference", async () => {
  const key = await person();
  const byLink = await tool(key, "upload_media", { name: "product.png", url: "https://files.test/moved" });
  assert.equal(byLink.error, null);
  assert.equal(byLink.data?.media.kind, "image", "followed an https redirect");
  assert.match(byLink.data?.media.url, /^http:\/\/localhost\/v1\/files\/med_/, "an absolute link the app can open");
  const inline = await tool(key, "upload_media", { name: "logo.png", data: Buffer.from(png()).toString("base64") });
  assert.equal(inline.data?.media.kind, "image");
  assert.match((await tool(key, "upload_media", { name: "x.png", url: "http://files.test/product.png" })).error ?? "", /only https/);
  assert.match((await tool(key, "upload_media", { name: "x.png", url: "https://files.test/plain" })).error ?? "", /only https/, "a redirect to plain http is refused");
  assert.match((await tool(key, "upload_media", { name: "notes.txt", url: "https://files.test/notes.txt" })).error ?? "", /^unsupported_type/);
  assert.match((await tool(key, "upload_media", { name: "x" })).error ?? "", /data \(base64\) or a url/);

  const named = await tool(key, "add_reference", { media: inline.data?.media.ref, name: "LOGO", role: "prop" });
  assert.equal(named.error, null);
  const starter = await tool(key, "use_starter", { starter: "zorp", as_reference: true });
  assert.equal(starter.error, null);
  const refs = (await w.call("GET", "/v1/refs", key)).body.refs as { name: string; role: string }[];
  assert.deepEqual(refs.map((r) => [r.name, r.role]).sort(), [["LOGO", "prop"], ["ZORP", "character"]]);
});

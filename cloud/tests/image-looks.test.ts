// apply_look over MCP: a look on one of the customer's pictures, decoded and encoded on the server with the
// vendored WebAssembly codecs, saved as a new JPEG (the original kept); refused for unknown looks, GIFs, pictures
// over 12 megapixels, others' pictures, and past 50 a day.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";
import { imageSize } from "../src/image-size.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => { w = await startWorker(async () => new Response("unexpected", { status: 500 })); });
after(async () => { await w.mf.dispose(); });

let n = 0, ids = 0;
async function person() {
  const key = await w.signIn(`looker${++n}@example.com`);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  return key;
}
async function tool(key: string, name: string, args: Record<string, unknown>) {
  const r = await w.call("POST", "/mcp", key, { jsonrpc: "2.0", id: ++ids, method: "tools/call", params: { name, arguments: args } });
  const result = r.body.result as { content: { text: string }[]; structuredContent?: Record<string, any>; isError?: boolean };
  return { error: result.isError ? result.content[0].text : null, data: result.structuredContent ?? null };
}
const fileBytes = async (url: string) => new Uint8Array(await (await w.mf.dispatchFetch(new URL(url, "http://localhost").href)).arrayBuffer());

test("each look turns a WebP, PNG or JPEG picture into a new JPEG of the same size, and the original stays", async () => {
  const key = await person();
  const pictures = {
    webp: (await w.upload(key, "cat.webp", fs.readFileSync("web/templates/cat-soap.webp"))).body,
    png: (await w.upload(key, "bars.png", fs.readFileSync("tests/fixtures/look.png"))).body,
    jpg: (await w.upload(key, "bars.jpg", fs.readFileSync("tests/fixtures/look.jpg"))).body,
  };
  const sizes = { webp: [576, 1008], png: [96, 128], jpg: [96, 128] } as const;
  for (const [kind, media] of Object.entries(pictures)) {
    for (const look of ["pixel-sort", "crt", "rgb-split", "deep-fried"]) {
      const made = await tool(key, "apply_look", { media: media.ref, look });
      assert.equal(made.error, null, `${kind} ${look}: ${made.error}`);
      assert.notEqual(made.data?.media.ref, media.ref);
      const out = await fileBytes(made.data?.media.url);
      assert.deepEqual([out[0], out[1]], [0xff, 0xd8], `${kind} ${look} is a JPEG`);
      assert.deepEqual(Object.values(imageSize(out, "jpg") ?? {}), [...sizes[kind as keyof typeof sizes]], `${kind} ${look} keeps its size`);
    }
  }
  const original = await fileBytes(pictures.png.url);
  assert.equal(createHash("sha256").update(original).digest("hex"), createHash("sha256").update(fs.readFileSync("tests/fixtures/look.png")).digest("hex"), "the original is untouched");
});

test("refused: an unknown look, a picture over 12 megapixels, someone else's picture, and past 50 a day", async () => {
  const key = await person();
  const pic = (await w.upload(key, "bars.png", fs.readFileSync("tests/fixtures/look.png"))).body.ref as string;
  assert.match((await tool(key, "apply_look", { media: pic, look: "sepia" })).error ?? "", /^invalid_look/);
  // A real PNG header claiming 5000 x 5000: refused from the header, before anything is decoded.
  const huge = new Uint8Array(4096);
  huge.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x13, 0x88, 0, 0, 0x13, 0x88]);
  const big = (await w.upload(key, "huge.png", huge)).body.ref as string;
  assert.match((await tool(key, "apply_look", { media: big, look: "crt" })).error ?? "", /^too_large/);
  assert.match((await tool(await person(), "apply_look", { media: pic, look: "crt" })).error ?? "", /^invalid_media/, "not someone else's picture");
  const keyId = (await w.db.prepare("SELECT key_id FROM media WHERE id = ?").bind(pic.replace("media:", "")).first<{ key_id: string }>())?.key_id;
  const at = new Date().toISOString();
  await w.db.batch(Array.from({ length: 50 }, (_, i) => w.db.prepare("INSERT INTO media (id, key_id, kind, ext, name, bytes, source, status, created_at) VALUES (?, ?, 'image', 'jpg', ?, 10, 'upload', 'ready', ?)").bind(`med_${(i + 1).toString(16).padStart(16, "0")}`, keyId, `look-crt-${i}.jpg`, at)));
  assert.match((await tool(key, "apply_look", { media: pic, look: "crt" })).error ?? "", /^too_many_looks/);
});

test("the vendored codecs are byte-for-byte the installed jSquash versions", () => {
  const pairs = [["mozjpeg_dec", "jpeg/codec/dec/mozjpeg_dec"], ["mozjpeg_enc", "jpeg/codec/enc/mozjpeg_enc"], ["squoosh_png_bg", "png/codec/pkg/squoosh_png_bg"], ["webp_dec", "webp/codec/dec/webp_dec"]];
  for (const [mine, theirs] of pairs) assert.deepEqual(fs.readFileSync(`src/wasm/${mine}.wasm`), fs.readFileSync(`node_modules/@jsquash/${theirs}.wasm`), mine);
});

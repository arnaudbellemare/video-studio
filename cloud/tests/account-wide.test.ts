// Everything is the account's, not the sign-in's: a second sign-in (another device, or Google after an emailed
// code) sees the same pictures, references and reels; another account sees none of it.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { png, startWorker } from "./harness.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => new URL(request.url).pathname === "/api/v1/videos/models"
    ? Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] })
    : new Response("unexpected", { status: 500 }));
});
after(async () => { await w.mf.dispose(); });

test("a second sign-in of the same account sees its pictures, references, quotes and accepted rights", async () => {
  const laptop = await w.signIn("same@example.com");
  const { version } = (await w.call("GET", "/v1/rights", laptop)).body;
  await w.call("POST", "/v1/rights", laptop, { version });
  const picture = (await w.upload(laptop, "me.png", png())).body.ref as string;
  assert.equal((await w.call("POST", "/v1/refs", laptop, { media: picture, name: "ME", role: "character" })).status, 201);
  const quote = await w.call("POST", "/v1/reels/quote", laptop, { plan: { title: "Hi", aspect: "9:16", scenes: [{ prompt: "a wave hello", seconds: 5, image: picture }] } });
  assert.equal(quote.status, 201, JSON.stringify(quote.body));

  const phone = await w.signIn("same@example.com");
  assert.notEqual(phone, laptop, "a new key for the new device");
  assert.ok(((await w.call("GET", "/v1/media", phone)).body.media as { ref: string }[]).some((m) => m.ref === picture), "the picture is there");
  assert.deepEqual(((await w.call("GET", "/v1/refs", phone)).body.refs as { name: string }[]).map((r) => r.name), ["ME"]);
  assert.equal((await w.call("GET", `/v1/reels/${quote.body.reel.id}`, phone)).status, 200, "the quote is there");
  assert.equal((await w.call("GET", "/v1/rights", phone)).body.accepted, true, "rights accepted once for the account");
  assert.equal((await w.call("POST", "/v1/refs", phone, { media: picture, name: "ME TOO", role: "style" })).status, 201, "and usable from the phone");

  const stranger = await w.signIn("other@example.com");
  assert.deepEqual((await w.call("GET", "/v1/refs", stranger)).body.refs, []);
  assert.equal((await w.call("GET", `/v1/reels/${quote.body.reel.id}`, stranger)).status, 404);
});

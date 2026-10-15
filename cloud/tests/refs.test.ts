// The reference bank on slopacc, as on slop.cc: named pictures with roles, one lead, up to 9 per scene, filled from
// the person's own pictures or an Are.na channel (public, or with their own encrypted key), and never from anywhere
// but Are.na's image hosts.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { png, startWorker } from "./harness.ts";

const forbidden: string[] = [];
const arenaAuth: (string | null)[] = [];
const PNG = png();

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.hostname === "api.are.na") {
      const auth = request.headers.get("authorization");
      arenaAuth.push(auth);
      const slug = /^\/v3\/channels\/([^/]+)\/contents$/.exec(url.pathname)?.[1];
      if (slug === "secret-board" && auth !== "Bearer arena-key-123456") return new Response("{}", { status: 401 });
      const data = slug === "secret-board"
        ? [{ id: 9, type: "Image", title: "Velvet coat", image: { src: "https://d2w9rnfcy7mm78.cloudfront.net/9/coat.png" } }]
        : [
          { id: 1, type: "Image", title: "Neon alley", image: { src: "https://d2w9rnfcy7mm78.cloudfront.net/1/o.png", medium: { src: "https://images.are.na/alley" } } },
          { id: 2, type: "Text", title: "a note" },
          { id: 3, type: "Image", title: "elsewhere", image: { src: "https://evil.example/x.png" } },
          { id: 4, type: "Image", title: "bounce", image: { medium: { src: "https://images.are.na/redirect" } } },
        ];
      return Response.json({ data, meta: { next_page: null } });
    }
    if (url.hostname === "images.are.na" || url.hostname === "d2w9rnfcy7mm78.cloudfront.net") {
      if (url.pathname === "/redirect") return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } });
      return new Response(PNG, { headers: { "content-type": "image/png", "content-length": String(PNG.length) } });
    }
    if (url.hostname === "evil.example" || url.hostname === "169.254.169.254") {
      forbidden.push(url.href);
      return new Response(PNG, { headers: { "content-type": "image/png" } });
    }
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

let accounts = 0;
async function person() {
  const email = `refs${++accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` });
  const pictures = [];
  for (let i = 0; i < 10; i += 1) pictures.push((await w.upload(key, `p${i}.png`, png())).body.ref as string);
  return { key, pictures };
}
type Ref = { id: string; ref: string; name: string; role: string; lead: boolean; url: string };
const bank = async (key: string) => (await w.call("GET", "/v1/refs", key)).body as { refs: Ref[]; perScene: number; arena: { connected: boolean } };

test("a person names their pictures with roles; one lead; others cannot touch them", async () => {
  const a = await person();
  const b = await person();
  assert.equal((await w.call("POST", "/v1/refs", a.key, { media: a.pictures[0], name: "MAYA", role: "character" })).status, 201);
  assert.equal((await w.call("POST", "/v1/refs", a.key, { media: a.pictures[1], name: "Red jacket", role: "wardrobe" })).status, 201);
  assert.equal((await w.call("POST", "/v1/refs", a.key, { media: a.pictures[2], name: "maya", role: "style" })).status, 409, "names are unique, whatever the case");
  assert.equal((await w.call("POST", "/v1/refs", b.key, { media: a.pictures[3], name: "STOLEN", role: "style" })).status, 400, "only your own pictures");
  let mine = await bank(a.key);
  assert.deepEqual(mine.refs.map((r) => [r.name, r.role]), [["MAYA", "character"], ["Red jacket", "wardrobe"]]);
  assert.equal(mine.perScene, 9);
  const [maya, jacket] = mine.refs;
  assert.equal((await w.call("PATCH", `/v1/refs/${jacket.id}`, a.key, { lead: true, name: "RED JACKET" })).status, 200);
  assert.equal((await w.call("PATCH", `/v1/refs/${maya.id}`, a.key, { lead: true })).status, 200);
  mine = await bank(a.key);
  assert.deepEqual(mine.refs.map((r) => [r.name, r.lead]), [["MAYA", true], ["RED JACKET", false]], "one lead, listed first");
  assert.equal((await w.call("PATCH", `/v1/refs/${maya.id}`, b.key, { name: "X" })).status, 404);
  assert.equal((await w.call("DELETE", `/v1/refs/${maya.id}`, b.key)).status, 404);
  assert.equal((await w.call("DELETE", `/v1/refs/${jacket.id}`, a.key)).status, 200);
  assert.deepEqual((await bank(a.key)).refs.map((r) => r.name), ["MAYA"]);
  assert.deepEqual((await bank(b.key)).refs, []);
});

test("a scene takes up to 9 references, wardrobe included", async () => {
  const a = await person();
  const cast = a.pictures.slice(0, 9).map((image, i) => ({ name: `P${i}`, image, kind: i === 8 ? "wardrobe" : "character" }));
  const scene = (names: string[]) => ({ with: names, prompt: "everyone dances", seconds: 5 });
  const nine = await w.call("POST", "/v1/reels/quote", a.key, { plan: { title: "Nine", aspect: "9:16", cast, scenes: [scene(cast.slice(0, 8).map((c) => c.name)), { ...scene(["P8"]), image: a.pictures[9] }] } });
  assert.equal(nine.status, 201, JSON.stringify(nine.body));
  const ten = await w.call("POST", "/v1/reels/quote", a.key, { plan: { title: "Ten", aspect: "9:16", cast, scenes: [{ ...scene(cast.map((c) => c.name)), image: a.pictures[9] }] } });
  assert.equal(ten.status, 400, "ten is one too many");
  assert.match(ten.body.error.message, /at most 9 references/);
});

test("an Are.na channel fills the bank, only from Are.na's image hosts", async () => {
  const a = await person();
  const imported = await w.call("POST", "/v1/refs/arena", a.key, { channel: "https://www.are.na/someone/night-moods" });
  assert.equal(imported.status, 201, JSON.stringify(imported.body));
  assert.deepEqual([imported.body.channel, imported.body.found, imported.body.added, imported.body.skipped], ["night-moods", 3, 1, 2], "the off-site image and the redirect to a private address are skipped");
  assert.deepEqual(forbidden, [], "nothing was fetched outside Are.na's image hosts");
  assert.equal(arenaAuth.at(-1), null, "a public channel needs no key");
  assert.deepEqual((await bank(a.key)).refs.map((r) => [r.name, r.role]), [["Neon alley", "style"]], "imported as a style reference");

  assert.equal((await w.call("POST", "/v1/refs/arena", a.key, { channel: "secret-board" })).status, 403, "a private channel needs the person's key");
  const token = "arena-key-123456";
  assert.equal((await w.call("PUT", "/v1/arena", a.key, { token })).status, 200);
  const listed = JSON.stringify((await w.call("GET", "/v1/refs", a.key)).body);
  assert.ok(listed.includes('"arena":{"connected":true}') && !listed.includes(token), "connected, never shown back");
  const stored = JSON.stringify((await w.db.prepare("SELECT * FROM arena_keys").all()).results);
  assert.ok(!stored.includes(token), "stored encrypted");
  const coat = await w.call("POST", "/v1/refs/arena", a.key, { channel: "secret-board", role: "wardrobe" });
  assert.deepEqual([coat.status, coat.body.added], [201, 1]);
  assert.equal(arenaAuth.at(-1), `Bearer ${token}`);
  assert.ok((await bank(a.key)).refs.some((r) => r.name === "Velvet coat" && r.role === "wardrobe"));

  const b = await person();
  assert.equal((await w.call("POST", "/v1/refs/arena", b.key, { channel: "secret-board" })).status, 403, "never another person's key");
  assert.equal((await w.call("DELETE", "/v1/arena", a.key)).status, 200);
  assert.equal((await w.call("POST", "/v1/refs/arena", a.key, { channel: "secret-board" })).status, 403, "a removed key is gone");
  assert.equal((await w.call("POST", "/v1/refs/arena", a.key, { channel: "https://evil.example/a/b" })).status, 400, "only Are.na links");
});

test("a reference's picture can be swapped for another of your own, and a look can go in every scene", async () => {
  const a = await person();
  const b = await person();
  assert.equal((await w.call("POST", "/v1/refs", a.key, { media: a.pictures[0], name: "Grain", role: "style" })).status, 201);
  const [grain] = (await bank(a.key)).refs as (Ref & { everywhere: boolean })[];
  assert.equal(grain.everywhere, false);
  assert.equal((await w.call("PATCH", `/v1/refs/${grain.id}`, a.key, { media: b.pictures[0] })).status, 400, "not someone else's picture");
  assert.equal((await w.call("PATCH", `/v1/refs/${grain.id}`, a.key, { media: a.pictures[1], everywhere: true })).status, 200);
  const [after] = (await bank(a.key)).refs as (Ref & { everywhere: boolean })[];
  assert.deepEqual([after.ref, after.everywhere], [a.pictures[1], true]);
});

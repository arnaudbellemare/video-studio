// Money and storage guards, through the HTTP seam: concurrent starts pay the model once, concurrent polls keep
// one clip, the sweep finishes or refunds takes nobody polls and refunds reels nobody started, and R2 work is
// refused (never billed) past the free tier.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mp4, png, startWorker } from "./harness.ts";

const CLIP = mp4(6000);
const jobs = new Map<string, { status: string; error?: string }>();
let submits = 0;
let refuseNextSubmit = false;

let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    if (url.pathname === "/api/v1/videos" && request.method === "POST") {
      if (refuseNextSubmit) {
        refuseNextSubmit = false;
        return Response.json({ error: { message: "upstream busy" } }, { status: 503 });
      }
      submits += 1;
      const id = `gen-${submits}`;
      jobs.set(id, { status: "in_progress" });
      // A real submit takes a network round trip: wide enough for concurrent starts to overlap.
      await new Promise((resolve) => setTimeout(resolve, 40));
      return Response.json({ id, polling_url: `/api/v1/videos/${id}`, status: "pending" }, { status: 202 });
    }
    const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
    if (job?.[2]) return new Response(CLIP, { headers: { "content-type": "video/mp4", "content-length": String(CLIP.length) } });
    if (job) return Response.json({ id: job[1], ...jobs.get(job[1]) });
    return new Response("unexpected", { status: 500 });
  });
});
after(async () => { await w.mf.dispose(); });

let accounts = 0;
/** A signed-up key with the rights accepted, 5000 credits and one picture. */
async function ready() {
  accounts += 1;
  const email = `money${accounts}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  assert.equal((await w.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` })).status, 200);
  const image = (await w.upload(key, "muse.png", png())).body.ref as string;
  return { key, image };
}

/** An approved reel of `scenes` picture scenes (100 credits each: 5 s at 20 a second). */
async function approvedReel(key: string, image: string, scenes = 1) {
  const plan = { title: "Money test", aspect: "9:16", scenes: Array.from({ length: scenes }, () => ({ image, prompt: "a slow push-in", seconds: 5 })) };
  const reel = (await w.call("POST", "/v1/reels/quote", key, { plan })).body.reel;
  assert.equal((await w.call("POST", `/v1/reels/${reel.id}/approve`, key, { credits: reel.credits })).status, 202);
  return reel.id as string;
}

const balance = async (key: string) => (await w.call("GET", "/v1/studio", key)).body.credits.balance as number;
const sweep = () => w.operator("POST", "/v1/admin/sweep");
const jobOf = async (reelId: string, scene = 0) => (await w.db.prepare("SELECT job_id FROM takes WHERE reel_id = ? AND scene = ?").bind(reelId, scene).first<{ job_id: string }>())?.job_id as string;
const backdate = (table: "takes" | "reels", column: string, reelId: string, minutes: number) =>
  w.db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${table === "takes" ? "reel_id" : "id"} = ?`).bind(new Date(Date.now() - minutes * 60_000).toISOString(), reelId).run();

test("ten simultaneous starts of one scene pay the model once", async () => {
  const { key, image } = await ready();
  const reel = await approvedReel(key, image);
  const before = submits;
  const answers = await Promise.all(Array.from({ length: 10 }, () => w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] })));
  assert.deepEqual(answers.map((a) => a.status).sort(), [202, 409, 409, 409, 409, 409, 409, 409, 409, 409]);
  assert.equal(submits - before, 1, "exactly one paid job at the model");
});

test("a start the model refuses frees the scene to start again", async () => {
  const { key, image } = await ready();
  const reel = await approvedReel(key, image);
  refuseNextSubmit = true;
  assert.equal((await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] })).status, 502);
  assert.equal((await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] })).status, 202);
});

test("simultaneous polls of a finished job keep one clip", async () => {
  const { key, image } = await ready();
  const reel = await approvedReel(key, image);
  await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] });
  jobs.set(await jobOf(reel), { status: "completed" });
  const bucket = await w.mf.getR2Bucket("MEDIA");
  const objects = async () => (await bucket.list({ prefix: "media/" })).objects.length;
  const before = await objects();
  await Promise.all(Array.from({ length: 5 }, () => w.call("POST", `/v1/reels/${reel}/scenes/1/poll`, key)));
  assert.equal(await objects(), before + 1, "one clip in R2");
  const takeClips = await w.db.prepare("SELECT COUNT(*) AS n FROM media WHERE source = 'take' AND name LIKE 'Money test%' AND key_id = (SELECT key_id FROM reels WHERE id = ?)").bind(reel).first<{ n: number }>();
  assert.equal(takeClips?.n, 1, "one clip row");
});

test("simultaneous polls of a failed job refund the scene once", async () => {
  const { key, image } = await ready();
  const reel = await approvedReel(key, image);
  await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] });
  const spent = await balance(key);
  jobs.set(await jobOf(reel), { status: "failed", error: "Request Moderated" });
  await Promise.all(Array.from({ length: 5 }, () => w.call("POST", `/v1/reels/${reel}/scenes/1/poll`, key)));
  assert.equal(await balance(key), spent + 100);
});

test("the sweep copies the clip of a take nobody is polling", async () => {
  const { key, image } = await ready();
  const reel = await approvedReel(key, image);
  await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] });
  jobs.set(await jobOf(reel), { status: "completed" });
  assert.equal((await sweep()).status, 200);
  const take = (await w.call("GET", `/v1/reels/${reel}`, key)).body.reel.scenes[0].take;
  assert.equal(take.status, "succeeded");
  assert.ok(take.clip, "the clip is in R2 without the browser");
});

test("the sweep refunds a take that hangs past its limit", async () => {
  const { key, image } = await ready();
  const reel = await approvedReel(key, image);
  await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] });
  const spent = await balance(key);
  await sweep();
  assert.equal(await balance(key), spent, "a young running take is left alone");
  await backdate("takes", "created_at", reel, 60);
  await sweep();
  const take = (await w.call("GET", `/v1/reels/${reel}`, key)).body.reel.scenes[0].take;
  assert.deepEqual([take.status, await balance(key)], ["failed", spent + 100]);
  jobs.set(await jobOf(reel), { status: "completed" });
  await w.call("POST", `/v1/reels/${reel}/scenes/1/poll`, key);
  assert.equal((await w.call("GET", `/v1/reels/${reel}`, key)).body.reel.scenes[0].take.status, "failed", "a refunded take stays refunded");
});

test("the sweep refunds an approved reel nobody started, and it cannot start after", async () => {
  const { key, image } = await ready();
  const start = await balance(key);
  const reel = await approvedReel(key, image, 2);
  assert.equal(await balance(key), start - 200);
  await backdate("reels", "approved_at", reel, 25 * 60);
  await sweep();
  assert.equal(await balance(key), start, "every unstarted scene comes back");
  assert.equal((await w.call("GET", `/v1/reels/${reel}`, key)).body.reel.status, "failed");
  assert.equal((await w.call("POST", `/v1/reels/${reel}/scenes/1/start`, key, { images: [image] })).status, 409);
  await sweep();
  assert.equal(await balance(key), start, "never refunded twice");
});

test("old reels with every scene started, but never finished, do not hold back a newer reel's refund", async () => {
  const { key, image } = await ready();
  // Six reels whose one scene was made but never cut into a video (the tab closed): they stay approved for good.
  for (let i = 0; i < 6; i += 1) {
    const stuck = await approvedReel(key, image);
    assert.equal((await w.call("POST", `/v1/reels/${stuck}/scenes/1/start`, key, { images: [image] })).status, 202);
    jobs.set(await jobOf(stuck), { status: "completed" });
    await w.call("POST", `/v1/reels/${stuck}/scenes/1/poll`, key);
    await backdate("reels", "approved_at", stuck, 72 * 60 + i);
  }
  const start = await balance(key);
  const untouched = await approvedReel(key, image);
  await backdate("reels", "approved_at", untouched, 25 * 60);
  await sweep();
  assert.equal(await balance(key), start, "the untouched reel's scene comes back on the first sweep");
  assert.equal((await w.call("GET", `/v1/reels/${untouched}`, key)).body.reel.status, "failed");
});

test("R2 writes stop at the month's Class A limit instead of being billed", async () => {
  const { key } = await ready();
  const month = new Date().toISOString().slice(0, 7);
  await w.db.prepare("INSERT INTO r2_usage (month, class, ops) VALUES (?, 'A', 900000) ON CONFLICT (month, class) DO UPDATE SET ops = 900000").bind(month).run();
  const refused = await w.call("POST", "/v1/media/uploads", key, { name: "x.png", bytes: 600 });
  assert.deepEqual([refused.status, refused.body.error.code], [503, "monthly_limit"]);
  const left = await w.db.prepare("SELECT COUNT(*) AS n FROM media WHERE status = 'uploading'").first<{ n: number }>();
  assert.equal(left?.n, 0, "a refused upload leaves no reservation");
  const usage = await w.operator("GET", "/v1/admin/usage");
  assert.equal(usage.body.classA.used, 900000);
  await w.db.prepare("DELETE FROM r2_usage").run();
});

test("R2 reads stop at the month's Class B limit", async () => {
  const { key, image } = await ready();
  const link = (await w.call("GET", "/v1/media", key)).body.media.find((m: { ref: string }) => m.ref === image).url as string;
  assert.equal((await w.mf.dispatchFetch(new URL(link, "http://localhost").href)).status, 200);
  const month = new Date().toISOString().slice(0, 7);
  await w.db.prepare("INSERT INTO r2_usage (month, class, ops) VALUES (?, 'B', 9000000) ON CONFLICT (month, class) DO UPDATE SET ops = 9000000").bind(month).run();
  assert.equal((await w.mf.dispatchFetch(new URL(link, "http://localhost").href)).status, 503);
  await w.db.prepare("DELETE FROM r2_usage").run();
});

test("storage is capped for each key and for the whole store", async () => {
  const { key } = await ready();
  const keyId = (await w.db.prepare("SELECT key_id FROM media ORDER BY created_at DESC LIMIT 1").first<{ key_id: string }>())?.key_id as string;
  await w.db.prepare("INSERT INTO media (id, key_id, kind, ext, name, bytes, source, status, created_at) VALUES ('med_00000000000000aa', ?, 'video', 'mp4', 'big', 1999999000, 'upload', 'ready', ?)").bind(keyId, new Date().toISOString()).run();
  const own = await w.call("POST", "/v1/media/uploads", key, { name: "x.png", bytes: 5000 });
  assert.deepEqual([own.status, own.body.error.code], [413, "storage_full"]);
  await w.db.prepare("UPDATE media SET bytes = 1000, key_id = (SELECT id FROM api_keys WHERE id <> ? LIMIT 1) WHERE id = 'med_00000000000000aa'").bind(keyId).run();
  await w.db.prepare("UPDATE media SET bytes = 8999999000 WHERE id = 'med_00000000000000aa'").run();
  const all = await w.call("POST", "/v1/media/uploads", key, { name: "x.png", bytes: 5000 });
  assert.deepEqual([all.status, all.body.error.code], [503, "monthly_limit"]);
  await w.db.prepare("DELETE FROM media WHERE id = 'med_00000000000000aa'").run();
});

test("an account stores 0.5 GB until it has bought credits, then 2 GB", async () => {
  const { key } = await ready();
  const keyId = (await w.db.prepare("SELECT key_id FROM media ORDER BY created_at DESC LIMIT 1").first<{ key_id: string }>())?.key_id as string;
  await w.db.prepare("INSERT INTO media (id, key_id, kind, ext, name, bytes, source, status, created_at) VALUES ('med_00000000000000ab', ?, 'video', 'mp4', 'big', 499999000, 'upload', 'ready', ?)").bind(keyId, new Date().toISOString()).run();
  const free = await w.call("POST", "/v1/media/uploads", key, { name: "x.png", bytes: 5000 });
  assert.deepEqual([free.status, free.body.error.code], [413, "storage_full"]);
  assert.match(free.body.error.message, /0\.5 GB \(2 GB once you have bought credits\)/);
  await w.db.prepare("INSERT INTO purchases (session_id, account_id, pack, credits, cents, currency, status, created_at) SELECT 'cs_storage_test', account_id, 'starter', 1000, 1000, 'usd', 'paid', ? FROM api_keys WHERE id = ?").bind(new Date().toISOString(), keyId).run();
  assert.equal((await w.call("POST", "/v1/media/uploads", key, { name: "x.png", bytes: 5000 })).status, 201, "a paying account has room");
  await w.db.prepare("DELETE FROM media WHERE id = 'med_00000000000000ab'").run();
});

test("one account's monthly file operations are capped, without holding back anyone else", async () => {
  const a = await ready();
  const b = await ready();
  const aKey = (await w.db.prepare("SELECT key_id FROM media WHERE id = ?").bind(a.image.replace("media:", "")).first<{ key_id: string }>())?.key_id as string;
  await w.db.prepare("INSERT INTO r2_key_usage (month, key_id, class, ops) SELECT ?, id, 'A', 20000 FROM api_keys WHERE id = ? ON CONFLICT (month, key_id, class) DO UPDATE SET ops = 20000").bind(new Date().toISOString().slice(0, 7), aKey).run();
  const capped = await w.call("POST", "/v1/media/uploads", a.key, { name: "x.png", bytes: 5000 });
  assert.deepEqual([capped.status, capped.body.error.code], [429, "file_limit"]);
  assert.equal((await w.db.prepare("SELECT COUNT(*) AS n FROM media WHERE key_id = ? AND status = 'uploading'").bind(aKey).first<{ n: number }>())?.n, 0, "the refused upload holds no room");
  assert.equal((await w.call("POST", "/v1/media/uploads", b.key, { name: "x.png", bytes: 5000 })).status, 201, "another account is not held back");
});

test("an upload's part is written once; sending it again is refused before R2", async () => {
  const { key } = await ready();
  const started = await w.call("POST", "/v1/media/uploads", key, { name: "x.png", bytes: 600 });
  const bytes = new Uint8Array(600);
  bytes.set(png().slice(0, 16));
  assert.equal((await w.call("PUT", `/v1/media/uploads/${started.body.id}/parts/1`, key, undefined, bytes)).status, 200);
  const again = await w.call("PUT", `/v1/media/uploads/${started.body.id}/parts/1`, key, undefined, bytes);
  assert.deepEqual([again.status, again.body.error.code], [409, "part_received"]);
});

test("file reads count against the file's owner, except a template's preview, which everyone plays", async () => {
  const { key, image } = await ready();
  const id = image.replace("media:", "");
  const keyId = (await w.db.prepare("SELECT key_id FROM media WHERE id = ?").bind(id).first<{ key_id: string }>())?.key_id as string;
  const link = ((await w.call("GET", "/v1/media", key)).body.media as { ref: string; url: string }[]).find((m) => m.ref === image)?.url as string;
  await w.db.prepare("INSERT INTO r2_key_usage (month, key_id, class, ops) VALUES (?, ?, 'B', 300000) ON CONFLICT (month, key_id, class) DO UPDATE SET ops = 300000").bind(new Date().toISOString().slice(0, 7), keyId).run();
  const fetchLink = async () => { const r = await w.mf.dispatchFetch(new URL(link, "http://localhost").href); await r.arrayBuffer(); return r.status; };
  assert.equal(await fetchLink(), 429, "the owner's reads are used up");
  await w.db.prepare("INSERT INTO template_previews (template_id, media_id, reel_id, set_at) VALUES ('tiny-world-test', ?, 'slp_test', ?)").bind(id, new Date().toISOString()).run();
  assert.equal(await fetchLink(), 200, "a preview still plays for everyone");
  await w.db.prepare("DELETE FROM template_previews WHERE template_id = 'tiny-world-test'").run();
});

test("only real video containers are accepted, and bodies and ranges are checked", async () => {
  const { key, image } = await ready();
  const disguised = await w.upload(key, "page.mp4", mp4(800, "zzzz"));
  assert.equal(disguised.status, 415, "an ftyp box with an unknown brand is not a video");
  assert.equal((await w.upload(key, "clip.mp4", mp4(800, "mp42"))).status, 201);
  const big = await w.call("POST", "/v1/reels/quote", key, undefined, JSON.stringify({ plan: { title: "x".repeat(70_000) } }), { "content-type": "application/json" });
  assert.equal(big.status, 413);
  const link = (await w.call("GET", "/v1/media", key)).body.media.find((m: { ref: string }) => m.ref === image).url as string;
  assert.equal((await w.mf.dispatchFetch(new URL(link, "http://localhost").href, { headers: { range: "bytes=500-10" } })).status, 416);
});

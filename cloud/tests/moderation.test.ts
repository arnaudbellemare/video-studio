// The moderation ladder on the Worker, through the HTTP seam: a take a filter refuses is reworded once on its own
// (same picture, the scene's text in plain words) under the credit already paid; a reword the model refuses, an
// ordinary failure, or the ladder turned off fail and refund the scene as before, and say which it was.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { REWORD_SYSTEM } from "../../pipeline/moderation.ts";
import { mp4, png, startWorker } from "./harness.ts";

const CLIP = mp4(6000);
const jobs = new Map<string, { status: string; error?: string }>();
const submitted: { prompt: string; frame: string | null }[] = [];
const chats: { system: string; user: string }[] = [];
let chatAnswer: string | null = "a slow, calm push-in";

const outbound = async (request: Request) => {
  const url = new URL(request.url);
  if (url.pathname === "/api/v1/videos/models") return Response.json({ data: [{ id: "minimax/hailuo-3", created: 1, supported_resolutions: ["2K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
  if (url.pathname === "/api/v1/chat/completions") {
    const body = (await request.json()) as { messages: { role: string; content: string }[] };
    chats.push({ system: body.messages[0].content, user: body.messages[1].content });
    if (chatAnswer === null) return Response.json({ error: { message: "down" } }, { status: 503 });
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: chatAnswer } }] });
  }
  if (url.pathname === "/api/v1/videos" && request.method === "POST") {
    const body = (await request.json()) as { prompt: string; frame_images?: { image_url: { url: string } }[] };
    submitted.push({ prompt: body.prompt, frame: body.frame_images?.[0]?.image_url.url ?? null });
    const id = `gen-${submitted.length}`;
    jobs.set(id, { status: "in_progress" });
    return Response.json({ id, polling_url: `/api/v1/videos/${id}`, status: "pending" }, { status: 202 });
  }
  const job = /^\/api\/v1\/videos\/(gen-\d+)(\/content)?$/.exec(url.pathname);
  if (job?.[2]) return new Response(CLIP, { headers: { "content-type": "video/mp4", "content-length": String(CLIP.length) } });
  if (job) return Response.json({ id: job[1], ...jobs.get(job[1]) });
  return new Response("unexpected", { status: 500 });
};

let w: Awaited<ReturnType<typeof startWorker>>;
let off: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(outbound);
  off = await startWorker(outbound, { STUDIO_LADDER_AUTO: "none" });
});
after(async () => {
  await w.mf.dispose();
  await off.mf.dispose();
});

let accounts = 0;
/** A signed-up key with 5000 credits, one picture and an approved one-scene reel (100 credits), started. */
async function started(worker = w) {
  accounts += 1;
  const email = `ladder${accounts}@example.com`;
  const key = await worker.signIn(email);
  const { version } = (await worker.call("GET", "/v1/rights", key)).body;
  await worker.call("POST", "/v1/rights", key, { version });
  assert.equal((await worker.operator("POST", "/v1/admin/grant", { email, credits: 5000, ref: `grant-${email}` })).status, 200);
  const image = (await worker.upload(key, "muse.png", png())).body.ref as string;
  const plan = { title: "Ladder test", aspect: "9:16", scenes: [{ image, prompt: "the muse throws a punch at the camera", seconds: 5 }] };
  const reel = (await worker.call("POST", "/v1/reels/quote", key, { plan })).body.reel;
  assert.equal((await worker.call("POST", `/v1/reels/${reel.id}/approve`, key, { credits: reel.credits })).status, 202);
  assert.equal((await worker.call("POST", `/v1/reels/${reel.id}/scenes/1/start`, key, { images: [image] })).status, 202);
  return { key, reel: reel.id as string, worker };
}

const balance = async (key: string, worker = w) => (await worker.call("GET", "/v1/studio", key)).body.credits.balance as number;
const lastJob = () => `gen-${submitted.length}`;
type Take = { take: number; status: string; error: string | null; declineKind: string | null; clip: string | null };
const takeOf = async (key: string, reel: string, worker = w) => (await worker.call("POST", `/v1/reels/${reel}/scenes/1/poll`, key)).body.reel.scenes[0].take as Take;
const ladderOf = async (reel: string, worker = w) => {
  const row = await worker.db.prepare("SELECT ladder_json FROM reels WHERE id = ?").bind(reel).first<{ ladder_json: string | null }>();
  return (row?.ladder_json ? JSON.parse(row.ladder_json)["0"] : []) as { step: string; take: number; outcome: string; prompt: string | null }[];
};

test("a refused take is reworded once on its own, with the same picture, under the credit already paid", async () => {
  chatAnswer = "a slow, calm push-in";
  const { key, reel } = await started();
  const paid = await balance(key);
  const first = submitted.at(-1);
  const asked = chats.length;
  jobs.set(lastJob(), { status: "failed", error: "Video generation failed: Request Moderated (Moderation Reasons: Hateful Content)" });
  const retry = await takeOf(key, reel);
  assert.deepEqual([retry.take, retry.status], [2, "running"], "take 2 is on its way");
  assert.equal(chats.length, asked + 1, "one reword");
  assert.equal(chats.at(-1)?.system, REWORD_SYSTEM);
  assert.match(chats.at(-1)?.user ?? "", /Refused \(moderated\)[\s\S]*the muse throws a punch at the camera/);
  const second = submitted.at(-1);
  assert.equal(second?.prompt, "a slow, calm push-in", "the reworded scene text is what was retried");
  const fileOf = (link: string | null | undefined) => new URL(link ?? "").pathname;
  assert.equal(fileOf(second?.frame), fileOf(first?.frame), "the very same picture, never an altered one");
  assert.equal(await balance(key), paid, "nothing was refunded or charged again");

  jobs.set(lastJob(), { status: "completed" });
  const done = await takeOf(key, reel);
  assert.deepEqual([done.take, done.status, done.declineKind], [2, "succeeded", null]);
  assert.ok(done.clip);
  assert.equal(await balance(key), paid, "the scene was paid once");
  assert.deepEqual((await ladderOf(reel)).map((a) => [a.step, a.take, a.outcome]), [["reword", 2, "succeeded"]], "the attempt is logged");
  const first1 = await w.db.prepare("SELECT status, decline_kind FROM takes WHERE reel_id = ? AND take = 1").bind(reel).first<{ status: string; decline_kind: string }>();
  assert.deepEqual(first1, { status: "failed", decline_kind: "moderated" }, "take 1 says a filter refused it");
});

test("concurrent polls of a refused take reword it once", async () => {
  chatAnswer = "a slow, calm push-in";
  const { key, reel } = await started();
  const paid = await balance(key);
  const [asked, sent] = [chats.length, submitted.length];
  jobs.set(lastJob(), { status: "failed", error: "Request Moderated" });
  await Promise.all(Array.from({ length: 5 }, () => w.call("POST", `/v1/reels/${reel}/scenes/1/poll`, key)));
  assert.equal(chats.length - asked, 1, "one reword");
  assert.equal(submitted.length - sent, 1, "one more paid job");
  assert.equal(await balance(key), paid);
});

test("a reword the model refuses fails the scene as declined and refunds it", async () => {
  chatAnswer = "REFUSE";
  const { key, reel } = await started();
  const paid = await balance(key);
  const sent = submitted.length;
  jobs.set(lastJob(), { status: "failed", error: "content_policy_violation: refused" });
  const take = await takeOf(key, reel);
  assert.deepEqual([take.take, take.status, take.declineKind], [2, "failed", "moderated"]);
  assert.equal(submitted.length, sent, "no second paid job");
  assert.equal(await balance(key), paid + 100, "the scene came back");
  assert.deepEqual((await ladderOf(reel)).map((a) => [a.step, a.outcome]), [["reword", "needs_user"]]);
});

test("an ordinary failure is not reworded and refunds as before", async () => {
  chatAnswer = "a slow, calm push-in";
  const { key, reel } = await started();
  const paid = await balance(key);
  const asked = chats.length;
  jobs.set(lastJob(), { status: "failed", error: "upstream timeout after 120 s" });
  const take = await takeOf(key, reel);
  assert.deepEqual([take.take, take.status, take.declineKind], [1, "failed", null]);
  assert.equal(chats.length, asked, "nothing to reword");
  assert.equal(await balance(key), paid + 100);
});

test("with rewording off, a refused take fails as declined and is refunded", async () => {
  chatAnswer = "a slow, calm push-in";
  const { key, reel } = await started(off);
  const paid = await balance(key, off);
  const asked = chats.length;
  jobs.set(lastJob(), { status: "failed", error: "Request Moderated" });
  const take = await takeOf(key, reel, off);
  assert.deepEqual([take.take, take.status, take.declineKind], [1, "failed", "moderated"]);
  assert.equal(chats.length, asked);
  assert.equal(await balance(key, off), paid + 100);
});

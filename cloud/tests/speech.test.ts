// Paid voices: our cost x 1.5, at least 1 credit, at most the tier's cap, charged only once the voice exists.
// (The free voices are Kokoro in the browser and never reach the server.)
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorker } from "./harness.ts";

const asked: { model: string }[] = [];
let mode: "cost" | "nocost" | "empty" = "cost";
let w: Awaited<ReturnType<typeof startWorker>>;
before(async () => {
  w = await startWorker(async (request) => {
    const url = new URL(request.url);
    if (url.pathname !== "/api/v1/chat/completions") return new Response("unexpected", { status: 500 });
    const body = (await request.json()) as { model: string };
    asked.push(body);
    const line = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
    const audio = mode === "empty" ? "" : btoa(String.fromCharCode(...new Uint8Array(96_000)));
    const cost = body.model === "openai/gpt-audio" ? 0.1 : 0.002;
    return new Response(line({ choices: [{ delta: { audio: { data: audio } } }] }) + (mode === "cost" ? line({ choices: [], usage: { cost } }) : "") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  });
});
after(async () => { await w.mf.dispose(); });

let n = 0;
async function person(credits: number) {
  const email = `voice${++n}@example.com`;
  const key = await w.signIn(email);
  const { version } = (await w.call("GET", "/v1/rights", key)).body;
  await w.call("POST", "/v1/rights", key, { version });
  if (credits) await w.operator("POST", "/v1/admin/grant", { email, credits, ref: `grant-${email}` });
  return key;
}
const balance = async (key: string) => (await w.call("GET", "/v1/billing", key)).body.balance as number;

test("standard and studio voices are charged at cost x 1.5 within their caps, once the voice exists", async () => {
  const key = await person(100);
  mode = "cost";
  const std = await w.call("POST", "/v1/avatar/speak", key, { text: "Hey, quick one about this serum.", voice: "nova" });
  assert.equal(std.status, 201, JSON.stringify(std.body));
  assert.deepEqual([std.body.credits, std.body.quality, asked.at(-1)?.model], [1, "standard", "openai/gpt-audio-mini"], "$0.002 x 1.5 → at least 1 credit");
  const studio = await w.call("POST", "/v1/avatar/speak", key, { text: "Hey, quick one about this serum.", voice: "nova", quality: "studio" });
  assert.deepEqual([studio.body.credits, asked.at(-1)?.model], [15, "openai/gpt-audio"], "$0.10 x 1.5 = 15");
  assert.equal(await balance(key), 84);
  mode = "nocost";
  assert.equal((await w.call("POST", "/v1/avatar/speak", key, { text: "No cost reported.", voice: "onyx" })).body.credits, 3, "unreported cost: the cap");
});

test("not enough credit means no call at all, and an empty voice costs nothing", async () => {
  const poor = await person(2);
  const before = asked.length;
  const refused = await w.call("POST", "/v1/avatar/speak", poor, { text: "Hello there", voice: "nova" });
  assert.deepEqual([refused.status, refused.body.error.code], [402, "insufficient_credits"]);
  assert.match(refused.body.error.message, /free voice costs nothing/);
  assert.equal(asked.length, before, "the model was never asked");
  const key = await person(50);
  mode = "empty";
  assert.equal((await w.call("POST", "/v1/avatar/speak", key, { text: "Hello there", voice: "nova" })).status, 502);
  assert.equal(await balance(key), 50, "nothing charged");
  mode = "cost";
});

test("parallel requests on a balance that covers one voice make one call; the rest are refused before the model", async () => {
  const key = await person(30);
  mode = "cost";
  const before = asked.length;
  const answers = await Promise.all(Array.from({ length: 6 }, () => w.call("POST", "/v1/avatar/speak", key, { text: "Parallel voice.", voice: "nova", quality: "studio" })));
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 402, 402, 402, 402, 402]);
  assert.equal(asked.length - before, 1, "the model was asked once");
  assert.equal(await balance(key), 15, "the one voice's price, the rest of its hold back");
});

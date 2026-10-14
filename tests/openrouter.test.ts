// The director over OpenRouter: the message translation both ways, a full director turn through
// the real chat loop against a fake OpenRouter, provider choice from the environment, and errors.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { run, settings } from "../pipeline/env.ts";
import { chatFromEnv } from "../server/chat.ts";
import { openRouterModel, OpenRouterError, toOpenAI } from "../server/openrouter.ts";
import { openDb } from "../server/db.ts";
import { createKey } from "../server/keys.ts";
import { addMedia } from "../server/library.ts";
import { Studio } from "../server/service.ts";

test("Anthropic-style turns become OpenRouter messages: images, tool calls, tool results", () => {
  const messages = toOpenAI({
    model: "x", max_tokens: 100, system: "You direct.",
    messages: [
      { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } }, { type: "text", text: "make it pop" }] },
      { role: "assistant", content: [{ type: "text", text: "Planning." }, { type: "tool_use", id: "call_1", name: "plan_reel", input: { pictures: ["media:x"] } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "call_1", content: [{ type: "text", text: "{\"plan\":1}" }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "BBBB" } }] }] },
    ],
  } as never);
  assert.deepEqual(messages[0], { role: "system", content: "You direct." });
  assert.deepEqual(messages[1], { role: "user", content: [{ type: "text", text: "make it pop" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } }] }, "text before images");
  assert.deepEqual(messages[2], { role: "assistant", content: "Planning.", tool_calls: [{ id: "call_1", type: "function", function: { name: "plan_reel", arguments: "{\"pictures\":[\"media:x\"]}" } }] });
  assert.deepEqual(messages[3], { role: "tool", tool_call_id: "call_1", content: "{\"plan\":1}" }, "the tool's text answers its call");
  assert.deepEqual(messages[4], { role: "user", content: [{ type: "text", text: "Images returned by the tools above, in order:" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,BBBB" } }] }, "the tool's pictures follow as a user message");
});

test("a director turn runs through OpenRouter: tool call, tool result, reply, and the quote is made", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "openrouter-"));
  try {
    const db = openDb(dataDir);
    const sent: { headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    let picture = "";
    const replies = [
      () => ({ id: "gen-1", choices: [{ finish_reason: "tool_calls", message: { content: null, tool_calls: [{ id: "call_q", type: "function", function: { name: "quote_reel", arguments: JSON.stringify({ title: "Pop", aspect: "9:16", song: null, cast: null, songStart: null, bpm: null, scenes: [{ image: picture, with: null, singer: null, prompt: "the cat pops", seconds: 6, lipSync: false, cut: null }] }) } }] } }], usage: { prompt_tokens: 50, completion_tokens: 20 } }),
      () => ({ id: "gen-2", choices: [{ finish_reason: "stop", message: { content: "Quote ready: press Approve." } }], usage: { prompt_tokens: 80, completion_tokens: 8 } }),
    ];
    const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push({ headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
      return Response.json((replies.shift() as () => unknown)());
    }) as typeof fetch;
    const studio = new Studio(db, { dataDir, publicUrl: "https://studio.example", previewsPerHour: 5, urlTtlSeconds: 600, videoProvider: null, chat: { model: "vendor/vision-model", perHour: 10, call: openRouterModel({ key: "sk-or-test", model: "vendor/vision-model", fetcher, appUrl: "https://studio.example" }) } });
    const { key } = createKey(db, "operator", null);
    const file = path.join(dataDir, "cat.jpg");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:size=320x240", "-frames:v", "1", file]);
    picture = addMedia(db, dataDir, key.id, "upload", file).ref;

    const out = await studio.chat(key, { messages: [{ role: "user", text: "make my cat pop", attachments: [picture] }] });
    assert.equal(out.reply, "Quote ready: press Approve.");
    assert.equal(out.quote?.status, "quoted");
    assert.equal(sent.length, 2);
    assert.equal(sent[0].headers.authorization, "Bearer sk-or-test");
    assert.equal(sent[0].headers["HTTP-Referer"], "https://studio.example");
    assert.equal(sent[0].body.model, "vendor/vision-model");
    const tools = sent[0].body.tools as { type: string; function: { name: string } }[];
    assert.ok(tools.every((t) => t.type === "function") && tools.some((t) => t.function.name === "quote_reel"), "the director's tools are offered as functions");
    const first = (sent[0].body.messages as { role: string; content: unknown }[]);
    assert.equal(first[0].role, "system");
    assert.ok(JSON.stringify(first[1].content).includes("data:image/jpeg;base64,"), "the attached picture is sent as an image");
    const second = (sent[1].body.messages as { role: string; tool_call_id?: string; content: string }[]);
    const toolMessage = second.find((m) => m.role === "tool");
    assert.equal(toolMessage?.tool_call_id, "call_q");
    assert.match(toolMessage?.content ?? "", /^Quote slp_/, "the quote result goes back to the model");
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("OpenRouter errors keep their status", async () => {
  const fetcher = (async () => Response.json({ error: { code: 429, message: "slow down" } }, { status: 429 })) as unknown as typeof fetch;
  await assert.rejects(openRouterModel({ key: "k", model: "m", fetcher })({ model: "m", max_tokens: 10, messages: [{ role: "user", content: "hi" }] } as never), (e: unknown) => e instanceof OpenRouterError && e.status === 429);
});

test("the director's provider comes from the operator's environment", () => {
  const saved = { ...process.env };
  try {
    for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENROUTER_API_KEY", "STUDIO_CHAT_PROVIDER", "STUDIO_CHAT_MODEL", "STUDIO_OPENROUTER_MODEL"]) delete process.env[k];
    assert.equal(chatFromEnv().call, null, "no key: no director, the page plans on its own");
    process.env.OPENROUTER_API_KEY = "sk-or";
    assert.equal(chatFromEnv().call, null, "OpenRouter needs the operator to name a model");
    process.env.STUDIO_OPENROUTER_MODEL = "vendor/model";
    const config = chatFromEnv();
    assert.ok(config.call && config.model === "vendor/model");
    process.env.ANTHROPIC_API_KEY = "sk-ant";
    assert.equal(chatFromEnv().model, "claude-opus-5-5", "with both keys and no choice, Anthropic, with its own model");
    process.env.STUDIO_CHAT_PROVIDER = "openrouter";
    assert.equal(chatFromEnv().model, "vendor/model", "the operator can choose OpenRouter");
  } finally {
    process.env = saved;
  }
});

// The chat director over OpenRouter (https://openrouter.ai/api/v1/chat/completions), for an
// operator who wants one key and any model instead of Anthropic's API. The director loop is written
// against Anthropic's message shapes, so this adapter translates both ways: content blocks to
// OpenAI-style messages (images as image_url parts, tool_use as tool_calls, tool_result as `tool`
// messages) and the completion back into a message with text and tool_use blocks.
//   OPENROUTER_API_KEY   STUDIO_OPENROUTER_MODEL (an OpenRouter model id, e.g. from GET /api/v1/models)
import type Anthropic from "@anthropic-ai/sdk";
import type { ChatModel } from "./chat.ts";

type Block = Anthropic.Beta.Messages.BetaContentBlockParam;
type Params = Parameters<ChatModel>[0];
type Message = Awaited<ReturnType<ChatModel>>;

type OpenAIPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
type OpenAIMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | OpenAIPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] }
  | { role: "tool"; tool_call_id: string; content: string };

export class OpenRouterError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const imagePart = (block: { source: { type: string; media_type?: string; data?: string; url?: string } }): OpenAIPart | null =>
  block.source.type === "base64" ? { type: "image_url", image_url: { url: `data:${block.source.media_type};base64,${block.source.data}` } }
  : block.source.type === "url" && block.source.url ? { type: "image_url", image_url: { url: block.source.url } } : null;

/** Anthropic-style conversation -> OpenAI-style messages. */
export function toOpenAI(params: Params): OpenAIMessage[] {
  const out: OpenAIMessage[] = [];
  const system = typeof params.system === "string" ? params.system : (params.system ?? []).map((b) => ("text" in b ? b.text : "")).join("\n");
  if (system) out.push({ role: "system", content: system });
  for (const message of params.messages) {
    const blocks: Block[] = typeof message.content === "string" ? [{ type: "text", text: message.content }] : (message.content as Block[]);
    if (message.role === "assistant") {
      const text = blocks.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
      const calls = blocks.filter((b) => b.type === "tool_use") as { id: string; name: string; input: unknown }[];
      out.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) } : {}) });
      continue;
    }
    // A user turn: tool results first (each its own `tool` message, right after the calls), then
    // the user's text and pictures, then any pictures the tools returned.
    const toolImages: OpenAIPart[] = [];
    for (const b of blocks.filter((x) => x.type === "tool_result") as { tool_use_id: string; content?: string | Block[]; is_error?: boolean }[]) {
      const parts: Block[] = typeof b.content === "string" ? [{ type: "text", text: b.content }] : (b.content ?? []);
      const text = parts.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join("\n");
      for (const p of parts) if (p.type === "image") { const part = imagePart(p as never); if (part) toolImages.push(part); }
      out.push({ role: "tool", tool_call_id: b.tool_use_id, content: (b.is_error ? "Error: " : "") + (text || "(no text)") });
    }
    const own: OpenAIPart[] = [];
    for (const b of blocks) {
      if (b.type === "text") own.push({ type: "text", text: (b as { text: string }).text });
      else if (b.type === "image") { const part = imagePart(b as never); if (part) own.push(part); }
    }
    if (toolImages.length) own.push({ type: "text", text: "Images returned by the tools above, in order:" }, ...toolImages);
    // Text before images, as OpenRouter recommends.
    if (own.length) out.push({ role: "user", content: [...own.filter((p) => p.type === "text"), ...own.filter((p) => p.type === "image_url")] });
  }
  return out;
}

/** An OpenRouter-backed ChatModel with the same contract as Anthropic's messages.create. */
export function openRouterModel({ key, model, fetcher = fetch, appUrl }: { key: string; model: string; fetcher?: typeof fetch; appUrl?: string }): ChatModel {
  return async (params) => {
    const tools = (params.tools ?? []).filter((t): t is Anthropic.Beta.Messages.BetaTool => "input_schema" in t);
    const response = await fetcher("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(appUrl ? { "HTTP-Referer": appUrl } : {}), "X-Title": "Video Studio" },
      body: JSON.stringify({
        model,
        messages: toOpenAI(params),
        max_tokens: Math.min(params.max_tokens, 4096),
        ...(tools.length ? { tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description ?? "", parameters: t.input_schema } })), tool_choice: "auto" } : {}),
      }),
    });
    const body = (await response.json().catch(() => null)) as {
      id?: string;
      choices?: { finish_reason?: string | null; message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
      error?: { code?: number; message?: string };
    } | null;
    if (!response.ok || !body || body.error) throw new OpenRouterError(body?.error?.code ?? response.status, body?.error?.message ?? `OpenRouter answered ${response.status}`);
    const choice = body.choices?.[0];
    if (!choice?.message) throw new OpenRouterError(502, "OpenRouter returned no message");
    if (choice.finish_reason === "error") throw new OpenRouterError(502, "the model stopped with an error");
    const content: Record<string, unknown>[] = [];
    if (choice.message.content) content.push({ type: "text", text: choice.message.content, citations: null });
    for (const call of choice.message.tool_calls ?? []) {
      let input: unknown = {};
      try { input = JSON.parse(call.function.arguments || "{}"); } catch { input = { _unparsed: call.function.arguments }; }
      content.push({ type: "tool_use", id: call.id, name: call.function.name, input });
    }
    const stop = choice.finish_reason === "tool_calls" || (choice.message.tool_calls?.length ?? 0) > 0 ? "tool_use"
      : choice.finish_reason === "length" ? "max_tokens" : choice.finish_reason === "content_filter" ? "refusal" : "end_turn";
    return {
      id: body.id ?? "openrouter",
      type: "message",
      role: "assistant",
      model,
      content,
      stop_reason: stop,
      stop_sequence: null,
      // `cost` (USD) is OpenRouter's own figure; the chat loop bills from it.
      usage: { input_tokens: body.usage?.prompt_tokens ?? 0, output_tokens: body.usage?.completion_tokens ?? 0, cost: body.usage?.cost ?? null },
    } as unknown as Message;
  };
}

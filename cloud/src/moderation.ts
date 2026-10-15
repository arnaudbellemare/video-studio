// The moderation ladder on the Worker: whether rewording runs on its own (STUDIO_LADDER_AUTO: "reword", the default,
// or "none"), and the reword itself through OpenRouter's chat. The rules live in pipeline/moderation.ts (after
// Claudia, MIT): never alter an image, never disguise refused content. A reword is not charged to the customer.
import { type DeclineKind, parseReword, REWORD_SYSTEM } from "../../pipeline/moderation.ts";
import { directorConfig } from "./director.ts";
import type { Env } from "./env.ts";

export function ladderAuto(env: Env): "reword" | "none" {
  return (env.STUDIO_LADDER_AUTO ?? "reword").trim().toLowerCase() === "none" ? "none" : "reword";
}

/**
 * The scene's text reworded, or null when the model refused (REFUSE) or gave nothing usable. Throws when the chat
 * cannot be reached. The key goes only to OPENROUTER_BASE's origin: redirects are not followed.
 */
export async function rewordPrompt(env: Env, prompt: string, kind: DeclineKind): Promise<string | null> {
  if (!env.OPENROUTER_API_KEY) throw new Error("chat is not configured");
  const target = new URL(`${env.OPENROUTER_BASE}/api/v1/chat/completions`);
  const response = await fetch(target, {
    method: "POST",
    redirect: "manual",
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json", "X-Title": "slopacc" },
    body: JSON.stringify({ model: directorConfig(env).model, max_tokens: 400, messages: [{ role: "system", content: REWORD_SYSTEM }, { role: "user", content: `Refused (${kind}). Prompt:\n${prompt}` }] }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => null)) as { choices?: { message?: { content?: string | null } }[] } | null;
  if (!response.ok || !body) throw new Error(`the reword call failed (${response.status})`);
  return parseReword(body.choices?.[0]?.message?.content ?? null, prompt);
}

// The moderation ladder on the Node studio: whether rewording runs on its own (STUDIO_LADDER_AUTO: "reword", the
// default, or "none"), and the reword itself through the studio's chat model. The rules live in
// pipeline/moderation.ts (after Claudia, MIT): never alter an image, never disguise refused content.
import { type DeclineKind, parseReword, REWORD_SYSTEM } from "../pipeline/moderation.ts";
import type { ChatConfig } from "./chat.ts";

export function ladderAuto(): "reword" | "none" {
  return (process.env.STUDIO_LADDER_AUTO ?? "reword").trim().toLowerCase() === "none" ? "none" : "reword";
}

/** A reworder over the chat model, or undefined when the studio has none. Every reword is logged by the caller. */
export function chatReworder(chat: ChatConfig): ((prompt: string, kind: DeclineKind) => Promise<string | null>) | undefined {
  const call = chat.call;
  if (!call) return undefined;
  return async (prompt, kind) => {
    const message = await call({ model: chat.model, max_tokens: 400, system: REWORD_SYSTEM, messages: [{ role: "user", content: `Refused (${kind}). Prompt:\n${prompt}` }] });
    const text = message.content.map((block) => (block.type === "text" ? block.text : "")).join("").trim();
    return parseReword(text, prompt);
  };
}

// Posting copy for a finished reel: a draft for the person to edit and post themselves. Never posted from here, and
// no network call. Always carries the AI line.
import type { AiDisclosure } from "./labels.ts";

export type PostingCopy = { title: string; premise: string; aiLine: string; text: string; draft: true };

export function postingCopy(reel: { title: string; firstPrompt: string | null }, disclosure: AiDisclosure): PostingCopy {
  const title = reel.title.trim() || "Untitled reel";
  const premise = (reel.firstPrompt ?? "").trim().replace(/\s+/g, " ").slice(0, 140);
  const aiLine = `Made with AI: ${disclosure.tools.length ? disclosure.tools.join(", ") : "an AI video model"}.`;
  return { title, premise, aiLine, text: [title, premise, aiLine].filter(Boolean).join("\n\n"), draft: true };
}

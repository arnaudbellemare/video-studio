// AI-content disclosure for a finished reel (after Claudia's labelling rule, MIT): it is always required, and it
// names the tools that made it. Pure; no network.
export type Tool = { provider: string; model: string };

export type AiDisclosure = { required: true; tools: string[]; checklist: string[] };

/** A model id as people read it: "minimax/hailuo-3" → "Hailuo 3 (minimax)". */
export function toolName(t: Tool): string {
  const [maker, name] = t.model.includes("/") ? t.model.split("/", 2) : [t.provider, t.model];
  const pretty = name.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\s+/g, " ").trim();
  return `${pretty} (${maker}${t.provider && t.provider !== maker ? ` via ${t.provider}` : ""})`;
}

export function aiDisclosure(tools: readonly Tool[]): AiDisclosure {
  const names = [...new Set(tools.map(toolName))];
  return {
    required: true,
    tools: names,
    checklist: [
      "Turn on the platform's AI-generated content label when you post.",
      `Name the tools: ${names.length ? names.join(", ") : "the video model used"}.`,
      "Check you have the rights to the song and to every person shown before posting.",
    ],
  };
}

// Styles ("cannons"): looks a reel can be made in. Each is a JSON file in styles/: a name, a short
// tagline for the picker, the pacing it suits, and a look block the prompt compiler adds to every
// scene. Adding a style is adding a file; the set is read once and checked at startup.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

export type ReelStyle = { id: string; order: number; name: string; tagline: string; pace: "calm" | "music" | "hype"; look: string };

const styleSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  order: z.number().int(),
  name: z.string().trim().min(1).max(40),
  tagline: z.string().trim().min(1).max(80),
  pace: z.enum(["calm", "music", "hype"]),
  look: z.string().trim().min(20).max(500),
}).strict();

/** Every style in `dir`, in picker order. A malformed file stops startup, naming the file. */
export function loadStyles(dir: string): ReelStyle[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  const styles = files.map((file) => {
    const parsed = styleSchema.safeParse(JSON.parse(readFileSync(path.join(dir, file), "utf8")));
    if (!parsed.success) throw new Error(`styles/${file}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    if (`${parsed.data.id}.json` !== file) throw new Error(`styles/${file}: its id must match the file name`);
    return parsed.data;
  });
  return styles.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

import { filmInput } from "../input";
import MEASURED from "./measured.json";
import { V19_SCENES } from "./story";
import { V19_SENTENCE_ENDS, V19_SENTENCE_STARTS } from "./timeline";

export type Word = { text: string; at: number };

/** When each word is spoken (frames from its scene start): measured for this render or the original film, else spread across its sentence. */
const input = filmInput("v19");
const measured = (MEASURED as { words: Word[][][] | null }).words;
export const V19_WORDS: Word[][][] = (input.words as Word[][][] | undefined) ?? (input.scenes ? undefined : measured ?? undefined) ?? V19_SCENES.map((scene, s) => scene.sentences.map((sentence, n) => {
  const parts = sentence.split(/\s+/).filter(Boolean);
  const start = V19_SENTENCE_STARTS[s][n], end = V19_SENTENCE_ENDS[s][n];
  return parts.map((text, i) => ({ text, at: Math.round(start + ((end - start) * i) / parts.length) }));
}));

/** Frame of a cue word in a scene (from the scene start); a cue never spoken falls at its share of the scene's words. */
export function wordAt(sceneIndex: number, match: string, anchor: (s: number, m: string) => string): number {
  const cue = anchor(sceneIndex, match).toLowerCase();
  const all = V19_WORDS[sceneIndex].flat();
  const hit = all.find((word) => word.text.toLowerCase().replace(/[^a-z0-9']/g, "").startsWith(cue.replace(/[^a-z0-9']/g, "")));
  if (hit) return hit.at;
  const cues = V19_SCENES[sceneIndex].anchors as readonly string[];
  const position = cues.indexOf(anchor(sceneIndex, match));
  if (!all.length || position < 0) return all[0]?.at ?? 0;
  return all[Math.round(((position + 0.5) / cues.length) * (all.length - 1))].at;
}

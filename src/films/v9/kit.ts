import { wordsFor } from "../v7/kit";
import { V9_ANCHORS, v9Anchor } from "./story";

export { FUTURE, GMONO, INK7, L, NIGHT, SANS, SERIF, Sfx, Spoken, Sweep, Typed, WARM, w, wordsFor } from "../v7/kit";

/**
 * Frame of a cue word. `match` is the original film's cue word; a render may
 * remap it (scene `anchors`). A cue the narration never says falls at its share
 * of the scene's spoken words, so animations still arrive in order.
 */
export function wordAt(sceneIndex: number, match: string): number {
  const cue = v9Anchor(sceneIndex, match).toLowerCase();
  for (const sentence of wordsFor(sceneIndex)) {
    const found = sentence.find((word) => word.text.toLowerCase().startsWith(cue));
    if (found) return found.at;
  }
  const all = wordsFor(sceneIndex).flat();
  const cues = V9_ANCHORS[sceneIndex];
  const position = cues.indexOf(v9Anchor(sceneIndex, match));
  if (!all.length || position < 0) return 0;
  return all[Math.round(((position + 0.5) / cues.length) * (all.length - 1))].at;
}

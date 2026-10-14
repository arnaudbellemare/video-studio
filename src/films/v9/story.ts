import { filmInput } from "../input";
import { cueWord } from "../v7/story";
import { V9_DEFAULT_ANCHORS } from "./defaults";

/** Cue words per scene for this render (the V7 input's scene anchors) or V9's originals. */
export const V9_ANCHORS: readonly (readonly string[])[] = V9_DEFAULT_ANCHORS.map((original, i) => (filmInput("v7").scenes?.[i] as { anchors?: string[] } | undefined)?.anchors ?? original);

/** A cue word as written in the original film, mapped to the render's cue word for that position. */
export function v9Anchor(sceneIndex: number, match: string): string {
  return cueWord(V9_DEFAULT_ANCHORS[sceneIndex], V9_ANCHORS[sceneIndex], match);
}

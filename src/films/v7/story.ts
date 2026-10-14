import { filmInput } from "../input";
import { V7_DEFAULT_SCENES } from "./defaults";

/**
 * V7 script, after a voice-driven launch film: a dark cold open about the
 * noise, then a warm light world where every word appears as it is spoken.
 * The scene ids and tones are the template; a render supplies the sentences
 * and the cue words (anchors) that time the animations.
 */
type Scene = (typeof V7_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; anchors?: string[] };

export const V7_SCENES = V7_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v7").scenes?.[i] ?? {}) as SceneInput;
  return { ...scene, sentences: given.sentences ?? scene.sentences, anchors: given.anchors ?? scene.anchors };
}) as unknown as readonly Scene[];

export type V7SceneId = Scene["id"];

/** A cue word as written in the original film, mapped to the render's cue word for that position. */
export function cueWord(original: readonly string[], given: readonly string[], match: string): string {
  const position = original.indexOf(match);
  return position >= 0 && given[position] ? given[position] : match;
}

export function v7Anchor(sceneIndex: number, match: string): string {
  return cueWord(V7_DEFAULT_SCENES[sceneIndex].anchors, V7_SCENES[sceneIndex].anchors, match);
}

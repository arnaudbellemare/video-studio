import { filmInput } from "../input";
import { cueWord } from "../v7/story";
import { V10_DEFAULT_SCENES } from "./defaults";

/**
 * Version X: V7 remade. Same script, voice, and scenes as V7; the "hundreds"
 * line is split at its comma so each phrase gets its own held shot. A render
 * supplies the sentences and the cue words (anchors) that time the animations.
 */
type Scene = (typeof V10_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; anchors?: string[] };

export const V10_SCENES = V10_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v10").scenes?.[i] ?? {}) as SceneInput;
  return { ...scene, sentences: given.sentences ?? scene.sentences, anchors: given.anchors ?? scene.anchors };
}) as unknown as readonly Scene[];

/** A cue word as written in the original film, mapped to the render's cue word for that position. */
export function v10Anchor(sceneIndex: number, match: string): string {
  return cueWord(V10_DEFAULT_SCENES[sceneIndex].anchors, V10_SCENES[sceneIndex].anchors, match);
}

export type V10SceneId = Scene["id"];

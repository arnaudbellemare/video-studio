import { filmInput } from "../input";
import { V16_DEFAULT_SCENES } from "./defaults";

type Scene = (typeof V16_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; keys?: string[]; anchors?: string[] };

/** The template's scenes with the render's sentences, caption keys and cue words. */
export const V16_SCENES = V16_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v16").scenes?.[i] ?? {}) as SceneInput;
  return {
    ...scene,
    sentences: given.sentences ?? scene.sentences,
    keys: given.keys ?? scene.keys,
    anchors: given.anchors ?? scene.anchors,
  };
}) as unknown as readonly Scene[];
export type V16SceneId = Scene["id"];

/** A film cue word (as written in the original film) mapped to this render's cue word. */
export function v16Anchor(sceneIndex: number, match: string): string {
  const original = V16_DEFAULT_SCENES[sceneIndex].anchors as readonly string[];
  const position = original.indexOf(match);
  const given = V16_SCENES[sceneIndex].anchors as readonly string[];
  return position >= 0 && given[position] ? given[position] : match;
}

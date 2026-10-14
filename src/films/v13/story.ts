import { filmInput } from "../input";
import { V13_DEFAULT_SCENES } from "./defaults";

type Scene = (typeof V13_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; anchors?: string[] };

/** The template's scenes with the render's sentences and cue words. */
export const V13_SCENES = V13_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v13").scenes?.[i] ?? {}) as SceneInput;
  return {
    ...scene,
    sentences: given.sentences ?? scene.sentences,
    anchors: given.anchors ?? scene.anchors,
  };
}) as unknown as readonly Scene[];
export type V13SceneId = Scene["id"];

/** A film cue word (as written in the original film) mapped to this render's cue word. */
export function v13Anchor(sceneIndex: number, match: string): string {
  const original = V13_DEFAULT_SCENES[sceneIndex].anchors as readonly string[];
  const position = original.indexOf(match);
  const given = V13_SCENES[sceneIndex].anchors as readonly string[];
  return position >= 0 && given[position] ? given[position] : match;
}

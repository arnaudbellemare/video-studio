import { filmInput } from "../input";
import { V19_DEFAULT_SCENES } from "./defaults";

type Scene = (typeof V19_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; anchors?: string[] };

/** The film's scenes with this render's sentences and cue words. */
export const V19_SCENES = V19_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v19").scenes?.[i] ?? {}) as SceneInput;
  return { ...scene, sentences: given.sentences ?? scene.sentences, anchors: given.anchors ?? scene.anchors };
}) as unknown as readonly Scene[];
export type V19SceneId = Scene["id"];

/** A cue word as written in the original film, mapped to this render's cue word. */
export function v19Anchor(sceneIndex: number, match: string): string {
  const original = V19_DEFAULT_SCENES[sceneIndex].anchors as readonly string[];
  const position = original.indexOf(match);
  const given = V19_SCENES[sceneIndex].anchors as readonly string[];
  return position >= 0 && given[position] ? given[position] : match;
}

import { filmInput } from "../input";
import { V14_DEFAULT_SCENES } from "./defaults";

type Scene = (typeof V14_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; emphasis?: string[][]; anchors?: string[] };

/** A word as `Spoken` compares it: lowercase, without punctuation. */
const norm = (word: string) => word.toLowerCase().replace(/[^a-z0-9']/g, "");

/** The template's scenes with the render's sentences, emphasis words and cue words. */
export const V14_SCENES = V14_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v14").scenes?.[i] ?? {}) as SceneInput;
  return {
    ...scene,
    sentences: given.sentences ?? scene.sentences,
    emphasis: (given.emphasis ?? (scene.emphasis as readonly (readonly string[])[])).map((words) => words.map(norm)),
    anchors: given.anchors ?? scene.anchors,
  };
}) as unknown as readonly Scene[];
export type V14SceneId = Scene["id"];

/** A film cue word (as written in the original film) mapped to this render's cue word. */
export function v14Anchor(sceneIndex: number, match: string): string {
  const original = V14_DEFAULT_SCENES[sceneIndex].anchors as readonly string[];
  const position = original.indexOf(match);
  const given = V14_SCENES[sceneIndex].anchors as readonly string[];
  return position >= 0 && given[position] ? given[position] : match;
}

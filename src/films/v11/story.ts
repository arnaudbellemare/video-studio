import { filmInput } from "../input";
import { V11_DEFAULT_SCENES } from "./defaults";

type Scene = (typeof V11_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; anchors?: string[] };

/**
 * Version XI: the synthesis cut, 45 seconds. V7's grammar (dark cold open with
 * hard cuts, then a warm world where every word lands as it is spoken) and
 * V10's held phrases, presenting all six things Company OS does
 * (docs/company-os/COMPANY_OS_START_HERE.md): understand the company, organize
 * the work, set the boundaries, coordinate execution, return proof, improve.
 *
 * The template's scenes with the render's sentences and cue words.
 */
export const V11_SCENES = V11_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v11").scenes?.[i] ?? {}) as SceneInput;
  return { ...scene, sentences: given.sentences ?? scene.sentences, anchors: given.anchors ?? scene.anchors };
}) as unknown as readonly Scene[];

export type V11SceneId = Scene["id"];

/** A film cue word (as written in the original film) mapped to this render's cue word. */
export function v11Anchor(sceneIndex: number, match: string): string {
  const original = V11_DEFAULT_SCENES[sceneIndex].anchors as readonly string[];
  const position = original.indexOf(match);
  const given = V11_SCENES[sceneIndex].anchors as readonly string[];
  return position >= 0 && given[position] ? given[position] : match;
}

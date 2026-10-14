import { filmInput } from "../input";
import { V12_DEFAULT_SCENES } from "./defaults";

type Scene = (typeof V12_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; anchors?: string[] };

/**
 * Version XII: one request, one continuous shot. The camera never cuts away
 * from a single supplier email: lost in the noise, lifted out on the horizon,
 * then turned into owned, evidenced, approved, receipted and remembered work.
 * Mixes V5/V8 (horizon glow, one spine), V7 (spoken typography, dark to warm),
 * V10 (held phrases) and V11 (every capability shown in product).
 *
 * The template's scenes with the render's sentences and cue words.
 */
export const V12_SCENES = V12_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v12").scenes?.[i] ?? {}) as SceneInput;
  return { ...scene, sentences: given.sentences ?? scene.sentences, anchors: given.anchors ?? scene.anchors };
}) as unknown as readonly Scene[];

export type V12SceneId = Scene["id"];

/** A film cue word (as written in the original film) mapped to this render's cue word. */
export function v12Anchor(sceneIndex: number, match: string): string {
  const original = V12_DEFAULT_SCENES[sceneIndex].anchors as readonly string[];
  const position = original.indexOf(match);
  const given = V12_SCENES[sceneIndex].anchors as readonly string[];
  return position >= 0 && given[position] ? given[position] : match;
}

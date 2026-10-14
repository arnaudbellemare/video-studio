import { filmInput } from "../input";
import { V8_DEFAULT_SCENES } from "./defaults";

type Scene = (typeof V8_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; anchors?: string[] };

/**
 * V8 script. The spine is a single sentence handed across textured horizon
 * cuts (opening and closing montages); between them, the problem, the turn,
 * the reveal, the company as a diorama, and four product close-ups.
 * The render's narration and cue words replace the originals scene by scene.
 */
export const V8_SCENES = V8_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v8").scenes?.[i] ?? {}) as SceneInput;
  return { ...scene, sentences: given.sentences ?? scene.sentences, anchors: given.anchors ?? scene.anchors };
}) as unknown as readonly Scene[];

export type V8SceneId = Scene["id"];

/** A film cue word (as written in the original film) mapped to this render's cue word. */
export function v8Anchor(sceneIndex: number, match: string): string {
  const original = V8_DEFAULT_SCENES[sceneIndex].anchors as readonly string[];
  const position = original.indexOf(match);
  const given = V8_SCENES[sceneIndex].anchors as readonly string[];
  return position >= 0 && given[position] ? given[position] : match;
}

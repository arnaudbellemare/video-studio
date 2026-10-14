import { filmInput, fromInput, slots } from "../input";
import { V21_DEFAULT_SCENES, V21_DEFAULT_SLOTS, V21_DEFAULT_WORDS } from "./defaults";

type Scene = (typeof V21_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; anchors?: string[] };

/** The film's scenes with this render's sentences and cue words. */
export const V21_SCENES = V21_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v21").scenes?.[i] ?? {}) as SceneInput;
  return { ...scene, sentences: given.sentences ?? scene.sentences, anchors: given.anchors ?? scene.anchors };
}) as unknown as readonly (Scene & { sentences: readonly string[]; anchors: readonly string[] })[];

/** When each word is spoken, in frames from its scene start, per scene and sentence. */
export const V21_WORDS = fromInput(filmInput("v21").words, V21_DEFAULT_WORDS);
export const V21_COPY = slots("v21", V21_DEFAULT_SLOTS);

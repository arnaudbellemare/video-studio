import { filmInput, fromInput, slots } from "../input";
import { V20_DEFAULT_SCENES, V20_DEFAULT_SHOTS, V20_DEFAULT_SLOTS, V20_DEFAULT_WORDS, type V20Shots } from "./defaults";

type Scene = (typeof V20_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; anchors?: string[] };

/** The film's scenes with this render's sentences and cue words. */
export const V20_SCENES = V20_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v20").scenes?.[i] ?? {}) as SceneInput;
  return { ...scene, sentences: given.sentences ?? scene.sentences, anchors: given.anchors ?? scene.anchors };
}) as unknown as readonly (Scene & { sentences: readonly string[]; anchors: readonly string[] })[];

/** When each word is spoken, in frames from its scene start, per scene and sentence. */
export const V20_WORDS = fromInput(filmInput("v20").words, V20_DEFAULT_WORDS);

export const V20_COPY = slots("v20", V20_DEFAULT_SLOTS);
const givenShots = (filmInput("v20").slots?.shots ?? {}) as Partial<V20Shots>;
export const V20_SHOTS: V20Shots = Object.fromEntries(Object.entries(V20_DEFAULT_SHOTS).map(([name, shot]) => [name, { ...shot, ...(givenShots[name] ?? {}) }]));

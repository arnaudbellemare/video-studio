import { filmInput, fromInput } from "../input";
import { V11_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the original film's). */
const T = fromInput(filmInput("v11").timeline, V11_DEFAULT_TIMELINE);
export const V11_FPS = T.fps;
export const V11_SCENE_FRAMES = T.sceneFrames;
export const V11_SCENE_STARTS = T.sceneStarts;
/** Frame, relative to the scene start, at which each sentence begins and ends. */
export const V11_SENTENCE_STARTS = T.sentenceStarts;
export const V11_SENTENCE_ENDS = T.sentenceEnds;
export const V11_DURATION_FRAMES = T.durationInFrames;

import { filmInput, fromInput } from "../input";
import { V13_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the original film's). */
const T = fromInput(filmInput("v13").timeline, V13_DEFAULT_TIMELINE);
export const V13_FPS = T.fps;
export const V13_SCENE_FRAMES = T.sceneFrames;
export const V13_SCENE_STARTS = T.sceneStarts;
/** Frame, relative to the scene start, at which each sentence begins and ends. */
export const V13_SENTENCE_STARTS = T.sentenceStarts;
export const V13_SENTENCE_ENDS = T.sentenceEnds;
export const V13_DURATION_FRAMES = T.durationInFrames;

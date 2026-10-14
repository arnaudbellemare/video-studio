import { filmInput, fromInput } from "../input";
import { V7_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the original film's). */
const T = fromInput(filmInput("v7").timeline, V7_DEFAULT_TIMELINE);
export const V7_FPS = T.fps;
export const V7_SCENE_FRAMES = T.sceneFrames;
export const V7_SCENE_STARTS = T.sceneStarts;
/** Frame, relative to the scene start, at which each sentence begins and ends. */
export const V7_SENTENCE_STARTS = T.sentenceStarts;
export const V7_SENTENCE_ENDS = T.sentenceEnds;
export const V7_DURATION_FRAMES = T.durationInFrames;

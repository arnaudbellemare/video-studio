import { filmInput, fromInput } from "../input";
import { V16_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the original film's). */
const T = fromInput(filmInput("v16").timeline, V16_DEFAULT_TIMELINE);
export const V16_FPS = T.fps;
export const V16_SCENE_FRAMES = T.sceneFrames;
export const V16_SCENE_STARTS = T.sceneStarts;
/** Frame, relative to the scene start, at which each sentence begins and ends. */
export const V16_SENTENCE_STARTS = T.sentenceStarts;
export const V16_SENTENCE_ENDS = T.sentenceEnds;
export const V16_DURATION_FRAMES = T.durationInFrames;

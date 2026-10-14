import { filmInput, fromInput } from "../input";
import { V10_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the original film's). */
const T = fromInput(filmInput("v10").timeline, V10_DEFAULT_TIMELINE);
export const V10_FPS = T.fps;
export const V10_SCENE_FRAMES = T.sceneFrames;
export const V10_SCENE_STARTS = T.sceneStarts;
/** Frame, relative to the scene start, at which each sentence begins and ends. */
export const V10_SENTENCE_STARTS = T.sentenceStarts;
export const V10_SENTENCE_ENDS = T.sentenceEnds;
export const V10_DURATION_FRAMES = T.durationInFrames;

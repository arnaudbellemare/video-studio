import { filmInput, fromInput } from "../input";
import { V12_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the original film's). */
const T = fromInput(filmInput("v12").timeline, V12_DEFAULT_TIMELINE);
export const V12_FPS = T.fps;
export const V12_SCENE_FRAMES = T.sceneFrames;
export const V12_SCENE_STARTS = T.sceneStarts;
/** Frame, relative to the scene start, at which each sentence begins and ends. */
export const V12_SENTENCE_STARTS = T.sentenceStarts;
export const V12_SENTENCE_ENDS = T.sentenceEnds;
export const V12_DURATION_FRAMES = T.durationInFrames;

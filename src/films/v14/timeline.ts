import { filmInput, fromInput } from "../input";
import { V14_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the original film's). */
const T = fromInput(filmInput("v14").timeline, V14_DEFAULT_TIMELINE);
export const V14_FPS = T.fps;
export const V14_SCENE_FRAMES = T.sceneFrames;
export const V14_SCENE_STARTS = T.sceneStarts;
/** Frame, relative to the scene start, at which each sentence begins and ends. */
export const V14_SENTENCE_STARTS = T.sentenceStarts;
export const V14_SENTENCE_ENDS = T.sentenceEnds;
export const V14_DURATION_FRAMES = T.durationInFrames;

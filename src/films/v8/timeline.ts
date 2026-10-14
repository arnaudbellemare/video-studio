import { filmInput, fromInput } from "../input";
import { V8_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the original film's: Kokoro af_heart, speed 0.95). */
const T = fromInput(filmInput("v8").timeline, V8_DEFAULT_TIMELINE);
export const V8_FPS = T.fps;
export const V8_SCENE_FRAMES = T.sceneFrames;
export const V8_SCENE_STARTS = T.sceneStarts;
/** Frame, relative to the scene start, at which each sentence begins and ends. */
export const V8_SENTENCE_STARTS = T.sentenceStarts;
export const V8_SENTENCE_ENDS = T.sentenceEnds;
export const V8_DURATION_FRAMES = T.durationInFrames;

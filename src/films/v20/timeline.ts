import { filmInput, fromInput } from "../input";
import { V20_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the estimate). */
const T = fromInput(filmInput("v20").timeline, V20_DEFAULT_TIMELINE);
export const V20_FPS = T.fps;
export const V20_SCENE_FRAMES = T.sceneFrames;
export const V20_SCENE_STARTS = T.sceneStarts;
export const V20_DURATION_FRAMES = T.durationInFrames;

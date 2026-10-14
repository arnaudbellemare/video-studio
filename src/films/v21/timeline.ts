import { filmInput, fromInput } from "../input";
import { V21_DEFAULT_TIMELINE } from "./defaults";

/** Measured by the voice stage for this render (or the estimate). */
const T = fromInput(filmInput("v21").timeline, V21_DEFAULT_TIMELINE);
export const V21_SCENE_FRAMES = T.sceneFrames;
export const V21_SCENE_STARTS = T.sceneStarts;
export const V21_DURATION_FRAMES = T.durationInFrames;

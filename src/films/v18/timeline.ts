import { filmInput, fromInput } from "../input";
import { v18EstimatedTimeline } from "./defaults";
import MEASURED from "./measured.json";
import { V18_SCENES } from "./story";

/** Measured by the voice stage for this render; else the original film's measured timeline, or an estimate when the sentences were changed. */
const input = filmInput("v18");
const T = fromInput(input.timeline, input.scenes ? v18EstimatedTimeline(V18_SCENES) : MEASURED.timeline);
export const V18_FPS = T.fps;
export const V18_SCENE_FRAMES = T.sceneFrames;
export const V18_SCENE_STARTS = T.sceneStarts;
export const V18_SENTENCE_STARTS = T.sentenceStarts;
export const V18_SENTENCE_ENDS = T.sentenceEnds;
export const V18_DURATION_FRAMES = T.durationInFrames;

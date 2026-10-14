import { filmInput, fromInput } from "../input";
import { v19EstimatedTimeline } from "./defaults";
import MEASURED from "./measured.json";
import { V19_SCENES } from "./story";

type T = ReturnType<typeof v19EstimatedTimeline>;
/** Measured by the voice stage for this render; else the original film's measured timeline, or an estimate when the sentences were changed. */
const input = filmInput("v19");
const measured = (MEASURED as { timeline: T | null }).timeline;
const T = fromInput<T>(input.timeline, input.scenes || !measured ? v19EstimatedTimeline(V19_SCENES) : measured);
export const V19_FPS = T.fps;
export const V19_SCENE_FRAMES = T.sceneFrames;
export const V19_SCENE_STARTS = T.sceneStarts;
export const V19_SENTENCE_STARTS = T.sentenceStarts;
export const V19_SENTENCE_ENDS = T.sentenceEnds;
export const V19_DURATION_FRAMES = T.durationInFrames;

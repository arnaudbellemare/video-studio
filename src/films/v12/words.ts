import { filmInput } from "../input";

/**
 * When each word is spoken (frames from its scene start, per scene and sentence),
 * measured by the voice stage for this render. The original film has none: its
 * word times are estimated inside each measured sentence (kit.wordsFor).
 */
export const V12_WORDS = filmInput("v12").words ?? null;

import { filmInput } from "../input";

/**
 * When each word is spoken, in frames from its scene start, per scene and sentence, as
 * measured for this render. The original film has none: it estimates them (scenes.tsx).
 */
export const V8_WORDS = filmInput("v8").words;

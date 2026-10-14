import { filmInput, fromInput } from "../input";
import { V16_DEFAULT_WORDS } from "./defaults";

/** When each word is spoken, in frames from its scene start, per scene and sentence. */
export const V16_WORDS = fromInput(filmInput("v16").words, V16_DEFAULT_WORDS);

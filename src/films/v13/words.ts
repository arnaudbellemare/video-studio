import { filmInput, fromInput } from "../input";
import { V13_DEFAULT_WORDS } from "./defaults";

/** When each word is spoken, in frames from its scene start, per scene and sentence. */
export const V13_WORDS = fromInput(filmInput("v13").words, V13_DEFAULT_WORDS);

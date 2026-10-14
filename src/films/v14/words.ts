import { filmInput, fromInput } from "../input";
import { V14_DEFAULT_WORDS } from "./defaults";

/** When each word is spoken, in frames from its scene start, per scene and sentence. */
export const V14_WORDS = fromInput(filmInput("v14").words, V14_DEFAULT_WORDS);

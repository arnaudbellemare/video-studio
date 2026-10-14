import { slots } from "../input";
import { V9_DEFAULT_SLOTS } from "./defaults";

/** On-screen copy for this render (V9 reads the V7 render input, see defaults.ts). */
export const S = slots("v7", V9_DEFAULT_SLOTS);

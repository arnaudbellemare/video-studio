import { filmInput, slots } from "../input";
import { V15_DEFAULT_SLOTS } from "./defaults";

const given = filmInput("v15").slots ?? {};

/** On-screen copy for this render; phrases given by shot replace those shots only. */
export const S = {
  ...slots("v15", V15_DEFAULT_SLOTS),
  phrases: { ...V15_DEFAULT_SLOTS.phrases, ...((given.phrases ?? {}) as Partial<typeof V15_DEFAULT_SLOTS.phrases>) },
};

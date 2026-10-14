// Feature tour for Instagram Stories (film V11, 9:16): the same film, script and sound, laid out
// natively for 1080×1920 inside Meta's Stories safe zone (src/films/stage.ts).
import { template as base } from "./feature-tour.ts";

export const template = {
  ...base,
  id: "feature-tour-story",
  name: `${base.name} (Story 9:16)`,
  summary: `${base.summary} Laid out natively for Instagram Stories at 1080×1920, inside Meta's safe zone.`,
  compositionId: "feature-tour-story",
  width: 1080,
  height: 1920,
};

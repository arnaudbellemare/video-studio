// Horizon launch for Instagram Stories (film V8, 9:16): the same film, script and sound, laid out
// natively for 1080×1920 inside Meta's Stories safe zone (src/films/stage.ts).
import { template as base } from "./horizon-launch.ts";

export const template = {
  ...base,
  id: "horizon-launch-story",
  name: `${base.name} (Story 9:16)`,
  summary: `${base.summary} Laid out natively for Instagram Stories at 1080×1920, inside Meta's safe zone.`,
  compositionId: "horizon-launch-story",
  width: 1080,
  height: 1920,
};

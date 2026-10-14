// Trust film for Instagram (film V21, 9:16): the same film, script and sound, laid out
// natively for 1080×1920 Reels and Stories inside Meta's safe zone (src/films/stage.ts).
import { template as base } from "./trust-film.ts";

export const template = {
  ...base,
  id: "trust-film-ig",
  name: `${base.name} (Instagram 9:16)`,
  summary: `${base.summary} Laid out natively for Instagram Reels and Stories at 1080×1920, inside Meta's safe zone.`,
  compositionId: "trust-film-ig",
  width: 1080,
  height: 1920,
};

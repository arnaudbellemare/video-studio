// Struck objects for Instagram Stories (film V17, 9:16): the same film and sound, laid out
// natively for 1080×1920. Objects sit centred in the Stories safe area, each caption
// splits over two lines above the reply bar, and the end card is sized to the frame
// (see src/films/stage.ts for Meta's safe zone). With no logo of your own it ends on the
// bundled Company OS logo (the example); a logo of your own replaces it, and brand.logo null
// gives the struck wordmark.
import type { z } from "zod";
import { originalExample, structInput, template as base, type StruckInput } from "./struck-objects.ts";

const COS_LOGO = "brand/cos-logo.png";

export const template: typeof base = {
  ...base,
  id: "struck-objects-story",
  name: "Struck objects (Story 9:16)",
  summary: `${base.summary} Laid out natively for Instagram Stories at 1080×1920, inside Meta's safe zone; with no brand.logo given it ends on the bundled Company OS logo.`,
  compositionId: "struck-objects-story",
  width: 1080,
  height: 1920,
  input: structInput(COS_LOGO) as unknown as z.ZodType<StruckInput>,
  example: originalExample(COS_LOGO),
};

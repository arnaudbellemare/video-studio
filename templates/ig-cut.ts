// Instagram cut (film V19, 9:16): the canvas film re-cut for Instagram Reels at 1080×1920.
// Same tight script, title strip and reply question as the X cut, laid out inside the
// Reels safe zone (Instagram's header, caption and action buttons sit over the video;
// see SAFE in src/films/v19/CompanyOSV19.tsx for the source of the insets).
import { canvasTemplate } from "./canvas-launch.ts";
import { template as xCut } from "./x-cut.ts";

const X = xCut.example as { scenes: Record<string, { sentences: string[]; anchors?: string[] }>; slots: Record<string, unknown> };

export const template = canvasTemplate({
  id: "ig-cut",
  name: "Instagram cut (9:16)",
  summary: "The canvas film re-cut for Instagram Reels at 1080×1920: every caption, card and the end card's question kept inside the Reels safe zone, a title strip on every frame, the product named in the narration, a hook on frame 0 and tight pacing (~42 s).",
  compositionId: "canvas-launch-ig",
  width: 1080,
  height: 1920,
  approxSeconds: 42,
  script: X.scenes,
  hold: { hook: 26, crowd: 34, lost: 34, together: 66, task: 48, agent: 72, decide: 84, receipt: 96, scale: 110 },
  closeHold: 200,
  voice: { voice: "af_heart", speed: 1.05 },
  slots: { strip: X.slots.strip, cta: X.slots.cta },
});

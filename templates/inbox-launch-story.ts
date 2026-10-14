// Inbox launch for Instagram Stories (1080×1920): the same film and input as
// inbox-launch. In 9:16 the panels sit under the title at 95 %, keys at the bottom
// left and the rail beside the panels, all inside the story safe zone (about 270 px
// top and 380 px bottom are left clear for the app's own UI).
import { inboxTemplate } from "./inbox-launch.ts";

export const template = inboxTemplate({
  id: "inbox-launch-story",
  name: "Inbox launch (story)",
  compositionId: "inbox-launch-story",
  width: 1080,
  height: 1920,
  note: "9:16 for Instagram and Facebook Stories, 60 fps.",
});

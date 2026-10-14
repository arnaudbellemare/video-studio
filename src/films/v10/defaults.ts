// V10 originals: V7 remade with the "dozens of tools / hundreds of conversations"
// beat held long enough to read. Plain data (no Remotion imports) so the Node
// template spec and the film share one source.
import { V7_DEFAULT_SCENES, V7_DEFAULT_SLOTS } from "../v7/defaults.ts";

/** Fixed structure: scene ids and tone are the template; sentences and anchors
 * (animation cue words) are customer input. Same as V7 but the "hundreds" line is
 * split at its comma so each phrase gets its own held shot. */
export const V10_DEFAULT_SCENES = V7_DEFAULT_SCENES.map((scene) =>
  scene.id === "hundreds"
    ? { ...scene, anchors: ["dozens", "hundreds", "conversations"], sentences: ["Across dozens of tools,", "and hundreds of conversations."] }
    : scene,
) as unknown as readonly {
  readonly id: (typeof V7_DEFAULT_SCENES)[number]["id"];
  readonly dark: boolean;
  readonly anchors: readonly string[];
  readonly sentences: readonly string[];
}[];

/**
 * V7's measured Kokoro timeline (af_heart, speed 0.95) with the "hundreds" scene
 * extended by 120 frames: the original voice track had 1.5 s of silence spliced into
 * the pause after "tools," and 2.5 s after the line. Scene-4 sentence times were
 * re-measured on the spliced file.
 */
export const V10_DEFAULT_TIMELINE = {
  fps: 30,
  sceneFrames: [128, 106, 142, 207, 244, 200, 76, 194, 174, 161, 220, 142, 206],
  sceneStarts: [0, 128, 234, 376, 583, 827, 1027, 1103, 1297, 1471, 1632, 1852, 1994],
  /** Frame, relative to the scene start, at which each sentence begins and ends. */
  sentenceStarts: [[8], [8], [8, 77], [8], [10, 104], [8], [8], [8], [8], [8, 61], [8], [8], [8, 50]],
  sentenceEnds: [[112], [90], [69, 126], [190], [50, 151], [183], [59], [178], [157], [52, 144], [204], [126], [42, 110]],
  durationInFrames: 2200,
};

const { sweeps: _sweeps, counterparties: _counterparties, ...shared } = V7_DEFAULT_SLOTS;

/** Copy shown on screen in V10. Every key can be replaced per render (see slots.ts). */
export const V10_DEFAULT_SLOTS = {
  ...shared,
  /** The three held phrases, in the order they are spoken ("hundreds of" and "conversations" stack on two lines). */
  phrases: { first: "dozens of tools", second: "hundreds of", third: "conversations" },
  /** Twelve tools gathering in two arcs around the first phrase; the icons are fixed. */
  tools: ["Email", "Chat", "Sheets", "Calendar", "Calls", "Files", "Invoices", "Shared inbox", "CRM", "Attachments", "Search", "Goals"],
  /** Twelve counterparties in the wall of threads behind the second phrase (initials come from the names). */
  wall: ["Northwind Supply", "Riverline", "Atlas Print", "Harbor Freight", "Crane & Sons", "Meridian Kitchens", "Bluepeak Legal", "Oakridge Dental", "Summit Roofing", "Lumen Studio", "Cedar & Pine", "Fieldhouse Co."],
  /** The unit after each thread's message count. */
  messagesUnit: "msgs",
};
export type V10Slots = typeof V10_DEFAULT_SLOTS;

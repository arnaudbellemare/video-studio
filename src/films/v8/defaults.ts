// V8 originals: the film as made for Company OS. Plain data (no Remotion
// imports) so the Node template spec and the film share one source.

/** Fixed structure: scene ids and how many sentences each scene has. `anchors` are the
 * cue words the picture keys off (in cue order): animations start when they are spoken. */
export const V8_DEFAULT_SCENES = [
  { id: "intro", anchors: [], sentences: ["AI was supposed to do the work."] },
  { id: "middleman", anchors: ["copying", "pasting", "middleman"], sentences: ["Instead, we became the middleman.", "Copying from one tool, and pasting into the next."] },
  { id: "more", anchors: ["add", "do."], sentences: ["And the more tools we add, the more we have to do."] },
  { id: "turn", anchors: [], sentences: ["What if the work had a home?"] },
  { id: "reveal", anchors: [], sentences: ["Company OS."] },
  { id: "diorama", anchors: [], sentences: ["One place where people and AI agents share a record of your company's work."] },
  {
    id: "features",
    anchors: [],
    sentences: [
      "Every request becomes a task with an owner.",
      "Agents do the legwork.",
      "Anything that matters waits for a person.",
      "And every step is recorded.",
    ],
  },
  { id: "close", anchors: ["moving"], sentences: ["So the work keeps moving."] },
  { id: "end", anchors: [], sentences: ["Company OS."] },
] as const;

export const V8_DEFAULT_TIMELINE = {"fps": 30, "sceneFrames": [87, 183, 112, 71, 62, 169, 286, 72, 154], "sceneStarts": [0, 87, 270, 382, 453, 515, 684, 970, 1042], "sentenceStarts": [[10], [10, 77], [10], [10], [10], [10], [10, 92, 145, 217], [10], [10]], "sentenceEnds": [[69], [69, 164], [94], [52], [44], [151], [84, 136, 209, 268], [54], [44]], "durationInFrames": 1196};

/** Copy shown on screen. Every key can be replaced per render (see slots.ts). */
export const V8_DEFAULT_SLOTS = {
  brand: "Company OS",
  endTagline: "Your company's work, in one place.",
  middleman: {
    emailTitle: "Email · Northwind Supply",
    emailLines: ["Invoice #2291 attached", "Amount due: $4,200", "Due: October 30"],
    sheetTitle: "Payments.xlsx",
    sheetRows: ["INV-2288 · $1,180", "INV-2285 · $640"],
    /** The row that appears once the copied value lands. */
    sheetNewRow: "INV-2291 · $4,200",
    /** The value that flies between the windows. */
    moved: "$4,200",
    assistantLabel: "AI assistant",
    assistantMessage: "Sorry, I couldn't complete that request.",
  },
  more: {
    tools: ["Email", "Chat", "Sheets", "CRM", "Docs", "Tickets", "AI tools", "Bots"],
    todoLabel: "OPEN TO-DOS",
    todoStart: 12,
    todoEnd: 148,
  },
  /** Initials of the five people at desks (the other three desks are agents). */
  people: ["LK", "SR", "MK", "JT", "RB"],
  /** Task packets flowing to and from the record, one per desk. */
  packets: ["#482 · invoice", "PO-2291", "Approved", "Receipt", "#476 · payroll", "Memory · net-30", "Reply draft", "Vendor call"],
  /** Task chips riding the horizon in the closing shot. */
  rim: ["#482 · invoice", "PO-2291", "Approved · Lena K.", "#476 · payroll", "Reply sent", "Receipt issued", "Vendor call booked"],
  features: {
    owned: { word: "Owned.", sub: "Every task has one owner.", label: "TASK #482", title: "Pay Northwind invoice", initials: "LK", name: "Lena K.", role: "Owner" },
    assisted: { word: "Assisted.", sub: "Agents do the legwork.", agent: "Finance agent", steps: ["Read the email", "Found PO-2291", "Invoice matches"] },
    approved: { word: "Approved.", sub: "People make the call.", button: "Approve $4,200", done: "Approved" },
    recorded: {
      word: "Recorded.",
      sub: "Every step, with its reason.",
      log: ["09:12 · Invoice received", "09:13 · Matched to PO-2291", "09:13 · Approval requested", "14:14 · Lena K. approved", "14:15 · Payment scheduled", "14:15 · Task closed"],
    },
  },
};
export type V8Slots = typeof V8_DEFAULT_SLOTS;

/**
 * The opening sentence's words over montage cuts, earlier cuts first. Two cuts up to
 * eight words (so no phrase flashes by: "AI was supposed / to do the work."), three above.
 * Shared by the film and the template's music (a pluck on every cut).
 */
export function v8IntroGroups(words: number): number[] {
  const cuts = Math.max(1, Math.min(words <= 8 ? 2 : 3, words));
  // Longer phrases go last: "AI was supposed / to do the work." reads as one thought.
  return Array.from({ length: cuts }, (_, i) => Math.floor(words / cuts) + (i >= cuts - (words % cuts) ? 1 : 0));
}


// V5 originals: the cut as made for Company OS. Plain data (no Remotion
// imports) so the Node template spec and the film share one source.

/** 150 BPM at 30 fps. */
export const V5_BEAT = 12;
/** The cut's structure in beats, in order: the film's timeline is fixed. */
export const V5_SEGMENT_BEATS = { materials: 18, flatten: 2, line: 12, streams: 3, flash: 1, macros: 14, hero: 6, bend: 4, end: 10 } as const;
export const V5_TOTAL_BEATS = Object.values(V5_SEGMENT_BEATS).reduce((sum, beats) => sum + beats, 0);
/** First frame of the hero shot. */
export const V5_HERO_START_FRAME = (V5_SEGMENT_BEATS.materials + V5_SEGMENT_BEATS.flatten + V5_SEGMENT_BEATS.line + V5_SEGMENT_BEATS.streams + V5_SEGMENT_BEATS.flash + V5_SEGMENT_BEATS.macros) * V5_BEAT;

/** The brand the cut was made for: the name (also the end card's wordmark), no logo file, the film's own palette. */
export const V5_DEFAULT_BRAND: { name: string; logo: string | null; accent: string | null } = { name: "Company OS", logo: null, accent: null };

/** Copy shown on screen. Every key can be replaced per render (see slots.ts). */
export const V5_DEFAULT_SLOTS = {
  /** Act I: one sentence handed across sixteen material cuts (the 5th and 12th are held for two beats). */
  opening: ["Every", "piece", "of work", "starts", "somewhere.", "Then", "it", "moves", "between", "people,", "tools,", "and agents.", "And", "quietly,", "it", "drifts."],
  /** Act II: the work's line, six nodes left to right. */
  recordLabel: "WORK RECORD",
  nodes: [
    { label: "TASK #482", sub: "Pay Northwind invoice" },
    { label: "OWNER", sub: "Lena K." },
    { label: "AGENT", sub: "Finance agent" },
    { label: "TOOLS", sub: "email · ledger" },
    { label: "APPROVAL", sub: "required" },
    { label: "RECEIPT", sub: "sha256 · 9c1e…4a" },
  ],
  /** Replaces the approval node's sub-line once it is approved. */
  approvedNote: "approved · 14:14",
  /** Three words, one per closing frame of Act II. */
  closingWords: ["Owned.", "Traced.", "Kept."],
  streamLabel: "EVERY TASK · EVERY TEAM",
  streamTag: "TASK",
  streamTasks: ["October payroll", "Renew insurance", "Vendor onboarding", "Customer refund", "Board deck", "Price update", "Hire: ops lead", "Q3 close", "Sales follow-up", "Contract review"],
  /** Act III: seven product macros, one word each. */
  macros: {
    owned: { word: "Owned.", sub: "Every task has one owner.", label: "TASK #482", title: "Pay Northwind invoice", initials: "LK", owner: "Lena K.", role: "Owner" },
    assisted: { word: "Assisted.", sub: "Agents do the legwork.", agent: "Finance agent", steps: ["Read the email", "Found PO-2291", "Invoice matches"] },
    approved: { word: "Approved.", sub: "People make the call.", button: "Approve $4,200", done: "Approved" },
    recorded: { word: "Recorded.", sub: "Every step, with its reason.", log: ["09:12 · Invoice received", "09:13 · Matched to PO-2291", "09:13 · Approval requested", "14:14 · Lena K. approved", "14:15 · Payment scheduled", "14:15 · Task closed"] },
    remembered: { word: "Remembered.", sub: "What one task learns, the next one knows.", label: "TASK #519 · NEXT MONTH", title: "Pay Northwind · November", chip: "Context: net-30 terms" },
    answered: { word: "Answered.", sub: "Ask in plain words. Get the evidence.", question: "What's holding up payroll?", answer: "Two new hires need confirming.", chips: ["payroll-oct.xlsx", "Omar D."] },
    recovered: { word: "Recovered.", sub: "Anyone can pick it up.", title: "October payroll", fromInitials: "OD", from: "Omar D.", toInitials: "SR", to: "Sam R. picked it up", button: "Continue", status: "Nothing lost" },
  },
  /** The floating product window. */
  hero: {
    headline: "All of it, in one place.",
    crumb: "Task #482",
    sidebar: ["Inbox", "Tasks", "Agents", "Approvals", "Memory", "Receipts"],
    label: "TASK #482",
    title: "Pay Northwind invoice",
    statuses: ["Approved", "Payment scheduled"],
    log: ["Invoice received · 09:12", "Matched to PO-2291 · 09:13", "Approved by Lena K. · 14:14", "Receipt issued · 14:15"],
  },
  tagline: "Your company's work, in one place.",
};
/** A customer screenshot or recording that replaces a card or the hero window's mock UI. */
type WithShot = { shot?: string };
type Defaults = typeof V5_DEFAULT_SLOTS;
export type V5Slots = Omit<Defaults, "macros" | "hero"> & {
  macros: { [K in keyof Defaults["macros"]]: Defaults["macros"][K] & WithShot };
  hero: Defaults["hero"] & WithShot;
};

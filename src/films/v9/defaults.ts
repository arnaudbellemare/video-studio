// V9 originals: V7's script, voice, music and timing re-shot with more finish.
// Plain data (no Remotion imports). The film reads V7's story and timeline, so a
// render for V9 carries film "v7"; these are the copy and cue words V9 adds.
import { V7_DEFAULT_SLOTS } from "../v7/defaults.ts";

/** Cue words per scene (same order as the V7 scenes) for V9's shots: it lights the
 * platform's agents, people and record, and eight connector tiles, on their words. */
export const V9_DEFAULT_ANCHORS: readonly (readonly string[])[] = [
  [],
  [],
  [],
  ["inboxes", "threads", "spreadsheets", "owns"],
  ["dozens", "hundreds"],
  ["quickly"],
  [],
  ["agents", "people", "record"],
  ["owner", "history", "evidence"],
  ["approve"],
  ["email", "calendars", "files", "CRM", "tools"],
  ["connect", "set", "review"],
  [],
];

const { brand, currency, counters, invoicePrefix, wallPhrase, sweeps, screen, steps } = V7_DEFAULT_SLOTS;

/** Copy shown on screen in V9. Keys shared with V7 (brand, screen, steps ...) have the same shape. */
export const V9_DEFAULT_SLOTS = {
  brand,
  currency,
  counters,
  invoicePrefix,
  wallPhrase,
  sweeps,
  screen,
  steps,
  /** Shot on "Emails.": a flooding inbox of nine messages. */
  studioInbox: [
    { from: "Northwind Supply", subject: "Invoice #2291 attached", time: "09:12" },
    { from: "Omar D.", subject: "RE: payroll question", time: "09:10" },
    { from: "Riverline", subject: "Updated delivery schedule", time: "09:04" },
    { from: "Lena K.", subject: "Fwd: vendor call notes", time: "08:58" },
    { from: "Atlas Print", subject: "Contract renewal — action needed", time: "08:51" },
    { from: "Harbor Freight", subject: "Your shipment is delayed", time: "08:47" },
    { from: "Crane & Sons", subject: "New customer request", time: "08:40" },
    { from: "Sam R.", subject: "Can you check this?", time: "08:32" },
    { from: "Meridian", subject: "Quote for Q4", time: "08:25" },
  ],
  /** Shot on "Messages.": a transcript crawling in perspective (eight lines). */
  studioTranscript: [
    { time: "09:14:58", who: "M. Ortiz", text: "Can you send the updated invoice?" },
    { time: "09:15:02", who: "L. Kim", text: "On it." },
    { time: "09:15:09", who: "M. Ortiz", text: "Who is approving the Northwind payment?" },
    { time: "09:15:15", who: "L. Kim", text: "Checking the PO with finance." },
    { time: "09:15:18", who: "O. Diaz", text: "Is this the same as last month?" },
    { time: "09:15:22", who: "S. Reyes", text: "I thought Lena had it." },
    { time: "09:15:28", who: "M. Ortiz", text: "Sounds good." },
    { time: "09:15:31", who: "L. Kim", text: "Wait — which version?" },
  ],
  /** Shot on "Calls.": the name in the middle of the live waveform. */
  callName: "Northwind",
  /** Event names on the ticker along the bottom of the first shot. */
  studioEvents: ["email.received", "chat.message", "invoice.attached", "call.ended", "task.mentioned", "file.shared", "approval.asked", "meeting.notes"],
  /** Floating cards while the team sifts. */
  studioSift: {
    email: { from: "Northwind Supply", subject: "RE: RE: Invoice #2291 attached", time: "09:12" },
    inbox: "Inbox · 38 unread",
    chatA: { initials: "OD", text: "who has the PO?" },
    chatB: { initials: "SR", text: "I thought Lena had it" },
    sheet: "payments_v3_FINAL.xlsx",
    event: "Vendor call · Tue 10:00",
    owner: { label: "Owner:", mark: "?" },
  },
  /** Twelve counterparties on the wall behind the sweeps (initials come from the names). */
  studioWall: ["Northwind Supply", "Riverline", "Atlas Print", "Harbor Freight", "Crane & Sons", "Meridian", "Oakline Legal", "Bright Payroll", "Kestrel IT", "Summit Insurance", "Delta Couriers", "Pine & Co."],
  /** Twelve document kinds on the stack that bursts on "quickly overwhelms"; the fourth also titles the invoice cards. */
  studioKinds: ["EMAIL", "CHAT", "POLICY", "INVOICE", "CALL NOTE", "SHEET", "TASK", "APPROVAL", "CONTRACT", "PO", "RECEIPT", "MEMO"],
  /** The shared record: three agents and three people orbit a card of records. */
  studioPlatform: {
    agents: ["Finance", "Ops", "Sales"],
    people: [{ initials: "LK", name: "Lena K." }, { initials: "OD", name: "Omar D." }, { initials: "SR", name: "Sam R." }],
    recordTitle: "SHARED RECORD · ACME STUDIO",
    recordLines: ["Task #482 · Pay Northwind invoice", "Run 7f3a · finance agent", "Approval · Lena K."],
  },
  /** Eight connector tiles; the first four are lit on their cue words, the rest on "tools". Icons are fixed. */
  studioConnectors: ["Email", "Calendar", "Files", "CRM", "Chat", "Sheets", "Calls", "Billing"],
  /** Step 1 card: four connector toggles. */
  studioStepConnectors: ["Email", "Calendar", "Files", "CRM"],
  /** Step 2 card: three rules. */
  studioRules: [
    { rule: "Payments over $1,000", effect: "need a person" },
    { rule: "Emails to customers", effect: "need review" },
    { rule: "Contracts", effect: "need an owner" },
  ],
  /** Step 3 card: four first tasks. */
  studioTasks: ["#482 · Pay Northwind invoice", "#479 · Renew insurance", "#476 · October payroll", "#471 · Q3 close checklist"],
  /** The line of small caps under the end card. */
  endTags: "TASKS · AGENTS · APPROVALS · MEMORY · RECEIPTS",
};
export type V9Slots = typeof V9_DEFAULT_SLOTS;

// V17 originals ("Struck objects"): plain data (no Remotion imports) shared by
// the film and the Node template spec.

export type StrikeKind = "request" | "task" | "limit" | "approve" | "receipt" | "replay" | "memory" | "phone" | "chart" | "box";
/** A plain-text caption (captions "text"); a call caption uses fn and arg. */
export type StrikeBeat = { id: StrikeKind; fn: string; arg: string; hits: number[]; text?: string };
export type V17Config = {
  fps: number;
  beat: number;
  strike: number;
  ringCount: number;
  ringGap: number;
  beats: StrikeBeat[];
  end: { start: number; firstHit: number; hitGap: number; letters: number; settle: number; subline: number; total: number };
};

/** Frames between strikes are fixed; a receipt strikes three slips. */
export const V17_HITS: Record<StrikeKind, number[]> = { request: [0], task: [0], limit: [0], approve: [0], receipt: [0, 11, 22], replay: [0], memory: [0], phone: [0], chart: [0], box: [0] };

/**
 * The object library: what a customer can pick for a feature. `id` is the internal id the film
 * and the strike sound use (the original film's ids); `name` is what the customer types as the
 * object's kind (the original ids "request" and "limit" stay accepted as names too).
 */
export type StrikeObject = { id: StrikeKind; name: string; shows: string; standsFor: string; sound: string };
export const V17_OBJECTS: StrikeObject[] = [
  { id: "request", name: "message", shows: "An envelope with a flap that a dot strikes.", standsFor: "an incoming message: an email, request, order, lead, enquiry or booking arriving", sound: "paper tap" },
  { id: "task", name: "task", shows: "A keycap-like card with a checklist; a check draws in.", standsFor: "a task, job, card, ticket, to-do or appointment being created or assigned", sound: "wooden block" },
  { id: "limit", name: "lock", shows: "A padlock whose shackle is struck shut.", standsFor: "a limit or permission: security, privacy, access, compliance, a rule that is always enforced", sound: "metal latch" },
  { id: "approve", name: "approve", shows: "A pill button pressed down; a check appears.", standsFor: "a decision or sign-off: approve, confirm, accept, pay, publish", sound: "key thock and glass tap" },
  { id: "receipt", name: "receipt", shows: "Three receipt slips struck in turn; the top one prints out.", standsFor: "a record: a receipt, invoice, proof, report or audit trail", sound: "paper taps and printer ticks" },
  { id: "replay", name: "replay", shows: "A torus of rings that rewinds as a warm wave runs round it.", standsFor: "a loop or history: replay, undo, sync, a recurring routine, version history", sound: "a ratchet tick per ring" },
  { id: "memory", name: "memory", shows: "A sphere of slices that wobbles like jelly.", standsFor: "knowledge or memory: search, a profile, everything in one place, AI that learns", sound: "two bubbles" },
  { id: "phone", name: "phone", shows: "A smartphone; a notification banner draws in on its screen.", standsFor: "a mobile app, notification, reminder, text message or on-the-go access", sound: "buzz and a bell chime" },
  { id: "chart", name: "chart", shows: "A bar chart of stacked contour bars; the last bar shoots up.", standsFor: "growth or insight: analytics, savings, a report, a dashboard, a number that improves", sound: "a rising sweep and a tap" },
  { id: "box", name: "box", shows: "A cardboard box; its lid pops as the tape is struck.", standsFor: "a package: a delivery, product, shipment, install, bundle or release", sound: "a thump and a tape rip" },
];

export const V17_DEFAULT_BEATS: StrikeBeat[] = [
  {
    id: "request",
    fn: "create_customer_request",
    arg: "\"email\"",
    hits: [
      0
    ]
  },
  {
    id: "task",
    fn: "create_task",
    arg: "\"Pay Northwind\"",
    hits: [
      0
    ]
  },
  {
    id: "limit",
    fn: "set_task_requires_human",
    arg: "true",
    hits: [
      0
    ]
  },
  {
    id: "approve",
    fn: "record_task_decision",
    arg: "\"approve\"",
    hits: [
      0
    ]
  },
  {
    id: "receipt",
    fn: "show_receipt",
    arg: "\"R-4821\"",
    hits: [
      0,
      11,
      22
    ]
  },
  {
    id: "replay",
    fn: "replay",
    arg: "\"#482\"",
    hits: [
      0
    ]
  },
  {
    id: "memory",
    fn: "search_memory",
    arg: "\"northwind\"",
    hits: [
      0
    ]
  }
];

export const V17_DEFAULT_COPY = { brand: "Company OS", tagline: "AI that works for your company.", prefix: "company_os." };

/** The film's frame plan: one beat per object, then the wordmark with one hop per letter. */
export function v17Config(beats: StrikeBeat[], brand: string): V17Config {
  const fps = 60, beat = 200, firstHit = 56, hitGap = 13;
  const letters = Math.max(1, brand.replace(/\s/g, "").length);
  const start = beats.length * beat;
  const settle = firstHit + (letters - 1) * hitGap + 24;
  const subline = settle + 20;
  return { fps, beat, strike: 72, ringCount: 28, ringGap: 1.6, beats, end: { start, firstHit, hitGap, letters, settle, subline, total: start + Math.max(400, subline + 196) } };
}

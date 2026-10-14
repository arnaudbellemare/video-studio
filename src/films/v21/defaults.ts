// V21 "Trust": Company OS presented the way the earlier films were made (every screen
// is a crafted, animated interface, not a capture), in Apple's grammar: one idea per
// shot, few words, monochrome type, generous white. One invoice threads the whole film.
// Claims follow hyper-stigmergic-morphogenesisII/claudedocs/COMPANY_OS_CAPABILITY_MATRIX_2026-09-30.md.
// Plain data (no Remotion imports) so the Node template spec and the film share it.

export type V21Kind = "statement" | "logo" | "vignette" | "values" | "end";

export const V21_DEFAULT_SCENES = [
  // The hook: frame 0 is already mid-action, text readable with the sound off.
  { id: "hook", kind: "vignette", dark: false, lead: 3, hold: 4, anchors: ["tried", "pay"], sentences: ["Your AI agent just tried to pay forty-two hundred dollars."] },
  { id: "no", kind: "vignette", dark: false, hold: 16, anchors: ["no"], sentences: ["Company OS said no."] },
  { id: "meet", kind: "logo", dark: false, lead: 10, hold: 18, anchors: ["Here"], sentences: ["Here's how it works."] },
  { id: "request", kind: "vignette", dark: false, lead: 22, hold: 10, anchors: ["request"], sentences: ["It starts with a request."] },
  { id: "task", kind: "vignette", dark: false, hold: 18, anchors: ["task", "owner", "deadline"], sentences: ["It becomes a task, with an owner and a deadline."] },
  { id: "team", kind: "vignette", dark: false, lead: 10, hold: 18, anchors: ["Agents", "person"], sentences: ["Agents join your team, and report to a person."] },
  { id: "limits", kind: "vignette", dark: false, lead: 10, hold: 22, anchors: ["limits", "set"], sentences: ["Each one works within the limits you set."] },
  { id: "evidence", kind: "vignette", dark: false, lead: 10, hold: 20, anchors: ["work", "evidence"], sentences: ["The agent does the work, and shows its evidence."] },
  { id: "person", kind: "vignette", dark: false, lead: 10, hold: 12, anchors: ["person"], sentences: ["What matters waits for a person."] },
  { id: "never", kind: "vignette", dark: false, hold: 60, anchors: ["never"], sentences: ["And the agent that asks can never approve."] },
  { id: "record", kind: "vignette", dark: false, lead: 10, hold: 40, anchors: ["record", "replay"], sentences: ["Every step leaves a record you can replay."] },
  { id: "memory", kind: "vignette", dark: false, lead: 10, hold: 26, anchors: ["learns", "nothing", "checks"], sentences: ["It learns.", "But nothing is remembered until someone checks."] },
  { id: "models", kind: "vignette", dark: false, lead: 10, hold: 30, anchors: ["new", "own"], sentences: ["And a new model only gets the job if it passes your own tests."] },
  { id: "values", kind: "values", dark: true, lead: 20, hold: 30, anchors: ["servers", "data", "rules"], sentences: ["Your servers. Your data. Your rules."] },
  { id: "end", kind: "end", dark: false, lead: 24, anchors: [], sentences: ["Company OS.", "Work you can trust."] },
] as const;

/** On-screen copy; every key can be replaced per render. The company and people are fictional. */
export const V21_DEFAULT_SLOTS = {
  brand: "Company OS",
  request: { sender: "Northwind Supply", initials: "NS", time: "09:12", subject: "Invoice 2291 · due Oct 30", body: "Attached is invoice 2291 for the September order. Could you confirm payment by October 30?", attachment: "invoice-2291.pdf", amount: "$4,200" },
  task: { title: "Pay Northwind invoice 2291", owner: "Lena K.", ownerInitials: "LK", ownerRole: "Finance lead", due: "Oct 30" },
  agents: [
    { name: "Finance Agent", role: "Invoices and payments" },
    { name: "Inbox Agent", role: "Requests and replies" },
    { name: "Ops Agent", role: "Deliveries and suppliers" },
  ],
  permissions: [
    { label: "Read invoices", allowed: true },
    { label: "Match purchase orders", allowed: true },
    { label: "Prepare payments", allowed: true },
    { label: "Send payments", allowed: false },
  ],
  lockedNote: "Needs a person",
  evidence: { left: "Invoice 2291", right: "PO-2291", fields: [["Supplier", "Northwind Supply"], ["Amount", "$4,200"], ["Order", "September"]] as [string, string][], summary: "Matched · 3 checks" },
  approval: { action: "Pay $4,200 to Northwind Supply", refused: "The agent that asked can't approve its own request.", approvedAt: "10:41", blocked: "Blocked", hook: "Your AI agent just tried to pay $4,200." },
  receipt: {
    title: "Invoice 2291",
    steps: [["Request received", "09:12"], ["Assigned to Lena K.", "09:13"], ["Matched to PO-2291", "09:20"], ["Approved by Lena K.", "10:41"], ["Payment prepared", "10:42"]] as [string, string][],
    sealed: "Recorded · can't be edited",
  },
  lesson: "Northwind invoices always quote a purchase order.",
  models: { current: "Current model", candidate: "New model", tests: "Your tests", adopted: "Passes your tests · adopted" },
};
export type V21Slots = typeof V21_DEFAULT_SLOTS;

/* A rough timeline for Remotion Studio (about 2.6 words a second); a render replaces it with the measured voice. */
function estimate() {
  const fps = 30;
  const sceneFrames: number[] = [];
  const sceneStarts: number[] = [];
  const sentenceStarts: number[][] = [];
  const sentenceEnds: number[][] = [];
  const words: { text: string; at: number }[][][] = [];
  let start = 0;
  for (const scene of V21_DEFAULT_SCENES) {
    const lead = "lead" in scene ? scene.lead : 6;
    const hold = "hold" in scene ? scene.hold : 8;
    let t = lead;
    const starts: number[] = [];
    const ends: number[] = [];
    const sw: { text: string; at: number }[][] = [];
    for (const sentence of scene.sentences) {
      starts.push(t);
      sw.push(sentence.split(/\s+/).map((text) => { const at = t; t += Math.round(fps / 2.6) + (/[.,]$/.test(text) ? 6 : 0); return { text, at }; }));
      ends.push(t);
      t += 10;
    }
    const frames = t - 10 + hold + (scene.id === "end" ? 100 : 0);
    sceneStarts.push(start);
    sceneFrames.push(frames);
    sentenceStarts.push(starts);
    sentenceEnds.push(ends);
    words.push(sw);
    start += frames;
  }
  return { timeline: { fps, sceneFrames, sceneStarts, sentenceStarts, sentenceEnds, durationInFrames: start }, words };
}
const ESTIMATE = estimate();
export const V21_DEFAULT_TIMELINE = ESTIMATE.timeline;
export const V21_DEFAULT_WORDS = ESTIMATE.words;

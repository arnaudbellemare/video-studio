// V12 originals: the film as made for Company OS. Plain data (no Remotion
// imports) so the Node template spec and the film share one source.

/** Fixed structure: scene ids, tone, lead and hold are the template; sentences and
 * anchors (animation cue words) are customer input. `lead` / `hold` = frames of
 * picture before the first word / after the last. */
export const V12_DEFAULT_SCENES = [
  { id: "one", dark: true, lead: 20, anchors: [], sentences: ["This is one email."] },
  { id: "supplier", dark: true, hold: 16, anchors: ["supplier", "paid"], sentences: ["A supplier, asking to be paid."] },
  { id: "inbox", dark: true, hold: 22, anchors: ["inbox"], sentences: ["Today, it lands in an inbox with three hundred others."] },
  { id: "lost", dark: true, hold: 16, anchors: ["forwarded", "copied", "forgotten"], sentences: ["It gets forwarded, copied, and forgotten."] },
  { id: "turn", dark: false, lead: 50, hold: 16, anchors: [], sentences: ["With Company OS, it doesn't get lost."] },
  { id: "task", dark: false, hold: 20, anchors: ["owner", "deadline"], sentences: ["It becomes a task, with an owner and a deadline."] },
  { id: "agent", dark: false, hold: 26, anchors: ["agent", "evidence", "limits"], sentences: ["An agent gathers the evidence, inside the limits you set."] },
  { id: "decide", dark: false, hold: 26, anchors: ["decide"], sentences: ["Then it waits for the one person who should decide."] },
  { id: "receipt", dark: false, hold: 28, anchors: ["receipt", "remembers"], sentences: ["Every step leaves a receipt, and the company remembers."] },
  { id: "flow", dark: false, hold: 40, anchors: [], sentences: ["One email. One owner. Nothing lost."] },
  { id: "end", dark: false, anchors: [], sentences: ["Company OS.", "The operating system for human and AI work."] },
] as const;

/** Generated from local Kokoro speech (af_heart, speed 0.95). */
export const V12_DEFAULT_TIMELINE = {
  fps: 30,
  sceneFrames: [68, 83, 119, 95, 136, 111, 139, 112, 127, 124, 236],
  sceneStarts: [0, 68, 151, 270, 365, 501, 612, 751, 863, 990, 1114],
  /** Frame, relative to the scene start, at which each sentence begins and ends. */
  sentenceStarts: [[20], [6], [6], [6], [50], [6], [6], [6], [6], [6], [6, 48]],
  sentenceEnds: [[59], [67], [96], [79], [120], [90], [112], [85], [98], [83], [40, 137]],
  durationInFrames: 1350,
};

/** Copy shown on screen. Every key can be replaced per render (see slots.ts). */
export const V12_DEFAULT_SLOTS = {
  brand: "Company OS",
  /** The pile the email is lost in; the counter runs up to `count`. */
  inbox: {
    label: "INBOX",
    count: 300,
    subjects: ["RE: payroll question", "Contract renewal", "Fwd: vendor call notes", "New customer request", "RE: RE: Q3 budget", "Delivery delayed", "Invoice 2240", "Meeting moved to 3pm", "RE: onboarding docs", "Quote request", "Fwd: insurance renewal", "Password reset"],
  },
  /** The one email; it becomes the task card. */
  email: {
    from: "Northwind Supply",
    initials: "NS",
    meta: "to accounts · 09:12",
    amount: "$4,200",
    subject: "Invoice 2291 · payment due Oct 30",
    body: "Hi, attached is invoice 2291 for the September order. Could you confirm payment by October 30? Thanks, Ana",
    attachment: "invoice-2291.pdf",
  },
  task: {
    label: "TASK #482 · FINANCE",
    title: "Pay Northwind invoice 2291",
    ownerLabel: "Owner",
    owner: "Lena K.",
    ownerInitials: "LK",
    due: "Due Oct 30",
    agent: "Finance agent",
    source: "From an email by Northwind Supply · $4,200",
    statuses: { open: "Open", approved: "Approved", done: "Done" },
  },
  evidenceLabel: "EVIDENCE",
  evidence: [
    { name: "invoice-2291.pdf", note: "from the email" },
    { name: "PO-2291.pdf", note: "purchase order, found by the agent" },
    { name: "Invoice matches the order", note: "checked by the agent" },
  ],
  limitsLabel: "LIMITS YOU SET",
  can: ["Can read email", "Can match invoices"],
  cannot: ["Cannot send payments"],
  decision: { waiting: "Pay $4,200 · waiting for Lena K.", waitingStatus: "Needs a person", approved: "Approved by Lena K. · 14:14", approvedStatus: "Recorded" },
  /** The person who decides: a panel with the question and the Approve button. */
  approver: {
    name: "Lena K.",
    initials: "LK",
    role: "Finance lead · approves payments",
    ask: { before: "Approve paying", amount: "$4,200", after: "to Northwind Supply for invoice 2291?" },
    evidence: "Evidence attached · matches PO-2291",
    approve: "Approve",
    approved: "Approved",
    decline: "Decline",
  },
  receipt: {
    title: "Receipt R-4821",
    status: "Signed",
    rows: [
      { time: "09:12", text: "Email received from Northwind Supply" },
      { time: "09:12", text: "Task #482 created · owner Lena K." },
      { time: "09:13", text: "Finance agent attached the evidence" },
      { time: "14:14", text: "Lena K. approved the payment" },
      { time: "14:15", text: "Payment scheduled for Oct 30" },
    ],
  },
  memory: { label: "Company memory", text: "Northwind invoices are matched to a purchase order before anyone approves them.", note: "learned from task #482 · reviewed by Lena K." },
  /** The other requests moving the same way in the pull-back; the wall cycles through them. */
  flowTasks: ["Renew insurance policy", "Reply to Atlas Print", "Onboard Riverline", "Approve Q3 budget", "Refund order 8841", "Book supplier visit", "Update price list", "Chase late delivery", "Sign NDA with Crane & Sons", "Close September books"],
  flowPeople: ["LK", "OD", "AP", "MK"],
};
export type V12Slots = typeof V12_DEFAULT_SLOTS;

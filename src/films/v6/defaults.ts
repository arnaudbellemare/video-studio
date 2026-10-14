// V6 originals: the film as made for Company OS. Plain data (no Remotion
// imports) so the Node template spec and the film share one source.

/** Fixed structure: scene ids and how many sentences each scene has. Sentences
 * are the narration; a statement (where the scene shows one) is on-screen copy. */
export const V6_DEFAULT_SCENES = [
  { id: "hook", statement: "Hundreds of small requests.", sentences: ["Your company runs on hundreds of small requests."] },
  { id: "problem", statement: "Some slip through the cracks.", sentences: ["They arrive by email, in chat, and in meetings.", "And some of them slip through the cracks."] },
  { id: "reveal", sentences: ["Company OS turns every request into a task.", "One owner. One clear next step."] },
  { id: "agents", statement: "Agents inside the tools you already use.", sentences: ["AI agents pick up the legwork, inside the tools your team already uses."] },
  { id: "control", statement: "People approve what matters.", sentences: ["When something matters, like a payment or a promise, a person approves it."] },
  { id: "record", statement: "Every step, with its reason.", sentences: ["Every step is recorded, with its reason and its evidence."] },
  { id: "ask", sentences: ["Ask anything in plain words.", "Get an answer you can check."] },
  { id: "close", sentences: ["Company OS.", "Your company's work, in one place, with people in charge."] },
] as const;

export const V6_DEFAULT_TIMELINE = {"fps": 30, "sceneFrames": [126, 190, 200, 173, 156, 139, 140, 231], "sceneStarts": [0, 126, 316, 516, 689, 845, 984, 1124], "sentenceStarts": [[12], [12, 108], [12, 111], [12], [12], [12], [12, 70], [12, 54]], "sentenceEnds": [[102], [100, 166], [103, 175], [149], [131], [114], [61, 115], [46, 151]], "durationInFrames": 1355};

/** Copy shown on screen. Every key can be replaced per render (see slots.ts). */
export const V6_DEFAULT_SLOTS = {
  brand: "Company OS",
  /** The person who owns the task, asks in the approval and appears as a cursor. */
  owner: { name: "Lena K.", initials: "LK" },
  agentName: "Finance agent",
  /** The drifting request cards (twelve, repeated across the swarm). */
  requests: [
    "Pay Northwind invoice", "can you check this?", "Vendor call · Tue", "New customer request",
    "Refund #88", "Renew insurance", "who has the PO?", "Q3 budget update",
    "Board prep", "Contract review", "payroll question", "Price list v4",
  ],
  /** Where requests arrive from, in order. */
  sources: ["Email", "Chat", "Meetings"],
  task: { label: "TASK #482", title: "Pay Northwind invoice", nextStep: "Approve payment" },
  ledger: {
    title: "Invoices · October",
    app: "Sheets",
    columns: ["INVOICE", "VENDOR", "AMOUNT", "PO"],
    rows: [
      ["INV-2291", "Northwind Supply", "$4,200", "PO-2291"],
      ["INV-2288", "Riverline", "$1,180", "PO-2270"],
      ["INV-2285", "Atlas Print", "$640", "PO-2264"],
      ["INV-2279", "Harbor Freight Co.", "$2,950", "PO-2251"],
    ] as [string, string, string, string][],
  },
  tools: ["Email", "Calendar", "Files", "Sheets", "Chat", "CRM"],
  approval: {
    asking: "is asking to",
    title: "Pay $4,200 to Northwind",
    detail: "Invoice matches PO-2291 · due October 30",
    rule: "Payments over $1,000 need a person",
    approve: "Approve",
    decline: "Decline",
    approved: "Approved by Lena K.",
    receipt: "Receipt issued",
  },
  record: {
    steps: [
      { label: "Invoice received", detail: "09:12 · invoice.pdf" },
      { label: "Matched to PO-2291", detail: "why: amounts agree" },
      { label: "Approved by Lena K.", detail: "14:14 · approval" },
      { label: "Receipt issued", detail: "14:15 · sha256 9c1e…" },
    ],
    evidence: "Evidence attached",
    files: "3 files",
  },
  ask: {
    heading: "How can I help?",
    placeholder: "Ask anything about your company…",
    question: "What's holding up the October payroll?",
    answer: "Omar still needs to confirm two new hires. Everything else is ready.",
    sources: ["Task #476", "payroll-oct.xlsx", "Message from Omar D."],
  },
  close: { lead: "Your company's work, in one place, with ", emphasis: "people in charge." },
};
export type V6Slots = typeof V6_DEFAULT_SLOTS;

// V11 originals: the film as made for Company OS. Plain data (no Remotion
// imports) so the Node template spec and the film share one source.

/** Fixed structure: scene ids, tone, hold and cut are the template; sentences and
 * anchors (animation cue words) are customer input. `hold` = frames kept on screen
 * after the narration; `cut` = hard cut into the scene instead of a soft dissolve. */
export const V11_DEFAULT_SCENES = [
  { id: "signals", dark: true, anchors: [], sentences: ["Every day, your company produces thousands of signals."] },
  { id: "channels", dark: true, anchors: ["emails", "messages", "invoices", "calls"], sentences: ["Emails. Messages. Invoices. Calls."] },
  { id: "tools", dark: false, hold: 16, anchors: ["dozens"], sentences: ["Spread across dozens of tools,"] },
  { id: "conversations", dark: false, cut: true, hold: 22, anchors: ["hundreds", "conversations"], sentences: ["and hundreds of conversations."] },
  { id: "changes", dark: false, anchors: [], sentences: ["Company OS brings it together."] },
  { id: "understand", dark: false, hold: 16, anchors: ["goals", "people", "measure"], sentences: ["It knows your goals, your people, and how you measure success."] },
  { id: "task", dark: false, hold: 18, anchors: ["owner", "history", "evidence"], sentences: ["Every request becomes a task, with an owner, a history, and evidence."] },
  { id: "agents", dark: false, anchors: ["limits", "approval"], sentences: ["Agents do the legwork, inside the limits you set.", "Anything that matters waits for your approval."] },
  { id: "proof", dark: false, hold: 16, anchors: ["proof", "result", "remembers"], sentences: ["Every result comes back with proof, and the company remembers what it learned."] },
  { id: "connectors", dark: false, hold: 12, anchors: ["email"], sentences: ["It works with your email, calendar, files, and CRM."] },
  { id: "end", dark: false, anchors: [], sentences: ["Company OS.", "The operating system for human and AI work."] },
] as const;

/** Generated from local Kokoro speech (af_heart, speed 0.95). */
export const V11_DEFAULT_TIMELINE = {
  fps: 30,
  sceneFrames: [110, 96, 74, 82, 71, 115, 151, 178, 147, 122, 204],
  sceneStarts: [0, 110, 206, 280, 362, 433, 548, 699, 877, 1024, 1146],
  /** Frame, relative to the scene start, at which each sentence begins and ends. */
  sentenceStarts: [[6], [6], [6], [6], [6], [6], [6], [6, 101], [6], [6], [6, 48]],
  sentenceEnds: [[101], [88], [58], [59], [63], [98], [133], [92, 170], [130], [110], [40, 137]],
  durationInFrames: 1350,
};

/** Icons a tool or connector tile can show. */
export const V11_ICONS = ["mail", "chat", "sheet", "calendar", "phone", "folder", "receipt", "inbox", "users", "paperclip", "search", "target", "plus"] as const;
export type V11Icon = (typeof V11_ICONS)[number];

/** Copy shown on screen. Every key can be replaced per render (see slots.ts). */
export const V11_DEFAULT_SLOTS = {
  /** Cold-open counters, top to bottom. */
  signals: [
    { label: "EMAILS", value: 8237 },
    { label: "MESSAGES", value: 112376 },
    { label: "TASKS", value: 32981 },
    { label: "APPROVALS", value: 1293 },
  ],
  /** Large title of each of the four channel shots, on its cue word. */
  channelTitles: ["Emails.", "Messages.", "Invoices.", "Calls."],
  inbox: ["Inbox (38)", "RE: Invoice #2291 — Northwind Supply", "Fwd: Vendor call notes", "RE: RE: payroll question", "Contract renewal — action needed", "New customer request"],
  chat: [
    { time: "09:14:58", who: "M. Ortiz", text: "Can you send the updated invoice?" },
    { time: "09:15:02", who: "L. Kim", text: "On it." },
    { time: "09:15:09", who: "M. Ortiz", text: "Who is approving the Northwind payment?" },
    { time: "09:15:15", who: "L. Kim", text: "Checking the PO with the finance team." },
    { time: "09:15:18", who: "O. Diaz", text: "Is this the same as last month?" },
    { time: "09:15:28", who: "M. Ortiz", text: "Sounds good." },
  ],
  /** The grid of invoice numbers and amounts. */
  invoices: { prefix: "INV-", first: 2240, currency: "$" },
  callLabel: "00:27:31 · call recording",
  /** Twelve tools gather around the phrase, six above and six below. */
  tools: [
    { icon: "mail", label: "Email" }, { icon: "chat", label: "Chat" }, { icon: "sheet", label: "Sheets" }, { icon: "calendar", label: "Calendar" },
    { icon: "phone", label: "Calls" }, { icon: "folder", label: "Files" }, { icon: "receipt", label: "Invoices" }, { icon: "inbox", label: "Shared inbox" },
    { icon: "users", label: "CRM" }, { icon: "paperclip", label: "Attachments" }, { icon: "search", label: "Search" }, { icon: "target", label: "Goals" },
  ] as { icon: V11Icon; label: string }[],
  /** Held phrases, arriving on their cue words. */
  toolsPhrase: "dozens of tools",
  conversationsPhrase: ["hundreds of", "conversations"],
  /** Names on the wall of conversation threads; the wall cycles through them. */
  counterparties: ["Northwind Supply", "Riverline", "Atlas Print", "Harbor Freight", "Crane & Sons", "Meridian Kitchens", "Bluepeak Legal", "Oakridge Dental", "Summit Roofing", "Lumen Studio", "Cedar & Pine", "Fieldhouse Co."],
  messagesUnit: "msgs",
  /** Typed line of the "brings it together" scene. */
  togetherLine: "Company OS brings it together",
  profile: {
    title: "Harlow & Co. · company profile",
    goalsLabel: "GOALS",
    goals: [{ text: "Close Q3 books by Oct 31", status: "ok" }, { text: "Grow repeat orders 15% this year", status: "wait" }] as { text: string; status: "ok" | "wait" }[],
    peopleLabel: "PEOPLE AND AGENTS",
    people: [{ initials: "LK", name: "Lena K.", role: "Finance lead · approves payments" }, { initials: "OD", name: "Omar D.", role: "Operations · owns suppliers" }],
    agent: { name: "Finance agent", role: "matches invoices · drafts replies" },
    measuresLabel: "HOW YOU MEASURE SUCCESS",
    measures: [{ name: "On-time delivery", meaning: "shipped by the promised date" }, { name: "Repeat customer", meaning: "a second order within 90 days" }],
  },
  /** The product on the studio display. The second nav item is the open one. */
  screen: {
    nav: [{ label: "Inbox", badge: "12" }, { label: "Tasks", badge: "" }, { label: "Agents", badge: "" }, { label: "Approvals", badge: "1" }, { label: "Memory", badge: "" }, { label: "Receipts", badge: "" }],
    crumbs: ["Tasks", "#482"],
    people: ["LK", "OD"],
    task: { label: "TASK #482 · FINANCE", title: "Pay Northwind invoice", status: "Waiting for approval", ownerLabel: "Owner", owner: "Lena K.", ownerInitials: "LK", goal: "Goal · Close Q3 books", due: "Due Oct 30", agent: "Finance agent" },
    historyLabel: "HISTORY",
    /** The last row is the pending step. */
    history: [
      { time: "09:12", text: "Invoice received from Northwind Supply" },
      { time: "09:12", text: "Task created from the email" },
      { time: "09:13", text: "Finance agent matched it to PO-2291" },
      { time: "09:13", text: "Approval requested from Lena K." },
      { time: "now", text: "Waiting for Lena K." },
    ],
    nextLabel: "NEXT STEP",
    next: "Lena K. approves the $4,200 payment",
    button: "Approve",
    evidenceLabel: "EVIDENCE",
    files: [{ name: "invoice-2291.pdf", meta: "PDF · 84 KB" }, { name: "PO-2291.pdf", meta: "Purchase order" }],
    request: { label: "Approval request", state: "pending" },
    /** Placeholder of the search box in the product screen's top bar. */
    search: "Search",
  },
  agentPanel: {
    name: "Finance agent",
    task: "on task #482",
    steps: ["Read the email from Northwind", "Found purchase order PO-2291", "Checked that the invoice matches"],
    limitsLabel: "LIMITS YOU SET",
    can: ["Can read email", "Can match invoices"],
    cannot: ["Cannot send payments"],
    approval: { title: "Pay $4,200 to Northwind · needs a person", approverInitials: "LK", approved: "Approved by Lena K.", status: "Recorded", approve: "Approve", decline: "Decline" },
  },
  receipt: {
    title: "Receipt R-4821",
    status: "Signed",
    subtitle: "Pay Northwind invoice · task #482",
    rows: [{ key: "Approved by", value: "Lena K. · 14:14" }, { key: "Done by", value: "Finance agent" }, { key: "Evidence", value: "invoice-2291.pdf · PO-2291.pdf" }, { key: "Result", value: "payment scheduled for Oct 30" }],
    /** Optional image on the card (a customer's screenshot or photo). */
    shot: undefined as string | undefined,
  },
  memory: { label: "Company memory", text: "Northwind invoices are matched to a purchase order before anyone approves them.", note: "learned from task #482 · reviewed by Lena K.", shot: undefined as string | undefined },
  /** Connector tiles, filling a three-column grid. */
  connectors: [
    { icon: "mail", label: "Email" }, { icon: "calendar", label: "Calendar" }, { icon: "folder", label: "Files" }, { icon: "users", label: "CRM" },
    { icon: "chat", label: "Chat" }, { icon: "sheet", label: "Sheets" }, { icon: "phone", label: "Calls" }, { icon: "receipt", label: "Billing" }, { icon: "plus", label: "More" },
  ] as { icon: V11Icon; label: string }[],
};
export type V11Slots = typeof V11_DEFAULT_SLOTS;

// V18 "Keynote": the original film's data. Plain data (no Remotion imports) so the
// Node template spec and the film share one source.

/** Fixed structure: scene ids, tone and cue words. Sentences are customer input. */
export const V18_DEFAULT_SCENES = [
  { id: "open", tone: "dark", anchors: [], sentences: ["Every company runs on small decisions.", "Most of them still run through you."] },
  { id: "introducing", tone: "light", anchors: ["company"], sentences: ["Introducing Company OS."] },
  { id: "system", tone: "dark", anchors: ["goals", "people", "agents", "rules"], sentences: ["One place for your goals, your people, your agents, and your rules."] },
  { id: "requests", tone: "dark", anchors: ["request", "owner", "deadline"], sentences: ["Every request becomes a task, with an owner and a deadline."] },
  { id: "agents", tone: "warm", anchors: ["legwork", "read", "draft", "match"], sentences: ["Agents do the legwork.", "They read, draft, and match."] },
  { id: "ask", tone: "light", anchors: ["ask", "check"], sentences: ["Ask it anything, and get an answer you can check."] },
  { id: "approve", tone: "light", anchors: ["matters", "yes"], sentences: ["Anything that matters waits for your yes."] },
  { id: "replay", tone: "dark", anchors: ["recorded", "who", "why"], sentences: ["Every step is recorded, so you always know who did what, and why."] },
  { id: "memory", tone: "paper", anchors: ["learns", "works"], sentences: ["And it learns how your company works."] },
  { id: "end", tone: "dark", anchors: [], sentences: ["Company OS.", "AI that works for your company."] },
] as const;

export const V18_FPS = 60;

/** Icons a node, request or card can take (lucide names, mapped in the film); each keeps its position's default when omitted. */
export const V18_ICONS = [
  "target", "users", "bot", "shield", "calendar", "mail", "message", "phone", "file", "pen", "link", "wallet", "card", "chart",
  "piggy", "dumbbell", "sparkles", "layers", "zap", "globe", "package", "clock", "receipt", "heart", "store", "bell", "repeat", "trend",
] as const;
export type V18IconName = (typeof V18_ICONS)[number];
export type V18Call = { prefix?: string; fn: string; arg: string };

/** Everything the film shows, as data. `brand`, `logo`, `accent` and `shot` come from the template's brand and shot inputs. */
export type V18Slots = {
  brand: string;
  logo: string | null;
  accent: string | null;
  shot: string | null;
  tagline: string;
  introducing: string;
  composerPlaceholder: string;
  record: string;
  nodes: { icon?: V18IconName; label: string; detail: string }[];
  requests: { icon?: V18IconName; kind: string; from: string; text: string }[];
  task: { label: string; title: string; fromLabel: string; ownerInitials: string; owner: string; unassigned: string; due: string; noDue: string; states: string[] };
  agents: { icon?: V18IconName; agent: string; verb: string; detail: string; shot?: string }[];
  agentStatus: { queued: string; working: string; done: string };
  agentWork: {
    email: { from: string; initials: string; subject: string; body: string; attachment: string; marks: string[] };
    fields: string[];
    replyTo: string;
    reply: string;
    match: { label: string; value: string }[];
  };
  question: string;
  answer: string;
  sources: string[];
  approval: { kicker: string; title: string; amount: string; note: string; decline: string; approve: string; done: string };
  log: { time: string; who: string; what: string; bot?: boolean }[];
  /** The code caption typed under a chapter; a chapter without an entry shows none. */
  calls: Partial<Record<"requests" | "agents" | "replay" | "memory", V18Call>>;
  receipt: { title: string; subtitle: string; open: string; signed: string };
  why: { label: string; text: string; evidence: string[] };
  memory: { label: string; text: string; note: string; next: { label: string; title: string; applied: string; result: string } };
};

/** Copy shown on screen (demo company data; every key can be replaced per render). */
export const V18_DEFAULT_SLOTS: V18Slots = {
  brand: "Company OS",
  logo: null,
  accent: null,
  shot: null,
  tagline: "AI that works for your company.",
  introducing: "Introducing",
  composerPlaceholder: "Ask your company anything",
  record: "company.record",
  nodes: [
    { label: "Goals", detail: "close Q3 · grow repeat orders" },
    { label: "People", detail: "Lena · Omar · Maya · Ana" },
    { label: "Agents", detail: "finance · inbox · ops" },
    { label: "Rules", detail: "who approves what" },
  ],
  requests: [
    { kind: "Email", from: "Northwind Supply", text: "Invoice 2291 is due Oct 30" },
    { kind: "Call", from: "Omar", text: "Northwind asked about payment" },
    { kind: "Chat", from: "Riverline", text: "What did we promise Tuesday?" },
  ],
  task: { label: "TASK #482", title: "Pay Northwind invoice 2291", fromLabel: "FROM", ownerInitials: "LK", owner: "Lena K.", unassigned: "No owner yet", due: "Due Oct 30", noDue: "No date", states: ["New", "Assigned", "Scheduled"] },
  agents: [
    { agent: "inbox agent", verb: "Read", detail: "the email and the attachment" },
    { agent: "inbox agent", verb: "Draft", detail: "the reply for Lena to send" },
    { agent: "finance agent", verb: "Match", detail: "the invoice to its order" },
  ],
  agentStatus: { queued: "Queued", working: "Working", done: "Done" },
  agentWork: {
    email: {
      from: "Northwind Supply",
      initials: "NS",
      subject: "Invoice 2291 · payment due Oct 30",
      body: "Hi, attached is invoice 2291 for the September order. Could you confirm payment by October 30?",
      attachment: "invoice-2291.pdf",
      marks: ["invoice 2291", "October 30"],
    },
    fields: ["Invoice 2291", "$4,200.00", "Oct 30"],
    replyTo: "REPLY TO OMAR",
    reply: "Hi Omar, Northwind's invoice is matched and scheduled for Oct 30.",
    match: [{ label: "Invoice 2291", value: "$4,200.00" }, { label: "PO-2291", value: "$4,200.00" }],
  },
  question: "Who approved the Northwind invoice?",
  answer: "Maya approved it on Tuesday, after the finance agent matched the invoice to purchase order PO-2291.",
  sources: ["Receipt R-4821", "PO-2291", "Email thread"],
  approval: { kicker: "Needs your approval", title: "Pay Northwind Supply", amount: "$4,200.00", note: "Invoice 2291 matches PO-2291", decline: "Decline", approve: "Approve", done: "Approved" },
  log: [
    { time: "09:12:04", who: "inbox agent", what: "email received from Northwind" },
    { time: "09:13:40", who: "finance agent", what: "matched invoice 2291 to PO-2291" },
    { time: "11:40:12", who: "finance agent", what: "evidence attached · 2 files" },
    { time: "14:14:40", who: "Maya", what: "approved · invoice matches the PO" },
  ],
  calls: {
    requests: { prefix: "company_os.", fn: "create_customer_request", arg: "email" },
    agents: { prefix: "company_os.", fn: "execute_task", arg: "#482" },
    replay: { prefix: "company_os.", fn: "replay", arg: "#482" },
    memory: { prefix: "company_os.", fn: "search_memory", arg: "northwind" },
  },
  receipt: { title: "Receipt R-4821", subtitle: "Pay Northwind invoice · task #482", open: "Recording", signed: "Signed" },
  why: { label: "WHY", text: "Invoice 2291 matches PO-2291, and $4,200 is within Maya's approval limit.", evidence: ["Receipt R-4821", "PO-2291", "Approval policy"] },
  memory: {
    label: "REMEMBERED",
    text: "Match Northwind invoices to a purchase order before anyone approves.",
    note: "learned from task #482 · reviewed by Lena K.",
    next: { label: "TASK #519", title: "Pay Northwind invoice 2305", applied: "Memory applied", result: "Matched to PO-2305 before approval" },
  },
};


/** A timeline estimated from sentence lengths, for previews before the voice is measured. */
export function v18EstimatedTimeline(scenes: readonly { sentences: readonly string[] }[]) {
  const fps = V18_FPS, lead = 21, hold = 36, closeHold = 210;
  const sceneFrames: number[] = [], sentenceStarts: number[][] = [], sentenceEnds: number[][] = [];
  scenes.forEach((scene, i) => {
    let at = lead;
    const starts: number[] = [], ends: number[] = [];
    scene.sentences.forEach((sentence) => {
      const frames = Math.round(sentence.split(/\s+/).length * 0.34 * fps);
      starts.push(at); ends.push(at + frames); at += frames + 17;
    });
    sentenceStarts.push(starts); sentenceEnds.push(ends);
    sceneFrames.push(ends[ends.length - 1] + (i === scenes.length - 1 ? closeHold : hold));
  });
  const sceneStarts = sceneFrames.map((_, i) => sceneFrames.slice(0, i).reduce((a, b) => a + b, 0));
  return { fps, sceneFrames, sceneStarts, sentenceStarts, sentenceEnds, durationInFrames: sceneFrames.reduce((a, b) => a + b, 0) };
}

// V16 originals: the film as made for Company OS. Plain data (no Remotion
// imports) so the Node template spec and the film share one source.

/** Fixed structure: scene ids, tone and lead are the template; sentences, keys
 * (caption highlights) and anchors (animation cue words) are customer input. */
export const V16_DEFAULT_SCENES = [
  { id: "this", dark: true, lead: 24, anchors: [], keys: ["company", "os"], sentences: ["This is Company OS."] },
  { id: "system", dark: false, anchors: ["operating", "goals", "people", "rules"], keys: ["goals", "people", "rules"], sentences: ["An operating system for your company.", "Your goals, your people, and your rules, in one place."] },
  { id: "requests", dark: false, anchors: ["email", "call", "message", "task"], keys: ["task"], sentences: ["Every request that comes in, an email, a call, a message, becomes a task."] },
  { id: "owned", dark: false, anchors: ["owner", "deadline", "evidence"], keys: ["owner", "deadline", "evidence"], sentences: ["Each one has an owner, a deadline, and the evidence attached."] },
  { id: "agents", dark: true, anchors: ["agents", "limits"], keys: ["agents", "limits"], sentences: ["Then AI agents pick up the work, inside the limits you set."] },
  { id: "fence", dark: true, anchors: ["read", "draft", "match", "spend", "promise", "without"], keys: ["read", "draft", "match", "without"], sentences: ["They can read, draft, and match.", "They can't spend money or promise anything without you."] },
  { id: "waits", dark: true, anchors: ["person"], keys: ["person"], sentences: ["Anything that matters waits for a person."] },
  { id: "approve", dark: false, anchors: ["tap", "receipt"], keys: ["tap", "receipt"], sentences: ["You approve it in one tap, and the receipt is saved."] },
  { id: "replay", dark: true, anchors: ["recorded", "who", "why"], keys: ["recorded", "who", "why"], sentences: ["Every step is recorded, so you can always see who did what, and why."] },
  { id: "memory", dark: false, anchors: ["remembers"], keys: ["remembers"], sentences: ["And what it learns, it remembers for next time."] },
  { id: "connect", dark: true, anchors: ["email", "calendar", "files", "crm"], keys: ["email", "calendar", "files", "crm"], sentences: ["It works with the tools you already use: email, calendar, files, and your CRM."] },
  { id: "end", dark: false, lead: 12, anchors: [], keys: [], sentences: ["Company OS.", "AI that works for your company."] },
] as const;

export const V16_DEFAULT_TIMELINE = {"fps": 30, "sceneFrames": [75, 176, 148, 122, 123, 168, 80, 101, 134, 93, 171, 230], "sceneStarts": [0, 75, 251, 399, 521, 644, 812, 892, 993, 1127, 1220, 1391], "sentenceStarts": [[24], [6, 78], [6], [6], [6], [6, 73], [6], [6], [6], [6], [6], [12, 53]], "sentenceEnds": [[65], [70, 165], [137], [112], [113], [64, 157], [69], [90], [123], [82], [161], [45, 110]], "durationInFrames": 1621};

export const V16_DEFAULT_WORDS: { text: string; at: number }[][][] = [[[{"text":"This","at":24},{"text":"is","at":31},{"text":"Company","at":41},{"text":"OS.","at":57}]],[[{"text":"An","at":6},{"text":"operating","at":15},{"text":"system","at":37},{"text":"for","at":47},{"text":"your","at":51},{"text":"company.","at":59}],[{"text":"Your","at":78},{"text":"goals,","at":85},{"text":"your","at":100},{"text":"people,","at":107},{"text":"and","at":117},{"text":"your","at":121},{"text":"rules,","at":126},{"text":"in","at":143},{"text":"one","at":150},{"text":"place.","at":160}]],[[{"text":"Every","at":6},{"text":"request","at":18},{"text":"that","at":30},{"text":"comes","at":37},{"text":"in,","at":44},{"text":"an","at":59},{"text":"email,","at":64},{"text":"a","at":78},{"text":"call,","at":83},{"text":"a","at":92},{"text":"message,","at":97},{"text":"becomes","at":114},{"text":"a","at":126},{"text":"task.","at":133}]],[[{"text":"Each","at":6},{"text":"one","at":14},{"text":"has","at":18},{"text":"an","at":23},{"text":"owner,","at":26},{"text":"a","at":38},{"text":"deadline,","at":54},{"text":"and","at":76},{"text":"the","at":83},{"text":"evidence","at":88},{"text":"attached.","at":105}]],[[{"text":"Then","at":6},{"text":"AI","at":18},{"text":"agents","at":35},{"text":"pick","at":49},{"text":"up","at":57},{"text":"the","at":61},{"text":"work,","at":66},{"text":"inside","at":78},{"text":"the","at":90},{"text":"limits","at":93},{"text":"you","at":107},{"text":"set.","at":117}]],[[{"text":"They","at":6},{"text":"can","at":16},{"text":"read,","at":20},{"text":"draft,","at":35},{"text":"and","at":49},{"text":"match.","at":56}],[{"text":"They","at":73},{"text":"can't","at":80},{"text":"spend","at":90},{"text":"money","at":100},{"text":"or","at":112},{"text":"promise","at":119},{"text":"anything","at":131},{"text":"without","at":143},{"text":"you.","at":157}]],[[{"text":"Anything","at":6},{"text":"that","at":25},{"text":"matters","at":33},{"text":"waits","at":47},{"text":"for","at":59},{"text":"a","at":64},{"text":"person.","at":73}]],[[{"text":"You","at":6},{"text":"approve","at":13},{"text":"it","at":25},{"text":"in","at":30},{"text":"one","at":35},{"text":"tap,","at":42},{"text":"and","at":54},{"text":"the","at":59},{"text":"receipt","at":63},{"text":"is","at":78},{"text":"saved.","at":85}]],[[{"text":"Every","at":6},{"text":"step","at":18},{"text":"is","at":28},{"text":"recorded,","at":35},{"text":"so","at":56},{"text":"you","at":61},{"text":"can","at":66},{"text":"always","at":71},{"text":"see","at":80},{"text":"who","at":85},{"text":"did","at":92},{"text":"what,","at":100},{"text":"and","at":109},{"text":"why.","at":119}]],[[{"text":"And","at":6},{"text":"what","at":16},{"text":"it","at":23},{"text":"learns,","at":28},{"text":"it","at":44},{"text":"remembers","at":49},{"text":"for","at":66},{"text":"next","at":71},{"text":"time.","at":85}]],[[{"text":"It","at":6},{"text":"works","at":15},{"text":"with","at":22},{"text":"the","at":27},{"text":"tools","at":32},{"text":"you","at":44},{"text":"already","at":49},{"text":"use:","at":63},{"text":"email,","at":80},{"text":"calendar,","at":99},{"text":"files,","at":118},{"text":"and","at":133},{"text":"your","at":138},{"text":"CRM.","at":147}]],[[{"text":"Company","at":12},{"text":"OS.","at":28}],[{"text":"AI","at":53},{"text":"that","at":72},{"text":"works","at":77},{"text":"for","at":86},{"text":"your","at":89},{"text":"company.","at":96}]]];

/** Copy shown on screen. Every key can be replaced per render (see slots.ts). */
export const V16_DEFAULT_SLOTS = {
  brand: "Company OS",
  /** End-card chips; the first one stays. */
  endPhrases: ["AI that works for your company.", "knows who owns what.", "waits for your yes.", "remembers every step."],
  layers: [
    { name: "GOALS", detail: "close Q3 books · grow repeat orders" },
    { name: "PEOPLE", detail: "your team and your agents · who owns what" },
    { name: "RULES", detail: "who approves what · what agents can't do" },
    { name: "WORK", detail: "every request, task and receipt · one record" },
  ],
  email: { header: "From Northwind Supply · 09:12", subject: "Invoice 2291 · due Oct 30" },
  call: { header: "Call · Omar · 10:05", note: "Northwind asks when invoice 2291 gets paid" },
  message: { header: "Riverline · 11:20", text: "What did we promise on Tuesday?" },
  task: {
    label: "TASK #482 · FINANCE",
    title: "Pay Northwind invoice 2291",
    ownerInitials: "LK",
    owner: "Owner · Lena K.",
    due: "Due Oct 30",
    files: [{ name: "invoice-2291.pdf", note: "from the email" }, { name: "PO-2291.pdf", note: "found by the finance agent" }],
  },
  limitLabel: "YOUR LIMIT",
  can: ["Read", "Draft", "Match"],
  cannot: ["Spend money", "Make promises"],
  fenceNote: "NOT WITHOUT YOU",
  waiting: { label: "NEEDS A PERSON", title: "Pay Northwind · $4,200", approverInitial: "M", status: "Waiting for Maya" },
  approve: { button: "Approve · $4,200", done: "Approved" },
  receipt: {
    title: "RECEIPT R-4821",
    rows: [{ key: "task", value: "#482 Pay Northwind" }, { key: "approved", value: "Maya · 07:04" }, { key: "evidence", value: "2 files" }, { key: "done by", value: "finance agent" }, { key: "status", value: "signed ✓" }],
  },
  /** Replay log; the clock runs from the first time to the last. The last row is highlighted. */
  log: [
    { time: "09:12:04", who: "inbox agent", what: "email received from Northwind" },
    { time: "09:13:40", who: "finance agent", what: "matched invoice 2291 to PO-2291" },
    { time: "11:40:12", who: "finance agent", what: "evidence attached · 2 files" },
    { time: "14:14:40", who: "Maya", what: "approved · invoice matches the PO" },
  ],
  folders: ["Finance", "Suppliers", "Northwind", "Customers"],
  memory: { label: "REMEMBERED", text: "Match Northwind invoices to a purchase order before anyone approves.", note: "learned from task #482 · reviewed by Lena K." },
  connectors: ["Email", "Calendar", "Files", "CRM"],
};
export type V16Slots = typeof V16_DEFAULT_SLOTS;

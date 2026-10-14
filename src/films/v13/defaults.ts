// V13 originals: the film as made for Company OS. Plain data (no Remotion
// imports) so the Node template spec and the film share one source.

/** Fixed structure: scene ids, tone, lead and hold (frames of picture before the
 * first word / after the last) are the template; sentences and anchors (animation
 * cue words, in the order they are spoken) are customer input. */
export const V13_DEFAULT_SCENES = [
  { id: "one", dark: true, lead: 20, anchors: [], sentences: ["This is one email."] },
  { id: "supplier", dark: true, hold: 16, anchors: ["supplier", "paid"], sentences: ["A supplier, asking to be paid."] },
  { id: "inbox", dark: true, hold: 22, anchors: ["inbox"], sentences: ["Today, it lands in an inbox with three hundred others."] },
  { id: "lost", dark: true, hold: 16, anchors: ["forwarded", "copied", "forgotten"], sentences: ["It gets forwarded, copied, and forgotten."] },
  { id: "turn", dark: false, lead: 50, hold: 16, anchors: [], sentences: ["With Company OS, it doesn't get lost."] },
  { id: "task", dark: false, hold: 20, anchors: ["owner"], sentences: ["It becomes a task, with an owner and a deadline."] },
  { id: "agent", dark: false, hold: 26, anchors: ["agent", "evidence", "limits"], sentences: ["An agent gathers the evidence, inside the limits you set."] },
  { id: "decide", dark: false, hold: 26, anchors: ["person", "decide"], sentences: ["Then it waits for the one person who should decide."] },
  { id: "receipt", dark: false, hold: 28, anchors: ["receipt", "remembers"], sentences: ["Every step leaves a receipt, and the company remembers."] },
  { id: "flow", dark: false, hold: 40, anchors: [], sentences: ["One email. One owner. Nothing lost."] },
  { id: "end", dark: false, anchors: [], sentences: ["Company OS.", "The operating system for human and AI work."] },
] as const;

export const V13_DEFAULT_TIMELINE = {"fps":30,"sceneFrames":[68,83,119,95,136,111,139,112,127,124,236],"sceneStarts":[0,68,151,270,365,501,612,751,863,990,1114],"sentenceStarts":[[20],[6],[6],[6],[50],[6],[6],[6],[6],[6],[6,48]],"sentenceEnds":[[59],[67],[96],[79],[120],[90],[112],[85],[98],[83],[40,137]],"durationInFrames":1350};

export const V13_DEFAULT_WORDS: { text: string; at: number }[][][] = [[[{"text":"This","at":20},{"text":"is","at":34},{"text":"one","at":41},{"text":"email.","at":51}]],[[{"text":"A","at":6},{"text":"supplier,","at":15},{"text":"asking","at":34},{"text":"to","at":49},{"text":"be","at":54},{"text":"paid.","at":61}]],[[{"text":"Today,","at":6},{"text":"it","at":25},{"text":"lands","at":35},{"text":"in","at":42},{"text":"an","at":47},{"text":"inbox","at":52},{"text":"with","at":62},{"text":"three","at":72},{"text":"hundred","at":82},{"text":"others.","at":93}]],[[{"text":"It","at":6},{"text":"gets","at":16},{"text":"forwarded,","at":26},{"text":"copied,","at":50},{"text":"and","at":64},{"text":"forgotten.","at":71}]],[[{"text":"With","at":50},{"text":"Company","at":60},{"text":"OS,","at":72},{"text":"it","at":96},{"text":"doesn't","at":100},{"text":"get","at":112},{"text":"lost.","at":120}]],[[{"text":"It","at":6},{"text":"becomes","at":13},{"text":"a","at":27},{"text":"task,","at":34},{"text":"with","at":49},{"text":"an","at":54},{"text":"owner","at":58},{"text":"and","at":70},{"text":"a","at":75},{"text":"deadline.","at":80}]],[[{"text":"An","at":6},{"text":"agent","at":16},{"text":"gathers","at":30},{"text":"the","at":47},{"text":"evidence,","at":52},{"text":"inside","at":74},{"text":"the","at":86},{"text":"limits","at":90},{"text":"you","at":107},{"text":"set.","at":117}]],[[{"text":"Then","at":6},{"text":"it","at":16},{"text":"waits","at":21},{"text":"for","at":30},{"text":"the","at":35},{"text":"one","at":42},{"text":"person","at":52},{"text":"who","at":61},{"text":"should","at":66},{"text":"decide.","at":73}]],[[{"text":"Every","at":6},{"text":"step","at":20},{"text":"leaves","at":30},{"text":"a","at":42},{"text":"receipt,","at":44},{"text":"and","at":61},{"text":"the","at":66},{"text":"company","at":73},{"text":"remembers.","at":88}]],[[{"text":"One","at":6},{"text":"email.","at":18},{"text":"One","at":37},{"text":"owner.","at":44},{"text":"Nothing","at":61},{"text":"lost.","at":75}]],[[{"text":"Company","at":6},{"text":"OS.","at":28}],[{"text":"The","at":48},{"text":"operating","at":55},{"text":"system","at":72},{"text":"for","at":84},{"text":"human","at":91},{"text":"and","at":108},{"text":"AI","at":115},{"text":"work.","at":132}]]];

/** The coordinate space of a product screenshot: views (focus point and zoom) are in these pixels. */
export const V13_SCREEN = { width: 1320, height: 881 };
export type V13View = { cx: number; cy: number; z: number };
/** The camera's path over each product screen, one view per keyframe (timing is the template's). */
export const V13_DEFAULT_SHOTS = {
  today: { image: "company-os-v13/zeron/home-today.jpg", views: [{ cx: 660, cy: 440.5, z: 1.08 }, { cx: 700, cy: 300, z: 1.16 }] },
  task: { image: "company-os-v13/zeron/task-waiting.jpg", views: [{ cx: 660, cy: 440.5, z: 1 }, { cx: 780, cy: 330, z: 1.2 }, { cx: 790, cy: 424, z: 1.62 }, { cx: 790, cy: 440, z: 1.66 }] },
  workflow: { image: "company-os-v13/zeron/workflows-light.jpg", views: [{ cx: 660, cy: 300, z: 1.15 }, { cx: 540, cy: 250, z: 1.6 }, { cx: 560, cy: 262, z: 1.64 }] },
  agent: { image: "company-os-v13/zeron/finance-agent.jpg", views: [{ cx: 700, cy: 260, z: 1.3 }, { cx: 640, cy: 330, z: 1.7 }, { cx: 650, cy: 340, z: 1.74 }] },
  approval: { image: "company-os-v13/zeron/home-needs-you.jpg", views: [{ cx: 700, cy: 330, z: 1.12 }, { cx: 600, cy: 380, z: 1.66 }, { cx: 600, cy: 384, z: 1.72 }] },
  record: { image: "company-os-v13/zeron/workflows-light.jpg", views: [{ cx: 660, cy: 250, z: 1.2 }, { cx: 520, cy: 270, z: 1.55 }, { cx: 520, cy: 290, z: 1.5 }, { cx: 430, cy: 720, z: 1.5 }, { cx: 430, cy: 730, z: 1.52 }] },
  overview: { image: "company-os-v13/zeron/tasks-light.jpg", views: [{ cx: 700, cy: 560, z: 1.45 }, { cx: 660, cy: 440.5, z: 1 }, { cx: 660, cy: 440.5, z: 1 }] },
};
export type V13ShotName = keyof typeof V13_DEFAULT_SHOTS;
export type V13Shots = Record<V13ShotName, { image: string; views: V13View[] }>;

/** Copy shown on screen. Every key can be replaced per render (see slots.ts). */
export const V13_DEFAULT_SLOTS = {
  brand: "Company OS",
  inbox: {
    label: "INBOX",
    count: 300,
    subjects: ["RE: payroll question", "Contract renewal", "Fwd: vendor call notes", "New customer request", "RE: RE: Q3 budget", "Delivery delayed", "Invoice 2240", "Meeting moved to 3pm", "RE: onboarding docs", "Quote request", "Fwd: insurance renewal", "Password reset"],
  },
  email: {
    sender: "Northwind Supply",
    senderInitials: "NS",
    meta: "to accounts · 09:12",
    amount: "$4,200",
    subject: "Invoice 2291 · payment due Oct 30",
    body: "Hi, attached is invoice 2291 for the September order. Could you confirm payment by October 30? Thanks, Ana",
    attachment: "invoice-2291.pdf",
  },
};
export type V13Slots = typeof V13_DEFAULT_SLOTS;

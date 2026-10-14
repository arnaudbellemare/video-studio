// V14 originals: the film as made for Company OS. Plain data (no Remotion
// imports) so the Node template spec and the film share one source.

/** Fixed structure: scene ids, tone, lead and hold (frames of picture before the
 * first word / after the last) are the template; sentences, emphasis (per sentence,
 * the words set in italic serif) and anchors (animation cue words, in the order they are spoken)
 * are customer input. */
export const V14_DEFAULT_SCENES = [
  { id: "night", dark: true, lead: 30, hold: 14, anchors: [], emphasis: [], sentences: ["It's 11:48 PM."] },
  { id: "maya", dark: true, anchors: ["ai"], emphasis: [], sentences: ["Maya runs a twelve-person company.", "She has AI. Everyone does."] },
  { id: "blind", dark: true, hold: 16, anchors: ["approved", "promised"], emphasis: [], sentences: ["It can write the email.", "It just doesn't know who approved the invoice, or what she promised a customer last Tuesday."] },
  { id: "glue", dark: true, hold: 18, anchors: [], emphasis: [["glue"]], sentences: ["So Maya becomes the glue."] },
  { id: "chores", dark: true, hold: 14, anchors: [], emphasis: [], sentences: ["Copying. Pasting. Chasing. Remembering."] },
  { id: "turn", dark: true, lead: 36, hold: 22, anchors: [], emphasis: [["worked", "for"]], sentences: ["What if your AI actually worked for your company?"] },
  { id: "morning", dark: false, lead: 44, hold: 12, anchors: ["one"], emphasis: [], sentences: ["Good morning, Maya.", "One thing needs you today."] },
  { id: "overnight", dark: false, hold: 16, anchors: ["agents", "limits"], emphasis: [], sentences: ["Overnight, the agents did the legwork, inside the limits she set."] },
  { id: "yes", dark: false, hold: 18, anchors: ["yes", "handled", "remembered"], emphasis: [["yes"]], sentences: ["A payment waits for her yes.", "Everything else is handled, and remembered."] },
  { id: "next", dark: false, hold: 14, anchors: [], emphasis: [[], ["glue", "work"]], sentences: ["The next great companies will work this way.", "Not with more people. Without the glue work."] },
  { id: "question", dark: true, lead: 16, hold: 20, anchors: [], emphasis: [["yours"]], sentences: ["The only question is whether yours is one of them."] },
  { id: "end", dark: true, lead: 10, anchors: [], emphasis: [], sentences: ["Company OS.", "AI that works for your company."] },
] as const;

export const V14_DEFAULT_TIMELINE = {"fps":30,"sceneFrames":[100,150,233,74,100,145,147,140,157,172,125,209],"sceneStarts":[0,100,250,483,557,657,802,949,1089,1246,1418,1543],"sentenceStarts":[[30],[8,80],[8,60],[8],[8],[36],[44,88],[8],[8,68],[8,86],[16],[10,53]],"sentenceEnds":[[86],[72,139],[52,216],[56],[85],[122],[80,134],[123],[60,139],[78,158],[104],[45,112]],"durationInFrames":1752};

export const V14_DEFAULT_WORDS: { text: string; at: number }[][][] = [[[{"text":"It's","at":30},{"text":"11:48","at":53},{"text":"PM.","at":77}]],[[{"text":"Maya","at":8},{"text":"runs","at":29},{"text":"a","at":41},{"text":"twelve-person","at":53},{"text":"company.","at":65}],[{"text":"She","at":80},{"text":"has","at":89},{"text":"AI.","at":96},{"text":"Everyone","at":116},{"text":"does.","at":132}]],[[{"text":"It","at":8},{"text":"can","at":18},{"text":"write","at":25},{"text":"the","at":34},{"text":"email.","at":39}],[{"text":"It","at":60},{"text":"just","at":67},{"text":"doesn't","at":75},{"text":"know","at":87},{"text":"who","at":91},{"text":"approved","at":99},{"text":"the","at":113},{"text":"invoice,","at":118},{"text":"or","at":142},{"text":"what","at":149},{"text":"she","at":156},{"text":"promised","at":161},{"text":"a","at":173},{"text":"customer","at":175},{"text":"last","at":185},{"text":"Tuesday.","at":207}]],[[{"text":"So","at":8},{"text":"Maya","at":20},{"text":"becomes","at":35},{"text":"the","at":44},{"text":"glue.","at":49}]],[[{"text":"Copying.","at":8},{"text":"Pasting.","at":32},{"text":"Chasing.","at":53},{"text":"Remembering.","at":72}]],[[{"text":"What","at":36},{"text":"if","at":45},{"text":"your","at":53},{"text":"AI","at":60},{"text":"actually","at":79},{"text":"worked","at":93},{"text":"for","at":103},{"text":"your","at":108},{"text":"company?","at":115}]],[[{"text":"Good","at":44},{"text":"morning,","at":56},{"text":"Maya.","at":70}],[{"text":"One","at":88},{"text":"thing","at":100},{"text":"needs","at":110},{"text":"you","at":120},{"text":"today.","at":127}]],[[{"text":"Overnight,","at":8},{"text":"the","at":30},{"text":"agents","at":35},{"text":"did","at":49},{"text":"the","at":54},{"text":"legwork,","at":59},{"text":"inside","at":83},{"text":"the","at":95},{"text":"limits","at":99},{"text":"she","at":114},{"text":"set.","at":123}]],[[{"text":"A","at":8},{"text":"payment","at":16},{"text":"waits","at":30},{"text":"for","at":40},{"text":"her","at":44},{"text":"yes.","at":54}],[{"text":"Everything","at":68},{"text":"else","at":82},{"text":"is","at":89},{"text":"handled,","at":94},{"text":"and","at":111},{"text":"remembered.","at":116}]],[[{"text":"The","at":8},{"text":"next","at":18},{"text":"great","at":30},{"text":"companies","at":39},{"text":"will","at":58},{"text":"work","at":66},{"text":"this","at":73},{"text":"way.","at":82}],[{"text":"Not","at":86},{"text":"with","at":96},{"text":"more","at":103},{"text":"people.","at":110},{"text":"Without","at":122},{"text":"the","at":132},{"text":"glue","at":137},{"text":"work.","at":151}]],[[{"text":"The","at":16},{"text":"only","at":26},{"text":"question","at":40},{"text":"is","at":57},{"text":"whether","at":64},{"text":"yours","at":79},{"text":"is","at":91},{"text":"one","at":98},{"text":"of","at":103},{"text":"them.","at":112}]],[[{"text":"Company","at":10},{"text":"OS.","at":32}],[{"text":"AI","at":53},{"text":"that","at":79},{"text":"works","at":86},{"text":"for","at":94},{"text":"your","at":98},{"text":"company.","at":103}]]];

/** Copy shown on screen. Every key can be replaced per render (see slots.ts). */
export const V14_DEFAULT_SLOTS = {
  brand: "Company OS",
  /** The person the story follows, set large in the glue scene. */
  person: "Maya",
  clock: { hours: "11", minutes: "48", meridiem: "PM" },
  messages: [
    { initials: "OD", name: "Omar Diaz", text: "Did Northwind get paid? They called again." },
    { initials: "AP", name: "Ana Park", text: "Riverline asks what we promised them on Tuesday." },
    { initials: "$", name: "Bank", text: "Invoice 2291 is due in 3 days." },
    { initials: "LK", name: "Lena K.", text: "Can you approve the payment before Friday?" },
  ],
  messageTime: "now",
  aiPrompt: "Ask AI anything…",
  blind: {
    request: "Write the email to Northwind about invoice 2291.",
    greeting: "Hi Northwind team,",
    thanks: "Thanks for invoice 2291.",
    approvedLead: "It was approved by",
    paidLead: "and will be paid by",
    promisedLead: "As we promised on Tuesday,",
  },
  fragments: ["Invoice 2291", "Tuesday's promise", "Omar · call back", "Q3 numbers.xlsx", "Riverline thread", "PO-2291", "Bank portal", "Approve payment?", "Insurance renewal", "Crane & Sons delivery"],
  chores: {
    invoice: "INV-2291 · $4,200.00 · due Oct 30",
    tableHeads: ["Supplier", "Invoice", "Amount", "Paid?"],
    tableValues: ["Northwind", "2291", "$4,200", "—"],
    nudge: "Any update on this?",
    nudgeTimes: ["10:02 AM", "2:40 PM", "5:15 PM"],
    todo: ["call Omar back", "what did we promise Riverline?", "approve Northwind", "send Q3 numbers", "renew the insurance", "chase Crane & Sons", "reply to Atlas Print", "update the price list", "book the supplier visit"],
  },
  morningTime: "7:02 AM",
  brief: {
    title: "Harlow & Co. · Morning brief",
    active: "7 agents active",
    needsLabel: "NEEDS YOU · 1",
    doneLabel: "DONE OVERNIGHT · 4",
    restLabel: "EVERYTHING ELSE",
    pending: { title: "Pay Northwind invoice 2291 · $4,200", note: "Matched to PO-2291 · evidence attached", button: "Approve" },
    approved: { initials: "M", title: "Approved by you · 7:04 AM", note: "Payment scheduled for Oct 30 · receipt saved", status: "Done" },
    overnight: [
      { time: "2:14 AM", agent: "Finance agent", text: "Matched invoice 2291 to PO-2291" },
      { time: "3:40 AM", agent: "Ops agent", text: "Got a new delivery date from Crane & Sons" },
      { time: "5:05 AM", agent: "Inbox agent", text: "Answered Riverline with Tuesday's call notes" },
      { time: "6:30 AM", agent: "Support agent", text: "Drafted 4 replies for review" },
    ],
    limits: { can: ["Can read and draft", "Can match invoices"], cannot: "Cannot pay without Maya" },
    caughtUp: "All caught up. Nothing else needs you today.",
    remembered: { label: "Remembered", text: "Riverline was promised delivery by Friday.", note: "From Tuesday's call notes." },
  },
  companies: ["Riverline", "Atlas Print", "Crane & Sons", "Meridian Kitchens", "Bluepeak Legal", "Oakridge Dental", "Summit Roofing", "Lumen Studio", "Cedar & Pine", "Fieldhouse Co.", "Northwind Supply", "Harlow & Co."],
  companyCalm: "All caught up",
  companyBusy: "1 thing needs you",
};
export type V14Slots = typeof V14_DEFAULT_SLOTS;

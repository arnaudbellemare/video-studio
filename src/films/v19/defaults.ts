// V19 "Canvas": the original film's data. Plain data (no Remotion imports) so the
// Node template spec and the film share one source.

/** Fixed structure: scene ids, tone and cue words. Sentences are customer input. */
export const V19_DEFAULT_SCENES = [
  { id: "hook", tone: "dark", anchors: ["email"], sentences: ["This is one email."] },
  { id: "crowd", tone: "dark", anchors: ["hundreds", "calls", "chats", "files"], sentences: ["Your company gets hundreds of them.", "Calls, chats, files, and follow-ups."] },
  { id: "lost", tone: "dark", anchors: ["lost"], sentences: ["Somewhere in there, the one that matters gets lost."] },
  { id: "together", tone: "light", anchors: ["company", "place"], sentences: ["Company OS brings it all into one place."] },
  { id: "task", tone: "light", anchors: ["task", "owner", "date"], sentences: ["The email becomes a task, with an owner and a date."] },
  { id: "agent", tone: "light", anchors: ["evidence", "limits"], sentences: ["An agent gathers the evidence, inside the limits you set."] },
  { id: "decide", tone: "light", anchors: ["waits", "decide"], sentences: ["Then it waits for the one person who should decide."] },
  { id: "receipt", tone: "light", anchors: ["receipt", "remembers"], sentences: ["Every step leaves a receipt.", "And the company remembers what it learned."] },
  { id: "scale", tone: "light", anchors: ["every", "same"], sentences: ["Every request, handled the same way."] },
  { id: "end", tone: "dark", anchors: [], sentences: ["Company OS.", "AI that works for your company."] },
] as const;

export const V19_FPS = 60;

/** Icons for the four kinds of incoming thing in the field (the first has no cue word; the other three light up on the scene's cue words). */
export const V19_FIELD_ICONS = ["mail", "phone", "chat", "file", "camera", "calendar", "bell", "cart", "image", "star"] as const;
export type V19FieldIcon = (typeof V19_FIELD_ICONS)[number];

/** A screenshot or screen recording shown inside a card instead of its mock content (a bundled path or an https URL). */
type Shot = { shot?: string };

/** Copy shown on screen. Every key can be replaced per render; a `shot` swaps a card's mock content for the customer's own screenshot or recording. */
export type V19Slots = {
  tagline: string;
  /** The opening item: the one thing whose journey the film follows (an email, an order, a ticket, a photo...). */
  item: { who: string; initials: string; meta: string; title: string; body: string; attachment: string; tag: string } & Shot;
  /** Incoming things that fill the field around the item. */
  field: string[];
  fieldIcons: V19FieldIcon[];
  /** Stage 1: the item becomes a tracked record with a person and a date. */
  record: { label: string; title: string; status: string; personInitials: string; person: string; due: string; source: string } & Shot;
  /** Stage 2: an assistant or automation works on it, inside limits. */
  worker: { name: string; context: string; steps: string[]; limitsLabel: string; limits: { text: string; allowed: boolean }[] } & Shot;
  /** Stage 3: one person decides. */
  decision: { initials: string; name: string; role: string; question: string; evidence: string; approve: string; decline: string; done: string } & Shot;
  /** Stage 4: a dated trail of what happened. */
  proof: { title: string; status: string; rows: { time: string; text: string }[] } & Shot;
  /** Stage 5: what the product learned from it. */
  learning: { label: string; text: string; note: string } & Shot;
  labels: { item: string; record: string; worker: string; decision: string; proof: string; learning: string };
  lanes: string[];
  laneStages: string[];
  /** Feed cuts only: a title strip on every frame, and a question under the end card. */
  strip: string;
  cta: string;
};

/** The original film's copy (demo company data). */
export const V19_DEFAULT_SLOTS: V19Slots = {
  tagline: "AI that works for your company.",
  item: {
    who: "Northwind Supply",
    initials: "NS",
    meta: "to accounts · 08:12",
    title: "Invoice 2291 · payment due Oct 30",
    body: "Hi, attached is invoice 2291 for the September order. Could you confirm payment by October 30? Thanks, Ana",
    attachment: "invoice-2291.pdf",
    tag: "$4,200",
  },
  field: [
    "Riverline · delivery date?", "Atlas Print · proof v3", "Omar · call back", "Harbor Freight · quote",
    "Lumen Studio · contract", "Meridian Kitchens · order", "Crane & Sons · NDA", "Fieldhouse · refund",
    "Bluepeak Legal · review", "Maya · Q3 budget", "Oakline · invoice 118", "Ana · supplier visit",
    "Pinecrest · renewal", "Lena · price list", "Tidewater · onboarding", "Sol Bakery · catering",
    "Northgate · shipment", "Juno Labs · demo", "Omar · voicemail", "Riverline · complaint",
    "Atlas Print · reorder", "Kestrel · payroll", "Harbor Freight · customs", "Meridian · tasting",
  ],
  fieldIcons: ["mail", "phone", "chat", "file"],
  record: { label: "TASK #482 · FINANCE", title: "Pay Northwind invoice 2291", status: "Open", personInitials: "LK", person: "Lena K.", due: "Due Oct 30", source: "From an email by Northwind Supply · $4,200" },
  worker: {
    name: "Finance agent",
    context: "on task #482",
    steps: ["Read the email from Northwind", "Found purchase order PO-2291", "Checked that the invoice matches"],
    limitsLabel: "LIMITS YOU SET",
    limits: [{ text: "Can read email", allowed: true }, { text: "Can match invoices", allowed: true }, { text: "Cannot send payments", allowed: false }],
  },
  decision: { initials: "LK", name: "Lena K.", role: "Finance lead · approves payments", question: "Approve paying $4,200 to Northwind Supply for invoice 2291?", evidence: "Evidence attached · matches PO-2291", approve: "Approve", decline: "Decline", done: "Approved" },
  proof: {
    title: "Receipt R-4821",
    status: "Signed",
    rows: [
      { time: "08:12", text: "Email received from Northwind Supply" },
      { time: "08:13", text: "Task #482 created · owner Lena K." },
      { time: "08:20", text: "Finance agent attached the evidence" },
      { time: "14:14", text: "Lena K. approved the payment" },
      { time: "14:15", text: "Payment scheduled for Oct 30" },
    ],
  },
  learning: { label: "Company memory", text: "Northwind invoices are matched to a purchase order before anyone approves them.", note: "learned from task #482 · reviewed by Lena K." },
  labels: { item: "inbox", record: "company_os.create_task", worker: "company_os.execute_task", decision: "company_os.record_task_decision", proof: "company_os.replay", learning: "company_os.search_memory" },
  lanes: ["Refund order 8841", "Onboard Riverline", "Renew insurance policy", "Book supplier visit", "Close September books", "Update price list"],
  laneStages: ["Request", "Task", "Agent", "Approved", "Receipt"],
  strip: "",
  cta: "",
};

/** The original film's brand: its logo is drawn from bundled letter masks. */
export const V19_DEFAULT_BRAND = { name: "Company OS", logo: "brand/cos-logo.png" as string | null, accent: null as string | null };

/** A timeline estimated from sentence lengths, for previews before the voice is measured. */
export function v19EstimatedTimeline(scenes: readonly { sentences: readonly string[] }[]) {
  const fps = V19_FPS, lead = 18, hold = 60, closeHold = 210;
  const sceneFrames: number[] = [], sentenceStarts: number[][] = [], sentenceEnds: number[][] = [];
  scenes.forEach((scene, i) => {
    let at = lead;
    const starts: number[] = [], ends: number[] = [];
    scene.sentences.forEach((sentence) => {
      const frames = Math.round(sentence.split(/\s+/).length * 0.34 * fps);
      starts.push(at); ends.push(at + frames); at += frames + 20;
    });
    sentenceStarts.push(starts); sentenceEnds.push(ends);
    sceneFrames.push(ends[ends.length - 1] + (i === scenes.length - 1 ? closeHold : hold));
  });
  const sceneStarts = sceneFrames.map((_, i) => sceneFrames.slice(0, i).reduce((a, b) => a + b, 0));
  return { fps, sceneFrames, sceneStarts, sentenceStarts, sentenceEnds, durationInFrames: sceneFrames.reduce((a, b) => a + b, 0) };
}

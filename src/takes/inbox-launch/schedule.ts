// Inbox launch: beats, copy and sound events. Plain TypeScript (no Remotion imports)
// so the film and the Node template spec share one timing source.
//
// A ~36 s music-led product spot on a light grid (16:9): photo plates cut on the beat,
// the agents on a canvas, a two-part headline, a side rail that asks for you, questions
// answered with one key, a spoken request routed to an agent, the roster turning green,
// a churn treemap of the codebase, a memory published with one key, the one call only a
// person can make, the quiet inbox, and a photo end card.

import { CODE_MAP } from "./code-map-data.ts";

export type Plate ={ image: string; label: string; icon: string };
export type Question = { agent: string; team: string; request: string; note: string; question: string; options: [string, string, string]; pick: 1 | 2 | 3; done: string };
export type RosterRow = { name: string; icon: string };
export type InboxLaunchInput = {
  brand: { name: string; logo: string | null; accent: string };
  plates: [Plate, Plate, Plate];
  agents: [Plate, Plate, Plate, Plate];
  activity: [string, string, string, string];
  headline: { first: string; second: string };
  toast: string;
  keys: { title: string; questions: [Question, Question]; reply: { agent: string; team: string; note: string; text: string; done: string } };
  talk: { title: string; sub: string; phrase: string; sent: string };
  roster: { title: string; sub: string; workspace: string; groups: [{ name: string; rows: RosterRow[] }, { name: string; rows: RosterRow[] }] };
  /** The code map: `files` as [path, lines, edits] (the output of `company-os map --json`, or any repo's), stats and hottest files. */
  map: { title: string; sub: string; repo: string; stats: [string, string][]; files: [string, number, number][]; hottest: [string, number][]; legend: string };
  /** `source`: the connected app the evidence came from (its logo on `tile`); null shows the publish key instead. */
  memory: { title: string; sub: string; agent: string; fact: string; evidence: string; publish: string; reject: string; done: string; source: { image: string; tile: string; caption: string } | null };
  approval: { title: string; sub: string; action: string; rows: [string, string][]; approve: string; decline: string; done: string };
  /** `image`: the picture beside the empty-inbox line (null shows the brand badge). */
  quiet: { title: string; sub: string; image: string | null };
  end: { image: string; tagline: string; url: string | null };
  bpm: number;
};

/** The example: Company OS, with copy limited to what the product does today. */
export const DEFAULT_INPUT: InboxLaunchInput = {
  brand: { name: "Company OS", logo: "brand/cos-logo.png", accent: "#2f7bf5" },
  plates: [
    { image: "takes/keynote-morph/jungle.jpg", label: "Sales", icon: "trending" },
    { image: "takes/keynote-morph/cliffs.jpg", label: "Finance", icon: "receipt" },
    { image: "takes/keynote-morph/dunes.jpg", label: "Support", icon: "support" },
  ],
  agents: [
    { image: "", label: "Sales agent", icon: "trending" },
    { image: "", label: "Finance agent", icon: "receipt" },
    { image: "", label: "Support agent", icon: "support" },
    { image: "", label: "Ops agent", icon: "settings" },
  ],
  activity: ["task #1281 · follow up with Acme", "run 52 · drafting 12 reminders", "task #1279 · refund request", "routine · every day at 8:00"],
  headline: { first: "Every agent.", second: "One company." },
  toast: "Agent needs you",
  keys: {
    title: "Answer in a keystroke.",
    questions: [
      { agent: "finance-agent", team: "finance", request: "Send the March invoice reminders", note: "12 reminders are drafted. One question before I send.", question: "Who should get them today?", options: ["All 12 clients (Recommended)", "Only the 9 overdue", "Hold until Monday"], pick: 1, done: "Answer sent" },
      { agent: "ops-agent", team: "ops", request: "Check the vendor contracts", note: "The cleaning contract renews Friday at the same price.", question: "Renew it, or ask for quotes first?", options: ["Renew for 12 months", "Ask for 3 quotes first", "Let it lapse"], pick: 2, done: "Answer sent" },
    ],
    reply: { agent: "support-agent", team: "support", note: "Refund policy page is drafted. Two screens, linked from checkout.", text: "Looks good, publish it", done: "Message sent" },
  },
  talk: { title: "Press to talk.", sub: "It becomes a task for the right agent.", phrase: "Chase the Acme invoice", sent: "Task #1284 → @finance-agent" },
  roster: {
    title: "See every agent.",
    sub: "Every task and run, on the record.",
    workspace: "acme",
    groups: [
      { name: "Finance", rows: [{ name: "Invoice Reminders", icon: "receipt" }, { name: "Vendor Renewals", icon: "file" }, { name: "Month-end Close", icon: "calendar" }] },
      { name: "Support", rows: [{ name: "Refund Queue", icon: "support" }, { name: "Weekly Digest", icon: "mail" }] },
    ],
  },
  map: {
    title: "See where the work lands.",
    sub: "Every file, sized by lines, coloured by edits.",
    repo: "company-os",
    stats: CODE_MAP.stats,
    files: CODE_MAP.files,
    hottest: CODE_MAP.hottest,
    legend: "edits in 60 days",
  },
  memory: {
    title: "Nothing learned without you.",
    sub: "New memories wait for review.",
    agent: "finance-agent",
    fact: "Acme pays invoices net-45, not net-30.",
    evidence: "Seen in 3 emails and 2 Stripe payments",
    publish: "Publish",
    reject: "Reject",
    done: "Published to company memory",
    // Company OS's Stripe account connector is read-only (balances and payment records).
    source: { image: "examples/inbox-launch/stripe-wordmark-white.svg", tile: "#533AFD", caption: "2 payments read" },
  },
  approval: {
    title: "Some calls are yours.",
    sub: "An agent can't approve its own work.",
    action: "Send 12 invoice reminders",
    rows: [["Requested by", "finance-agent"], ["Approver", "You"], ["Bound to", "sha256 9f2c…e41a"], ["Valid", "Once"]],
    approve: "Approve",
    decline: "Decline",
    done: "Approved · single-use grant issued",
  },
  quiet: { title: "Nothing needs you.", sub: "Suspiciously quiet. Questions and finished work land here.", image: "examples/inbox-launch/velora-mark-trim.png" },
  end: { image: "takes/keynote-morph/lake.jpg", tagline: "Agents do the work, you make the decisions.", url: null },
  bpm: 124,
};

/** Scene starts, in beats (beat 0 is t = 0). */
export const BEATS = {
  plates: 0,
  grid: 3,
  glitch: 9.2,
  headline: 10,
  second: 11.6,
  toast: 15,
  keys: 18,
  q2: 22.5,
  reply: 27,
  talk: 31,
  roster: 37,
  map: 43,
  memory: 49,
  approval: 55,
  quiet: 62,
  inbox: 63,
  end: 67,
  total: 74,
  drop: 10,
} as const;

export const beatSeconds = (bpm: number) => 60 / bpm;
export const durationSeconds = (bpm: number) => BEATS.total * beatSeconds(bpm);

/** Key moments inside scenes, in beats, shared by the film and the sound. */
export const MOMENTS = {
  chips: [3.6, 4.1, 4.6, 5.1],
  activity: [5.6, 6.2, 6.8, 7.4],
  q1Key: 19.6,
  q1Press: 20.6,
  q2Key: 24.1,
  q2Press: 25.1,
  replySpace: 27.7,
  replyType: 28.2,
  replyEnter: 30,
  talkKey: 31.5,
  talkType: 32.2,
  talkRelease: 34.9,
  rosterRows: 37.6,
  rosterGreen: 39.4,
  mapTiles: 43.4,
  mapHot: 45.4,
  memoryKey: 51.4,
  memoryPress: 52.4,
  approvalKey: 58.4,
  approvalPress: 59.4,
  cursorClick: 63,
  zoom: 65.4,
} as const;

/** Keystroke times (seconds) for a string typed from `start` at a steady, slightly human pace. */
export function typeTimes(text: string, start: number, cps = 20, seed = 5): number[] {
  let at = start;
  return Array.from(text, (ch, i) => {
    const t = at;
    const jitter = ((Math.sin((i + seed) * 12.9898) * 43758.5453) % 1 + 1) % 1;
    at += (1 / cps) * (0.7 + jitter * 0.6) * (ch === " " ? 1.4 : 1);
    return t;
  });
}

export type SfxEvent = { at: number; sound: string; gain: number };

export function sfxEvents(input: InboxLaunchInput): SfxEvent[] {
  const b = beatSeconds(input.bpm);
  const at = (beat: number) => beat * b;
  const events: SfxEvent[] = [];
  const add = (t: number, sound: string, gain = 0.5) => events.push({ at: t, sound, gain });
  [0, 1, 2].forEach((beat) => add(at(beat), "interface-sounds-click-003", 0.35));
  add(at(BEATS.grid), "house-whoosh", 0.3);
  MOMENTS.chips.forEach((beat) => add(at(beat), "house-pop", 0.24));
  MOMENTS.activity.forEach((beat, i) => typeTimes(input.activity[i], at(beat), 34).forEach((t, k) => k % 3 === 0 && add(t, `ui-audio-switch${1 + ((i * 11 + k) % 38)}`, 0.12)));
  add(at(BEATS.glitch), "interface-sounds-glitch-002", 0.4);
  add(at(BEATS.headline + 0.3), "interface-sounds-glass-004", 0.35);
  add(at(BEATS.second), "interface-sounds-glass-004", 0.35);
  add(at(BEATS.toast), "interface-sounds-maximize-003", 0.35);
  add(at(BEATS.toast + 0.8), "interface-sounds-question-001", 0.45);
  add(at(BEATS.keys), "house-whoosh", 0.3);
  [MOMENTS.q1Press, MOMENTS.q2Press, MOMENTS.replySpace, MOMENTS.replyEnter].forEach((beat) => add(at(beat), "ui-audio-click3", 0.6));
  [MOMENTS.q1Press, MOMENTS.q2Press].forEach((beat) => add(at(beat + 0.15), "interface-sounds-confirmation-002", 0.35));
  typeTimes(input.keys.reply.text, at(MOMENTS.replyType)).forEach((t, k) => k % 2 === 0 && add(t, `ui-audio-switch${1 + ((k * 7) % 38)}`, 0.18));
  add(at(BEATS.q2), "interface-sounds-open-002", 0.3);
  add(at(MOMENTS.replyEnter + 0.15), "interface-sounds-drop-001", 0.35);
  add(at(MOMENTS.talkKey), "ui-audio-click2", 0.55);
  add(at(MOMENTS.talkKey + 0.1), "interface-sounds-open-001", 0.3);
  add(at(MOMENTS.talkRelease), "interface-sounds-drop-002", 0.4);
  add(at(BEATS.roster), "house-whoosh", 0.3);
  const rows = input.roster.groups.reduce((n, g) => n + g.rows.length, 0);
  for (let i = 0; i < rows; i += 1) add(at(MOMENTS.rosterGreen + i * 0.4), "interface-sounds-tick-001", 0.22);
  add(at(BEATS.map), "house-whoosh", 0.3);
  add(at(MOMENTS.mapTiles), "house-swarm", 0.25);
  input.map.hottest.forEach((_, i) => add(at(MOMENTS.mapHot + i * 0.3), "interface-sounds-tick-002", 0.22));
  add(at(BEATS.memory), "interface-sounds-open-003", 0.3);
  add(at(MOMENTS.memoryPress), "ui-audio-click3", 0.6);
  add(at(MOMENTS.memoryPress + 0.15), "interface-sounds-confirmation-001", 0.4);
  add(at(BEATS.approval), "interface-sounds-minimize-004", 0.35);
  add(at(MOMENTS.approvalPress), "ui-audio-click3", 0.6);
  add(at(MOMENTS.approvalPress + 0.15), "interface-sounds-confirmation-003", 0.45);
  add(at(MOMENTS.cursorClick), "ui-audio-mouseclick1", 0.5);
  add(at(MOMENTS.cursorClick + 0.1), "interface-sounds-maximize-005", 0.3);
  add(at(BEATS.end), "interface-sounds-glass-004", 0.45);
  return events.sort((a, c) => a.at - c.at);
}

// Command launch: beats, copy and sound events. Plain TypeScript (no Remotion imports)
// so the film and the Node template spec share one timing source.
//
// A developer-tool launch told through a command bar (16:9, ~48 s): the problem in one
// highlighted line, the product introduced, a command typed, sources feeding a signal
// list, one post read closely, a scored table, the people to contact, what it keeps
// watching, the daily flow, the price against the old way, and the install command.

export type FeedRow = { name: string; role: string; text: string; tag: string };
export type Company = { name: string; initials: string; leads: number; signals: number; score: number };
export type CommandLaunchInput = {
  product: { name: string; glyph: string; color: string };
  hook: { line1: string; line2: string; highlight: string };
  intro: { kicker: string; line1: string; line2: string };
  command: { verb: string; audience: string; middle: string; phrase: string };
  sources: [string, string, string, string];
  feedTitle: string;
  feed: FeedRow[];
  post: { name: string; role: string; before: string; highlight: string; after: string; tags: [string, string, string] };
  summary: string;
  columns: [string, string, string, string];
  companies: Company[];
  peopleCommand: string;
  people: { name: string; role: string }[];
  monitors: { lead: string; topics: [string, string, string] };
  flow: [string, string, string];
  schedule: string;
  price: { old: string; now: string; unit: string };
  end: { tagline: string; install: string };
  colors: { accent: string; marker: string; token: string };
  bpm: number;
};

/** The example: a fictional product that finds buyers in public conversations (all names are made up). */
export const DEFAULT_INPUT: CommandLaunchInput = {
  product: { name: "Relay", glyph: "R", color: "#1f9d55" },
  hook: { line1: "Your buyers", line2: "are talking", highlight: "everywhere" },
  intro: { kicker: "Introducing", line1: "Relay", line2: "Buyer signals, every morning" },
  command: { verb: "Monitor", audience: "ops leads", middle: "who need", phrase: "a better scheduling tool" },
  sources: ["Forums", "Social", "Reviews", "Jobs"],
  feedTitle: "Signal feed",
  feed: [
    { name: "Grace Whitfield", role: "Head of Ops · Brightline", text: "Our scheduling tool breaks every Monday.", tag: "Pain" },
    { name: "Marcus Obi", role: "COO · Kestrel", text: "Anyone moved off their booking system?", tag: "Evaluating" },
    { name: "Lena Haddad", role: "Ops lead · Mapleworks", text: "Need something the whole team can use.", tag: "Need" },
    { name: "Priya Nair", role: "Operations · Ferngrove", text: "Looking for a demo this week.", tag: "Demo" },
    { name: "Tom Alvarez", role: "Founder · Quillpath", text: "Spreadsheets are not a schedule.", tag: "Pain" },
    { name: "Kevin Tran", role: "Ops manager · Harbor & Co", text: "What do you use for shift planning?", tag: "Evaluating" },
  ],
  post: { name: "Marcus Obi", role: "COO at Kestrel · 2h", before: "Honestly done with our booking system. We spend Mondays fixing double-bookings. ", highlight: "Is there a better scheduling tool", after: " that the whole team would actually use?", tags: ["Pricing pain", "Evaluating alternatives", "Wants a demo"] },
  summary: "1,240 posts read · 38 hot leads · 17 companies",
  columns: ["Company", "Hot leads", "Signals", "Score"],
  companies: [
    { name: "Kestrel", initials: "KE", leads: 4, signals: 6, score: 92 },
    { name: "Brightline", initials: "BR", leads: 3, signals: 5, score: 86 },
    { name: "Mapleworks", initials: "MA", leads: 3, signals: 4, score: 79 },
    { name: "Ferngrove", initials: "FE", leads: 2, signals: 4, score: 71 },
    { name: "Harbor & Co", initials: "HC", leads: 2, signals: 3, score: 64 },
    { name: "Quillpath", initials: "QU", leads: 2, signals: 2, score: 58 },
    { name: "Tallyfox", initials: "TA", leads: 1, signals: 2, score: 47 },
    { name: "Northwind", initials: "NO", leads: 1, signals: 1, score: 39 },
  ],
  peopleCommand: "Find decision makers",
  people: [{ name: "Marcus Obi", role: "COO" }, { name: "Ana Petrov", role: "VP Operations" }, { name: "Dan Kim", role: "Head of People" }],
  monitors: { lead: "Relay watches…", topics: ["Topic mentions", "Company news", "Job changes"] },
  flow: ["Signal monitor", "Hot leads", "Timely outreach"],
  schedule: "Scheduled · runs every day at 8:00 AM · next: Tue 9:00",
  price: { old: "LeadHub $199/mo", now: "$0.001", unit: "per signal" },
  end: { tagline: "Buyer signals, every morning", install: "npx relay init" },
  colors: { accent: "#1f9d55", marker: "#f4e56c", token: "#f7b955" },
  bpm: 100,
};

/** Scene starts, in beats (beat 0 is t = 0). */
export const BEATS = {
  hook: 0,
  highlight: 3.5,
  intro: 7,
  command: 13,
  radar: 19,
  post: 31,
  table: 38,
  pick: 45,
  people: 47,
  monitors: 54,
  flow: 62,
  price: 68,
  strike: 70,
  end: 73,
  total: 80,
  drop: 13,
} as const;

export const beatSeconds = (bpm: number) => 60 / bpm;
export const durationSeconds = (bpm: number) => BEATS.total * beatSeconds(bpm);

/** Keystroke times (seconds) for a string typed from `start` at a steady, slightly human pace. */
export function typeTimes(text: string, start: number, cps = 22, seed = 3): number[] {
  let at = start;
  return Array.from(text, (ch, i) => {
    const t = at;
    const jitter = ((Math.sin((i + seed) * 12.9898) * 43758.5453) % 1 + 1) % 1;
    at += (1 / cps) * (0.7 + jitter * 0.6) * (ch === " " ? 1.4 : 1);
    return t;
  });
}

export const commandText = (input: CommandLaunchInput) => `${input.command.verb} ${input.command.audience} ${input.command.middle} '${input.command.phrase}'`;

export type SfxEvent = { at: number; sound: string; gain: number };

export function sfxEvents(input: CommandLaunchInput): SfxEvent[] {
  const b = beatSeconds(input.bpm);
  const at = (beat: number) => beat * b;
  const events: SfxEvent[] = [];
  const add = (t: number, sound: string, gain = 0.5) => events.push({ at: t, sound, gain });
  add(at(BEATS.highlight), "house-whoosh", 0.3);
  add(at(BEATS.intro), "interface-sounds-glass-004", 0.4);
  typeTimes(commandText(input), at(BEATS.command) + 0.5).forEach((t, i) => i % 2 === 0 && add(t, `ui-audio-switch${1 + ((i * 7) % 38)}`, 0.22));
  add(at(BEATS.radar), "house-whoosh", 0.35);
  for (let i = 0; i < 6; i += 1) add(at(BEATS.radar + 4 + i * 1.2), "house-pop", 0.22);
  add(at(BEATS.post), "interface-sounds-open-002", 0.4);
  [33, 34.5, 36].forEach((beat) => add(at(beat), "interface-sounds-select-002", 0.35));
  add(at(BEATS.table), "house-whoosh", 0.3);
  add(at(BEATS.pick), "interface-sounds-confirmation-002", 0.45);
  add(at(BEATS.people), "interface-sounds-open-001", 0.35);
  [49, 50, 51].forEach((beat) => add(at(beat), "interface-sounds-tick-001", 0.3));
  add(at(BEATS.flow), "house-whoosh", 0.3);
  add(at(BEATS.strike), "interface-sounds-scratch-001", 0.4);
  add(at(BEATS.strike + 1), "interface-sounds-confirmation-003", 0.45);
  add(at(BEATS.end), "interface-sounds-glass-004", 0.45);
  return events.sort((a, c) => a.at - c.at);
}

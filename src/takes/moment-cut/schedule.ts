// Moment cut: beats, copy and sound events. Plain TypeScript (no Remotion imports) so
// the film and the Node template spec share one timing source.
//
// A relatable moment told in UI and reactions, cut on the beat (vertical, ~14 s):
// an app icon slams in, its limit card fills to 100% and the world goes dark, "hours
// later" captions punctuate reactions, a second app is no better, people post asking
// for help, and on the drop the payoff word slams in while the counters climb.

export type Reaction = { image: string | null; sticker: "stare" | "despair" | "cheer" };
export type Post = { name: string; handle: string; initials: string; text: string; time: string; stats: [string, string, string, string] };
export type MomentCutInput = {
  app: { name: string; glyph: string; color: string; icon: string | null };
  meter: { title: string; rows: { label: string; resets: string; from: number }[]; used: string; full: string };
  laterA: string;
  reactionA: Reaction;
  rival: { name: string; glyph: string; color: string; icon: string | null; title: string; row: string; remaining: string; resets: string };
  laterB: string;
  reactionB: Reaction;
  posts: [Post, Post];
  payoff: { word: string; available: string; history: string; item: string; action: string; counts: number[]; expires: string[] };
  /** The end card; name/glyph/color/icon default to the app's (set them when the payoff is a different brand). */
  outro: { line: string; name?: string; glyph?: string; color?: string; icon?: string | null };
  colors: { accent: string; alarm: string; good: string };
  bpm: number;
};

/** The example: a fictional design tool whose weekly limits run out (all names are made up). */
export const DEFAULT_INPUT: MomentCutInput = {
  app: { name: "Loomly", glyph: "✳", color: "#e8643c", icon: null },
  meter: {
    title: "Weekly limits",
    rows: [
      { label: "All projects", resets: "Resets Fri 3:00 PM", from: 0.66 },
      { label: "Exports", resets: "Resets Fri 3:00 PM", from: 0.66 },
    ],
    used: "used",
    full: "100% used",
  },
  laterA: "4 hours later",
  reactionA: { image: null, sticker: "stare" },
  rival: { name: "Orbit", glyph: "◎", color: "#1d1d1f", icon: null, title: "Usage limit", row: "Weekly usage", remaining: "0% remaining", resets: "Resets Sat 12:09 PM" },
  laterB: "6 hours later",
  reactionB: { image: null, sticker: "despair" },
  posts: [
    { name: "Maya Chen", handle: "@mayamakes", initials: "MC", text: "Hey Loomly, any chance you could reset my limits? Deadline tonight 🙏", time: "9:41 PM · Sep 18", stats: ["56", "12", "1.8K", "63K"] },
    { name: "Devon Ray", handle: "@devonray", initials: "DR", text: "loomly please reset\n\\(•_•)/\n  |  |\n  /  \\", time: "11:28 PM · Sep 18", stats: ["40", "96", "2.4K", "88K"] },
  ],
  payoff: { word: "Reset", available: "Available", history: "History", item: "Full reset", action: "Use reset", counts: [12, 24, 36, 48], expires: ["Expires Aug 30", "Expires Nov 23", "Expires Jan 17", "Expires Jun 14"] },
  outro: { line: "Limits reset. Keep making." },
  colors: { accent: "#2f6bff", alarm: "#e5484d", good: "#30a46c" },
  bpm: 120,
};

/** Where things happen, in beats (beat 0 is t = 0). */
export const BEATS = {
  icon: 0,
  card: 1,
  fillFrom: 1.5,
  full: 4,
  laterA: 5,
  reactA: 6,
  rival: 8,
  cardB: 9,
  laterB: 10,
  reactB: 10.5,
  post1: 12,
  post2: 14,
  drop: 16,
  counts: [16.5, 18, 20, 22],
  end: 24,
  total: 28,
} as const;

export const beatSeconds = (bpm: number) => 60 / bpm;
export const durationSeconds = (bpm: number) => BEATS.total * beatSeconds(bpm);

export type SfxEvent = { at: number; sound: string; gain: number };

export function sfxEvents(input: MomentCutInput): SfxEvent[] {
  const b = beatSeconds(input.bpm);
  const at = (beat: number) => beat * b;
  const events: SfxEvent[] = [];
  const add = (t: number, sound: string, gain = 0.5) => events.push({ at: t, sound, gain });
  add(at(BEATS.icon) + 0.02, "impact-sounds-impactpunch-heavy-001", 0.7);
  add(at(BEATS.card), "house-pop", 0.4);
  for (let i = 0; i < 6; i += 1) add(at(BEATS.fillFrom) + i * ((BEATS.full - BEATS.fillFrom) * b) / 6, `interface-sounds-tick-${["001", "002", "004"][i % 3]}`, 0.3);
  add(at(BEATS.full), "interface-sounds-error-003", 0.6);
  add(at(BEATS.full) + 0.02, "interface-sounds-glitch-002", 0.45);
  add(at(BEATS.laterA), "house-whoosh", 0.4);
  add(at(BEATS.reactA), "impact-sounds-impactsoft-heavy-001", 0.55);
  add(at(BEATS.rival), "impact-sounds-impactpunch-heavy-003", 0.65);
  add(at(BEATS.cardB), "house-pop", 0.35);
  add(at(BEATS.laterB), "house-whoosh", 0.4);
  add(at(BEATS.reactB), "impact-sounds-impactsoft-heavy-002", 0.5);
  add(at(BEATS.post1), "ui-audio-click2", 0.5);
  add(at(BEATS.post2), "ui-audio-click1", 0.5);
  add(at(BEATS.drop), "impact-sounds-impactpunch-heavy-002", 0.8);
  add(at(BEATS.drop) + 0.05, "interface-sounds-confirmation-003", 0.55);
  BEATS.counts.slice(1).forEach((beat, i) => add(at(beat), "interface-sounds-select-00" + (1 + (i % 4)), 0.45));
  add(at(BEATS.end), "interface-sounds-glass-004", 0.5);
  return events.sort((a, c) => a.at - c.at);
}

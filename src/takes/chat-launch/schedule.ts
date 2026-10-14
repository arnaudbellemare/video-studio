// Chat launch: beats, layout and sound events. Plain TypeScript (no Remotion
// imports) so the film and the Node template spec share one timing source.

export type Card = { name: string; description: string; price: string; rating?: string; image: string };
export type ChatLaunchInput = {
  product: { name: string; mark: string | null };
  request: [string, string, string];
  thinking: { label: string; object: "wok" | "orbit" };
  cards: Card[];
  /** Index (in `cards`) of the best match; the strip slides three cards onto it. */
  chosen: number;
  bestMatch: string;
  reply: { found: string; ask: string; primary: string; secondary: string; done: string };
  outro: { line1: string; line2: string; madeWith: string };
  colors: { accent: string; warm: string; send: string };
  bpm: number;
};

export const DEFAULT_INPUT: ChatLaunchInput = {
  product: { name: "Crave", mark: null },
  request: ["I'm really hungry, I don't know", "what I want but something", "spicy, crispy and filling"],
  thinking: { label: "Finding something for you…", object: "wok" },
  cards: [
    { name: "Fire Noodles", description: "Smoky chili oil, crispy shallots", price: "$14.50", rating: "4.9", image: "takes/chat-launch/fire-noodles.jpg" },
    { name: "Birria Tacos", description: "Three tacos, consommé to dip", price: "$13.00", rating: "4.8", image: "takes/chat-launch/birria-tacos.jpg" },
    { name: "Hot Chicken", description: "Nashville heat, pickles, soft bun", price: "$12.00", rating: "4.7", image: "takes/chat-launch/hot-chicken.jpg" },
    { name: "Buffalo Wings", description: "Ten wings, blue cheese dip", price: "$11.00", rating: "4.6", image: "takes/chat-launch/buffalo-wings.jpg" },
    { name: "Smash Burger", description: "Double patty, crispy edges", price: "$12.50", rating: "4.8", image: "takes/chat-launch/smash-burger.jpg" },
    { name: "Spicy Ramen", description: "Chili broth, soft egg, scallion", price: "$15.00", rating: "4.7", image: "takes/chat-launch/spicy-ramen.jpg" },
  ],
  chosen: 0,
  bestMatch: "Best match",
  reply: {
    found: "Found it. Fire Noodles from Wok & Fire, smoky, spicy and seriously filling.",
    ask: "Want me to order it for you?",
    primary: "Order now",
    secondary: "More options",
    done: "Ordered",
  },
  outro: { line1: "You were craving noodles.", line2: "Now it's on the way.", madeWith: "made with" },
  colors: { accent: "#cdf24f", warm: "#ff6a2a", send: "#2f6bff" },
  bpm: 130,
};

/** The film's beat map (in beats). The song's drop lands on DROP. */
export const BEATS = {
  total: 32,
  typeStart: 0.35,
  typeEnd: 5.4,
  send: 6,
  pullEnd: 7,
  wokFrom: 6.4,
  wokTo: 7.4,
  tosses: [8, 9, 10, 11],
  drop: 12,
  slideFrom: 13.5,
  slideTo: 15,
  lift: 15.25,
  shrink: 16,
  flyTo: 17,
  found: 17.2,
  ask: 18.2,
  pills: 19,
  click: 20,
  ordered: 20.75,
  grow: 21,
  grown: 22.5,
  labelOut: 23,
  line1: 23.5,
  line2: 25.5,
  routeFrom: 27,
  routeTo: 29,
  mark: 29.5,
  wordmark: 30,
} as const;

export const beatSeconds = (bpm: number) => 60 / bpm;
export const durationSeconds = (bpm: number) => BEATS.total * beatSeconds(bpm);

/** Keystroke times (seconds) for the three request lines typed across the ask phase. */
export function requestKeystrokes(input: ChatLaunchInput): number[][] {
  const b = beatSeconds(input.bpm);
  const text = input.request.join(" ");
  const start = BEATS.typeStart * b;
  const span = (BEATS.typeEnd - BEATS.typeStart) * b;
  // A human rhythm: longer after spaces and commas; normalized to fill the span.
  const weights = Array.from(text, (ch, i) => 1 + (ch === " " ? 0.8 : /[,.]/.test(ch) ? 1.6 : 0) + ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * 0.5);
  const total = weights.reduce((a, w) => a + w, 0);
  let at = start;
  const flat = weights.map((w) => { const t = at; at += (span * w) / total; return t; });
  const out: number[][] = [];
  let k = 0;
  for (const line of input.request) {
    out.push(flat.slice(k, k + line.length));
    k += line.length + 1;
  }
  return out;
}

export type SfxEvent = { at: number; sound: string; gain: number };

export function sfxEvents(input: ChatLaunchInput): SfxEvent[] {
  const b = beatSeconds(input.bpm);
  const at = (beat: number) => beat * b;
  const events: SfxEvent[] = [];
  const add = (t: number, sound: string, gain = 0.5) => events.push({ at: t, sound, gain });
  requestKeystrokes(input).flat().forEach((t, i) => add(t, `ui-audio-switch${1 + ((i * 11) % 38)}`, 0.28));
  add(at(BEATS.send), "ui-audio-click2", 0.6);
  add(at(BEATS.send) + 0.02, "house-pop", 0.45);
  add(at(BEATS.wokFrom), "house-whoosh", 0.3);
  BEATS.tosses.forEach((beat, i) => add(at(beat), input.thinking.object === "wok" ? `impact-sounds-impactsoft-medium-00${i % 5}` : `interface-sounds-pluck-00${1 + (i % 2)}`, 0.5));
  add(at(BEATS.drop), "impact-sounds-impactpunch-heavy-001", 0.75);
  add(at(BEATS.drop) + 0.12, "house-whoosh", 0.45);
  add(at(BEATS.slideFrom), "house-whoosh", 0.35);
  add(at(BEATS.lift), "interface-sounds-select-004", 0.5);
  add(at(BEATS.shrink), "house-whoosh", 0.3);
  add(at(BEATS.flyTo), "house-pop", 0.35);
  add(at(BEATS.pills), "house-pop", 0.35);
  add(at(BEATS.pills) + b * 0.25, "house-pop", 0.3);
  add(at(BEATS.click), "ui-audio-click1", 0.65);
  add(at(BEATS.ordered), "interface-sounds-confirmation-003", 0.55);
  add(at(BEATS.grow), "house-whoosh", 0.55);
  add(at(BEATS.routeTo), "interface-sounds-drop-003", 0.4);
  add(at(BEATS.mark), "interface-sounds-glass-004", 0.5);
  return events.sort((a, c) => a.at - c.at);
}

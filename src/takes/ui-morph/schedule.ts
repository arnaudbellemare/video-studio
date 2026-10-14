// UI morph loop: the state library, the beat schedule and the sound events.
// Plain TypeScript (no Remotion imports) so the film and the Node template spec
// share one source of truth for timing.

export const STATE_IDS = ["button", "loader", "check", "island", "player", "slider", "toggle", "tabs", "chart", "command", "toast"] as const;
export type StateId = (typeof STATE_IDS)[number];

/** Beats each state holds (120 BPM: two per second). The canonical order sums to 28 (7 bars). */
export const STATE_BEATS: Record<StateId, number> = { button: 2, loader: 2, check: 1, island: 2, player: 5, slider: 3, toggle: 2, tabs: 3, chart: 3, command: 3, toast: 2 };

export type Geometry = { w: number; h: number; r: number; bg: string };
export const INK = "#0e0e10";
export const PAPER = "#ffffff";
export const CANVAS = "#eeede9";
export const OFF = "#cfccc4";

export function geometry(id: StateId, accent: string | null): Geometry {
  switch (id) {
    case "button": return { w: 380, h: 112, r: 56, bg: INK };
    case "loader": return { w: 112, h: 112, r: 56, bg: INK };
    case "check": return { w: 112, h: 112, r: 56, bg: accent ?? INK };
    case "island": return { w: 580, h: 112, r: 56, bg: INK };
    case "player": return { w: 780, h: 272, r: 56, bg: INK };
    case "slider": return { w: 760, h: 96, r: 48, bg: PAPER };
    case "toggle": return { w: 236, h: 132, r: 66, bg: OFF };
    case "tabs": return { w: 800, h: 112, r: 56, bg: PAPER };
    case "chart": return { w: 860, h: 580, r: 44, bg: PAPER };
    case "command": return { w: 780, h: 480, r: 36, bg: INK };
    case "toast": return { w: 640, h: 104, r: 52, bg: INK };
  }
}

export type UIMorphCopy = {
  button: string;
  island: { label: string; value: string };
  player: { title: string; artist: string };
  tabs: string[];
  chart: { title: string; value: string; points: number[]; tooltip: string };
  command: { query: string; items: string[] };
  toast: string;
};

export const DEFAULT_COPY: UIMorphCopy = {
  button: "Get started",
  island: { label: "Payment received", value: "$24" },
  player: { title: "Late Night Drive", artist: "Aurora Lane" },
  tabs: ["Overview", "Activity", "Reports", "Team"],
  chart: { title: "Weekly visitors", value: "12,480", points: [32, 41, 38, 52, 49, 63, 71, 68, 84], tooltip: "Thu · 2,140" },
  command: { query: "rep", items: ["Reports", "Reply to Anna", "Replace logo", "Settings", "New project", "Invite team"] },
  toast: "Saved to Projects",
};

export type UIMorphInput = { states: StateId[]; copy: UIMorphCopy; accent: string | null; bpm: number };
export const DEFAULT_INPUT: UIMorphInput = { states: [...STATE_IDS], copy: DEFAULT_COPY, accent: null, bpm: 120 };

export type Slot = { id: StateId; index: number; start: number; beats: number; end: number };
export type Schedule = { beat: number; states: Slot[]; total: number; totalBeats: number; returnAt: number };

/** Lay the states on the beat grid; the last state stretches to a whole bar; the loop returns one beat before the end. */
export function schedule(input: UIMorphInput): Schedule {
  const beat = 60 / input.bpm;
  const beatsEach = input.states.map((id) => STATE_BEATS[id]);
  const sum = beatsEach.reduce((a, b) => a + b, 0);
  const totalBeats = Math.ceil(sum / 4) * 4;
  beatsEach[beatsEach.length - 1] += totalBeats - sum;
  let at = 0;
  const states = input.states.map((id, index) => {
    const slot = { id, index, start: at * beat, beats: beatsEach[index], end: (at + beatsEach[index]) * beat };
    at += beatsEach[index];
    return slot;
  });
  const total = totalBeats * beat;
  return { beat, states, total, totalBeats, returnAt: total - beat };
}

/** Characters typed into the command palette, and when (local seconds from the state start). */
export function commandKeystrokes(query: string, beat: number): number[] {
  const start = beat * 0.55;
  const span = beat * 1.2;
  return Array.from(query, (_, i) => start + (span * i) / Math.max(1, query.length));
}

export type SfxEvent = { at: number; sound: string; gain: number };

/** One sound per event, on the moment it belongs to (seconds from film start). */
export function sfxEvents(input: UIMorphInput): SfxEvent[] {
  const s = schedule(input);
  const events: SfxEvent[] = [];
  const add = (at: number, sound: string, gain = 0.55) => events.push({ at, sound, gain });
  const grows = (a: StateId, b: StateId) => { const ga = geometry(a, null), gb = geometry(b, null); return gb.w * gb.h > ga.w * ga.h; };
  s.states.forEach((slot, i) => {
    const b = s.beat;
    const prev = s.states[(i - 1 + s.states.length) % s.states.length];
    if (i > 0) add(slot.start, grows(prev.id, slot.id) ? "interface-sounds-maximize-003" : "interface-sounds-minimize-003", 0.35);
    switch (slot.id) {
      case "button": add(slot.end, "ui-audio-click3", 0.7); break;
      case "loader": add(slot.start + b * 0.5, "interface-sounds-tick-001", 0.3); add(slot.start + b * 1.5, "interface-sounds-tick-002", 0.3); break;
      case "check": add(slot.start + 0.05, "interface-sounds-confirmation-001", 0.6); break;
      case "island": add(slot.start + b * 0.2, "interface-sounds-pluck-001", 0.35); break;
      case "player": add(slot.start + b, "ui-audio-click1", 0.65); add(slot.start + b * 2, "ui-audio-mouseclick1", 0.55); add(slot.start + b * 4, "ui-audio-mouserelease1", 0.5); break;
      case "slider": add(slot.start + b * 0.5, "ui-audio-mouseclick1", 0.55); add(slot.start + b * 2.25, "ui-audio-mouserelease1", 0.5); add(slot.start + b * 2.3, "interface-sounds-drop-002", 0.35); break;
      case "toggle": add(slot.start + b, "interface-sounds-toggle-002", 0.65); break;
      case "tabs": add(slot.start + b, "interface-sounds-select-002", 0.55); add(slot.start + b * 2, "interface-sounds-select-003", 0.55); break;
      case "chart": add(slot.start + b * 0.2, "interface-sounds-scroll-002", 0.35); add(slot.start + b * 2, "ui-audio-rollover2", 0.5); break;
      case "command":
        commandKeystrokes(input.copy.command.query, b).forEach((at, k) => add(slot.start + at, `ui-audio-switch${1 + (k * 7) % 38}`, 0.4));
        add(slot.start + b * 2.5, "interface-sounds-confirmation-002", 0.55);
        break;
      case "toast": add(slot.start + 0.04, "interface-sounds-glass-002", 0.45); break;
    }
  });
  add(s.returnAt, "interface-sounds-minimize-005", 0.3);
  return events.sort((a, b) => a.at - b.at);
}

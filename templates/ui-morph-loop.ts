// UI morph loop (continuous take): one shape becomes 4 to 11 UI states on the
// beat, driven by a cursor, and loops seamlessly. 2D, warm-gray canvas, black
// and white components, one optional accent colour, Geist.
import path from "node:path";
import { z } from "zod";
import { settings } from "../pipeline/env.ts";
import { DEFAULT_COPY, DEFAULT_INPUT, schedule, sfxEvents, STATE_BEATS, STATE_IDS, type UIMorphInput } from "../src/takes/ui-morph/schedule.ts";
import type { TemplateSpec } from "./types.ts";
import { text } from "./common.ts";

const SHOWS: Record<(typeof STATE_IDS)[number], string> = {
  button: "A black pill button (copy.button); the cursor clicks it on the beat.",
  loader: "The button shrinks into a circle with a spinning arc.",
  check: "The circle fills (accent) and a check draws itself.",
  island: "A dynamic-island pill with an icon, a label and a value (copy.island).",
  player: "A music player (copy.player): play morphs into pause, then the cursor scrubs the progress bar.",
  slider: "A volume slider dragged to max and past it: the element stretches and springs back.",
  toggle: "A toggle flips on the beat; its knob stretches as it travels.",
  tabs: "Four tabs (copy.tabs) with a liquid indicator that stretches between clicks.",
  chart: "A card with a value and a line chart that draws itself; hovering shows a tooltip (copy.chart).",
  command: "A ⌘K palette: the query types in with key sounds and filters the list (copy.command); enter selects.",
  toast: "A toast (copy.toast) with a check, then the shape returns to the first state: the loop.",
};

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a colour like #2f6bff");
const Input = z.object({
  states: z.array(z.enum(STATE_IDS)).min(4).max(11).refine((a) => new Set(a).size === a.length, "each state at most once").default([...STATE_IDS])
    .describe(`States in order; the last returns into the first so the film loops. Beats each: ${JSON.stringify(STATE_BEATS)}.`),
  copy: z.object({
    button: text(18),
    island: z.object({ label: text(22), value: text(10) }),
    player: z.object({ title: text(22), artist: text(24) }),
    tabs: z.array(text(11)).length(4),
    chart: z.object({ title: text(26), value: text(12), points: z.array(z.number().finite()).min(5).max(12), tooltip: text(20) }),
    command: z.object({ query: z.string().min(1).max(14), items: z.array(text(26)).min(3).max(7) }),
    toast: text(26),
  }).partial().default({}),
  accent: hex.nullable().default(null).describe("One accent colour for the check, icons and chart line; null keeps it pure black and white."),
  bpm: z.number().min(90).max(150).default(120).describe("Tempo of the generated track (ignored when a track is uploaded: its own tempo is used)."),
  music: z.union([
    z.object({ source: z.literal("generated") }),
    z.object({ source: z.literal("upload"), url: z.string().url().startsWith("https://").describe("A track you have the rights to; its beat grid is detected.") }),
    z.object({ source: z.literal("none") }),
  ]).default({ source: "generated" }),
  sound: z.boolean().default(true).describe("A real sound effect (Kenney CC0) on every UI event."),
  motionBlur: z.number().int().min(1).max(12).default(8).describe("Subframes rendered and blended per frame (motion blur); 8 is film-like, 1 turns blur off (8x faster)."),
});
type UIMorphLoopInput = z.infer<typeof Input>;

const takeOf = (input: UIMorphLoopInput, bpm: number): UIMorphInput => ({
  states: input.states,
  copy: { ...DEFAULT_COPY, ...input.copy },
  accent: input.accent,
  bpm,
});

export const template: TemplateSpec<UIMorphLoopInput> = {
  id: "ui-morph-loop",
  name: "UI morph loop",
  summary: "A ~14 s seamless loop in the Dribbble motion style: one black-and-white shape morphs through UI states (button, loader, check, island, player, slider, toggle, tabs, chart, ⌘K, toast) on the beat, driven by a cursor, with a real sound on every event. Square 1440×1440, 60 fps, motion blur.",
  scenes: STATE_IDS.map((id) => ({ id, shows: SHOWS[id] })),
  compositionId: "ui-morph-loop",
  film: "take-ui-morph",
  width: 1440,
  height: 1440,
  fps: 60,
  approxSeconds: schedule(DEFAULT_INPUT).total,
  input: Input as unknown as z.ZodType<UIMorphLoopInput>,
  example: { states: [...STATE_IDS], copy: DEFAULT_COPY, accent: null, bpm: 120, music: { source: "generated" }, sound: true, motionBlur: 8 },
  plan(input) {
    const planned = schedule(takeOf(input, input.bpm));
    return {
      voice: null,
      music: input.music.source === "upload"
        ? { source: "upload", url: input.music.url, beats: planned.totalBeats, dropBeat: null }
        : input.music.source === "none"
          ? { source: "none", bpm: input.bpm }
          : { source: "generated", bpm: input.bpm, beats: planned.totalBeats, dropBeat: 0, tail: 0.5 },
      sound: (_timeline, beat) => {
        const bpm = beat?.bpm ?? input.bpm;
        const take = takeOf(input, bpm);
        const total = schedule(take).total;
        const events = input.sound ? sfxEvents(take) : [];
        if (!events.length && !beat?.trackPath) return [];
        const config = { duration: total, sfxDir: path.join(settings().root, "assets/sfx"), music: beat?.trackPath ? { path: beat.trackPath, offset: beat.offset, gain: 0.6 } : null, events };
        return [{ name: "soundtrack", script: "mix_take.py", args: [JSON.stringify(config)], loudnorm: { I: -14, TP: -1, LRA: 11 } }];
      },
      props: (beat) => ({ take: takeOf(input, beat?.bpm ?? input.bpm), motionBlur: input.motionBlur }),
      subframes: input.motionBlur,
      posterFrame: (_timeline, duration) => Math.round(duration * 0.78),
    };
  },
};

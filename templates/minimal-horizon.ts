// Minimal horizon (film V15): a ~37 s music-led film with no voice. Every shot is
// a horizon (the rim of a paper, clay, dot, ring or ink material drawn in code)
// with one serif phrase resting on it; the phrase is handed from horizon to
// horizon. Warm ivory, ink and one clay accent.
import { z } from "zod";
import { V15_DEFAULT_SLOTS, V15_SHOT_FRAMES, type V15ShotId } from "../src/films/v15/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { text } from "./common.ts";

const FPS = 30;
const ids = Object.keys(V15_SHOT_FRAMES) as V15ShotId[];
const STARTS = Object.fromEntries(ids.map((id, i) => [id, ids.slice(0, i).reduce((sum, before) => sum + V15_SHOT_FRAMES[before], 0)])) as Record<V15ShotId, number>;
const DURATION_FRAMES = ids.reduce((sum, id) => sum + V15_SHOT_FRAMES[id], 0);
/** Seconds at which a shot starts, as the score is cued. */
const at = (id: V15ShotId) => +(STARTS[id] / FPS).toFixed(3);

const Slots = z.object({
  brand: text(14).describe("Product name on the reveal and the end card."),
  tagline: text(50).describe("Line under the brand on the end card."),
  phrases: z.object({
    company: text(26),
    knows: text(26),
    person: text(26),
    scattered: text(26),
    across: text(40),
    turn: text(36),
    picture: text(40),
    owned: text(30),
    recorded: text(30),
    yours: text(30),
    theres: text(14),
    better: text(20),
    run: text(24),
  }).partial().describe("One serif phrase per shot; a phrase given by name replaces that one only."),
  request: z.object({ label: text(30), title: text(32), ownerInitials: text(3), owner: text(24), due: text(16) }),
  ticks: z.array(z.object({ time: text(8), label: text(20) })).length(4),
  approve: z.object({ button: text(10), done: text(12) }),
}).partial();

const Input = z.object({
  slots: Slots.default({}).describe("On-screen copy; omitted keys keep the example copy."),
  music: z.boolean().default(true).describe("The score with a pluck on each cut, and the transition effects."),
});
type MinimalHorizonInput = z.infer<typeof Input>;

export const template: TemplateSpec<MinimalHorizonInput> = {
  id: "minimal-horizon",
  name: "Minimal horizon",
  summary: "A ~37 s music-led film with no voice: every shot is a horizon of paper, clay, dots, growth rings or ink with one serif phrase resting on it, handed from shot to shot. The paper horizon shatters and reassembles, a card settles on the rim, a clay dot lights timestamps, a pill is pressed; ends on a glow end card.",
  scenes: [
    { id: "open", shows: "Dark: a horizon glow rises." },
    { id: "company", shows: "A paper horizon rises with the first phrase (slots.phrases.company, knows, person over three cuts)." },
    { id: "scattered", shows: "The paper horizon shatters into shards under slots.phrases.scattered; line icons draw on the rim under slots.phrases.across." },
    { id: "turn", shows: "In the dark, scattered dots converge on a clay point under slots.phrases.turn." },
    { id: "reveal", shows: "The glow reveals slots.brand." },
    { id: "picture", shows: "A clay iris wipes in; the shards fly back into a clay arc under slots.phrases.picture." },
    { id: "owned", shows: "A request card (slots.request) settles onto the rim under slots.phrases.owned." },
    { id: "recorded", shows: "A clay dot travels the rim and lights four timestamped ticks (slots.ticks) under slots.phrases.recorded." },
    { id: "yours", shows: "A cursor presses a clay pill (slots.approve) that ripples into its done state, under slots.phrases.yours." },
    { id: "close", shows: "Fast cuts of slots.phrases.theres, better and run." },
    { id: "end", shows: "Glow end card: slots.brand with slots.tagline." },
  ],
  compositionId: "minimal-horizon",
  film: "v15",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: +(DURATION_FRAMES / FPS).toFixed(1),
  input: Input as unknown as z.ZodType<MinimalHorizonInput>,
  example: { slots: V15_DEFAULT_SLOTS, music: true },
  plan(input) {
    return {
      voice: null,
      sound: () => {
        if (!input.music) return [];
        const total = +(DURATION_FRAMES / FPS + 0.07).toFixed(2);
        const plucks = (["company", "knows", "person", "scattered", "across", "theres", "better", "run"] as const).map(at);
        return [{
          name: "music",
          script: "generate-company-os-v8-music.py",
          args: [total, JSON.stringify(plucks), at("turn"), at("reveal"), at("picture"), at("theres"), at("end")],
          loudnorm: { I: -18, TP: -2, LRA: 9 },
        }];
      },
      props: { slots: input.slots },
      posterFrame: () => STARTS.end + 60,
    };
  },
};

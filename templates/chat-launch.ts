// Chat launch (continuous take): an assistant-style product film. A request is
// typed and sent, the app thinks on the beat, results burst in on the drop, the
// best match lands in the chat, the user orders, and the button becomes the page
// for the outro and the brand mark. 1920×1080, 60 fps, motion blur, real SFX.
import path from "node:path";
import { z } from "zod";
import { settings } from "../pipeline/env.ts";
import { BEATS, DEFAULT_INPUT, durationSeconds, sfxEvents, type ChatLaunchInput } from "../src/takes/chat-launch/schedule.ts";
import type { TemplateSpec } from "./types.ts";
import { text } from "./common.ts";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a colour like #cdf24f");
const image = z.string().refine((v) => /^https:\/\//.test(v) || /^takes\/[a-z0-9\-/]+\.(jpg|jpeg|png)$/.test(v), "an https image URL (or a bundled example path)");
const card = z.object({ name: text(18), description: text(34), price: text(9), rating: text(4).optional().describe("Shown with a star; omit for non-rated items."), image });

const Input = z.object({
  product: z.object({ name: text(12).describe("The product name: the wordmark on the end card and the app title."), mark: image.nullable().default(null).describe("Brand mark image; null draws the name's initial in a circle.") }).partial().default({}),
  request: z.tuple([text(32), text(32), text(32)]).optional().describe("The request, on three fixed lines (so the camera never chases a wrapping cursor)."),
  thinking: z.object({ label: text(34), object: z.enum(["wok", "orbit"]).describe("wok tosses ingredients (food); orbit spins dots (anything else).") }).partial().default({}),
  cards: z.array(card).min(4).max(8).optional().describe("Result cards with photos; 6 is ideal."),
  chosen: z.number().int().min(0).max(7).default(0).describe("Index of the best match in `cards`."),
  bestMatch: text(14).optional(),
  reply: z.object({ found: text(110), ask: text(40), primary: text(12), secondary: text(16), done: text(12) }).partial().default({}),
  outro: z.object({ line1: text(26), line2: text(26), madeWith: text(16) }).partial().default({}),
  colors: z.object({ accent: hex, warm: hex, send: hex }).partial().default({}),
  bpm: z.number().min(110).max(150).default(130),
  music: z.union([
    z.object({ source: z.literal("generated") }),
    z.object({ source: z.literal("upload"), url: z.string().url().startsWith("https://").describe("A track you have the rights to; its drop is detected and placed on beat 12.") }),
    z.object({ source: z.literal("none") }),
  ]).default({ source: "generated" }),
  sound: z.boolean().default(true),
  motionBlur: z.number().int().min(1).max(12).default(8),
}).refine((v) => v.chosen < (v.cards?.length ?? DEFAULT_INPUT.cards.length), { path: ["chosen"], message: "chosen must index into cards" });
type Input = z.infer<typeof Input>;

const takeOf = (input: Input, bpm: number): ChatLaunchInput => ({
  product: { ...DEFAULT_INPUT.product, ...input.product },
  request: input.request ?? DEFAULT_INPUT.request,
  thinking: { ...DEFAULT_INPUT.thinking, ...input.thinking },
  cards: input.cards ?? DEFAULT_INPUT.cards,
  chosen: input.chosen,
  bestMatch: input.bestMatch ?? DEFAULT_INPUT.bestMatch,
  reply: { ...DEFAULT_INPUT.reply, ...input.reply },
  outro: { ...DEFAULT_INPUT.outro, ...input.outro },
  colors: { ...DEFAULT_INPUT.colors, ...input.colors },
  bpm,
});

export const template: TemplateSpec<Input> = {
  id: "chat-launch",
  name: "Chat launch",
  summary: "A 15 s one-take launch film for an assistant-style product: a request types into a glowing composer, the send button becomes a wok (or orbit) that thinks on the beat, results burst in on the drop, the best match lands in the chat, the user orders, and the button grows into the outro and brand mark. 2D, warm white, 60 fps, real SFX.",
  scenes: [
    { id: "ask", shows: "Beats 0-6: close on the glowing composer; the request types on three lines." },
    { id: "send", shows: "Beat 6: send; lime ripples out of the button into the chat bubble and the phone grows around it." },
    { id: "think", shows: "Beats 6-12: the send button becomes a wok (or orbit) that tosses on beats 8-11 under the thinking label." },
    { id: "drop", shows: "Beat 12: a lime flood; result cards burst in, the strip slides onto the chosen card, which lifts with the best-match pill." },
    { id: "chat", shows: "Beats 16-21: the lime shrinks back into the bubble, the chosen card lands in the chat, the reply rises, two pills; Order now is clicked, spins, confirms." },
    { id: "outro", shows: "Beats 21-32: the button grows into the page; two lines rise; a courier dot rides a route to a pin that becomes the brand mark; the wordmark wipes out." },
  ],
  compositionId: "chat-launch",
  film: "take-chat-launch",
  width: 1920,
  height: 1080,
  fps: 60,
  approxSeconds: durationSeconds(DEFAULT_INPUT.bpm),
  input: Input as unknown as z.ZodType<Input>,
  example: {
    product: DEFAULT_INPUT.product, request: DEFAULT_INPUT.request, thinking: DEFAULT_INPUT.thinking, cards: DEFAULT_INPUT.cards, chosen: 0, bestMatch: DEFAULT_INPUT.bestMatch,
    reply: DEFAULT_INPUT.reply, outro: DEFAULT_INPUT.outro, colors: DEFAULT_INPUT.colors, bpm: 130, music: { source: "generated" }, sound: true, motionBlur: 8,
  },
  plan(input) {
    return {
      voice: null,
      music: input.music.source === "upload"
        ? { source: "upload", url: input.music.url, beats: BEATS.total, dropBeat: BEATS.drop }
        : input.music.source === "none"
          ? { source: "none", bpm: input.bpm }
          : { source: "generated", bpm: input.bpm, beats: BEATS.total, dropBeat: BEATS.drop, tail: 1.5 },
      sound: (_timeline, beat) => {
        const take = takeOf(input, beat?.bpm ?? input.bpm);
        const events = input.sound ? sfxEvents(take) : [];
        if (!events.length && !beat?.trackPath) return [];
        const config = { duration: durationSeconds(take.bpm), sfxDir: path.join(settings().root, "assets/sfx"), music: beat?.trackPath ? { path: beat.trackPath, offset: beat.offset, gain: 0.62 } : null, events };
        return [{ name: "soundtrack", script: "mix_take.py", args: [JSON.stringify(config)], loudnorm: { I: -14, TP: -1, LRA: 11 } }];
      },
      props: (beat) => ({ take: takeOf(input, beat?.bpm ?? input.bpm), motionBlur: input.motionBlur }),
      subframes: input.motionBlur,
      posterFrame: (_timeline, duration) => Math.round(duration * 0.47),
    };
  },
};

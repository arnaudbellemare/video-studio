// Moment cut (continuous take, vertical): a relatable moment told in product UI and
// reactions, cut on the beat. An app icon slams in, its limit card fills to 100% and
// the world goes dark, "hours later" captions punctuate reactions, a second app is no
// better, people post asking for help, and on the drop the payoff word slams in while
// the counters climb. 1080x1920 for Reels/Stories/TikTok, 60 fps, real SFX.
import path from "node:path";
import { z } from "zod";
import { settings } from "../pipeline/env.ts";
import { BEATS, DEFAULT_INPUT, durationSeconds, sfxEvents, type MomentCutInput } from "../src/takes/moment-cut/schedule.ts";
import type { TemplateSpec } from "./types.ts";
import { hex, mediaUrl, text } from "./common.ts";

const image = mediaUrl.nullable().describe("An image (https URL or media:<id> from the library); null uses the drawn default.");
const reaction = z.object({
  image: image.default(null).describe("Your reaction image (a meme, a photo you have the rights to, a screenshot); null draws a sticker."),
  sticker: z.enum(["stare", "despair", "cheer"]).default("stare").describe("The drawn sticker used when there is no image."),
}).partial();
const app = z.object({ name: text(16), glyph: text(2).describe("One character drawn on the icon when there is no icon image."), color: hex, icon: image }).partial();
const post = z.object({ name: text(20), handle: text(18), initials: text(3), text: text(110).describe("The post; line breaks allowed (a multi-line post is drawn in a monospace face, for ASCII art)."), time: text(22), stats: z.tuple([text(6), text(6), text(6), text(6)]).describe("Replies, reposts, likes, views.") });

const Input = z.object({
  app: app.default({}).describe("Your product: its icon slams in first and returns on the end card."),
  meter: z.object({
    title: text(24),
    rows: z.array(z.object({ label: text(20), resets: text(26), from: z.number().min(0).max(0.95).describe("Where the bar starts (0..1); it fills to 100%.") })).min(1).max(3),
    used: text(8).describe("Word after the percentage while filling, e.g. \"used\"."),
    full: text(14).describe("Shown at 100%, e.g. \"100% used\"."),
  }).partial().default({}).describe("The limit card that fills up (the problem)."),
  laterA: text(22).optional().describe("The first time-skip caption, e.g. \"4 hours later\"."),
  reactionA: reaction.default({}),
  rival: app.extend({ title: text(24), row: text(24), remaining: text(16), resets: text(26) }).partial().default({}).describe("The other option people try, and its card (no better)."),
  laterB: text(22).optional(),
  reactionB: reaction.default({}),
  posts: z.tuple([post, post]).optional().describe("Two posts asking for help."),
  payoff: z.object({
    word: text(12).describe("The payoff word that slams in on the drop, e.g. \"Reset\"."),
    available: text(12), history: text(12), item: text(20), action: text(14),
    counts: z.array(z.number().int().min(0).max(99999)).length(4).describe("The counter climbing on the four cards."),
    expires: z.array(text(22)).length(4),
  }).partial().default({}),
  outro: z.object({ line: text(40), name: text(20), glyph: text(2), color: hex, icon: image }).partial().default({}).describe("The end card: one line, and (optionally) a different brand than the app, when the payoff is your product."),
  colors: z.object({ accent: hex, alarm: hex, good: hex }).partial().default({}),
  bpm: z.number().min(100).max(140).default(120),
  music: z.union([
    z.object({ source: z.literal("generated") }),
    z.object({ source: z.literal("upload"), url: z.string().url().startsWith("https://").describe("A track you have the rights to; its drop is detected and placed on the payoff (beat 16).") }),
    z.object({ source: z.literal("none") }),
  ]).default({ source: "generated" }),
  sound: z.boolean().default(true),
  motionBlur: z.number().int().min(1).max(12).default(6),
});
type Input = z.infer<typeof Input>;

const takeOf = (input: Input, bpm: number): MomentCutInput => ({
  app: { ...DEFAULT_INPUT.app, ...input.app },
  meter: { ...DEFAULT_INPUT.meter, ...input.meter },
  laterA: input.laterA ?? DEFAULT_INPUT.laterA,
  reactionA: { ...DEFAULT_INPUT.reactionA, ...input.reactionA },
  rival: { ...DEFAULT_INPUT.rival, ...input.rival },
  laterB: input.laterB ?? DEFAULT_INPUT.laterB,
  reactionB: { ...DEFAULT_INPUT.reactionB, ...input.reactionB },
  posts: input.posts ?? DEFAULT_INPUT.posts,
  payoff: { ...DEFAULT_INPUT.payoff, ...input.payoff },
  outro: { ...DEFAULT_INPUT.outro, ...input.outro },
  colors: { ...DEFAULT_INPUT.colors, ...input.colors },
  bpm,
});

export const template: TemplateSpec<Input> = {
  id: "moment-cut",
  name: "Moment cut",
  summary: "A ~14 s vertical meme-style edit cut on the beat: your app's limit card fills up and the world goes dark, \"hours later\" captions and reactions, the alternative is no better, people post for help, then the payoff word slams in on the drop while the counters climb. For relatable launch moments on Reels, TikTok and Shorts.",
  scenes: [
    { id: "icon", shows: "Beat 0: the app icon slams in; beat 1 it lifts and the limit card rises under it.", fields: ["app"] },
    { id: "limit", shows: "Beats 1.5-4: the bars fill; at 100% the world flips dark and the card turns red.", fields: ["meter"] },
    { id: "laterA", shows: "Beat 5: the first time-skip caption; beat 6 the first reaction.", fields: ["laterA", "reactionA"] },
    { id: "rival", shows: "Beat 8: the other app slams in; its card shows it is no better; beat 10 the second caption and reaction.", fields: ["rival", "laterB", "reactionB"] },
    { id: "posts", shows: "Beats 12 and 14: two posts asking for help, tilted in from the right.", fields: ["posts"] },
    { id: "payoff", shows: "Beat 16 (the drop): the payoff word slams in; four counter cards climb, one every other beat.", fields: ["payoff"] },
    { id: "end", shows: "Beat 24: the icon, name and one line.", fields: ["outro", "app"] },
  ],
  compositionId: "moment-cut",
  film: "take-moment-cut",
  width: 1080,
  height: 1920,
  fps: 60,
  approxSeconds: durationSeconds(DEFAULT_INPUT.bpm),
  input: Input as unknown as z.ZodType<Input>,
  example: {
    app: DEFAULT_INPUT.app, meter: DEFAULT_INPUT.meter, laterA: DEFAULT_INPUT.laterA, reactionA: DEFAULT_INPUT.reactionA, rival: DEFAULT_INPUT.rival,
    laterB: DEFAULT_INPUT.laterB, reactionB: DEFAULT_INPUT.reactionB, posts: DEFAULT_INPUT.posts, payoff: DEFAULT_INPUT.payoff, outro: DEFAULT_INPUT.outro,
    colors: DEFAULT_INPUT.colors, bpm: 120, music: { source: "generated" }, sound: true, motionBlur: 6,
  },
  plan(input) {
    return {
      voice: null,
      music: input.music.source === "upload"
        ? { source: "upload", url: input.music.url, beats: BEATS.total, dropBeat: BEATS.drop }
        : input.music.source === "none"
          ? { source: "none", bpm: input.bpm }
          : { source: "generated", bpm: input.bpm, beats: BEATS.total, dropBeat: BEATS.drop, tail: 1.2 },
      sound: (_timeline, beat) => {
        const take = takeOf(input, beat?.bpm ?? input.bpm);
        const events = input.sound ? sfxEvents(take) : [];
        if (!events.length && !beat?.trackPath) return [];
        const config = { duration: durationSeconds(take.bpm), sfxDir: path.join(settings().root, "assets/sfx"), music: beat?.trackPath ? { path: beat.trackPath, offset: beat.offset, gain: 0.62 } : null, events };
        return [{ name: "soundtrack", script: "mix_take.py", args: [JSON.stringify(config)], loudnorm: { I: -14, TP: -1, LRA: 11 } }];
      },
      props: (beat) => ({ take: takeOf(input, beat?.bpm ?? input.bpm), motionBlur: input.motionBlur }),
      subframes: input.motionBlur,
      // The cover: the dark, red, 100% card (the problem, readable at a glance).
      posterFrame: (_timeline, _duration) => Math.round((BEATS.laterA + 0.6) * (60 / input.bpm) * 60),
    };
  },
};

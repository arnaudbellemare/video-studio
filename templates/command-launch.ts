// Command launch (continuous take, 16:9): a developer-tool launch told through a
// command bar on a warm off-white canvas with monospace headlines. The problem in one
// marked line, the product introduced, a command typed, sources feeding a signal list,
// one post read closely, a scored table, the people to contact, what it keeps watching,
// the daily flow, the price against the old way, and the install command. 60 fps, SFX.
import path from "node:path";
import { z } from "zod";
import { settings } from "../pipeline/env.ts";
import { BEATS, DEFAULT_INPUT, durationSeconds, sfxEvents, type CommandLaunchInput } from "../src/takes/command-launch/schedule.ts";
import type { TemplateSpec } from "./types.ts";
import { hex, text } from "./common.ts";

const Input = z.object({
  product: z.object({ name: text(16), glyph: text(2).describe("One character on the product tile."), color: hex }).partial().default({}),
  hook: z.object({ line1: text(18), line2: text(18), highlight: text(14).describe("The marked word at the end of line 2.") }).partial().default({}).describe("The opening line, over a drifting wall of posts."),
  intro: z.object({ kicker: text(16), line1: text(18), line2: text(34) }).partial().default({}),
  command: z.object({ verb: text(12), audience: text(22).describe("Marked as a token."), middle: text(14), phrase: text(30).describe("Quoted and marked.") }).partial().default({}).describe("The command typed into the bar (keep it under ~70 characters in all)."),
  sources: z.tuple([text(12), text(12), text(12), text(12)]).optional().describe("Four source labels around the radar."),
  feedTitle: text(20).optional(),
  feed: z.array(z.object({ name: text(22), role: text(34), text: text(60), tag: text(14) })).length(6).optional().describe("Six signal rows, one per beat."),
  post: z.object({ name: text(22), role: text(30), before: text(120), highlight: text(50).describe("The marked phrase."), after: text(80), tags: z.tuple([text(24), text(24), text(24)]) }).partial().default({}).describe("The one post read closely, and the three tags it earns."),
  summary: text(60).optional().describe("The result line in the bar over the table."),
  columns: z.tuple([text(14), text(14), text(14), text(14)]).optional().describe("The table's four column headers (name, people dots, signal bars, score)."),
  companies: z.array(z.object({ name: text(18), initials: text(3), leads: z.number().int().min(0).max(9), signals: z.number().int().min(0).max(9), score: z.number().min(0).max(100) })).length(8).optional().describe("Eight scored rows; the first is picked."),
  peopleCommand: text(30).optional(),
  people: z.array(z.object({ name: text(22), role: text(22) })).length(3).optional().describe("Three people at the picked company."),
  monitors: z.object({ lead: text(20), topics: z.tuple([text(20), text(20), text(20)]) }).partial().default({}),
  flow: z.tuple([text(18), text(18), text(18)]).optional(),
  schedule: text(64).optional(),
  price: z.object({ old: text(20).describe("Struck through."), now: text(10), unit: text(14) }).partial().default({}),
  end: z.object({ tagline: text(40), install: text(34).describe("Typed into the dark bar, e.g. an npx command.") }).partial().default({}),
  colors: z.object({ accent: hex, marker: hex, token: hex }).partial().default({}),
  bpm: z.number().min(84).max(120).default(100),
  music: z.union([
    z.object({ source: z.literal("generated") }),
    z.object({ source: z.literal("upload"), url: z.string().url().startsWith("https://").describe("A track you have the rights to; its drop is placed on the command (beat 13).") }),
    z.object({ source: z.literal("none") }),
  ]).default({ source: "generated" }),
  sound: z.boolean().default(true),
  motionBlur: z.number().int().min(1).max(12).default(4),
});
type Input = z.infer<typeof Input>;

const takeOf = (input: Input, bpm: number): CommandLaunchInput => ({
  product: { ...DEFAULT_INPUT.product, ...input.product },
  hook: { ...DEFAULT_INPUT.hook, ...input.hook },
  intro: { ...DEFAULT_INPUT.intro, ...input.intro },
  command: { ...DEFAULT_INPUT.command, ...input.command },
  sources: input.sources ?? DEFAULT_INPUT.sources,
  feedTitle: input.feedTitle ?? DEFAULT_INPUT.feedTitle,
  feed: input.feed ?? DEFAULT_INPUT.feed,
  post: { ...DEFAULT_INPUT.post, ...input.post },
  summary: input.summary ?? DEFAULT_INPUT.summary,
  columns: input.columns ?? DEFAULT_INPUT.columns,
  companies: input.companies ?? DEFAULT_INPUT.companies,
  peopleCommand: input.peopleCommand ?? DEFAULT_INPUT.peopleCommand,
  people: input.people ?? DEFAULT_INPUT.people,
  monitors: { ...DEFAULT_INPUT.monitors, ...input.monitors },
  flow: input.flow ?? DEFAULT_INPUT.flow,
  schedule: input.schedule ?? DEFAULT_INPUT.schedule,
  price: { ...DEFAULT_INPUT.price, ...input.price },
  end: { ...DEFAULT_INPUT.end, ...input.end },
  colors: { ...DEFAULT_INPUT.colors, ...input.colors },
  bpm,
});

export const template: TemplateSpec<Input> = {
  id: "command-launch",
  name: "Command launch",
  summary: "A ~48 s developer-tool launch told through a command bar: the problem in one marked line, the product introduced, a command typed, sources feeding a signal list, one post read closely, a scored table and the people to contact, what it keeps watching, the daily flow, the price against the old way, and the install command. Warm off-white, monospace, 16:9.",
  scenes: [
    { id: "hook", shows: "Beats 0-7: the opening line over drifting posts; the last word is marked.", fields: ["hook"] },
    { id: "intro", shows: "Beats 7-13: kicker, product tile and name, and the tagline.", fields: ["intro", "product"] },
    { id: "command", shows: "Beats 13-19: the dark bar rises and the command types; the audience and phrase are marked.", fields: ["command"] },
    { id: "radar", shows: "Beats 19-31: the bar pins to the top; sources ping into the radar and the signal feed fills row by row.", fields: ["sources", "feedTitle", "feed"] },
    { id: "post", shows: "Beats 31-38: one post is read; its phrase is marked and three tags branch off it.", fields: ["post"] },
    { id: "table", shows: "Beats 38-47: the result line; eight scored rows cascade and the top one is picked.", fields: ["summary", "columns", "companies"] },
    { id: "people", shows: "Beats 47-54: the bar asks for the people; the picked row opens to three contacts, verified one by one.", fields: ["peopleCommand", "people"] },
    { id: "monitors", shows: "Beats 54-62: what it keeps watching, the topic retyped three times.", fields: ["monitors"] },
    { id: "flow", shows: "Beats 62-68: the three-step flow draws and the schedule bar lands.", fields: ["flow", "schedule"] },
    { id: "price", shows: "Beats 68-73: the old price is struck through; the new one lands.", fields: ["price"] },
    { id: "end", shows: "Beats 73-80: name, tagline, and the install command typed into the bar.", fields: ["end", "product"] },
  ],
  compositionId: "command-launch",
  film: "take-command-launch",
  width: 1920,
  height: 1080,
  fps: 60,
  approxSeconds: durationSeconds(DEFAULT_INPUT.bpm),
  input: Input as unknown as z.ZodType<Input>,
  example: { ...DEFAULT_INPUT, music: { source: "generated" }, sound: true, motionBlur: 4 } as unknown as Input,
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
        const config = { duration: durationSeconds(take.bpm), sfxDir: path.join(settings().root, "assets/sfx"), music: beat?.trackPath ? { path: beat.trackPath, offset: beat.offset, gain: 0.55 } : null, events };
        return [{ name: "soundtrack", script: "mix_take.py", args: [JSON.stringify(config)], loudnorm: { I: -14, TP: -1, LRA: 11 } }];
      },
      props: (beat) => ({ take: takeOf(input, beat?.bpm ?? input.bpm), motionBlur: input.motionBlur }),
      subframes: input.motionBlur,
      // The cover: the typed command with its marked tokens.
      posterFrame: () => Math.round((BEATS.command + 5) * (60 / input.bpm) * 60),
    };
  },
};

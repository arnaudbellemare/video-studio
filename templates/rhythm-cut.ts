import { z } from "zod";
import { V5_BEAT, V5_DEFAULT_BRAND, V5_DEFAULT_SLOTS, V5_HERO_START_FRAME, V5_TOTAL_BEATS } from "../src/films/v5/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { brandInput, mediaUrl, text } from "./common.ts";

const FPS = 30;
const DURATION_FRAMES = V5_TOTAL_BEATS * V5_BEAT;

const list = (max: number, count: number) => z.array(text(max)).length(count);
const shot = (what: string) => mediaUrl.optional().describe(`Optional screenshot or screen recording of your product (image or video; keep it under the shot key). It replaces ${what}, cropped to fill and anchored at the top; leave it out to draw the mock UI from the words.`);
/** A macro: its one word and line under it, its own mock card's copy, and an optional screenshot; every field is optional (omitted keeps the example copy). */
const macro = <T extends z.ZodRawShape>(what: string, shape: T) =>
  z.object({
    word: text(12).describe("The one word set large under the card (with its full stop, e.g. \"Booked.\")."),
    sub: text(48).describe("One short line under the word."),
    ...shape,
    shot: shot(what),
  }).partial();

const Slots = z.object({
  opening: list(16, V5_DEFAULT_SLOTS.opening.length).describe("Act I, on sixteen lit material backgrounds: one sentence about your product's problem or your customer's work, in sixteen short pieces, one per cut (the 5th and 12th are held for two beats; end on a word that can drift away)."),
  recordLabel: text(24).describe("Small label after the brand name, top-left on the line cuts, e.g. \"ORDER RECORD\"."),
  nodes: z.array(z.object({ label: text(16).describe("Small caps label, e.g. \"ORDER #482\"."), sub: text(22).describe("What it holds, e.g. a name or state.") })).length(6).describe("The thread one job follows through your product, left to right: six steps that snap on one by one. The 5th is the step that turns green (a check, a hand-off, a sign-off); the rest are up to you."),
  approvedNote: text(22).describe("Replaces the 5th node's sub-line once its step is done, e.g. \"signed off · 13:15\"."),
  closingWords: list(10, 3).describe("Three single words, one per closing frame of the line act: what your product does in three beats (with full stops)."),
  streamLabel: text(32).describe("Top-left label while items rush past, about the scale of your product's use."),
  streamTag: text(10).describe("Prefix of the numbered items rushing past, e.g. \"ORDER\" (shown as ORDER #483)."),
  streamTasks: z.array(text(22)).min(4).max(10).describe("Names of the items rushing past on the line: 4 to 10 short examples of what people do in your product."),
  macros: z.object({
    owned: macro("the task card", { label: text(30).describe("Small caps line above the title, e.g. an id."), title: text(26).describe("Card title, e.g. the job's name."), initials: text(3).describe("Initials in the avatar."), owner: text(16).describe("Person's name."), role: text(12).describe("Their role on it.") }),
    assisted: macro("the checklist card", { agent: text(24).describe("Name of the helper doing the work (an assistant, a bot, a team)."), steps: list(26, 3).describe("Three steps it ticks off, in order.") }),
    approved: macro("the button", { button: text(22).describe("The action button's label before the click."), done: text(14).describe("Its label after the click.") }),
    recorded: macro("the scrolling log", { log: z.array(text(34)).min(4).max(8).describe("Log lines that scroll past, oldest first, e.g. \"09:12 · Order received\".") }),
    remembered: macro("the follow-up card", { label: text(30).describe("Small caps line above the title (a later job)."), title: text(26).describe("Card title."), chip: text(26).describe("The remembered note that flies in as a chip.") }),
    answered: macro("the question and answer", { question: text(34).describe("The question asked, in plain words."), answer: text(40).describe("The answer, typed out."), chips: list(18, 2).describe("Two sources shown under the answer (a file, a person).") }),
    recovered: macro("the hand-over card", { title: text(26).describe("Card title, the job being handed over."), fromInitials: text(3), from: text(20).describe("Who had it."), toInitials: text(3), to: text(26).describe("Who took it, e.g. \"Sam R. took it\"."), button: text(14).describe("Button label."), status: text(18).describe("Green status pill, e.g. \"Nothing lost\".") }),
  }).partial().describe("The seven one-word product macros, in order: owned, assisted, approved, recorded, remembered, answered, recovered. Each shows a mock card built from its words, or your screenshot (shot) instead. Give a macro by name to change just the fields you list; the others keep the example copy, so set them all to make it about your product."),
  hero: z.object({
    headline: text(36).describe("Headline over the floating product window."),
    crumb: text(24).describe("Window title after the brand name, e.g. the open item."),
    sidebar: list(12, 6).describe("Six sidebar entries of your product; the 2nd is drawn selected."),
    label: text(24).describe("Small caps line above the window's item title."),
    title: text(30).describe("The open item's title."),
    statuses: list(20, 2).describe("Two status pills under the title."),
    log: list(40, 4).describe("Four activity lines at the bottom of the window."),
    shot: shot("everything inside the window under its title bar"),
  }).partial().describe("The floating product window that orbits in 3D; omitted keys keep the example copy."),
  tagline: text(48).describe("Line under the brand on the end card."),
}).partial();

const Input = z.object({
  brand: brandInput(V5_DEFAULT_BRAND).describe("Your product: its name appears top-left on the line cuts, in the hero window's title bar and (without a logo) as the wordmark on the end card; the logo (light on transparent works best on the dark end card) replaces the wordmark; the accent colours the horizon glow and the approval highlights."),
  slots: Slots.default({}).describe("On-screen copy; omitted keys keep the example copy (about Company OS), so set every field to make the film about your own product."),
  music: z.boolean().default(true).describe("The 150 BPM score with a hit on each cut."),
});
type RhythmCutInput = z.infer<typeof Input>;

export const template: TemplateSpec<RhythmCutInput> = {
  id: "rhythm-cut",
  name: "Rhythm cut",
  summary: "A 28 s music-driven launch cut at 150 BPM, no voice, for any product: one serif sentence handed across lit material reliefs, a line of six steps your customers' work follows, seven one-word product macros (mock cards, or your screenshots), a floating product window (or your screenshot) and a horizon end card with your logo. About 50 cuts on the beat.",
  scenes: [
    { id: "materials", shows: "Sixteen cuts of lit relief materials (paper, clay, linen, amber...) each carrying a piece of one serif sentence (slots.opening); the last piece blurs away." },
    { id: "flatten", shows: "The curved edge flattens into a straight white line." },
    { id: "line", shows: "The line in alternating black and white framings: six nodes (slots.nodes) snap on with zooms, the 5th node turns green and reads slots.approvedNote, then three closing words (slots.closingWords)." },
    { id: "streams", shows: "Numbered items (slots.streamTag, slots.streamTasks) rushing along the line at three speeds under slots.streamLabel, then a white flash." },
    { id: "macros", shows: "Seven macros with shallow depth of field, one word each: a task card, a helper's checklist, an action button, a scrolling record, a remembered note, a question and answer, a hand-over (slots.macros); each can show your own screenshot or recording (its shot) instead of the mock card." },
    { id: "hero", shows: "A product window orbiting in 3D over a floor reflection under a headline (slots.hero); its inside can be your own screenshot or recording (slots.hero.shot)." },
    { id: "horizon", shows: "The line bends into a glowing horizon; end card with your brand (name or logo, accent colour) and slots.tagline." },
  ],
  compositionId: "rhythm-cut",
  film: "v5",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: DURATION_FRAMES / FPS,
  input: Input as unknown as z.ZodType<RhythmCutInput>,
  example: { brand: V5_DEFAULT_BRAND, slots: V5_DEFAULT_SLOTS, music: true },
  plan(input) {
    return {
      voice: null,
      sound: () => (input.music ? [{
        name: "music",
        script: "generate-company-os-v5-music.py",
        args: [],
        loudnorm: { I: -14, TP: -1.0, LRA: 9 },
      }] : []),
      props: { brand: input.brand, slots: input.slots },
      posterFrame: () => Math.min(DURATION_FRAMES - 1, V5_HERO_START_FRAME + 50),
    };
  },
};

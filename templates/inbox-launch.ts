// Inbox launch (continuous take, 16:9, ~36 s, music-led): photo plates cut on the beat,
// the agents gathered on a light grid, a two-part headline on the drop, then a side rail
// that asks for you: questions answered with one key, a spoken request routed to an
// agent, the roster turning green, a churn treemap of the codebase, a memory published
// with one key, the one call only a person can make, the quiet inbox, and a photo end
// card. 60 fps, SFX on every key.
import path from "node:path";
import { z } from "zod";
import { settings } from "../pipeline/env.ts";
import { BEATS, DEFAULT_INPUT, durationSeconds, sfxEvents, type InboxLaunchInput } from "../src/takes/inbox-launch/schedule.ts";
import type { TemplateSpec } from "./types.ts";
import { hex, mediaUrl, recordingUrl, text } from "./common.ts";
import type { BeatInfo } from "../pipeline/music.ts";

/** The film's tempo: the song's tempo times ½, 1, 1.5 or 2, whichever is nearest the wanted pace. */
const filmBpm = (wanted: number, beat?: BeatInfo) => {
  if (!beat?.analysis) return beat?.bpm ?? wanted;
  const song = beat.analysis.bpm;
  return [0.5, 1, 1.5, 2].map((k) => song * k).reduce((best, bpm) => (Math.abs(bpm - wanted) < Math.abs(best - wanted) ? bpm : best));
};
/** Where the song starts so its drop lands on the film's drop beat at the film's tempo. */
const songOffset = (bpm: number, beat: BeatInfo) => (beat.analysis ? Math.max(0, beat.analysis.drop - BEATS.drop * (60 / bpm)) : beat.offset);

const ICON = z.enum(["trending", "receipt", "support", "settings", "file", "calendar", "mail", "chat", "data", "bell"]).describe("A line icon from the template's set.");
const plate = z.object({ image: mediaUrl.describe("A full-bleed photo."), label: text(14), icon: ICON });
const agent = z.object({ label: text(18), icon: ICON });
const question = z.object({
  agent: text(18), team: text(14), request: text(44).describe("What the person asked for (their bubble)."), note: text(70).describe("The agent's status line."),
  question: text(44), options: z.tuple([text(34), text(34), text(34)]), pick: z.union([z.literal(1), z.literal(2), z.literal(3)]).describe("The key pressed."), done: text(20),
});

const Input = z.object({
  brand: z.object({ name: text(28), logo: mediaUrl.nullable().describe("Logo image; null sets the name as a wordmark."), accent: hex.describe("The dots, spinners and your own bubbles.") }).partial().default({}),
  plates: z.tuple([plate, plate, plate]).optional().describe("Three photo plates in the cold open, one beat each."),
  agents: z.tuple([agent, agent, agent, agent]).optional().describe("Four agent chips on the grid."),
  activity: z.tuple([text(36), text(36), text(36), text(36)]).optional().describe("Four lines the agents type on the grid."),
  headline: z.object({ first: text(14), second: text(14) }).partial().default({}).describe("The drop line, in two parts (together under ~26 characters)."),
  toast: text(20).optional(),
  keys: z.object({ title: text(26), questions: z.tuple([question, question]), reply: z.object({ agent: text(18), team: text(14), note: text(70), text: text(28), done: text(16) }) }).partial().default({}),
  talk: z.object({ title: text(20), sub: text(44), phrase: text(30).describe("The spoken request."), sent: text(34).describe("Where it went.") }).partial().default({}),
  roster: z.object({ title: text(20), sub: text(44), workspace: text(16), groups: z.tuple([z.object({ name: text(14), rows: z.array(z.object({ name: text(22), icon: ICON })).min(1).max(3) }), z.object({ name: text(14), rows: z.array(z.object({ name: text(22), icon: ICON })).min(1).max(3) })]) }).partial().default({}),
  map: z.object({
    title: text(28), sub: text(48), repo: text(28), legend: text(24),
    stats: z.array(z.tuple([text(10), text(28)])).min(2).max(4).describe("Headline numbers over the map: [value, label]."),
    files: z.array(z.tuple([z.string().min(1).max(240), z.number().int().min(0), z.number().int().min(0)])).min(1).max(8000).describe("Every file as [path, lines, edits in the window] — e.g. `files` from `company-os map --json`. Areas are the first path segment, folders the second."),
    hottest: z.array(z.tuple([z.string().min(1).max(80), z.number().int().min(0)])).min(1).max(5).describe("The most-edited files: [path, edits]; the first is ringed on the map."),
  }).partial().default({}).describe("The code map: a churn treemap of a codebase with its hottest files."),
  memory: z.object({
    title: text(30), sub: text(44), agent: text(18), fact: text(60).describe("The proposed memory, quoted."), evidence: text(60), publish: text(12), reject: text(12), done: text(34),
    source: z.object({ image: mediaUrl.describe("The connected app's logo (white on its colour works best)."), tile: hex.describe("The app's brand colour behind the logo."), caption: text(30) }).nullable().describe("The app the evidence came from; null shows the publish key instead."),
  }).partial().default({}).describe("A memory an agent proposed, quarantined until a person publishes it."),
  approval: z.object({ title: text(24), sub: text(44), action: text(30), rows: z.array(z.tuple([text(14), text(22)])).min(2).max(4), approve: text(12), decline: text(12), done: text(40) }).partial().default({}).describe("The one call only a person can make."),
  quiet: z.object({ title: text(24), sub: text(64), image: mediaUrl.nullable().describe("The picture beside the empty-inbox line, e.g. a client's logo (transparent PNG works best); null shows the brand badge.") }).partial().default({}),
  end: z.object({ image: mediaUrl, tagline: text(44), url: text(30).nullable() }).partial().default({}),
  bpm: z.number().min(100).max(140).default(124),
  music: z.union([
    z.object({ source: z.literal("generated") }),
    z.object({
      source: z.literal("upload"),
      url: recordingUrl.describe("A track you have the rights to (https; file:// for local tools). Its drop is placed on the headline (beat 10); the film runs at the multiple of its tempo (×½, ×1, ×1.5 or ×2) nearest `bpm`."),
      gain: z.number().min(0.02).max(1).default(0.55).describe("Music level under the sound effects before mastering; lower it for loud masters (a -8 LUFS track sits like the generated bed at about 0.2)."),
    }),
    z.object({ source: z.literal("none") }),
  ]).default({ source: "generated" }),
  sound: z.boolean().default(true),
  motionBlur: z.number().int().min(1).max(12).default(4),
});
type Input = z.infer<typeof Input>;

const takeOf = (input: Input, bpm: number): InboxLaunchInput => {
  const d = DEFAULT_INPUT;
  return {
    brand: { ...d.brand, ...input.brand },
    plates: input.plates ?? d.plates,
    agents: input.agents ? (input.agents.map((a) => ({ ...a, image: "" })) as InboxLaunchInput["agents"]) : d.agents,
    activity: input.activity ?? d.activity,
    headline: { ...d.headline, ...input.headline },
    toast: input.toast ?? d.toast,
    keys: { ...d.keys, ...input.keys },
    talk: { ...d.talk, ...input.talk },
    roster: { ...d.roster, ...input.roster },
    map: { ...d.map, ...input.map },
    memory: { ...d.memory, ...input.memory },
    approval: { ...d.approval, ...input.approval },
    quiet: { ...d.quiet, ...input.quiet },
    end: { ...d.end, ...input.end },
    bpm,
  };
};

/** One spec per format: the film lays itself out from the composition's size (see InboxLaunch `Lo`). */
export const inboxTemplate = (format: { id: string; name: string; compositionId: string; width: number; height: number; note: string }): TemplateSpec<Input> => ({
  id: format.id,
  name: format.name,
  summary: `A ~36 s music-led product spot: photo plates cut on the beat, the agents gathered on a light grid, a two-part headline on the drop, then a side rail that asks for you — questions answered with one key, a spoken request routed to an agent, the roster turning green, a churn treemap of the codebase, a memory sourced from a connected app and published with one key, the one call only a person can make, the quiet inbox, and a photo end card. ${format.note}`,
  scenes: [
    { id: "plates", shows: "Beats 0-3: three photo plates, one beat each, a white icon and label framed by four dots.", fields: ["plates"] },
    { id: "grid", shows: "Beats 3-10: agent chips pop onto a light grid, agents type their activity, tool icons gather; accent blocks glitch out.", fields: ["agents", "activity"] },
    { id: "headline", shows: "Beats 10-15: the two-part headline rises on the drop, bracketed by the accent dots.", fields: ["headline"] },
    { id: "toast", shows: "Beats 15-18: the rail slides in; a toast says an agent needs you, with the brand badge.", fields: ["toast", "brand"] },
    { id: "keys", shows: "Beats 18-31: two question cards answered with one keycap each, then a reply typed after space and sent with return.", fields: ["keys"] },
    { id: "talk", shows: "Beats 31-37: the option key is held, the spoken phrase types into a pill, and on release it is routed.", fields: ["talk"] },
    { id: "roster", shows: "Beats 37-43: the roster by team; every row and rail dot turns green.", fields: ["roster"] },
    { id: "map", shows: "Beats 43-49: the code map — headline stats, a churn treemap sweeping in left to right, the hottest file ringed, the hottest files as bars.", fields: ["map"] },
    { id: "memory", shows: "Beats 49-55: a quarantined memory an agent proposed, beside the app its evidence came from; Publish (A) publishes it.", fields: ["memory"] },
    { id: "approval", shows: "Beats 55-62: dark; an approval card with who asked and who approves; return approves it.", fields: ["approval"] },
    { id: "quiet", shows: "Beats 62-67: back to light; the cursor opens the inbox: nothing needs you; the camera pushes in.", fields: ["quiet"] },
    { id: "end", shows: "Beats 67-74: the brand mark rises over a photo, with the tagline.", fields: ["end", "brand"] },
  ],
  compositionId: format.compositionId,
  film: "take-inbox-launch",
  width: format.width,
  height: format.height,
  fps: 60,
  approxSeconds: durationSeconds(DEFAULT_INPUT.bpm),
  input: Input as unknown as z.ZodType<Input>,
  // map.files (~3,000 measured rows) is left to the default so get_template stays small.
  example: { ...DEFAULT_INPUT, agents: DEFAULT_INPUT.agents.map(({ label, icon }) => ({ label, icon })), map: { ...DEFAULT_INPUT.map, files: undefined }, music: { source: "generated" }, sound: true, motionBlur: 4 } as unknown as Input,
  plan(input) {
    return {
      voice: null,
      music: input.music.source === "upload"
        ? { source: "upload", url: input.music.url, beats: BEATS.total, dropBeat: BEATS.drop }
        : input.music.source === "none"
          ? { source: "none", bpm: input.bpm }
          : { source: "generated", bpm: input.bpm, beats: BEATS.total, dropBeat: BEATS.drop, tail: 1.5 },
      sound: (_timeline, beat) => {
        const take = takeOf(input, filmBpm(input.bpm, beat));
        const events = input.sound ? sfxEvents(take) : [];
        if (!events.length && !beat?.trackPath) return [];
        const gain = input.music.source === "upload" ? input.music.gain : 0.55;
        const config = { duration: durationSeconds(take.bpm), sfxDir: path.join(settings().root, "assets/sfx"), music: beat?.trackPath ? { path: beat.trackPath, offset: songOffset(take.bpm, beat), gain } : null, events };
        return [{ name: "soundtrack", script: "mix_take.py", args: [JSON.stringify(config)], loudnorm: { I: -14, TP: -1, LRA: 11 } }];
      },
      props: (beat) => ({ take: takeOf(input, filmBpm(input.bpm, beat)), motionBlur: input.motionBlur }),
      subframes: input.motionBlur,
      // The cover: the first question, answered.
      posterFrame: () => Math.round((20.9 * 60) / input.bpm * 60),
    };
  },
});

export const template = inboxTemplate({ id: "inbox-launch", name: "Inbox launch", compositionId: "inbox-launch", width: 1920, height: 1080, note: "16:9, 60 fps." });

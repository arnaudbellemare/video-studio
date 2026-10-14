// Feature tour (film V11): a narrated ~45 s cut that presents six product
// responsibilities. A dark cold open with hard cuts (counters, channel shots), a
// warm world where every word lands as it is spoken, held phrases, then the
// product on a studio display, agent limits, proof, connectors and an end card.
import { z } from "zod";
import { V11_DEFAULT_SCENES, V11_DEFAULT_SLOTS, V11_ICONS } from "../src/films/v11/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { brandInput, mediaUrl, text, voiceInput } from "./common.ts";

const FPS = 30;
const ids = V11_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];

const SHOWS: Record<SceneId, string> = {
  signals: "Dark open: a particle field and four counters (slots.signals) while the first line is spoken.",
  channels: "Four hard-cut shots, each on its cue word: an inbox (slots.inbox), a chat log (slots.chat), an invoice grid (slots.invoices) and a call recording (slots.callLabel), titled by slots.channelTitles.",
  tools: "Warm world: twelve tool tiles (slots.tools) gather above and below a held phrase (slots.toolsPhrase) that lands on its cue word.",
  conversations: "Hard cut to a wall of conversation threads (slots.counterparties) behind a two-line held phrase (slots.conversationsPhrase).",
  changes: "A line typed with a cursor (slots.togetherLine).",
  understand: "A company profile card (slots.profile): goals, people and agents, and how success is measured, each section on its cue word.",
  task: "The product on a studio display (slots.screen): a task with owner, history and evidence filling in on their cue words.",
  agents: "An agent's steps, the limits you set as chips (slots.agentPanel), and an approval by a person on the second sentence.",
  proof: "A signed receipt (slots.receipt) and a reviewed memory entry (slots.memory), each on its cue word.",
  connectors: "A grid of connector tiles (slots.connectors) filling in on the first cue word.",
  end: "End card: slots.brand large, the second sentence set beneath it.",
};

/** Longest narration line that still fits where the scene sets it on screen (voice-only scenes are longer). */
const MAX_SENTENCE: Record<SceneId, number> = {
  signals: 80, channels: 60, tools: 60, conversations: 60, changes: 60, understand: 80, task: 100, agents: 70, proof: 90, connectors: 80, end: 60,
};

const scene = (id: SceneId, sentences: number, cues: number) =>
  z.object({
    sentences: z.array(z.string().min(2).max(MAX_SENTENCE[id])).length(sentences).describe(sentences === 1 ? "The narration: one sentence." : `The narration: exactly ${sentences} sentences.`),
    anchors: z.array(z.string().min(1).max(24)).max(cues).optional().describe(cues ? "Cue words, in the scene's cue order: each animation starts when its word is spoken." : "This scene has no cue words."),
  });

const icon = z.enum(V11_ICONS).describe("Tile icon: mail, chat, sheet, calendar, phone, folder, receipt, inbox, users, paperclip, search, target or plus.");
const d = <T extends z.ZodTypeAny>(schema: T, what: string) => schema.describe(what);
const Slots = z.object({
  brand: text(28).optional().describe("Deprecated alias of the top-level brand.name; wins over it when both are set."),
  signals: z.array(z.object({
    label: text(12).describe("Counter caption, uppercase reads best (EMAILS, BOOKINGS, ORDERS)."),
    value: z.number().int().min(0).max(999_999_999).describe("The number it counts up to."),
  })).min(1).max(4).describe("The cold open's counters, top to bottom: the volume of signals your product's users drown in."),
  channelTitles: d(z.array(text(14)).length(4), "The large title of each of the four channel shots, in order, shown on its cue word (the scene's anchors): e.g. Emails. / Messages. / Invoices. / Calls."),
  inbox: d(z.array(text(60)).min(3).max(6), "Rows of the inbox shot: subject lines of the messages your product's users receive. The first row can be a folder header such as Inbox (38)."),
  chat: d(z.array(z.object({ time: text(8), who: text(12), text: text(60) })).min(3).max(6), "Rows of the chat-log shot: time (HH:MM:SS), participant and message."),
  invoices: d(z.object({ prefix: text(6), first: z.number().int().min(0).max(99999), currency: text(2) }), "The document grid of the third shot: numbers run prefix + first, first+6, ... beside amounts in this currency symbol (INV- 2240 $; use your own record type such as ORD- or BK-)."),
  callLabel: d(text(34), "Caption under the call waveform of the fourth shot, e.g. 00:27:31 · call recording."),
  tools: d(z.array(z.object({ icon, label: text(14) })).length(12), "Twelve tool chips that gather around the held phrase, six above and six below: the apps your product replaces or sits beside."),
  toolsPhrase: d(text(16), "The large held phrase between the chips, landing on its cue word: e.g. dozens of tools."),
  conversationsPhrase: d(z.array(text(14)).length(2), "The two lines of the held phrase over the wall of conversations: e.g. hundreds of / conversations."),
  counterparties: d(z.array(text(20)).min(4).max(12), "Names on the wall of conversation chips (customers, patients, vendors, teammates); the wall cycles through them."),
  messagesUnit: d(text(8), "Unit after each chip's count on the conversation wall: msgs, texts, notes."),
  togetherLine: d(text(44), "The line typed with a cursor in the middle of the film: usually your product name + a verb, e.g. Tallyboard brings it together."),
  profile: d(z.object({
    title: d(text(36), "Card title, e.g. your customer's company name + profile."),
    goalsLabel: d(text(26), "Section label for the goals."),
    goals: d(z.array(z.object({ text: text(50), status: z.enum(["ok", "wait"]).describe("ok = green dot, wait = amber dot.") })).min(1).max(2), "One or two goals your product helps a customer track."),
    peopleLabel: d(text(26), "Section label for the people and assistants."),
    people: d(z.array(z.object({ initials: text(3), name: text(14), role: text(36) })).min(1).max(2), "One or two people: initials, short name and role."),
    agent: d(z.object({ name: text(20), role: text(36) }), "The AI assistant or automation listed with the people."),
    measuresLabel: d(text(26), "Section label for the success measures."),
    measures: d(z.array(z.object({ name: text(20), meaning: text(36) })).min(1).max(2), "One or two measures: a name and what it means."),
  }), "The profile card of the understand scene: goals, people and assistants, and how success is measured, each on its cue word."),
  screen: d(z.object({
    nav: d(z.array(z.object({ label: text(12), badge: z.string().max(3) })).length(6), "Six sidebar items of the product screen (the second is the open one); badge is an optional count, or empty."),
    crumbs: d(z.array(text(14)).length(2), "Breadcrumb: section, then record id (Tasks / #482)."),
    people: d(z.array(text(3)).length(2), "Initials of the two avatars in the top bar."),
    task: d(z.object({ label: text(30), title: text(32), status: text(28), ownerLabel: text(10), owner: text(16), ownerInitials: text(3), goal: text(26), due: text(16), agent: text(20) }), "The open record: small caption, title, status, owner, goal, due date and assigned assistant."),
    historyLabel: d(text(14), "Label above the record's history."),
    history: d(z.array(z.object({ time: text(6), text: text(44) })).min(3).max(5), "History rows, oldest first; the last row is the pending step."),
    nextLabel: d(text(14), "Label of the next-step bar."),
    next: d(text(40), "The next step, e.g. who has to do what."),
    button: d(text(12), "The next-step button."),
    evidenceLabel: d(text(12), "Label of the attachments panel."),
    files: d(z.array(z.object({ name: text(22), meta: text(24) })).min(1).max(2), "One or two attached files: file name and a short description."),
    request: d(z.object({ label: text(20), state: text(10) }), "The pending request row under the files."),
    search: d(text(12).optional(), "Placeholder of the search box (default Search)."),
  }), "The product screen on the studio display; used when monitor.shot is empty. Set monitor.shot to show your own screenshot or recording instead."),
  agentPanel: d(z.object({
    name: d(text(20), "The assistant's name."),
    task: d(text(22), "What it is working on."),
    steps: d(z.array(text(44)).min(1).max(3), "Checklist of what it has done."),
    limitsLabel: d(text(18), "Label above the limit chips."),
    can: d(z.array(text(24)).min(1).max(2), "What it is allowed to do (check chips)."),
    cannot: d(z.array(text(24)).min(1).max(2), "What it may not do without a person (lock chips)."),
    approval: d(z.object({ title: text(48), approverInitials: text(3), approved: text(28), status: text(12), approve: text(10), decline: text(10) }), "The approval a person gives on the second sentence: the request, the approver's initials, the approved line and its status, and the two button labels."),
  }), "The assistant card: its steps, the limits you set as chips, and an approval by a person."),
  receipt: d(z.object({
    title: text(24), status: text(12), subtitle: text(44),
    rows: z.array(z.object({ key: text(14), value: text(44) })).min(2).max(4),
    shot: d(mediaUrl.optional(), "Optional image across the card (a proof photo or screenshot; PNG, JPEG, WebP, SVG or an https URL)."),
  }), "The signed receipt card: title, status, a subtitle naming the work, and 2-4 key/value rows."),
  memory: d(z.object({
    label: text(24), text: text(90), note: text(52),
    shot: d(mediaUrl.optional(), "Optional image across the card."),
  }), "The reviewed memory card: label, the lesson learned, and where it was learned."),
  connectors: d(z.array(z.object({ icon, label: text(12) })).min(3).max(9), "Connector tiles filling a three-column grid: the systems your product works with."),
}).partial();

const Scenes = z.object(Object.fromEntries(V11_DEFAULT_SCENES.map((s) => [s.id, scene(s.id, s.sentences.length, s.anchors.length).optional()])) as Record<SceneId, z.ZodOptional<ReturnType<typeof scene>>>).partial();

const Input = z.object({
  scenes: Scenes.default({}).describe("Narration per scene; omitted scenes keep the example narration."),
  brand: brandInput({ name: "Company OS", logo: null, accent: null }),
  monitor: z.object({
    shot: mediaUrl.nullable().default(null).describe("Your product screenshot or screen recording (16:9 reads best) shown on the studio display in place of the mock product screen; null keeps the mock screen (slots.screen)."),
    fit: z.enum(["cover", "contain"]).default("cover").describe("cover fills the display and crops; contain shows the whole image."),
    position: z.string().regex(/^\d{1,3}% \d{1,3}%$/, "like 50% 0%").default("50% 0%").describe("Which part of a cropped image stays in view, as x% y% (50% 0% keeps the top). In the 9:16 cut the display is squarer, so a cover fit pans sideways across the image on the cue words and only y applies."),
  }).default({ shot: null, fit: "cover", position: "50% 0%" }).describe("The product on the studio display."),
  slots: Slots.default({}).describe("On-screen copy; omitted keys keep the example copy (Company OS's). Replace every key with copy for your own product."),
  voice: voiceInput("af_heart", 0.95),
  music: z.boolean().default(true),
});
type FeatureTourInput = z.infer<typeof Input>;

export const template: TemplateSpec<FeatureTourInput> = {
  id: "feature-tour",
  name: "Feature tour",
  summary: "A narrated ~45 s tour of six product responsibilities in eleven scenes: a dark cold open with counters and channel shots, held phrases, a company profile, the product on a studio display, agent limits with an approval, a signed receipt with memory, connectors, and an end card.",
  scenes: V11_DEFAULT_SCENES.map((s) => ({ id: s.id, shows: SHOWS[s.id], cues: s.anchors })),
  compositionId: "feature-tour",
  film: "v11",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 45,
  input: Input as unknown as z.ZodType<FeatureTourInput>,
  example: {
    scenes: Object.fromEntries(V11_DEFAULT_SCENES.map((s) => [s.id, { sentences: [...s.sentences], anchors: [...s.anchors] }])),
    brand: { name: "Company OS", logo: null, accent: null },
    monitor: { shot: null, fit: "cover", position: "50% 0%" },
    slots: V11_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 0.95 },
    music: true,
  },
  plan(input) {
    const merged = V11_DEFAULT_SCENES.map((s) => {
      const given = input.scenes[s.id as SceneId];
      return { id: s.id, hold: "hold" in s ? s.hold : undefined, sentences: given?.sentences ?? [...s.sentences], anchors: given?.anchors ?? [...s.anchors] };
    });
    return {
      voice: {
        scenes: merged.map(({ id, sentences, hold }) => ({ id, sentences, hold })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 6, hold: 8, closeHold: 66 },
      },
      sound: (timeline) => {
        if (!input.music || !timeline) return [];
        const at = (i: number) => +(timeline.sceneStarts[i] / FPS).toFixed(2);
        const total = +(timeline.durationInFrames / FPS + 0.1).toFixed(2);
        // The score turns warm as the tools gather, lifts on "brings it together", and closes on the end card.
        return [{
          name: "music",
          script: "generate-company-os-v7-music.py",
          args: [total, at(2), at(4), at(10)],
          loudnorm: { I: -21, TP: -3, LRA: 9 },
        }];
      },
      props: {
        scenes: merged.map(({ sentences, anchors }) => ({ sentences, anchors })),
        slots: input.slots,
        brand: { ...input.brand, name: input.slots.brand ?? input.brand.name },
        monitor: input.monitor,
      },
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[6] + timeline.sceneFrames[6] - 20) : duration - 30),
    };
  },
};

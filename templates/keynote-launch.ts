// Keynote launch (film V18): a voiced ~50 s product keynote at 60 fps for any product
// (the example is Company OS; every word, label and card is input), one visual
// language per chapter: a black-stage cold open in big type, an "Introducing" with a
// glowing composer, a grid-and-beams system diagram, requests flowing into a task,
// tilted colour cards for the agents, a chat answer that streams with sources, a
// laptop hero for the approval click, a deploy-style replay log, a paper page for
// memory, and a white end card. Every transition changes shape; none fades to black.
import { z } from "zod";
import { V18_DEFAULT_SCENES, V18_DEFAULT_SLOTS, V18_FPS, V18_ICONS } from "../src/films/v18/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { brandInput, mediaUrl, text, voiceInput } from "./common.ts";

const FPS = V18_FPS;
const ids = V18_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];

const SHOWS: Record<SceneId, string> = {
  open: "Black stage: each word rises out of a mask line as it is spoken; the second sentence lifts the first away. The problem your product solves, in two lines.",
  introducing: "White stage: 'Introducing' (slots.introducing), the mark spins in and your brand (brand: the logo, or the name as a wordmark) rises on the cue word, then a composer pill with a moving gradient glow types slots.composerPlaceholder.",
  system: "Black grid: four nodes (slots.nodes: what your product connects) light on their cue words and send dashed beams into a record bar (slots.record).",
  requests: "Black grid: three inputs that arrive (slots.requests) on the left each send a curved beam into an item card (slots.task) on the first cue word, landing as source chips; the owner and due date snap in on their cue words while the status steps through slots.task.states.",
  agents: "Three white product cards (slots.agents: three things your product does) rise in queued; on each cue word a card starts working with its small demo (slots.agentWork: a document read, a reply typed, two records matched; or your own slots.agents[].shot image or clip), each ending Done.",
  ask: "Chat: the composer types slots.question, it becomes a user bubble, the answer (slots.answer) streams, and source chips (slots.sources) land on the cue word.",
  approve: "A laptop hero; the camera pushes in on the screen. The screen shows your screenshot or screen recording (shot) or, without one, a mock approval sheet (slots.approval) where a cursor clicks Approve on the cue word.",
  replay: "Warm paper: the sentence beside a receipt (slots.receipt) listing the steps (slots.log); steps light in order from the first cue word, actors light up on the second, on the third the last step opens to its reason and evidence (slots.why), then the receipt is stamped signed.",
  memory: "Paper page: the sentence in serif; in a tilted 3D stage the memory (slots.memory) is written word by word and underlined, then the next item arrives and the memory is applied to it (slots.memory.next).",
  end: "End card on the horizon glow: the mark and brand, then the tagline (slots.tagline).",
};

/** Sentence count and length limits per scene: each scene keeps room for its animation and its type inside the layout. */
const NARRATION: Record<SceneId, { min: number; max: number }[]> = {
  open: [{ min: 10, max: 44 }, { min: 10, max: 44 }],
  introducing: [{ min: 6, max: 34 }],
  system: [{ min: 20, max: 90 }],
  requests: [{ min: 20, max: 90 }],
  agents: [{ min: 8, max: 34 }, { min: 8, max: 60 }],
  ask: [{ min: 16, max: 80 }],
  approve: [{ min: 12, max: 60 }],
  replay: [{ min: 20, max: 110 }],
  memory: [{ min: 12, max: 50 }],
  end: [{ min: 2, max: 30 }, { min: 6, max: 44 }],
};

/** Frames held after each scene's narration, so the animation it cues can finish. */
const HOLD: Partial<Record<SceneId, number>> = { introducing: 175, system: 60, requests: 90, agents: 150, ask: 150, approve: 150, replay: 130, memory: 200 };

const sceneShape = (id: SceneId) => {
  const scene = V18_DEFAULT_SCENES.find((candidate) => candidate.id === id)!;
  const sentences = z.tuple(NARRATION[id].map((rule) => z.string().min(rule.min).max(rule.max)) as [z.ZodString, ...z.ZodString[]]).describe("Narration, one string per sentence (exactly this many).");
  return scene.anchors.length
    ? z.object({ sentences, anchors: z.array(z.string().min(1).max(24)).length(scene.anchors.length).describe("Cue words, in the scene's cue order: each animation starts when its word is spoken.").optional() })
    : z.object({ sentences });
};
const Scenes = z.object(Object.fromEntries(ids.map((id) => [id, sceneShape(id).partial().optional()])) as unknown as Record<SceneId, z.ZodOptional<z.ZodType>>).partial();

const Icon = z.enum(V18_ICONS);
const ICON_HINT = "Optional icon name; leave out for the default.";
const Call = z.object({ prefix: text(20).optional().describe("Optional prefix, e.g. your SDK or API namespace: 'acme.'"), fn: text(32), arg: text(20) });

const Slots = z.object({
  tagline: text(44).describe("The line under your name on the end card."),
  introducing: text(24).describe("The small word above your name, e.g. 'Introducing'."),
  composerPlaceholder: text(40).describe("What the input pill types on the intro card and shows empty in the chat, e.g. 'Ask anything'."),
  record: text(28).describe("The bar the four nodes feed into: the one place your product keeps it all, e.g. 'acme.workspace'."),
  nodes: z.array(z.object({ icon: Icon.optional().describe(ICON_HINT), label: text(10), detail: text(32) })).length(4).describe("What your product connects, four nodes lit in the order of the cue words: a short label and a line of detail."),
  requests: z.array(z.object({ icon: Icon.optional().describe(ICON_HINT), kind: text(8).describe("Channel, e.g. Email, Card, Form."), from: text(20).describe("Who or what it comes from."), text: text(34).describe("What it says.") })).length(3).describe("Three inputs that arrive: a message, a payment, a booking, a form; whatever your product receives."),
  task: z.object({ label: text(16), title: text(28), fromLabel: text(12), ownerInitials: text(3), owner: text(16), unassigned: text(16), due: text(16), noDue: text(16), states: z.array(text(12)).length(3).describe("Status as the item fills in: new, owned, dated.") }).describe("The one item the inputs turn into: label (small caps, e.g. 'ORDER #482'), title, who or what it is assigned to (initials + name, and the placeholder shown before), its date (and the placeholder before) and the three status words."),
  agents: z.array(z.object({
    icon: Icon.optional().describe(ICON_HINT),
    agent: text(18).describe("Small label above the verb, e.g. the part of your product doing it."),
    verb: text(8).describe("The big word: what your product does."),
    detail: text(30).describe("One line saying what it does it to."),
    shot: mediaUrl.optional().describe("Optional screenshot or short screen recording shown in the card instead of the small demo (slots.agentWork)."),
  })).length(3).describe("Three things your product does, in the order of the cue words: verb + detail + a small demo. Without a shot the demos are: card 1 reads a document, card 2 types a reply, card 3 pairs two records (slots.agentWork)."),
  agentStatus: z.object({ queued: text(10), working: text(10), done: text(10) }).describe("The status pill on each card."),
  agentWork: z.object({
    email: z.object({ from: text(24), initials: text(3), subject: text(40), body: text(110), attachment: text(24), marks: z.array(text(24)).max(3).describe("Phrases of the body highlighted as it is read, in order; each must appear in the body.") }).describe("Card 1 demo: a message or document with a file attached, read and highlighted."),
    fields: z.array(text(14)).min(1).max(3).describe("Card 1 demo: the values that lift out of what was read."),
    replyTo: text(20).describe("Card 2 demo: the small caps line above the typed text."),
    reply: text(80).describe("Card 2 demo: the text that types itself, e.g. a reply, note or summary."),
    match: z.array(z.object({ label: text(14), value: text(12) })).length(2).describe("Card 3 demo: the two records that get paired."),
  }).describe("The small demos inside the three cards."),
  question: text(48).describe("What the user asks in the chat chapter."),
  answer: text(170).describe("The answer that streams in."),
  sources: z.array(text(16)).min(1).max(3).describe("Chips under the answer showing where it came from."),
  approval: z.object({ kicker: text(24), title: text(28), amount: text(14), note: text(38), decline: text(10), approve: text(10), done: text(10) }).describe("The mock sheet on the laptop screen, used when there is no shot: a request waiting for a yes."),
  log: z.array(z.object({ time: text(10), who: text(16), what: text(40), bot: z.boolean().optional().describe("True when software did the step (shows a bot avatar); leave out to guess from the name.") })).min(2).max(4).describe("Receipt rows in order; the last one is the highlighted 'why' row."),
  calls: z.object(Object.fromEntries(["requests", "agents", "replay", "memory"].map((k) => [k, Call.optional()])) as Record<"requests" | "agents" | "replay" | "memory", z.ZodOptional<typeof Call>>).describe("Code captions typed under those four chapters (prefix + fn(\"arg\")). Chapters you leave out show none; pass {} to hide all of them (omitting calls keeps the example's)."),
  receipt: z.object({ title: text(24), subtitle: text(44), open: text(12), signed: text(12) }).describe("The receipt header and its stamp (open, then signed)."),
  why: z.object({ label: text(12), text: text(90), evidence: z.array(text(18)).min(1).max(3) }).describe("The reason the last receipt row opens to on the third cue word, with its evidence chips."),
  memory: z.object({
    label: text(16), text: text(80), note: text(52),
    next: z.object({ label: text(16), title: text(30), applied: text(18), result: text(40) }).describe("The next item, where the memory is applied."),
  }).describe("What your product remembers, and the next item it is applied to."),
}).partial();

const Input = z.object({
  brand: brandInput({ name: "Company OS", logo: null, accent: null }).describe("Your product: the name and (optional) logo shown on the intro, chat, laptop and end card, and one accent colour that replaces the film's clay."),
  shot: mediaUrl.optional().describe("A screenshot (PNG, JPEG, WebP) or screen recording (MP4, WebM) of your product for the laptop screen in the approve chapter; without it the laptop shows a mock approval sheet. 16:10 fits the screen; other shapes are cropped to fill."),
  scenes: Scenes.default({}).describe("Narration and cue words per scene; omitted scenes keep the example."),
  slots: Slots.default({}).describe("On-screen copy for the chapters; omitted keys keep the Company OS example copy, so give every key you use. Objects and lists are replaced whole."),
  voice: voiceInput("af_heart", 1),
  music: z.boolean().default(true),
});
type KeynoteLaunchInput = z.infer<typeof Input>;
type SceneCopy = { sentences?: string[]; anchors?: string[] };

/** The copy slots of the example: the defaults without the keys that come from `brand` and `shot`. */
const { brand: _name, logo: _logo, accent: _accent, shot: _shot, ...EXAMPLE_SLOTS } = V18_DEFAULT_SLOTS;

export const template: TemplateSpec<KeynoteLaunchInput> = {
  id: "keynote-launch",
  name: "Keynote launch",
  summary: "A voiced ~50 s launch keynote for any product at 60 fps in ten chapters, each in its own launch-film language: big-type cold open, an 'Introducing' with your logo and a glowing composer, a system diagram of what you connect, inputs turning into an item, three cards for what you do (with your screenshots), a streamed answer with sources, a laptop showing your screenshot or recording, a replay receipt, a memory page and an end card; with a synthesized score. Brand name, logo and accent colour are inputs, and every label is input; the example is Company OS.",
  scenes: V18_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: scene.anchors })),
  compositionId: "keynote-launch",
  film: "v18",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 50,
  input: Input as unknown as z.ZodType<KeynoteLaunchInput>,
  example: {
    brand: { name: "Company OS", logo: null, accent: null },
    scenes: Object.fromEntries(V18_DEFAULT_SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], ...(scene.anchors.length ? { anchors: [...scene.anchors] } : {}) }])),
    slots: EXAMPLE_SLOTS,
    voice: { voice: "af_heart", speed: 1 },
    music: true,
  },
  plan(input) {
    const merged = V18_DEFAULT_SCENES.map((scene) => {
      const given = (input.scenes as Record<string, SceneCopy | undefined>)[scene.id];
      return { id: scene.id, sentences: given?.sentences ?? [...scene.sentences], anchors: given?.anchors ?? [...scene.anchors] };
    });
    return {
      voice: {
        scenes: merged.map(({ id, sentences }) => ({
          id,
          sentences,
          ...(HOLD[id] ? { hold: HOLD[id] } : {}),
          ...(id === "open" || id === "agents" || id === "end" ? { pauses: sentences.slice(1).map(() => 0.55) } : {}),
        })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 21, hold: 36, closeHold: 210 },
      },
      sound: (timeline, _beat, words) => {
        if (!input.music || !timeline) return [];
        const s = (frames: number) => +(frames / FPS).toFixed(3);
        const total = Math.ceil((timeline.durationInFrames / FPS) * 10) / 10;
        // A felt pluck on every word of the cold open (measured when available).
        const open = words?.[0]?.flat().map((word) => s(timeline.sceneStarts[0] + word.at))
          ?? timeline.sentenceStarts[0].map((at) => s(timeline.sceneStarts[0] + at));
        // The riser runs from the end of the cold open into the name; the groove carries the product chapters.
        const nameCue = (merged[1].anchors[0] ?? "").toLowerCase().replace(/[^a-z0-9']/g, "");
        const nameWord = (nameCue ? words?.[1]?.flat().find((word) => word.text.toLowerCase().replace(/[^a-z0-9']/g, "").startsWith(nameCue))?.at : undefined) ?? timeline.sentenceEnds[1][0];
        const reveal = s(timeline.sceneStarts[1] + nameWord);
        const turn = Math.min(reveal - 0.8, s(timeline.sceneStarts[0] + timeline.sentenceEnds[0][timeline.sentenceEnds[0].length - 1]));
        return [{
          name: "music",
          script: "generate-company-os-v8-music.py",
          args: [total, JSON.stringify(open), turn, reveal, s(timeline.sceneStarts[2]), s(timeline.sceneStarts[9]), s(timeline.sceneStarts[9])],
          loudnorm: { I: -21, TP: -3, LRA: 9 },
        }];
      },
      props: {
        scenes: merged.map(({ sentences, anchors }) => ({ sentences, anchors })),
        slots: { ...input.slots, brand: input.brand.name, logo: input.brand.logo, accent: input.brand.accent, shot: input.shot ?? null },
      },
      // The approval: the laptop hero just after the click.
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[6] + timeline.sentenceEnds[6][0] + 30) : Math.round(duration * 0.7)),
    };
  },
};

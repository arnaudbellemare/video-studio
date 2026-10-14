// Human story (film V14): a 58 s voiced story, not a product tour. A person is
// still the glue between their company's tools late at night and their AI knows
// nothing about the company; then a morning brief shows the agents did the legwork
// overnight, inside the limits they set, and one decision waits for their yes.
import { z } from "zod";
import { V14_DEFAULT_SCENES, V14_DEFAULT_SLOTS } from "../src/films/v14/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { text, voiceInput } from "./common.ts";

const FPS = 30;
const ids = V14_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];

const SHOWS: Record<SceneId, string> = {
  night: "Dark room, a large clock (slots.clock); the first line is spoken.",
  maya: "The person's line, then slots.messages stack up on the right; an 'ask AI' box (slots.aiPrompt) appears on the cue word.",
  blind: "An AI chat writes an email with literal blanks (slots.blind): the first blank fills on the first cue word, the second on the next.",
  glue: "Fragments of work (slots.fragments) orbit and are pulled in around the person's name (slots.person).",
  chores: "Four hard cuts, one per spoken word: an invoice line, a table, repeated nudges, a to-do list (slots.chores).",
  turn: "Silence and black; the question is spoken large.",
  morning: "A sunrise into the warm morning brief (slots.brief) arriving on the cue word.",
  overnight: "The overnight log (slots.brief.overnight) and the limits (slots.brief.limits) on their cue words.",
  yes: "The pending item is approved on the cue word, the rest collapses to 'all caught up', and a remembered note appears.",
  next: "A drift of company cards (slots.companies) behind the line about the next great companies.",
  question: "Black; the closing question, spoken large.",
  end: "Horizon-light end card: slots.brand and the spoken tagline.",
};

/** Sentence counts and cue words are the film's; a sentence may run about 40% longer than the example. */
const sentenceMax = (sentence: string) => Math.max(30, Math.round(sentence.length * 1.4));
const sceneInput = (scene: (typeof V14_DEFAULT_SCENES)[number]) =>
  z.object({
    sentences: z.array(z.string().min(2)).length(scene.sentences.length)
      .superRefine((sentences, ctx) => {
        sentences.forEach((sentence, i) => {
          if (sentence.length > sentenceMax(scene.sentences[i])) ctx.addIssue({ code: "custom", path: [i], message: `at most ${sentenceMax(scene.sentences[i])} characters so the layout holds` });
        });
        // The chores scene cuts once per spoken word to one of four pictures.
        if (scene.id === "chores") {
          const words = sentences[0].split(/\s+/).filter(Boolean);
          if (words.length !== 4 || words.some((word) => word.length > 14)) ctx.addIssue({ code: "custom", path: [0], message: "exactly four words, each at most 14 characters (one picture per word)" });
        }
      })
      .describe(`Narration: exactly ${scene.sentences.length} sentence(s), about as long as the example.`),
    emphasis: z.array(z.array(text(20)).max(4)).max(scene.sentences.length).optional().describe("Per sentence, the words set in italic serif (lowercase, no punctuation)."),
    ...(scene.anchors.length ? { anchors: z.array(text(24)).max(scene.anchors.length).optional().describe("Cue words, in the order they are spoken: each animation starts when its word is spoken.") } : {}),
  });
const Scenes = z.object(Object.fromEntries(V14_DEFAULT_SCENES.map((scene) => [scene.id, sceneInput(scene).partial().optional()]))).partial();

const Slots = z.object({
  brand: text(18).describe("The wordmark on the end card."),
  person: text(12).describe("The person the story follows, set large in the glue scene."),
  clock: z.object({ hours: z.string().regex(/^\d{1,2}$/), minutes: z.string().regex(/^\d{2}$/), meridiem: text(3) }),
  messages: z.array(z.object({ initials: text(3), name: text(14), text: text(56) })).length(4),
  messageTime: text(8),
  aiPrompt: text(28),
  blind: z.object({ request: text(90), greeting: text(40), thanks: text(44), approvedLead: text(24), paidLead: text(26), promisedLead: text(36) }),
  fragments: z.array(text(24)).length(10),
  chores: z.object({
    invoice: text(42),
    tableHeads: z.array(text(12)).length(4),
    tableValues: z.array(text(14)).length(4),
    nudge: text(30),
    nudgeTimes: z.array(text(10)).length(3),
    todo: z.array(text(34)).length(9),
  }),
  morningTime: text(10),
  brief: z.object({
    title: text(36),
    active: text(20),
    needsLabel: text(24),
    doneLabel: text(24),
    restLabel: text(24),
    pending: z.object({ title: text(40), note: text(52), button: text(12) }),
    approved: z.object({ initials: text(2), title: text(40), note: text(52), status: text(10) }),
    overnight: z.array(z.object({ time: text(8), agent: text(16), text: text(46) })).length(4),
    limits: z.object({ can: z.array(text(22)).min(1).max(2), cannot: text(28) }),
    caughtUp: text(50),
    remembered: z.object({ label: text(14), text: text(56), note: text(32) }),
  }),
  companies: z.array(text(24)).min(6).max(12),
  companyCalm: text(22),
  companyBusy: text(22),
}).partial();

const Input = z.object({
  scenes: Scenes.default({}).describe("Narration, emphasis and cue words per scene; omitted scenes keep the example narration."),
  slots: Slots.default({}).describe("On-screen copy; omitted keys keep the example copy."),
  voice: voiceInput("af_heart", 0.92),
  music: z.boolean().default(true),
});
type HumanStoryInput = z.infer<typeof Input>;

export const template: TemplateSpec<HumanStoryInput> = {
  id: "human-story",
  name: "Human story",
  summary: "A narrated ~58 s human story: a person is the glue between their company's tools at night while their AI knows nothing about the company, then a morning brief shows the agents did the legwork inside their limits and one decision waits for their yes. Ends on the pull of what comes next.",
  scenes: V14_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: scene.anchors })),
  compositionId: "human-story",
  film: "v14",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 58,
  input: Input as unknown as z.ZodType<HumanStoryInput>,
  example: {
    scenes: Object.fromEntries(V14_DEFAULT_SCENES.map((scene) => [scene.id, {
      sentences: [...scene.sentences],
      emphasis: (scene.emphasis as readonly (readonly string[])[]).map((words) => [...words]),
      ...(scene.anchors.length ? { anchors: [...scene.anchors] } : {}),
    }])),
    slots: V14_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 0.92 },
    music: true,
  },
  plan(input) {
    const merged = V14_DEFAULT_SCENES.map((scene) => {
      const given = input.scenes[scene.id as SceneId] as { sentences?: string[]; emphasis?: string[][]; anchors?: string[] } | undefined;
      return {
        id: scene.id,
        lead: "lead" in scene ? scene.lead : undefined,
        hold: "hold" in scene ? scene.hold : undefined,
        sentences: given?.sentences ?? [...scene.sentences],
        emphasis: given?.emphasis ?? (scene.emphasis as readonly (readonly string[])[]).map((words) => [...words]),
        anchors: given?.anchors ?? [...scene.anchors],
      };
    });
    return {
      voice: {
        scenes: merged.map(({ id, sentences, lead, hold }) => ({ id, sentences, lead, hold })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 8, hold: 10, closeHold: 96 },
      },
      sound: (timeline) => {
        if (!input.music || !timeline) return [];
        const at = (frame: number) => +(frame / FPS).toFixed(2);
        const starts = timeline.sceneStarts;
        const total = +(timeline.durationInFrames / FPS + 0.1).toFixed(2);
        return [{
          name: "music",
          script: "generate-company-os-v7-music.py",
          // total, the morning light, the lift when the next great companies arrive, the closing question
          args: [total, at(starts[6]), at(starts[9]), at(starts[10])],
          loudnorm: { I: -21, TP: -3, LRA: 9 },
        }];
      },
      props: {
        scenes: merged.map(({ sentences, emphasis, anchors }) => ({ sentences, emphasis, anchors })),
        slots: input.slots,
      },
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[8] + 90) : duration - 30),
    };
  },
};

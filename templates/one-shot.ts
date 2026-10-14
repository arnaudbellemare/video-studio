// One shot (film V12): a narrated ~45 s film that follows a single supplier email
// in one continuous shot. The camera never cuts away: the email is lost in a dark
// inbox, lifted out on the horizon glow, and in the warm world becomes an owned,
// evidenced, approved, receipted and remembered task, before the camera pulls
// back on every other request moving the same way.
import { z } from "zod";
import { V12_DEFAULT_SCENES, V12_DEFAULT_SLOTS } from "../src/films/v12/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { text, voiceInput } from "./common.ts";

const FPS = 30;
const ids = V12_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];

const SHOWS: Record<SceneId, string> = {
  one: "Dark: the supplier email (slots.email) lit alone on a card.",
  supplier: "The sender (slots.email.from) and the amount (slots.email.amount) appear on their cue words.",
  inbox: "The camera pulls back into a dark pile of emails (slots.inbox) while a counter runs up.",
  lost: "The email is forwarded (its subject gains 'Fwd:'), copied (ghost duplicates), and forgotten (it drifts off).",
  turn: "The horizon glow rises and the warm world arrives before the first word.",
  task: "The same card becomes a task (slots.task): the owner and deadline chips land on their cue words.",
  agent: "The agent chip, the evidence (slots.evidence) and the limits (slots.can, slots.cannot) fill the card on their cue words.",
  decide: "The approver's panel (slots.approver) slides in and the cursor presses Approve on the cue word; the card records it (slots.decision).",
  receipt: "A receipt with the full history (slots.receipt) on the first cue word, a memory entry (slots.memory) on the second.",
  flow: "The camera pulls back: other requests (slots.flowTasks) move the same way in lanes above and below, with a large held line.",
  end: "End card: slots.brand large, the second sentence set beneath it.",
};

/** Longest narration line that still fits where the scene sets it on screen. */
const MAX_SENTENCE: Record<SceneId, number> = {
  one: 60, supplier: 60, inbox: 80, lost: 60, turn: 60, task: 80, agent: 80, decide: 80, receipt: 80, flow: 50, end: 60,
};

const scene = (id: SceneId, sentences: number, cues: number) =>
  z.object({
    sentences: z.array(z.string().min(2).max(MAX_SENTENCE[id])).length(sentences).describe(sentences === 1 ? "The narration: one sentence." : `The narration: exactly ${sentences} sentences.`),
    anchors: z.array(z.string().min(1).max(24)).max(cues).optional().describe(cues ? "Cue words, in the scene's cue order: each animation starts when its word is spoken." : "This scene has no cue words."),
  });

const Slots = z.object({
  brand: text(16),
  inbox: z.object({ label: text(12), count: z.number().int().min(2).max(9999), subjects: z.array(text(26)).min(4).max(12) }),
  email: z.object({ from: text(28), initials: text(3), meta: text(28), amount: text(10), subject: text(40), body: text(140), attachment: text(28) }),
  task: z.object({
    label: text(34),
    title: text(32),
    ownerLabel: text(10),
    owner: text(14),
    ownerInitials: text(3),
    due: text(14),
    agent: text(20),
    source: text(52),
    statuses: z.object({ open: text(10), approved: text(10), done: text(10) }),
  }),
  evidenceLabel: text(12),
  evidence: z.array(z.object({ name: text(30), note: text(34) })).length(3),
  limitsLabel: text(18),
  can: z.array(text(24)).min(1).max(2),
  cannot: z.array(text(24)).min(1).max(2),
  decision: z.object({ waiting: text(36), waitingStatus: text(16), approved: text(36), approvedStatus: text(16) }),
  approver: z.object({
    name: text(20),
    initials: text(3),
    role: text(44),
    ask: z.object({ before: text(24), amount: text(10), after: text(56) }),
    evidence: text(48),
    approve: text(12),
    approved: text(12),
    decline: text(12),
  }),
  receipt: z.object({ title: text(24), status: text(12), rows: z.array(z.object({ time: text(6), text: text(46) })).min(3).max(5) }),
  memory: z.object({ label: text(24), text: text(90), note: text(52) }),
  flowTasks: z.array(text(26)).min(4).max(12),
  flowPeople: z.array(text(3)).min(2).max(6),
}).partial();

const Scenes = z.object(Object.fromEntries(V12_DEFAULT_SCENES.map((s) => [s.id, scene(s.id, s.sentences.length, s.anchors.length).optional()])) as Record<SceneId, z.ZodOptional<ReturnType<typeof scene>>>).partial();

const Input = z.object({
  scenes: Scenes.default({}).describe("Narration per scene; omitted scenes keep the example narration."),
  slots: Slots.default({}).describe("On-screen copy; omitted keys keep the example copy."),
  voice: voiceInput("af_heart", 0.95),
  music: z.boolean().default(true),
});
type OneShotInput = z.infer<typeof Input>;

export const template: TemplateSpec<OneShotInput> = {
  id: "one-shot",
  name: "One shot",
  summary: "A narrated ~45 s film that follows one email in a single continuous shot: lost in a dark inbox, lifted out on the horizon glow, then turned into an owned, evidenced, approved, receipted and remembered task, before the camera pulls back on every other request moving the same way.",
  scenes: V12_DEFAULT_SCENES.map((s) => ({ id: s.id, shows: SHOWS[s.id], cues: s.anchors })),
  compositionId: "one-shot",
  film: "v12",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 45,
  input: Input as unknown as z.ZodType<OneShotInput>,
  example: {
    scenes: Object.fromEntries(V12_DEFAULT_SCENES.map((s) => [s.id, { sentences: [...s.sentences], anchors: [...s.anchors] }])),
    slots: V12_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 0.95 },
    music: true,
  },
  plan(input) {
    const merged = V12_DEFAULT_SCENES.map((s) => {
      const given = input.scenes[s.id as SceneId];
      return { id: s.id, lead: "lead" in s ? s.lead : undefined, hold: "hold" in s ? s.hold : undefined, sentences: given?.sentences ?? [...s.sentences], anchors: given?.anchors ?? [...s.anchors] };
    });
    return {
      voice: {
        scenes: merged.map(({ id, sentences, lead, hold }) => ({ id, sentences, lead, hold })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 6, hold: 8, closeHold: 98 },
      },
      sound: (timeline) => {
        if (!input.music || !timeline) return [];
        const at = (frame: number) => +(frame / FPS).toFixed(2);
        const total = +(timeline.durationInFrames / FPS + 0.1).toFixed(2);
        // The score turns warm with the horizon glow (the turn), lifts as the email becomes a task, and closes on the end card.
        return [{
          name: "music",
          script: "generate-company-os-v7-music.py",
          args: [total, at(timeline.sceneStarts[4]), at(timeline.sceneStarts[5] + 4), at(timeline.sceneStarts[10])],
          loudnorm: { I: -21, TP: -3, LRA: 9 },
        }];
      },
      props: {
        scenes: merged.map(({ sentences, anchors }) => ({ sentences, anchors })),
        slots: input.slots,
      },
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[8] + timeline.sceneFrames[8] - 20) : duration - 30),
    };
  },
};

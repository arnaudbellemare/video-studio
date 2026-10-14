// Trust film (film V21, "Trust"): an Apple-style narrated film, about a minute, in which
// every capability is a crafted, animated interface (no screenshots). One request threads
// the film: request → task with owner and deadline → agents that report to a person →
// the limits you set → evidence → an approval the asking agent cannot give itself →
// the replayable record → reviewed memory → a model that must pass your tests → values.
import { z } from "zod";
import { V21_DEFAULT_SCENES, V21_DEFAULT_SLOTS } from "../src/films/v21/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { text, voiceInput } from "./common.ts";

const FPS = 30;
type SceneId = (typeof V21_DEFAULT_SCENES)[number]["id"];

const SHOWS: Record<SceneId, string> = {
  hook: "Frame 0: the approval card with the headline (slots.approval.hook) already on screen; the agent's pointer clicks Approve on 'pay' and is refused.",
  no: "'Blocked' (slots.approval.blocked) lands on the cue word.",
  meet: "White: the logo rises letter by letter.",
  request: "The request card (slots.request) arrives on the cue word.",
  task: "The card becomes the task (slots.task): the owner on 'owner', the deadline on 'deadline'.",
  team: "The owner, then the agents (slots.agents) on 'Agents'; reporting lines draw to the person on the second cue.",
  limits: "The first agent's permissions (slots.permissions); the owner's pointer turns off the one that is not allowed on 'set'.",
  evidence: "Two documents (slots.evidence) are matched field by field on 'work'; the evidence summary arrives on 'evidence'.",
  person: "The approval (slots.approval) waits for the owner.",
  never: "The agent tries to approve and is refused on 'never'; then the owner approves.",
  record: "The receipt (slots.receipt): sealed on 'record', played back step by step on 'replay'.",
  memory: "A lesson (slots.lesson) waits for review, then is remembered once the owner checks it.",
  models: "A new model runs your tests; it takes the job once all pass (slots.models).",
  values: "Black: three short phrases, one per cue word.",
  end: "White end card: the logo, then the spoken tagline.",
};

const sentenceMax = (sentence: string) => Math.max(24, Math.round(sentence.length * 1.3));
const sceneInput = (scene: (typeof V21_DEFAULT_SCENES)[number]) =>
  z.object({
    sentences: z.array(z.string().min(2)).length(scene.sentences.length)
      .superRefine((sentences, ctx) => sentences.forEach((sentence, i) => {
        if (sentence.length > sentenceMax(scene.sentences[i])) ctx.addIssue({ code: "custom", path: [i], message: `at most ${sentenceMax(scene.sentences[i])} characters so the layout holds` });
      }))
      .describe(`Narration: exactly ${scene.sentences.length} sentence(s), about as long as the example.`),
    ...(scene.anchors.length ? { anchors: z.array(text(24)).max(scene.anchors.length).optional().describe("Cue words in spoken order: each animation starts when its word is said.") } : {}),
  });
const Scenes = z.object(Object.fromEntries(V21_DEFAULT_SCENES.map((scene) => [scene.id, sceneInput(scene).partial().optional()]))).partial();

const Slots = z.object({
  brand: text(24),
  request: z.object({ sender: text(28), initials: text(3), time: text(8), subject: text(40), body: text(110), attachment: text(26), amount: text(12) }),
  task: z.object({ title: text(34), owner: text(18), ownerInitials: text(3), ownerRole: text(22), due: text(14) }),
  agents: z.array(z.object({ name: text(18), role: text(26) })).length(3),
  permissions: z.array(z.object({ label: text(26), allowed: z.boolean() })).length(4).describe("Exactly one should be false: the limit the owner switches off."),
  lockedNote: text(20),
  evidence: z.object({ left: text(18), right: text(18), fields: z.array(z.tuple([text(12), text(20)])).length(3), summary: text(24) }),
  approval: z.object({ action: text(36), refused: text(56), approvedAt: text(8), blocked: text(14), hook: text(48).describe("The headline on screen from frame 0 (the hook): readable with the sound off.") }),
  receipt: z.object({ title: text(22), steps: z.array(z.tuple([text(30), text(8)])).length(5), sealed: text(30) }),
  lesson: text(60),
  models: z.object({ current: text(16), candidate: text(16), tests: text(16), adopted: text(34) }),
}).partial();

const Input = z.object({
  scenes: Scenes.default({}).describe("Narration per scene; omitted scenes keep the example."),
  slots: Slots.default({}).describe("On-screen copy; omitted keys keep the example (a fictional supplier invoice)."),
  voice: voiceInput("af_heart", 1),
  music: z.boolean().default(true),
});
type TrustInput = z.infer<typeof Input>;

export const template: TemplateSpec<TrustInput> = {
  id: "trust-film",
  name: "Trust film",
  summary: "An Apple-style narrated film (~55 s) that opens on its most dramatic moment (the hook: an agent blocked from approving its own payment, readable with the sound off), then shows every capability as a crafted, animated interface: a request becomes an owned task, agents work within limits, a person approves what matters, every step is recorded and replayable, memory is reviewed, models must pass your tests. Monochrome, white, one idea per shot.",
  scenes: V21_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: [...scene.anchors] })),
  compositionId: "trust-film",
  film: "v21",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 55,
  input: Input as unknown as z.ZodType<TrustInput>,
  example: {
    scenes: Object.fromEntries(V21_DEFAULT_SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], ...(scene.anchors.length ? { anchors: [...scene.anchors] } : {}) }])),
    slots: V21_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 1 },
    music: true,
  },
  plan(input) {
    const merged = V21_DEFAULT_SCENES.map((scene) => {
      const given = input.scenes[scene.id as SceneId] as { sentences?: string[]; anchors?: string[] } | undefined;
      return {
        id: scene.id,
        lead: "lead" in scene ? scene.lead : undefined,
        hold: "hold" in scene ? scene.hold : undefined,
        sentences: given?.sentences ?? [...scene.sentences],
        anchors: given?.anchors ?? [...scene.anchors],
      };
    });
    const index = (id: SceneId) => V21_DEFAULT_SCENES.findIndex((scene) => scene.id === id);
    return {
      voice: {
        scenes: merged.map(({ id, sentences, lead, hold }) => ({ id, sentences, lead, hold })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 6, hold: 8, closeHold: 110 },
      },
      sound: (timeline) => {
        if (!input.music || !timeline) return [];
        const at = (frame: number) => +(frame / FPS).toFixed(2);
        const starts = timeline.sceneStarts;
        return [{
          name: "music",
          script: "generate-company-os-v7-music.py",
          // total, the release after the hook (the logo), the pulse (the first request), the end card
          args: [+(timeline.durationInFrames / FPS + 0.1).toFixed(2), at(starts[index("meet")]), at(starts[index("request")] + 4), at(starts[index("end")])],
          loudnorm: { I: -21, TP: -3, LRA: 9 },
        }];
      },
      props: { scenes: merged.map(({ sentences, anchors }) => ({ sentences, anchors })), slots: input.slots },
      // The cover is the hook payoff: the headline and "Blocked".
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[index("no")] + timeline.sceneFrames[index("no")] - 18) : 60),
    };
  },
};

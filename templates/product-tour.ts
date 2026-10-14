// Product tour (film V13): a 45 s voiced film that follows one request. A dark
// opening lifts it out of an inbox of hundreds, then the warm world turns it into
// owned, evidenced, approved and remembered work while the camera tours the
// customer's own product screenshots, zooming to the region each spoken word names.
import { z } from "zod";
import { V13_DEFAULT_SCENES, V13_DEFAULT_SHOTS, V13_DEFAULT_SLOTS, V13_SCREEN } from "../src/films/v13/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { text, voiceInput } from "./common.ts";

const FPS = 30;
const ids = V13_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];

const SHOWS: Record<SceneId, string> = {
  one: "Dark open: one request card (slots.email), lit alone.",
  supplier: "The sender (slots.email.sender) is marked on the first cue word and the amount (slots.email.amount) appears on the second.",
  inbox: "The card is lost in a dark pile of slots.inbox.count inbox items (slots.inbox.subjects); a counter runs up on the cue word.",
  lost: "The request is forwarded, duplicated and drifts away, one beat per cue word.",
  turn: "The horizon light rises and the warm world arrives before the first word; the product screens begin (shots.today).",
  task: "The product screen for the task (shots.task): the camera zooms to the owner row on the cue word.",
  agent: "The workflow screen (shots.workflow) zooms to the recorded evidence on the second cue word, then the agent's limits (shots.agent) on the third.",
  decide: "The home screen with the item waiting for a person (shots.approval), zoomed on the first cue word.",
  receipt: "The run history (shots.record): the receipt on the first cue word, the company's memory on the second.",
  flow: "Pull back to the all-tasks screen (shots.overview) under the held closing line.",
  end: "Ivory end card: slots.brand and the spoken tagline.",
};

/** Cue words and sentence counts are the film's; a sentence may run about 40% longer than the example. */
const sentenceMax = (sentence: string) => Math.max(30, Math.round(sentence.length * 1.4));
const sceneInput = (scene: (typeof V13_DEFAULT_SCENES)[number]) =>
  z.object({
    sentences: z.array(z.string().min(2)).length(scene.sentences.length)
      .superRefine((sentences, ctx) => sentences.forEach((sentence, i) => {
        if (sentence.length > sentenceMax(scene.sentences[i])) ctx.addIssue({ code: "custom", path: [i], message: `at most ${sentenceMax(scene.sentences[i])} characters so the layout holds` });
      }))
      .describe(`Narration: exactly ${scene.sentences.length} sentence(s), about as long as the example.`),
    ...(scene.anchors.length ? { anchors: z.array(text(24)).max(scene.anchors.length).optional().describe("Cue words, in the order they are spoken: each animation starts when its word is spoken.") } : {}),
  });
const Scenes = z.object(Object.fromEntries(V13_DEFAULT_SCENES.map((scene) => [scene.id, sceneInput(scene).partial().optional()]))).partial();

const BUNDLED = /^company-os-v13\/zeron\/[a-z0-9-]+\.jpg$/;
const image = z.string().max(2048).refine((value) => BUNDLED.test(value) || (URL.canParse(value) && new URL(value).protocol === "https:"), "an https:// image URL, or a bundled screenshot path such as company-os-v13/zeron/home-today.jpg")
  .describe("The screenshot: an https:// URL the renderer loads, or a bundled screenshot path. About 3:2 (1320x881 is ideal); other ratios are cropped to fill.");
const view = z.object({
  cx: z.number().min(0).max(V13_SCREEN.width).describe(`Focus point x in the ${V13_SCREEN.width}x${V13_SCREEN.height} screenshot space.`),
  cy: z.number().min(0).max(V13_SCREEN.height).describe("Focus point y."),
  z: z.number().min(1).max(3).describe("Zoom; 1 shows the whole screenshot."),
});
const shot = (views: number, role: string) => z.object({ image: image.optional(), views: z.array(view).length(views).optional().describe(`${views} camera views, in order. ${role}`) }).optional();
const Shots = z.object({
  today: shot(2, "Start of the tour; then the drift toward the task."),
  task: shot(4, "Whole screen; the owner row; the due date; hold into the agent scene."),
  workflow: shot(3, "Opening; the recorded result on 'evidence'; the limit on 'limits'."),
  agent: shot(3, "Opening; the limit itself; hold into the decision."),
  approval: shot(3, "Opening; the waiting-for-a-person item on 'person'; hold."),
  record: shot(5, "Opening; the receipt on 'receipt'; the history; the memory on 'remembers'; hold."),
  overview: shot(3, "The list of tasks; whole screen; whole screen."),
}).partial();

const Slots = z.object({
  brand: text(18).describe("The wordmark on the end card."),
  inbox: z.object({ label: text(12), count: z.number().int().min(20).max(999), subjects: z.array(text(26)).min(4).max(12) }),
  email: z.object({ sender: text(24), senderInitials: text(3), meta: text(28), amount: text(10), subject: text(42), body: text(120), attachment: text(24) }),
  shots: Shots.describe("The product screens: image and camera views per shot; omitted shots keep the bundled originals."),
}).partial();

const Input = z.object({
  scenes: Scenes.default({}).describe("Narration per scene; omitted scenes keep the example narration."),
  slots: Slots.default({}).describe("On-screen copy and product screens; omitted keys keep the example."),
  voice: voiceInput("af_heart", 0.95),
  music: z.boolean().default(true),
});
type ProductTourInput = z.infer<typeof Input>;

export const template: TemplateSpec<ProductTourInput> = {
  id: "product-tour",
  name: "Product tour",
  summary: "A narrated ~45 s film that follows one request from a lost email to owned, evidenced, approved and remembered work, touring your own product screenshots with zooms keyed to the spoken words. Dark opening, warm turn, ivory end card.",
  scenes: V13_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: scene.anchors })),
  compositionId: "product-tour",
  film: "v13",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 45,
  input: Input as unknown as z.ZodType<ProductTourInput>,
  example: {
    scenes: Object.fromEntries(V13_DEFAULT_SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], ...(scene.anchors.length ? { anchors: [...scene.anchors] } : {}) }])),
    slots: { ...V13_DEFAULT_SLOTS, shots: V13_DEFAULT_SHOTS },
    voice: { voice: "af_heart", speed: 0.95 },
    music: true,
  },
  plan(input) {
    const merged = V13_DEFAULT_SCENES.map((scene) => {
      const given = input.scenes[scene.id as SceneId] as { sentences?: string[]; anchors?: string[] } | undefined;
      return {
        id: scene.id,
        lead: "lead" in scene ? scene.lead : undefined,
        hold: "hold" in scene ? scene.hold : undefined,
        sentences: given?.sentences ?? [...scene.sentences],
        anchors: given?.anchors ?? [...scene.anchors],
      };
    });
    return {
      voice: {
        scenes: merged.map(({ id, sentences, lead, hold }) => ({ id, sentences, lead, hold })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 6, hold: 8, closeHold: 98 },
      },
      sound: (timeline) => {
        if (!input.music || !timeline) return [];
        const at = (frame: number) => +(frame / FPS).toFixed(2);
        const starts = timeline.sceneStarts;
        const total = +(timeline.durationInFrames / FPS + 0.1).toFixed(2);
        return [{
          name: "music",
          script: "generate-company-os-v7-music.py",
          // total, the warm turn, the pulse (as the task appears), the end card
          args: [total, at(starts[4]), at(starts[5] + 4), at(starts[10])],
          loudnorm: { I: -21, TP: -3, LRA: 9 },
        }];
      },
      props: {
        scenes: merged.map(({ sentences, anchors }) => ({ sentences, anchors })),
        slots: input.slots,
      },
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[6] + 90) : duration - 30),
    };
  },
};

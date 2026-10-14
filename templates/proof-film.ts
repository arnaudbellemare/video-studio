// Proof film (film V20, "Accountable"): an Apple-style narrated film, about a minute.
// One idea per shot: a statement in big type, then the product's own screen with a
// spotlight on the words that prove it. The cue word of each statement takes the gradient.
import { z } from "zod";
import { V20_DEFAULT_SCENES, V20_DEFAULT_SHOTS, V20_DEFAULT_SLOTS, V20_SCREEN } from "../src/films/v20/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { text, voiceInput } from "./common.ts";

const FPS = 30;
type SceneId = (typeof V20_DEFAULT_SCENES)[number]["id"];

const SHOWS: Record<SceneId, string> = {
  open: "Black. The opening line in big type, word by word.",
  trust: "Black. The question; the cue word turns to the gradient.",
  meet: "White. The logo rises, letter by letter, on the cue word.",
  needs: "The product window rises in (shots.home); the spotlight lands on the cue word.",
  owner: "The screen changes to shots.task; the camera finds the owner on the cue word.",
  team: "shots.roster: the whole team lights, then the reporting line on the second cue.",
  limits: "shots.agent: the limit itself, then the supervision settings.",
  person: "shots.review: the waiting-for-a-person state.",
  never: "White statement; the cue word takes the gradient.",
  record: "The window returns on shots.workflow: the record, then the replay controls.",
  memory: "White, two lines; the cue words take the gradient.",
  models: "White statement.",
  values: "Black. Three short phrases, one per cue word.",
  end: "White end card: the logo rises, then the spoken tagline.",
};

const sentenceMax = (sentence: string) => Math.max(24, Math.round(sentence.length * 1.35));
const sceneInput = (scene: (typeof V20_DEFAULT_SCENES)[number]) =>
  z.object({
    sentences: z.array(z.string().min(2)).length(scene.sentences.length)
      .superRefine((sentences, ctx) => sentences.forEach((sentence, i) => {
        if (sentence.length > sentenceMax(scene.sentences[i])) ctx.addIssue({ code: "custom", path: [i], message: `at most ${sentenceMax(scene.sentences[i])} characters so the layout holds` });
      }))
      .describe(`Narration: exactly ${scene.sentences.length} sentence(s), about as long as the example. Big type: keep it short.`),
    ...(scene.anchors.length ? { anchors: z.array(text(24)).max(scene.anchors.length).optional().describe("Cue words in spoken order: the camera, spotlight and gradient act when each is said.") } : {}),
  });
const Scenes = z.object(Object.fromEntries(V20_DEFAULT_SCENES.map((scene) => [scene.id, sceneInput(scene).partial().optional()]))).partial();

const image = z.string().max(2048).refine((value) => /^company-os-v13\/zeron\/[a-z0-9-]+\.jpg$/.test(value) || /^media:med_[0-9a-f]{16}$/.test(value) || (URL.canParse(value) && new URL(value).protocol === "https:"), "an https:// image URL, a media:<id> from the library, or a bundled screenshot path")
  .describe(`A product screenshot, ideally ${V20_SCREEN.width}x${V20_SCREEN.height} (3:2); other sizes are drawn into that space.`);
const view = z.object({ cx: z.number().min(0).max(V20_SCREEN.width), cy: z.number().min(0).max(V20_SCREEN.height), z: z.number().min(1).max(2.2) });
const spot = z.object({ x: z.number().min(0), y: z.number().min(0), w: z.number().min(8), h: z.number().min(8) }).nullable();
const Shots = z.object(Object.fromEntries(Object.entries(V20_DEFAULT_SHOTS).map(([name, shot]) => [name, z.object({
  image: image.optional(),
  views: z.array(view).length(shot.views.length).optional().describe(`${shot.views.length} camera views (screenshot pixels): the scene's opening, then one per cue word.`),
  spots: z.array(spot).length(shot.spots.length).optional().describe(`${shot.spots.length} spotlight rectangle(s) in screenshot pixels, one per cue word: the words that prove the line.`),
}).optional()]))).partial();

const Input = z.object({
  scenes: Scenes.default({}).describe("Narration per scene; omitted scenes keep the example."),
  slots: z.object({ brand: text(24).optional(), shots: Shots.optional() }).default({}).describe("Product screens with their camera views and spotlights."),
  voice: voiceInput("af_heart", 0.92),
  music: z.boolean().default(true),
});
type ProofInput = z.infer<typeof Input>;

export const template: TemplateSpec<ProofInput> = {
  id: "proof-film",
  name: "Proof film",
  summary: "An Apple-style narrated film (~60 s): short statements in big type, each proved on your real product screens with a spotlight on the exact words, then your values on black and the logo. For showing what a product can be trusted with.",
  scenes: V20_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: [...scene.anchors] })),
  compositionId: "proof-film",
  film: "v20",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 62,
  input: Input as unknown as z.ZodType<ProofInput>,
  example: {
    scenes: Object.fromEntries(V20_DEFAULT_SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], ...(scene.anchors.length ? { anchors: [...scene.anchors] } : {}) }])),
    slots: { ...V20_DEFAULT_SLOTS, shots: V20_DEFAULT_SHOTS },
    voice: { voice: "af_heart", speed: 0.92 },
    music: true,
  },
  plan(input) {
    const merged = V20_DEFAULT_SCENES.map((scene) => {
      const given = input.scenes[scene.id as SceneId] as { sentences?: string[]; anchors?: string[] } | undefined;
      return {
        id: scene.id,
        lead: "lead" in scene ? scene.lead : undefined,
        hold: "hold" in scene ? scene.hold : undefined,
        sentences: given?.sentences ?? [...scene.sentences],
        anchors: given?.anchors ?? [...scene.anchors],
      };
    });
    const index = (id: SceneId) => V20_DEFAULT_SCENES.findIndex((scene) => scene.id === id);
    return {
      voice: {
        scenes: merged.map(({ id, sentences, lead, hold }) => ({ id, sentences, lead, hold })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 6, hold: 8, closeHold: 100 },
      },
      sound: (timeline) => {
        if (!input.music || !timeline) return [];
        const at = (frame: number) => +(frame / FPS).toFixed(2);
        const starts = timeline.sceneStarts;
        return [{
          name: "music",
          script: "generate-company-os-v7-music.py",
          // total, the turn to light (the logo), the pulse (the product arrives), the end card
          args: [+(timeline.durationInFrames / FPS + 0.1).toFixed(2), at(starts[index("meet")]), at(starts[index("needs")] + 4), at(starts[index("end")])],
          loudnorm: { I: -21, TP: -3, LRA: 9 },
        }];
      },
      props: { scenes: merged.map(({ sentences, anchors }) => ({ sentences, anchors })), slots: input.slots },
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[index("person")] + 70) : duration - 30),
    };
  },
};

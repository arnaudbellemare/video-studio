// Voiced explainer (film V16): a one-minute narrated product explainer. Captions
// bottom-left with marked key words, an iso-tile hero, an exploded layer diagram,
// a paper collage, a task card, an agent field with a limit line, approval with a
// receipt, a replay log, memory folders, connectors, and a rotating end card.
import { z } from "zod";
import { V16_DEFAULT_SCENES, V16_DEFAULT_SLOTS } from "../src/films/v16/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { sceneInput, text, voiceInput } from "./common.ts";

const FPS = 30;
const ids = V16_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];

const SHOWS: Record<SceneId, string> = {
  this: "Dark open: one ivory tile with a clay glow; the product name is spoken.",
  system: "An exploded diagram of four layers with leader-line labels (slots.layers), each lit on its cue word.",
  requests: "Three paper items (slots.email, slots.call, slots.message) land on their cue words and fold into tiles.",
  owned: "A task card (slots.task): owner, due date, then two evidence files, each on its cue word.",
  agents: "A field of tiles lit by agents in a wave that stops at a dashed limit line (slots.limitLabel).",
  fence: "Allowed chips (slots.can) and locked chips (slots.cannot) appear on their cue words, then slots.fenceNote.",
  waits: "One clay tile rises and waits for a person (slots.waiting).",
  approve: "An approve button pressed on the first cue word; a receipt slip (slots.receipt) prints on the second.",
  replay: "A running clock and a log (slots.log) replaying who did what; the last row is highlighted on the last cue.",
  memory: "A card of learned knowledge (slots.memory) filed into folders (slots.folders).",
  connect: "Four connectors (slots.connectors) wire to a central tile, each on its cue word.",
  end: "White end card: slots.brand with rotating phrase chips (slots.endPhrases); the first phrase stays.",
};

const layer = z.object({ name: text(14), detail: text(52) });
const file = z.object({ name: text(28), note: text(34) });
const Slots = z.object({
  brand: text(24),
  endPhrases: z.array(text(38)).min(1).max(4),
  layers: z.array(layer).length(4),
  email: z.object({ header: text(40), subject: text(34) }),
  call: z.object({ header: text(34), note: text(60) }),
  message: z.object({ header: text(34), text: text(48) }),
  task: z.object({ label: text(30), title: text(34), ownerInitials: text(3), owner: text(28), due: text(20), files: z.array(file).min(1).max(2) }),
  limitLabel: text(16),
  can: z.array(text(16)).min(1).max(3),
  cannot: z.array(text(18)).min(1).max(2),
  fenceNote: text(28),
  waiting: z.object({ label: text(22), title: text(30), approverInitial: text(2), status: text(28) }),
  approve: z.object({ button: text(22), done: text(14) }),
  receipt: z.object({ title: text(24), rows: z.array(z.object({ key: text(12), value: text(24) })).min(1).max(6) }),
  log: z.array(z.object({ time: z.string().regex(/^\d{2}:\d{2}:\d{2}$/), who: text(16), what: text(44) })).min(1).max(5),
  folders: z.array(text(14)).length(4),
  memory: z.object({ label: text(18), text: text(90), note: text(52) }),
  connectors: z.array(text(12)).length(4),
}).partial();

const Scenes = z.object(Object.fromEntries(V16_DEFAULT_SCENES.map((scene) => [scene.id, sceneInput(scene.sentences.length, Math.max(1, scene.anchors.length)).optional()])) as Record<SceneId, z.ZodOptional<ReturnType<typeof sceneInput>>>).partial();

const Input = z.object({
  scenes: Scenes.default({}).describe("Narration per scene; omitted scenes keep the example narration."),
  slots: Slots.default({}).describe("On-screen copy; omitted keys keep the example copy."),
  voice: voiceInput("af_heart", 1.0),
  music: z.boolean().default(true),
});
type VoicedExplainerInput = z.infer<typeof Input>;

export const template: TemplateSpec<VoicedExplainerInput> = {
  id: "voiced-explainer",
  name: "Voiced explainer",
  summary: "A narrated ~55 s product explainer in twelve scenes: captions with marked key words, an iso-tile hero, a layer diagram, request collage, task card, agent limits, approval with a receipt, replay, memory and connectors, ending on a rotating-phrase end card.",
  scenes: V16_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: scene.anchors })),
  compositionId: "voiced-explainer",
  film: "v16",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 54,
  input: Input as unknown as z.ZodType<VoicedExplainerInput>,
  example: {
    scenes: Object.fromEntries(V16_DEFAULT_SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], keys: [...scene.keys], anchors: [...scene.anchors] }])),
    slots: V16_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 1.0 },
    music: true,
  },
  plan(input) {
    const merged = V16_DEFAULT_SCENES.map((scene) => {
      const given = input.scenes[scene.id as SceneId];
      return { id: scene.id, lead: "lead" in scene ? scene.lead : undefined, sentences: given?.sentences ?? [...scene.sentences], keys: given?.keys ?? [...scene.keys], anchors: given?.anchors ?? [...scene.anchors] };
    });
    return {
      voice: {
        scenes: merged.map(({ id, sentences, lead }) => ({ id, sentences, lead })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 6, hold: 10, closeHold: 120 },
      },
      sound: (timeline) => {
        if (!input.music || !timeline) return [];
        const at = (i: number) => +(timeline.sceneStarts[i] / FPS).toFixed(3);
        const total = +(timeline.durationInFrames / FPS + 0.07).toFixed(2);
        return [{
          name: "music",
          script: "generate-company-os-v8-music.py",
          args: [total, JSON.stringify([1, 2, 3, 4, 5].map(at)), at(6), at(7), at(7), at(11), at(11)],
          loudnorm: { I: -22, TP: -3, LRA: 9 },
        }];
      },
      props: {
        scenes: merged.map(({ sentences, keys, anchors }) => ({ sentences, keys, anchors })),
        slots: input.slots,
      },
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[11] + 200) : duration - 30),
    };
  },
};

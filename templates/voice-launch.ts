// Voice launch (film V7): a ~70 s voice-driven launch film. A dark cold open with
// hard cuts (a particle field with counters, four channel shots, a text wall), then
// a warm light world where every word appears as it is spoken: fragments that land
// on the words that name them, a studio display filling in a task, an approval card,
// connectors and three steps, ending on the name.
import { z } from "zod";
import { V7_DEFAULT_SCENES, V7_DEFAULT_SLOTS } from "../src/films/v7/defaults.ts";
import { partialSlots, sceneSchemas, v7Shapes } from "../src/films/v7/schema.ts";
import type { TemplateSpec } from "./types.ts";
import { voiceInput } from "./common.ts";

const FPS = 30;
const ids = V7_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];
const indexOf = (id: SceneId) => ids.indexOf(id);

const SHOWS: Record<SceneId, string> = {
  signals: "Dark open: a 3D particle field; four counters (slots.counters) run up while the line is spoken.",
  channels: "Hard cuts, one per word of the line (exactly four words): an inbox (slots.inbox), a chat transcript (slots.transcript), invoice figures (slots.invoicePrefix, slots.currency) and a call waveform (slots.callCaption). The spoken word is set large.",
  sense: "The first sentence small, then the second large over a scrolling text wall (slots.wallPhrase).",
  sifting: "Warm world begins. Floating fragments (slots.siftCards) land on their cue words: inboxes, threads, spreadsheets, owns.",
  hundreds: "Two motion-smeared phrases (slots.sweeps) sweep across the frame, then counterparties (slots.counterparties) float in around the line.",
  fragments: "A tilted stack of nine documents (slots.documentKinds) that scatters on the cue word.",
  changes: "The line is typed with a cursor: the scene's sentence, without its final full stop.",
  platform: "The line alone, large, centred.",
  monitor: "A studio display showing a task (slots.screen): owner chip, history rows and evidence cards each fill in on their cue word, then the camera pushes toward the evidence.",
  approve: "The agent's steps and a pending payment on an approval card (slots.approveCard); the approve button turns into a recorded approval.",
  connectors: "Nine connector tiles (slots.connectors) appear from the cue word.",
  steps: "Three steps (slots.steps) light on their cue words along a progress line.",
  end: "End card: slots.brand set large with a mark; the second sentence appears beneath it.",
};

const Scenes = sceneSchemas(V7_DEFAULT_SCENES);
const Input = z.object({
  scenes: Scenes.default({}).describe("Narration per scene; omitted scenes keep the example narration. Each scene has the example's number of sentences."),
  slots: partialSlots(v7Shapes).default({}).describe("On-screen copy; omitted keys keep the example copy."),
  voice: voiceInput("af_heart", 0.95),
  music: z.boolean().default(true),
});
type VoiceLaunchInput = Omit<z.infer<typeof Input>, "scenes" | "slots"> & {
  scenes: Partial<Record<SceneId, { sentences: string[]; anchors?: string[] }>>;
  slots: Partial<typeof V7_DEFAULT_SLOTS>;
};

export const template: TemplateSpec<VoiceLaunchInput> = {
  id: "voice-launch",
  name: "Voice launch",
  summary: "A narrated ~70 s launch film in thirteen scenes: a dark cold open with hard cuts (particle field and counters, inbox, transcript, invoices, call), then a warm world where every word lands as it is spoken, with fragments, a studio display filling in a task, an approval card, connectors, three steps and the name.",
  scenes: V7_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: scene.anchors })),
  compositionId: "voice-launch",
  film: "v7",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 69,
  input: Input as unknown as z.ZodType<VoiceLaunchInput>,
  example: {
    scenes: Object.fromEntries(V7_DEFAULT_SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], anchors: [...scene.anchors] }])),
    slots: V7_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 0.95 },
    music: true,
  },
  plan(input) {
    const merged = V7_DEFAULT_SCENES.map((scene) => {
      const given = input.scenes[scene.id as SceneId];
      return { id: scene.id, sentences: given?.sentences ?? [...scene.sentences], anchors: given?.anchors ?? [...scene.anchors] };
    });
    return {
      voice: {
        scenes: merged.map(({ id, sentences }) => ({ id, sentences })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 8, hold: 16, closeHold: 96 },
      },
      sound: (timeline) => {
        if (!input.music || !timeline) return [];
        const at = (id: SceneId) => +(timeline.sceneStarts[indexOf(id)] / FPS).toFixed(2);
        const total = +(timeline.durationInFrames / FPS + 0.07).toFixed(2);
        // Dark drone until the warm world (sifting), a lift on "changes", the closing chord on the end card.
        return [{ name: "music", script: "generate-company-os-v7-music.py", args: [total, at("sifting"), at("changes"), at("end")], loudnorm: { I: -21, TP: -3, LRA: 9 } }];
      },
      props: {
        scenes: merged.map(({ sentences, anchors }) => ({ sentences, anchors })),
        slots: input.slots,
      },
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[indexOf("end")] + 90) : duration - 30),
    };
  },
};

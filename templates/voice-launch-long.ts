// Voice launch, long (film V10): the voice launch film remade with a longer
// "dozens of tools / hundreds of conversations" beat: each phrase lands, rests where
// it can be read and is held, over twelve tools and then a wall of conversation threads.
import { z } from "zod";
import { V10_DEFAULT_SCENES, V10_DEFAULT_SLOTS } from "../src/films/v10/defaults.ts";
import { partialSlots, sceneSchemas, v10Shapes } from "../src/films/v7/schema.ts";
import type { TemplateSpec } from "./types.ts";
import { voiceInput } from "./common.ts";

const FPS = 30;
type SceneId = (typeof V10_DEFAULT_SCENES)[number]["id"];
const indexOf = (id: SceneId) => V10_DEFAULT_SCENES.findIndex((scene) => scene.id === id);

const SHOWS: Record<SceneId, string> = {
  signals: "Dark open: a 3D particle field; four counters (slots.counters) run up while the line is spoken.",
  channels: "Hard cuts, one per word of the line (exactly four words): an inbox (slots.inbox), a chat transcript (slots.transcript), invoice figures (slots.invoicePrefix, slots.currency) and a call waveform (slots.callCaption).",
  sense: "The first sentence small, then the second large over a scrolling text wall (slots.wallPhrase).",
  sifting: "Warm world begins. Floating fragments (slots.siftCards) land on their cue words: inboxes, threads, spreadsheets, owns.",
  hundreds: "Held for about 8 s: the first phrase (slots.phrases.first) arrives smeared, rests and holds while twelve tools (slots.tools) gather in two arcs; it leaves as the second and third phrases (slots.phrases) stack on two lines over a wall of threads (slots.wall). Two sentences: the first holds a long pause after it.",
  fragments: "A tilted stack of nine documents (slots.documentKinds) that scatters on the cue word.",
  changes: "The line is typed with a cursor: the scene's sentence, without its final full stop.",
  platform: "The line alone, large, centred.",
  monitor: "A studio display showing a task (slots.screen): owner chip, history rows and evidence cards each fill in on their cue word, then the camera pushes toward the evidence.",
  approve: "The agent's steps and a pending payment on an approval card (slots.approveCard); the approve button turns into a recorded approval.",
  connectors: "Nine connector tiles (slots.connectors) appear from the cue word.",
  steps: "Three steps (slots.steps) light on their cue words along a progress line.",
  end: "End card: slots.brand set large with a mark; the second sentence appears beneath it.",
};

const Input = z.object({
  scenes: sceneSchemas(V10_DEFAULT_SCENES).default({}).describe("Narration per scene; omitted scenes keep the example narration. Each scene has the example's number of sentences."),
  slots: partialSlots(v10Shapes).default({}).describe("On-screen copy; omitted keys keep the example copy."),
  voice: voiceInput("af_heart", 0.95),
  music: z.boolean().default(true),
});
type VoiceLaunchLongInput = Omit<z.infer<typeof Input>, "scenes" | "slots"> & {
  scenes: Partial<Record<SceneId, { sentences: string[]; anchors?: string[] }>>;
  slots: Partial<typeof V10_DEFAULT_SLOTS>;
};

/** The original spliced 1.5 s of silence after the first phrase and 2.5 s after the line into the voice track. */
const HUNDREDS_PAUSE_SECONDS = 1.8;
const HUNDREDS_HOLD_FRAMES = 93;

export const template: TemplateSpec<VoiceLaunchLongInput> = {
  id: "voice-launch-long",
  name: "Voice launch, long",
  summary: "The voice launch film remade with a longer middle beat, ~73 s in thirteen scenes: a dark cold open with hard cuts, then a warm world where every word lands as it is spoken. Two phrases about the sprawl (tools, conversations) each arrive, rest and hold long enough to read, before a studio display, approval card, connectors, three steps and the name.",
  scenes: V10_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: scene.anchors })),
  compositionId: "voice-launch-long",
  film: "v10",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 73,
  input: Input as unknown as z.ZodType<VoiceLaunchLongInput>,
  example: {
    scenes: Object.fromEntries(V10_DEFAULT_SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], anchors: [...scene.anchors] }])),
    slots: V10_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 0.95 },
    music: true,
  },
  plan(input) {
    const merged = V10_DEFAULT_SCENES.map((scene) => {
      const given = input.scenes[scene.id as SceneId];
      return { id: scene.id, sentences: given?.sentences ?? [...scene.sentences], anchors: given?.anchors ?? [...scene.anchors] };
    });
    return {
      voice: {
        scenes: merged.map(({ id, sentences }) => (id === "hundreds" ? { id, sentences, pauses: [HUNDREDS_PAUSE_SECONDS], hold: HUNDREDS_HOLD_FRAMES } : { id, sentences })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 8, hold: 16, closeHold: 96 },
      },
      sound: (timeline) => {
        if (!input.music || !timeline) return [];
        const at = (id: SceneId) => +(timeline.sceneStarts[indexOf(id)] / FPS).toFixed(2);
        const total = +(timeline.durationInFrames / FPS + 0.07).toFixed(2);
        // The voice launch score with the original's cues: dark drone until the warm world (sifting), a lift on "changes", the closing chord on the end card.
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

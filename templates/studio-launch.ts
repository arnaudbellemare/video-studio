// Studio launch (film V9): the voice launch script, voice, music and timing re-shot
// with more finish. Every shot has a slow camera, depth and a visual that carries the
// sentence. The film reads the voice launch film's story and timeline (film "v7"), so
// a render carries that film's data plus this film's own copy in slots.
import { z } from "zod";
import { V7_DEFAULT_SCENES } from "../src/films/v7/defaults.ts";
import { V9_DEFAULT_ANCHORS, V9_DEFAULT_SLOTS } from "../src/films/v9/defaults.ts";
import { partialSlots, sceneSchemas, v9Shapes } from "../src/films/v7/schema.ts";
import type { TemplateSpec } from "./types.ts";
import { voiceInput } from "./common.ts";

const FPS = 30;
const SCENES = V7_DEFAULT_SCENES.map((scene, i) => ({ ...scene, anchors: V9_DEFAULT_ANCHORS[i] }));
type SceneId = (typeof V7_DEFAULT_SCENES)[number]["id"];
const indexOf = (id: SceneId) => SCENES.findIndex((scene) => scene.id === id);

const SHOWS: Record<SceneId, string> = {
  signals: "Dark open: a dense 3D particle sea, large counters (slots.counters) running up, and a live event ticker (slots.studioEvents).",
  channels: "Four designed shots, one per word of the line (exactly four words): a flooding inbox (slots.studioInbox), a transcript crawling in perspective (slots.studioTranscript), invoices dealt onto a table (slots.invoicePrefix, slots.currency, slots.studioKinds) and a live call with a radial waveform (slots.callName).",
  sense: "A three-layer text wall with depth (slots.wallPhrase) and a heavier second sentence.",
  sifting: "Warm world after a light flash. Mini components at different depths (slots.studioSift): an email, an inbox count, two chat bubbles, a sheet, a calendar item and a missing owner, each on its cue word.",
  hundreds: "The two smeared phrases (slots.sweeps) over a wall of counterparties (slots.studioWall).",
  fragments: "A 3D document stack (slots.studioKinds) that bursts on the cue word.",
  changes: "The scattered pieces are pulled into the typing cursor; the line is the scene's sentence without its final full stop.",
  platform: "Agents, people and the shared record assemble on their cue words (slots.studioPlatform).",
  monitor: "A studio display showing a task (slots.screen): owner chip, history rows and evidence cards each fill in on their cue word.",
  approve: "The camera closes in on the display; a named cursor (slots.screen.owner) presses approve.",
  connectors: "Eight connector tiles (slots.studioConnectors) wire to a central hub, the first four on their cue words and the rest on the last cue.",
  steps: "Three cards (slots.steps): connectors (slots.studioStepConnectors), rules (slots.studioRules) and first tasks (slots.studioTasks), each lit on its cue word.",
  end: "End card with a glow: slots.brand set large, the second sentence, then a line of small caps (slots.endTags).",
};

const Input = z.object({
  scenes: sceneSchemas(SCENES).default({}).describe("Narration per scene; omitted scenes keep the example narration. Each scene has the example's number of sentences."),
  slots: partialSlots(v9Shapes).default({}).describe("On-screen copy; omitted keys keep the example copy."),
  voice: voiceInput("af_heart", 0.95),
  music: z.boolean().default(true),
});
type StudioLaunchInput = Omit<z.infer<typeof Input>, "scenes" | "slots"> & {
  scenes: Partial<Record<SceneId, { sentences: string[]; anchors?: string[] }>>;
  slots: Partial<typeof V9_DEFAULT_SLOTS>;
};

export const template: TemplateSpec<StudioLaunchInput> = {
  id: "studio-launch",
  name: "Studio launch",
  summary: "The voice launch film re-shot with more finish, ~70 s in thirteen scenes: a 3D particle sea and four designed channel shots, a flash into a warm world of floating components, a document stack that bursts, agents and people around a shared record, a studio display with a cursor approving, connectors wiring to a hub, three step cards and a glowing end card.",
  scenes: SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: scene.anchors })),
  compositionId: "studio-launch",
  // The film plays the voice launch film's story, timeline and audio, so it reads that film's input.
  film: "v7",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 69,
  input: Input as unknown as z.ZodType<StudioLaunchInput>,
  example: {
    scenes: Object.fromEntries(SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], anchors: [...scene.anchors] }])),
    slots: V9_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 0.95 },
    music: true,
  },
  plan(input) {
    const merged = SCENES.map((scene) => {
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
        // The voice launch film's score: dark drone until the warm world (sifting), a lift on "changes", the closing chord on the end card.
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

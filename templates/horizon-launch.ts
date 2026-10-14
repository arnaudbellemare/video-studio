// Horizon launch (film V8): a voiced ~40 s launch film. One sentence is handed across
// textured horizon cuts, then the problem (an assistant that fails, copy and paste
// between tools, a pile of tools), the turn, the name on a horizon glow, the company
// as an isometric diorama, four product close-ups timed to the voice, and a closing
// shot of task chips riding the horizon.
import { z } from "zod";
import { v8IntroGroups, V8_DEFAULT_SCENES, V8_DEFAULT_SLOTS } from "../src/films/v8/defaults.ts";
import type { Timeline } from "../pipeline/voice.ts";
import type { Words } from "../pipeline/words.ts";
import type { TemplateSpec } from "./types.ts";
import { text, voiceInput } from "./common.ts";

const FPS = 30;
const ids = V8_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];

const SHOWS: Record<SceneId, string> = {
  intro: "Opening montage: the sentence is handed across up to three textured horizon cuts, one phrase per cut, each with a click.",
  middleman: "Two windows (slots.middleman): a value is copied from an email into a sheet with two keycaps, on the first two cue words; an assistant error bubble appears on the third.",
  more: "The second problem: tool chips (slots.more.tools) pile up from the right on the first cue word while a to-do counter climbs on the second.",
  turn: "A line bends into the horizon under one serif sentence.",
  reveal: "The brand name (slots.brand) lands on a horizon glow with a chime.",
  diorama: "The company as an isometric diorama: desks with people (slots.people) and agents around a central record, task packets (slots.packets) flowing in and out.",
  features: "Four product close-ups, one per sentence, cut on each sentence's start: an owned task, an agent's steps, an approval button, and a recorded log (slots.features).",
  close: "One continuous move on the horizon: task chips (slots.rim) ride the lit rim and speed up on the cue word while the sentence lands.",
  end: "End card on the horizon glow: the brand (slots.brand) and a tagline (slots.endTagline).",
};

/** Sentence count and length limits per scene: they keep each scene long enough for its animation and its text inside the layout. */
const NARRATION: Record<SceneId, { min: number; max: number }[]> = {
  intro: [{ min: 14, max: 50 }],
  middleman: [{ min: 12, max: 44 }, { min: 12, max: 60 }],
  more: [{ min: 16, max: 64 }],
  turn: [{ min: 12, max: 40 }],
  reveal: [{ min: 2, max: 30 }],
  diorama: [{ min: 30, max: 96 }],
  features: [{ min: 10, max: 60 }, { min: 10, max: 60 }, { min: 10, max: 60 }, { min: 10, max: 60 }],
  close: [{ min: 8, max: 34 }],
  end: [{ min: 2, max: 40 }],
};

const sceneShape = (id: SceneId) => {
  const scene = V8_DEFAULT_SCENES.find((candidate) => candidate.id === id)!;
  const sentences = z.tuple(NARRATION[id].map((rule) => z.string().min(rule.min).max(rule.max)) as [z.ZodString, ...z.ZodString[]]).describe("Narration, one string per sentence (exactly this many).");
  return scene.anchors.length
    ? z.object({ sentences, anchors: z.array(z.string().min(1).max(24)).length(scene.anchors.length).describe("Cue words, in the scene's cue order: each animation starts when its word is spoken.").optional() })
    : z.object({ sentences });
};
const Scenes = z.object(Object.fromEntries(ids.map((id) => [id, sceneShape(id).partial().optional()])) as unknown as Record<SceneId, z.ZodOptional<z.ZodType>>).partial();

const Slots = z.object({
  brand: text(18),
  endTagline: text(44),
  middleman: z.object({
    emailTitle: text(28),
    emailLines: z.array(text(30)).length(3).describe("Three lines of the email; the second is highlighted when copied."),
    sheetTitle: text(24),
    sheetRows: z.array(text(24)).length(2),
    sheetNewRow: text(24),
    moved: text(10),
    assistantLabel: text(20),
    assistantMessage: text(60),
  }),
  more: z.object({ tools: z.array(text(12)).length(8), todoLabel: text(16), todoStart: z.number().int().min(0).max(999), todoEnd: z.number().int().min(0).max(999) }),
  people: z.array(text(2)).length(5).describe("Initials of the five people at desks; the other three desks are agents."),
  packets: z.array(text(20)).length(8),
  rim: z.array(text(22)).length(7),
  features: z.object({
    owned: z.object({ word: text(12), sub: text(44), label: text(20), title: text(30), initials: text(3), name: text(16), role: text(14) }),
    assisted: z.object({ word: text(12), sub: text(44), agent: text(20), steps: z.array(text(32)).length(3) }),
    approved: z.object({ word: text(12), sub: text(44), button: text(20), done: text(16) }),
    recorded: z.object({ word: text(12), sub: text(44), log: z.array(text(34)).length(6) }),
  }),
}).partial();

const Input = z.object({
  scenes: Scenes.default({}).describe("Narration and cue words per scene; omitted scenes keep the example."),
  slots: Slots.default({}).describe("On-screen copy; omitted keys keep the example copy. Objects and lists are replaced whole."),
  voice: voiceInput("af_heart", 0.95),
  music: z.boolean().default(true),
});
type HorizonLaunchInput = z.infer<typeof Input>;

type SceneCopy = { sentences?: string[]; anchors?: string[] };

/** The opening sentence's cut times in seconds: a phrase per cut, words spread over the measured sentence as the film does. */
/** Montage cut times (seconds): each word group's first spoken word, measured when available. */
function montageCuts(sentence: string, timeline: Timeline, words?: Words): number[] {
  const tokens = sentence.split(/\s+/).filter(Boolean);
  const sizes = v8IntroGroups(tokens.length);
  const start = timeline.sentenceStarts[0][0], end = timeline.sentenceEnds[0][0];
  const weights = tokens.map((word) => word.replace(/[^\w']/g, "").length + 2.2 + (/[,.;?]$/.test(word) ? 3.2 : 0));
  const total = weights.reduce((a, b) => a + b, 0);
  let index = 0;
  return sizes.map((size, k) => {
    const measured = words?.[0]?.[0]?.[index]?.at;
    const estimated = Math.round(start + ((end - start) * weights.slice(0, index).reduce((a, b) => a + b, 0)) / total);
    const at = measured ?? estimated;
    index += size;
    return (timeline.sceneStarts[0] + (k === 0 ? at : at - 3)) / FPS;
  });
}

export const template: TemplateSpec<HorizonLaunchInput> = {
  id: "horizon-launch",
  name: "Horizon launch",
  summary: "A voiced ~40 s launch film in nine scenes: one sentence across textured horizon cuts, the copy-and-paste problem, the turn, the name on a horizon glow, the company as an isometric diorama, four product close-ups on the voice, and a closing shot of task chips riding the horizon; with a synthesized score.",
  scenes: V8_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: scene.anchors })),
  compositionId: "horizon-launch",
  film: "v8",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 40,
  input: Input as unknown as z.ZodType<HorizonLaunchInput>,
  example: {
    scenes: Object.fromEntries(V8_DEFAULT_SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], ...(scene.anchors.length ? { anchors: [...scene.anchors] } : {}) }])),
    slots: V8_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 0.95 },
    music: true,
  },
  plan(input) {
    const merged = V8_DEFAULT_SCENES.map((scene) => {
      const given = (input.scenes as Record<string, SceneCopy | undefined>)[scene.id];
      return { id: scene.id, sentences: given?.sentences ?? [...scene.sentences], anchors: given?.anchors ?? [...scene.anchors] };
    });
    return {
      voice: {
        // Room to breathe: every line gets a lead and a hold; the four features pause between
        // sentences so each close-up holds long enough to read; the reveal lands and rests.
        scenes: merged.map(({ id, sentences }) => ({
          id,
          sentences,
          ...(id === "features" ? { pauses: sentences.slice(1).map(() => 0.9) } : {}),
          ...(id === "reveal" ? { hold: 44 } : id === "intro" ? { hold: 26 } : id === "turn" ? { hold: 26 } : {}),
        })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 14, hold: 30, closeHold: 110 },
      },
      sound: (timeline, _beat, words) => {
        if (!input.music || !timeline) return [];
        const at = (i: number) => +(timeline.sceneStarts[i] / FPS).toFixed(3);
        const total = Math.ceil((timeline.durationInFrames / FPS) * 10) / 10;
        const cuts = montageCuts(merged[0].sentences[0], timeline, words).map((seconds) => +seconds.toFixed(3));
        return [{
          name: "music",
          script: "generate-company-os-v8-music.py",
          // total, montage cuts, the turn, the reveal, the groove (diorama to the closing shot), the end card
          args: [total, JSON.stringify(cuts), at(3), at(4), at(5), at(7), at(8)],
          loudnorm: { I: -21, TP: -3, LRA: 9 },
        }];
      },
      props: {
        scenes: merged.map(({ sentences, anchors }) => ({ sentences, anchors })),
        slots: input.slots,
      },
      // Mid diorama: every desk, agent and packet is in.
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[5] + 130) : duration - 30),
    };
  },
};

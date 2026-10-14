// Agency launch (film V6): an agency-style SaaS launch video. Pastel mesh worlds,
// frosted-glass UI in depth, a swarm of request cards that drifts, falls through the
// cracks and snaps into a task, named multiplayer cursors, and sound effects
// (whoosh, click, pop, chime) pinned to the UI events, under a voiceover and a soft bed.
import { z } from "zod";
import { V6_DEFAULT_SCENES, V6_DEFAULT_SLOTS } from "../src/films/v6/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { text, voiceInput } from "./common.ts";

const FPS = 30;
const ids = V6_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];

const SHOWS: Record<SceneId, string> = {
  hook: "A pastel mesh world with a drifting swarm of request cards (slots.requests) behind one serif statement.",
  problem: "Sources (slots.sources) slide in as pills with motion trails; a few cards fall through the cracks, then the second statement lands.",
  reveal: "The swarm snaps into a grid and zooms into a task card (slots.task) with its owner (slots.owner) and next step; the brand name (slots.brand) titles the scene.",
  agents: "A tilted spreadsheet window (slots.ledger) checked row by row by a named agent cursor (slots.agentName) beside the owner's cursor, with tool chips (slots.tools) in depth.",
  control: "An approval card (slots.approval) where the owner's cursor clicks Approve; a receipt status appears with a click and a chime.",
  record: "Four pills with motion trails (slots.record.steps) hang on a vertical timeline, then an evidence badge.",
  ask: "An ask box (slots.ask) types a question and sends it; the answer types out with source chips.",
  close: "End card: the brand (slots.brand) with a tagline (slots.close) and a row of six feature glyphs.",
};

/** Narration length limits per scene keep each scene long enough for its fixed animation. */
const NARRATION: Record<SceneId, { count: number; min: number; max: number; statement?: number }> = {
  hook: { count: 1, min: 30, max: 120, statement: 34 },
  problem: { count: 2, min: 24, max: 90, statement: 40 },
  reveal: { count: 2, min: 12, max: 100 },
  agents: { count: 1, min: 50, max: 130, statement: 48 },
  control: { count: 1, min: 50, max: 130, statement: 40 },
  record: { count: 1, min: 36, max: 110, statement: 40 },
  ask: { count: 2, min: 12, max: 80 },
  close: { count: 2, min: 2, max: 100 },
};

const sceneShape = (id: SceneId) => {
  const rule = NARRATION[id];
  const narration = z.array(z.string().min(rule.min).max(rule.max)).length(rule.count).describe("Narration, one string per sentence (exactly this many).");
  return rule.statement
    ? z.object({ sentences: narration, statement: text(rule.statement).describe("The serif statement shown on screen.") })
    : z.object({ sentences: narration });
};
const Scenes = z.object(Object.fromEntries(ids.map((id) => [id, sceneShape(id).partial().optional()])) as unknown as Record<SceneId, z.ZodOptional<z.ZodType>>).partial();

const row = z.tuple([text(10), text(20), text(10), text(10)]);
const Slots = z.object({
  brand: text(18),
  owner: z.object({ name: text(16), initials: text(3) }),
  agentName: text(20),
  requests: z.array(text(26)).length(12).describe("Twelve request cards; the swarm repeats them."),
  sources: z.array(text(14)).length(3).describe("Where requests arrive from, in order."),
  task: z.object({ label: text(20), title: text(30), nextStep: text(24) }),
  ledger: z.object({ title: text(28), app: text(12), columns: z.array(text(10)).length(4), rows: z.array(row).length(4) }),
  tools: z.array(text(12)).length(6),
  approval: z.object({ asking: text(20), title: text(30), detail: text(64), rule: text(44), approve: text(14), decline: text(12), approved: text(30), receipt: text(18) }),
  record: z.object({ steps: z.array(z.object({ label: text(30), detail: text(30) })).length(4), evidence: text(24), files: text(14) }),
  ask: z.object({ heading: text(28), placeholder: text(48), question: text(48), answer: text(100), sources: z.array(text(24)).length(3) }),
  close: z.object({ lead: text(60), emphasis: text(30) }),
}).partial();

const Input = z.object({
  scenes: Scenes.default({}).describe("Narration and statements per scene; omitted scenes keep the example."),
  slots: Slots.default({}).describe("On-screen copy; omitted keys keep the example copy. Objects and lists are replaced whole."),
  voice: voiceInput("af_heart", 0.95),
  music: z.boolean().default(true).describe("The soft music bed under the voice."),
});
type AgencyLaunchInput = z.infer<typeof Input>;

type SceneCopy = { sentences?: string[]; statement?: string };

export const template: TemplateSpec<AgencyLaunchInput> = {
  id: "agency-launch",
  name: "Agency launch",
  summary: "A narrated ~45 s agency-style SaaS launch video in eight scenes: a request swarm that falls through the cracks and snaps into a task, agents working in a spreadsheet, a one-click approval, a step-by-step record, an ask box, and an end card; frosted-glass UI, named cursors, and UI sound effects.",
  scenes: V6_DEFAULT_SCENES.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id] })),
  compositionId: "agency-launch",
  film: "v6",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: 45,
  input: Input as unknown as z.ZodType<AgencyLaunchInput>,
  example: {
    scenes: Object.fromEntries(V6_DEFAULT_SCENES.map((scene) => [scene.id, { sentences: [...scene.sentences], ...("statement" in scene ? { statement: scene.statement } : {}) }])),
    slots: V6_DEFAULT_SLOTS,
    voice: { voice: "af_heart", speed: 0.95 },
    music: true,
  },
  plan(input) {
    const merged = V6_DEFAULT_SCENES.map((scene) => {
      const given = (input.scenes as Record<string, SceneCopy | undefined>)[scene.id];
      return { id: scene.id, sentences: given?.sentences ?? [...scene.sentences], statement: given?.statement ?? ("statement" in scene ? scene.statement : undefined) };
    });
    return {
      voice: {
        scenes: merged.map(({ id, sentences }) => ({ id, sentences })),
        options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 12, hold: 24, closeHold: 80 },
      },
      // The UI sound effects are bundled with the film; the bed is synthesized to the render's length.
      sound: (timeline) => (input.music && timeline
        ? [{ name: "bed", script: "generate-company-os-v6-sound.py", args: [+(timeline.durationInFrames / FPS + 0.1).toFixed(2)], outputFirst: false, loudnorm: { I: -22, TP: -3, LRA: 7 } }]
        : []),
      props: {
        scenes: merged.map(({ sentences, statement }) => ({ sentences, ...(statement ? { statement } : {}) })),
        slots: input.slots,
        music: input.music,
      },
      // The task card with its owner and next step, once all of it has landed.
      posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[2] + 130) : duration - 30),
    };
  },
};

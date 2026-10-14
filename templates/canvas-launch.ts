// Canvas launch (film V19): a voiced ~50 s film at 60 fps shot as one continuous camera
// over an infinite canvas. It follows ONE ITEM through your product: the item in the dark
// (an email, an order, a support request, a photo...); a pull-back through a deep field of
// everything else that arrives, where it gets lost; everything gathered into it as light
// floods out; then the camera follows it along one line of five cards (a record, a helper
// working inside limits, a decision, a proof and what was learned) and pulls out to show it
// as one lane among many, before an iris into your name on the horizon. No cuts.
// The example is the Company OS film (an invoice email); examples/canvas-launch-*.json
// retell it for other products. Any card can show your own screenshot or screen recording.
import { z } from "zod";
import { V19_DEFAULT_BRAND, V19_DEFAULT_SCENES, V19_DEFAULT_SLOTS, V19_FIELD_ICONS, V19_FPS } from "../src/films/v19/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { brandInput, mediaUrl, text, voiceInput } from "./common.ts";

const FPS = V19_FPS;
const ids = V19_DEFAULT_SCENES.map((scene) => scene.id);
type SceneId = (typeof ids)[number];

const SHOWS: Record<SceneId, string> = {
  hook: "Dark canvas, extreme close-up on the one item the story follows (slots.item, or your screenshot); the camera eases back on the cue word.",
  crowd: "The camera pulls far back through a deep field of everything else that arrives (slots.field) with parallax and depth blur; the field's kinds (slots.fieldIcons) light up on their cue words.",
  lost: "The field drifts and dims; the item sinks into it, dimmed and blurred, on the cue word.",
  together: "Every chip streams into the item, which comes back sharp, and warm light floods out of it across the frame.",
  task: "A beam draws right to the first stage card (slots.record: the item becomes a record); the camera follows; the person and date chips land on their cue words.",
  agent: "The camera moves on to the second stage (slots.worker: a helper working): its steps check off from the first cue word, its limits appear on the second.",
  decide: "On to the third stage (slots.decision): a cursor clicks the approve button just after the cue word.",
  receipt: "On to the fourth stage (slots.proof), whose rows fill in and which is marked done; the fifth card (slots.learning) is written below it on the second cue word.",
  scale: "A long pull-out: the line becomes one of seven lanes, each another item (slots.lanes) moving through the same stages (slots.laneStages).",
  end: "Iris into the end card on the horizon glow: your logo or name (brand), then the tagline (slots.tagline).",
};

/** Sentence count and length limits per scene. */
const NARRATION: Record<SceneId, { min: number; max: number }[]> = {
  hook: [{ min: 8, max: 40 }],
  crowd: [{ min: 12, max: 60 }, { min: 12, max: 60 }],
  lost: [{ min: 12, max: 70 }],
  together: [{ min: 12, max: 60 }],
  task: [{ min: 16, max: 80 }],
  agent: [{ min: 16, max: 80 }],
  decide: [{ min: 12, max: 70 }],
  receipt: [{ min: 10, max: 50 }, { min: 10, max: 60 }],
  scale: [{ min: 10, max: 60 }],
  end: [{ min: 2, max: 30 }, { min: 6, max: 44 }],
};

/** Frames held after each scene's narration so the camera move and the card it cues can finish. */
const HOLD: Partial<Record<SceneId, number>> = { hook: 40, crowd: 50, lost: 50, together: 80, task: 70, agent: 100, decide: 110, receipt: 120, scale: 150 };
export type CanvasSceneId = SceneId;

const sceneShape = (id: SceneId) => {
  const scene = V19_DEFAULT_SCENES.find((candidate) => candidate.id === id)!;
  const sentences = z.tuple(NARRATION[id].map((rule) => z.string().min(rule.min).max(rule.max)) as [z.ZodString, ...z.ZodString[]]).describe("Narration, one string per sentence (exactly this many).");
  return scene.anchors.length
    ? z.object({ sentences, anchors: z.array(z.string().min(1).max(24)).length(scene.anchors.length).describe("Cue words, in the scene's cue order: each animation starts when its word is spoken.").optional() })
    : z.object({ sentences });
};
const Scenes = z.object(Object.fromEntries(ids.map((id) => [id, sceneShape(id).partial().optional()])) as unknown as Record<SceneId, z.ZodOptional<z.ZodType>>).partial();

const shot = mediaUrl.optional().describe("Optional screenshot or screen recording (https URL of a PNG, JPEG, WebP, MP4, WebM or MOV) shown inside this card instead of the drawn mock. A recording starts when the card appears. Use a wide capture (about 16:9); it is cropped to fill the card from the top.");
const fieldIcon = z.enum(V19_FIELD_ICONS);

const Slots = z.object({
  tagline: text(44).describe("The line under your logo on the end card."),
  item: z.object({
    who: text(24).describe("Who or what the item comes from (the sender of an email, a customer, a listing)."),
    initials: text(3).describe("Initials in the small round avatar."),
    meta: text(28).describe("A small detail line under the name, such as a channel and time."),
    title: text(40).describe("What the item is: the subject line or name of the request."),
    body: text(120).describe("One or two sentences of the item's content."),
    attachment: text(24).describe("A file name or reference attached to the item."),
    tag: text(12).describe("A short figure at the top right of the card, such as an amount, a count or a level."),
    shot,
  }).describe("The opening card: the one item whose journey the film follows. With a shot, the card shows it instead."),
  field: z.array(text(30)).min(6).max(40).describe("Chips for everything else that arrives around the item (other requests, messages, files); cycled to fill the field."),
  fieldIcons: z.array(fieldIcon).length(4).describe("Icons for the four kinds of chip in the field, in order. The first kind has no cue word; the other three light up on the crowd scene's cue words (default: calls, chats, files)."),
  record: z.object({
    label: text(24).describe("Small caps line at the top left (a reference and a team, for example)."),
    title: text(30).describe("What the item became: the name of the task, order or ticket."),
    status: text(12).describe("A status chip at the top right."),
    personInitials: text(3).describe("Initials in the person chip's avatar."),
    person: text(16).describe("The person who owns it (appears on the first cue word)."),
    due: text(16).describe("A date or deadline chip (appears on the third cue word)."),
    source: text(48).describe("Where it came from, along the bottom edge."),
    shot,
  }).describe("Stage 1: the item becomes a tracked record with an owner and a date."),
  worker: z.object({
    name: text(20).describe("Name of the assistant, automation or team member doing the work."),
    context: text(20).describe("What it is working on, next to its name."),
    steps: z.array(text(40)).min(1).max(3).describe("Steps it completes, checked off one by one from the first cue word."),
    limitsLabel: text(20).describe("Heading above the limit chips."),
    limits: z.array(z.object({ text: text(24), allowed: z.boolean().describe("true shows a tick, false a cross in the accent colour.") })).min(1).max(3).describe("What it may and may not do; they appear on the second cue word."),
    shot,
  }).describe("Stage 2: something works on the item inside limits you set."),
  decision: z.object({
    initials: text(3).describe("Initials in the decider's avatar."),
    name: text(16).describe("The person who decides."),
    role: text(36).describe("Their role."),
    question: text(80).describe("The decision asked of them."),
    evidence: text(44).describe("The line of evidence under the question."),
    approve: text(12).describe("The button that gets clicked."),
    decline: text(12).describe("The other button."),
    done: text(12).describe("What the clicked button says afterwards."),
    shot,
  }).describe("Stage 3: one person decides; a cursor clicks the approve button just after the cue word."),
  proof: z.object({
    title: text(24).describe("Title of the record of what happened."),
    status: text(12).describe("The chip that flips to done once the rows are in."),
    rows: z.array(z.object({ time: text(8).describe("A time or step number."), text: text(40).describe("What happened.") })).min(2).max(5).describe("The trail, filled in one row at a time."),
    shot,
  }).describe("Stage 4: a dated trail of everything that happened to the item."),
  learning: z.object({
    label: text(20).describe("Small caps label above the sentence."),
    text: text(90).describe("What the product now knows because of this item (written word by word, then underlined)."),
    note: text(52).describe("A small source line under it."),
    shot,
  }).describe("Stage 5: what was learned, written below the fourth card."),
  labels: z.object({ item: text(32), record: text(32), worker: text(32), decision: text(32), proof: text(32), learning: text(32) }).describe("Small canvas labels above each card, like node names on a design canvas: the product feature or screen each card stands for (the example uses tool names)."),
  lanes: z.array(text(26)).length(6).describe("Six other items shown in the pull-out, each moving through the same five stages."),
  laneStages: z.array(text(12)).length(5).describe("Names of the five stages on the lanes, in order: the item, then stages 1 to 4."),
  strip: z.string().max(60).describe("A title strip kept on screen at the top of every frame (empty for none): feed rankers sample a few frames to decide what a video is about.").optional(),
  cta: z.string().max(60).describe("A line under the tagline on the end card (empty for none), e.g. a question that invites replies.").optional(),
}).partial();

const makeInput = (voice: { voice: (typeof VOICE_DEFAULT)["voice"]; speed: number }) => z.object({
  brand: brandInput(V19_DEFAULT_BRAND).describe("Your product: the logo (shown light on the dark strip and end card) or name on the end card and title strip, and one accent colour for the film's highlights (beams, dots, the learning card, the horizon)."),
  scenes: Scenes.default({}).describe("Narration and cue words per scene; omitted scenes keep the example."),
  slots: Slots.default({}).describe("On-screen copy and screenshots; omitted keys keep the example copy (the Company OS film). Objects and lists are replaced whole, so give every field of a card you replace."),
  voice: voiceInput(voice.voice, voice.speed),
  music: z.boolean().default(true),
});
const VOICE_DEFAULT = { voice: "af_heart", speed: 1 } as const;
type CanvasInput = z.infer<ReturnType<typeof makeInput>>;
type SceneCopy = { sentences?: string[]; anchors?: string[] };

/** What differs between cuts of the canvas film: format, default script, pacing and extra copy. */
export type CanvasCut = {
  id: string;
  name: string;
  summary: string;
  compositionId: string;
  width: number;
  height: number;
  approxSeconds: number;
  /** Default narration and cue words per scene (defaults to the original film's). */
  script?: Partial<Record<SceneId, SceneCopy>>;
  hold?: Partial<Record<SceneId, number>>;
  closeHold?: number;
  voice?: { voice: "af_heart"; speed: number };
  /** Slot defaults layered over the original film's (e.g. strip, cta). */
  slots?: Record<string, unknown>;
};

/** A canvas-film template for one cut. */
export function canvasTemplate(cut: CanvasCut): TemplateSpec<CanvasInput> {
  const holds = cut.hold ?? HOLD;
  const voice = cut.voice ?? VOICE_DEFAULT;
  const script = V19_DEFAULT_SCENES.map((scene) => ({
    id: scene.id,
    sentences: cut.script?.[scene.id]?.sentences ?? [...scene.sentences],
    anchors: cut.script?.[scene.id]?.anchors ?? [...scene.anchors],
  }));
  const slotDefaults = { ...V19_DEFAULT_SLOTS, ...(cut.slots ?? {}) };
  const Input = makeInput(voice);
  return {
    id: cut.id,
    name: cut.name,
    summary: cut.summary,
    scenes: script.map((scene) => ({ id: scene.id, shows: SHOWS[scene.id], cues: scene.anchors })),
    compositionId: cut.compositionId,
    film: "v19",
    width: cut.width,
    height: cut.height,
    fps: FPS,
    approxSeconds: cut.approxSeconds,
    input: Input as unknown as z.ZodType<CanvasInput>,
    example: {
      scenes: Object.fromEntries(script.map((scene) => [scene.id, { sentences: scene.sentences, ...(scene.anchors.length ? { anchors: scene.anchors } : {}) }])),
      brand: { ...V19_DEFAULT_BRAND },
      slots: slotDefaults,
      voice: { voice: voice.voice, speed: voice.speed },
      music: true,
    },
    plan(input) {
      const merged = script.map((scene) => {
        const given = (input.scenes as Record<string, SceneCopy | undefined>)[scene.id];
        return { id: scene.id, sentences: given?.sentences ?? scene.sentences, anchors: given?.anchors ?? scene.anchors };
      });
      return {
        voice: {
          scenes: merged.map(({ id, sentences }) => ({
            id,
            sentences,
            ...(holds[id] ? { hold: holds[id] } : {}),
            ...(sentences.length > 1 ? { pauses: sentences.slice(1).map(() => 0.5) } : {}),
          })),
          options: { voice: input.voice.voice, speed: input.voice.speed, fps: FPS, lead: 18, hold: 60, closeHold: cut.closeHold ?? 210 },
        },
        sound: (timeline, _beat, words) => {
          if (!input.music || !timeline) return [];
          const s = (frames: number) => +(frames / FPS).toFixed(3);
          const total = Math.ceil((timeline.durationInFrames / FPS) * 10) / 10;
          // A felt pluck on each word of the hook, then the pulse under the crowd.
          const hook = words?.[0]?.flat().map((word) => s(timeline.sceneStarts[0] + word.at)) ?? [s(timeline.sceneStarts[0] + timeline.sentenceStarts[0][0])];
          // The gathering starts on the "together" scene's first cue word (the product's name in the example).
          const nameCue = (merged[3].anchors[0] ?? "").toLowerCase().replace(/[^a-z0-9']/g, "");
          const nameWord = (nameCue ? words?.[3]?.flat().find((word) => word.text.toLowerCase().replace(/[^a-z0-9']/g, "").startsWith(nameCue))?.at : undefined) ?? timeline.sentenceStarts[3][0];
          const reveal = s(timeline.sceneStarts[3] + nameWord);
          return [{
            name: "music",
            script: "generate-company-os-v8-music.py",
            // total, hook plucks, riser from "lost" into the gathering, the groove along the line, the end card
            args: [total, JSON.stringify(hook), Math.min(reveal - 0.8, s(timeline.sceneStarts[2])), reveal, s(timeline.sceneStarts[4]), s(timeline.sceneStarts[9]), s(timeline.sceneStarts[9])],
            loudnorm: { I: -21, TP: -3, LRA: 9 },
          }];
        },
        props: {
          scenes: merged.map(({ sentences, anchors }) => ({ sentences, anchors })),
          slots: { ...(cut.slots ?? {}), ...input.slots },
          brand: input.brand,
        },
        // The approval just after the click.
        posterFrame: (timeline, duration) => (timeline ? Math.min(duration - 1, timeline.sceneStarts[6] + timeline.sentenceEnds[6][0] + 50) : Math.round(duration * 0.6)),
      };
    },
  };
}

export const template = canvasTemplate({
  id: "canvas-launch",
  name: "Canvas launch",
  summary: "A voiced ~50 s film at 60 fps shot as one continuous camera over an infinite canvas, following one item through your product: the item in the dark (an email, an order, a request), lost in a deep field of everything else that arrives, gathered as light floods out, then followed along a line of five cards (a record, a helper working inside limits, a decision, a trail of proof, what was learned) and pulled out to one lane among many; any card can show your own screenshot or screen recording; your logo and accent colour; a synthesized score. No cuts. The example tells the Company OS story; examples/canvas-launch-*.json retell it for other products.",
  compositionId: "canvas-launch",
  width: 1920,
  height: 1080,
  approxSeconds: 50,
});

// Input schemas shared by the templates built on V7's scenes (voice-launch,
// studio-launch, voice-launch-long). Node only: the films never import this.
import { z } from "zod";
import { text } from "../../../templates/common.ts";

type SceneDefault = { readonly id: string; readonly sentences: readonly string[]; readonly anchors: readonly string[] };
export type SceneValue = { sentences: string[]; anchors?: string[] };

/** A spoken line may run about a third longer than the original before the layout gives out. */
const limit = (sentences: readonly string[]) => Math.max(40, Math.round(Math.max(...sentences.map((s) => s.length)) * 1.35));

/**
 * One optional entry per scene: exactly the original's number of sentences (the scenes
 * place each sentence separately), and up to as many cue words as the original scene has.
 * `cues` overrides the count where a film lights more cues than V7 does.
 */
export function sceneSchemas(defaults: readonly SceneDefault[], cues: Record<string, number> = {}) {
  const entries = defaults.map((scene) => {
    const cueCount = Math.max(scene.anchors.length, cues[scene.id] ?? 0);
    const shape = z.object({
      sentences: z.array(z.string().min(2).max(limit(scene.sentences))).length(scene.sentences.length).describe("Narration, one string per sentence."),
      anchors: z.array(z.string().min(1).max(24)).max(Math.max(1, cueCount)).optional().describe("Cue words, in the scene's cue order: each animation starts when its word is spoken."),
    });
    // The channel shots follow the four words of the line: one shot per word.
    const value = scene.id === "channels" ? shape.refine((s) => s.sentences[0].trim().split(/\s+/).length === 4, { message: "the channels line has exactly four words (one shot per word)" }) : shape;
    return [scene.id, value.optional()] as const;
  });
  return z.object(Object.fromEntries(entries)).partial();
}

const counter = z.object({ label: text(14), value: z.number().int().min(0).max(999_999_999) });
const transcriptRow = z.object({ time: z.string().regex(/^\d{2}:\d{2}:\d{2}$/), who: text(12), text: text(44) });

export const screen = z.object({
  nav: z.array(z.object({ label: text(12), badge: z.string().max(3) })).length(6).describe("Sidebar entries; the second one is the open section."),
  search: text(14),
  crumb: text(8),
  avatars: z.array(text(3)).length(2),
  taskLabel: text(30),
  taskTitle: text(30),
  statusWaiting: text(24),
  statusApproved: text(34),
  ownerInitials: text(3),
  owner: text(16),
  chips: z.array(text(28)).length(3),
  history: z.array(z.object({ time: text(6), text: text(44) })).length(4),
  historyNow: text(36),
  approvedRow: z.object({ time: text(6), text: text(40) }),
  nextWaiting: text(46),
  nextDone: text(52),
  evidence: z.array(z.object({ name: text(24), meta: text(24) })).length(2),
});

/** Slots V7 and V9 and V10 share, and V7's own. */
export const brand = text(16);
export const sharedShapes = {
  brand,
  currency: text(3),
  counters: z.array(counter).length(4).describe("Illustrative counters that run up in the first shot (motion, not measurements)."),
  invoicePrefix: text(6),
  wallPhrase: text(40).describe("The phrase that scrolls as a wall behind the second sentence of the third scene."),
  screen,
  steps: z.array(text(12)).length(3).describe("The three steps, in the order they are spoken."),
};

export const v7Shapes = {
  ...sharedShapes,
  inbox: z.array(text(48)).min(1).max(6).describe("Inbox lines in the shot on the first channel word."),
  transcript: z.array(transcriptRow).min(1).max(6).describe("Chat lines in the shot on the second channel word."),
  callCaption: text(34).describe("Caption under the call waveform in the shot on the fourth channel word."),
  siftCards: z.object({ email: text(26), inbox: text(24), chatA: text(26), chatB: text(26), sheetA: text(30), sheetB: text(26), owner: text(16) }),
  sweeps: z.object({ first: text(24), second: text(32) }).describe("The two smeared phrases, in the order they are spoken."),
  counterparties: z.array(z.object({ name: text(22), initials: text(2) })).length(6),
  documentKinds: z.array(text(12)).length(9),
  approveCard: z.object({ agent: text(22), task: text(24), steps: z.array(text(36)).length(3), needs: text(44), approverInitials: text(2), approvedBy: text(28) }),
  connectors: z.array(text(10)).length(9),
};

export const v9Shapes = {
  ...sharedShapes,
  studioInbox: z.array(z.object({ from: text(20), subject: text(36), time: text(6) })).min(1).max(9),
  studioTranscript: z.array(transcriptRow).min(1).max(8),
  callName: text(14),
  studioEvents: z.array(text(20)).min(1).max(8),
  studioSift: z.object({
    email: z.object({ from: text(22), subject: text(34), time: text(6) }),
    inbox: text(24),
    chatA: z.object({ initials: text(2), text: text(26) }),
    chatB: z.object({ initials: text(2), text: text(26) }),
    sheet: text(30),
    event: text(28),
    owner: z.object({ label: text(10), mark: text(4) }),
  }),
  studioWall: z.array(text(22)).length(12),
  studioKinds: z.array(text(12)).length(12),
  studioPlatform: z.object({
    agents: z.array(text(10)).length(3),
    people: z.array(z.object({ initials: text(2), name: text(14) })).length(3),
    recordTitle: text(34),
    recordLines: z.array(text(36)).length(3),
  }),
  studioConnectors: z.array(text(10)).length(8),
  studioStepConnectors: z.array(text(10)).length(4),
  studioRules: z.array(z.object({ rule: text(26), effect: text(20) })).length(3),
  studioTasks: z.array(text(32)).length(4),
  endTags: text(60),
};

export const v10Shapes = (() => {
  const { sweeps: _sweeps, counterparties: _counterparties, ...shared } = v7Shapes;
  return {
    ...shared,
    phrases: z.object({ first: text(16), second: text(14), third: text(14) }).describe("The three held phrases, in the order they are spoken; the second and third stack on two lines."),
    tools: z.array(text(12)).length(12),
    wall: z.array(text(22)).length(12),
    messagesUnit: text(6),
  };
})();

export const partialSlots = (shapes: Record<string, z.ZodType>) => z.object(shapes).partial();

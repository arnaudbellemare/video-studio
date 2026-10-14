// V20 "Accountable": an Apple-style film of what Company OS can be trusted with.
// One idea per shot: a statement, then the real screen that proves it, with a
// spotlight on the exact words. Every claim maps to repository evidence in
// hyper-stigmergic-morphogenesisII/claudedocs/COMPANY_OS_CAPABILITY_MATRIX_2026-09-30.md.
// Plain data (no Remotion imports) so the Node template spec and the film share it.

export type V20Kind = "statement" | "logo" | "product" | "values" | "end";

/** Fixed structure (kind, tone, shot, lead/hold frames) is the film's; sentences and anchors (cue words, in spoken order) are input. */
export const V20_DEFAULT_SCENES = [
  { id: "open", kind: "statement", dark: true, lead: 24, hold: 16, anchors: [], sentences: ["AI can do the work now."] },
  { id: "trust", kind: "statement", dark: true, hold: 30, anchors: ["trust"], sentences: ["The question is whether you can trust it."] },
  { id: "meet", kind: "logo", dark: false, lead: 30, hold: 34, anchors: ["Company"], sentences: ["This is Company OS."] },
  { id: "needs", kind: "product", dark: false, shot: "home", lead: 34, hold: 26, anchors: ["needs"], sentences: ["It starts with what needs you."] },
  { id: "owner", kind: "product", dark: false, shot: "task", hold: 26, anchors: ["owner"], sentences: ["Every piece of work has an owner."] },
  { id: "team", kind: "product", dark: false, shot: "roster", hold: 26, anchors: ["team", "person"], sentences: ["Agents join your team, and report to a person."] },
  { id: "limits", kind: "product", dark: false, shot: "agent", hold: 28, anchors: ["limits", "set"], sentences: ["Each one works within the limits you set."] },
  { id: "person", kind: "product", dark: false, shot: "review", hold: 30, anchors: ["person"], sentences: ["What matters waits for a person."] },
  { id: "never", kind: "statement", dark: false, lead: 20, hold: 34, anchors: ["never"], sentences: ["And the agent that asks can never approve."] },
  { id: "record", kind: "product", dark: false, shot: "workflow", lead: 26, hold: 30, anchors: ["record", "replay"], sentences: ["Every step leaves a record you can replay."] },
  { id: "memory", kind: "statement", dark: false, lead: 20, hold: 30, anchors: ["nothing", "checks"], sentences: ["It learns.", "But nothing is remembered until someone checks."] },
  { id: "models", kind: "statement", dark: false, hold: 32, anchors: ["own"], sentences: ["And a new model only gets the job if it passes your own tests."] },
  { id: "values", kind: "values", dark: true, lead: 26, hold: 40, anchors: ["servers", "data", "rules"], sentences: ["Your servers. Your data. Your rules."] },
  { id: "end", kind: "end", dark: false, lead: 30, anchors: [], sentences: ["Company OS.", "Work you can trust."] },
] as const;

/** Screenshot space: views and spotlights are in these pixels. */
export const V20_SCREEN = { width: 1320, height: 881 };
export type V20View = { cx: number; cy: number; z: number };
export type V20Spot = { x: number; y: number; w: number; h: number };
/**
 * Each product shot: the screen, a camera view for the scene's start and one per cue word,
 * and a spotlight per cue word (null keeps the whole screen lit).
 */
export const V20_DEFAULT_SHOTS: Record<string, { image: string; views: V20View[]; spots: (V20Spot | null)[] }> = {
  home: {
    image: "company-os-v13/zeron/home-needs-you.jpg",
    views: [{ cx: 660, cy: 440, z: 1 }, { cx: 790, cy: 376, z: 1.72 }],
    spots: [{ x: 316, y: 318, w: 942, h: 116 }],
  },
  task: {
    image: "company-os-v13/zeron/task-waiting.jpg",
    views: [{ cx: 760, cy: 430, z: 1.12 }, { cx: 790, cy: 426, z: 2.0 }],
    spots: [{ x: 394, y: 396, w: 790, h: 60 }],
  },
  roster: {
    image: "company-os-v13/zeron/agents.jpg",
    views: [{ cx: 660, cy: 440, z: 1 }, { cx: 788, cy: 562, z: 1.16 }, { cx: 940, cy: 524, z: 1.85 }],
    spots: [{ x: 282, y: 296, w: 1012, h: 532 }, { x: 900, y: 302, w: 112, h: 444 }],
  },
  agent: {
    image: "company-os-v13/zeron/finance-agent.jpg",
    views: [{ cx: 700, cy: 300, z: 1.12 }, { cx: 800, cy: 339, z: 2.2 }, { cx: 520, cy: 739, z: 1.95 }],
    spots: [{ x: 734, y: 322, w: 166, h: 34 }, { x: 342, y: 680, w: 330, h: 118 }],
  },
  review: {
    image: "company-os-v13/zeron/task-waiting.jpg",
    views: [{ cx: 780, cy: 380, z: 1.2 }, { cx: 788, cy: 308, z: 1.85 }],
    spots: [{ x: 398, y: 254, w: 780, h: 108 }],
  },
  workflow: {
    image: "company-os-v13/zeron/workflows-light.jpg",
    views: [{ cx: 700, cy: 400, z: 1.06 }, { cx: 530, cy: 249, z: 2.1 }, { cx: 580, cy: 505, z: 1.9 }],
    spots: [{ x: 296, y: 226, w: 452, h: 46 }, { x: 296, y: 484, w: 542, h: 42 }],
  },
};
export type V20Shots = typeof V20_DEFAULT_SHOTS;

export const V20_DEFAULT_SLOTS = {
  brand: "Company OS",
};
export type V20Slots = typeof V20_DEFAULT_SLOTS;

/* A rough timeline for Remotion Studio and renders without narration input: about 2.6
 * words a second at 30 fps. A real render replaces it with the measured voice. */
function estimate() {
  const fps = 30;
  const sceneFrames: number[] = [];
  const sceneStarts: number[] = [];
  const sentenceStarts: number[][] = [];
  const sentenceEnds: number[][] = [];
  const words: { text: string; at: number }[][][] = [];
  let start = 0;
  for (const scene of V20_DEFAULT_SCENES) {
    const lead = "lead" in scene ? scene.lead : 6;
    const hold = "hold" in scene ? scene.hold : 8;
    let t = lead;
    const starts: number[] = [];
    const ends: number[] = [];
    const sw: { text: string; at: number }[][] = [];
    for (const sentence of scene.sentences) {
      starts.push(t);
      const ws = sentence.split(/\s+/).map((text) => { const at = t; t += Math.round(fps / 2.6) + (/[.,]$/.test(text) ? 6 : 0); return { text, at }; });
      sw.push(ws);
      ends.push(t);
      t += 10;
    }
    const frames = t - 10 + hold + (scene.id === "end" ? 90 : 0);
    sceneStarts.push(start);
    sceneFrames.push(frames);
    sentenceStarts.push(starts);
    sentenceEnds.push(ends);
    words.push(sw);
    start += frames;
  }
  return { timeline: { fps, sceneFrames, sceneStarts, sentenceStarts, sentenceEnds, durationInFrames: start }, words };
}
const ESTIMATE = estimate();
export const V20_DEFAULT_TIMELINE = ESTIMATE.timeline;
export const V20_DEFAULT_WORDS = ESTIMATE.words;

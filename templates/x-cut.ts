// X cut (film V19, 4:5): the canvas film re-cut for X's For You feed, designed against the
// signals in X's open-sourced ranker (github.com/xai-org/x-algorithm, 2026-09-29):
//   - the content embedding sees up to 4 uniformly sampled frames, the post text and an ASR
//     transcript (grox/flows/mm_emb/renderer_v82.py): a title strip keeps every frame
//     self-explanatory and the narration says the product's name and what it does;
//   - replies, quotes and DM shares weigh 5, copy-link shares 20, follows 4
//     (home-mixer/params/param.rs): the end card asks a real question that invites replies;
//   - dwell is scored continuously and not_dwelled / not_interested / mute are negative:
//     a hook on frame 0, tight pacing, no bait;
//   - video views count only past MinVideoDurationMs = 10 s: the cut runs about 35 s.
// The 4:5 frame is an inference for mobile screen share; the ranker code says nothing about aspect.
import { canvasTemplate } from "./canvas-launch.ts";

export const template = canvasTemplate({
  id: "x-cut",
  name: "X cut (4:5)",
  summary: "The canvas film re-cut for X's For You feed at 1080×1350: a title strip on every frame, the product named in the narration, a hook on frame 0, tighter pacing (~35 s) and a reply question on the end card; designed against the signals in X's open-sourced ranker.",
  compositionId: "canvas-launch-x",
  width: 1080,
  height: 1350,
  approxSeconds: 35,
  script: {
    crowd: { sentences: ["Your team gets hundreds a day.", "Calls, chats, files, follow-ups."], anchors: ["hundreds", "calls", "chats", "files"] },
    lost: { sentences: ["The one that matters gets lost."], anchors: ["lost"] },
    together: { sentences: ["Company OS pulls it all into one place."], anchors: ["company", "place"] },
    task: { sentences: ["It becomes a task, with an owner and a date."], anchors: ["task", "owner", "date"] },
    agent: { sentences: ["An AI agent gathers the evidence, inside your limits."], anchors: ["evidence", "limits"] },
    decide: { sentences: ["Then one person makes the call."], anchors: ["then", "call"] },
    receipt: { sentences: ["Every step leaves a receipt.", "And your company remembers what it learned."], anchors: ["receipt", "remembers"] },
  },
  hold: { hook: 26, crowd: 34, lost: 34, together: 66, task: 48, agent: 72, decide: 84, receipt: 96, scale: 110 },
  closeHold: 200,
  voice: { voice: "af_heart", speed: 1.05 },
  slots: {
    strip: "Company OS · AI that works for your company",
    cta: "What would you hand to an agent first?",
  },
});

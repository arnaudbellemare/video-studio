// The music-video pipeline's pure parts: the board audit catches gaps, overlaps, off-beat cuts, missing words, clip
// lengths, repeated pictures, banned treatments and TODOs; captions stay out of platform UI; the master and hook
// rules; coverage and cover proposals; and the AI label and posting copy, which never touch the network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { auditBoard, type BoardShot, draftBoard, framingOf } from "../pipeline/mv/board.ts";
import { postingCopy } from "../pipeline/mv/copy.ts";
import { proposeCovers, sungCoverage } from "../pipeline/mv/coverage.ts";
import { aiDisclosure, toolName } from "../pipeline/mv/labels.ts";
import { hookWindow, insideSafeZone, loudnessVerdict } from "../pipeline/mv/master.ts";

const beats = Array.from({ length: 40 }, (_, i) => i * 0.5);
const shot = (id: string, t0: number, t1: number, more: Partial<BoardShot> = {}): BoardShot => ({ id, t0, t1, seconds: 6, line: null, kind: "motion", plate: `media:med_${id.padStart(16, "0")}`, plates: [], framing: "wide shot", action: "the cat walks", devices: [], ...more });
const gate = (audit: ReturnType<typeof auditBoard>, id: string) => audit.gates.find((g) => g.id === id);

test("a clean board passes every gate", () => {
  const audit = auditBoard([shot("1", 0, 4), shot("2", 4, 8, { kind: "sung", line: "la la la", seconds: 6 }), shot("3", 8, 12)], { beats });
  assert.equal(audit.pass, true, JSON.stringify(audit.gates.filter((g) => g.status === "fail")));
});

test("the audit catches a gap, an overlap and a cut off the beat", () => {
  const gap = auditBoard([shot("1", 0, 4), shot("2", 4.5, 8)], { beats });
  assert.equal(gate(gap, "tile")?.status, "fail");
  assert.match(gate(gap, "tile")?.offenders[0].note ?? "", /0\.50 s gap after s?1/);
  const overlap = auditBoard([shot("1", 0, 4.2), shot("2", 4, 8)], { beats });
  assert.match(gate(overlap, "tile")?.offenders[0].note ?? "", /overlaps the next shot by 0\.20 s/);
  const late = auditBoard([shot("1", 0, 4.2), shot("2", 4.2, 8)], { beats });
  assert.equal(gate(late, "tile")?.status, "pass");
  assert.equal(gate(late, "cuts")?.status, "fail", "4.2 s is 0.2 s off the half-second grid");
  assert.equal(gate(auditBoard([shot("1", 0, 4), shot("2", 4, 8)], { beats: null }), "cuts")?.status, "fail", "no grid: the gate cannot run, so it fails");
  assert.equal(gate(auditBoard([shot("1", 0.4, 4)], { beats }), "tile")?.status, "fail", "a board must start at 0");
});

test("the audit catches missing words, clip lengths, a repeated picture, banned treatments and TODOs", () => {
  const audit = auditBoard([
    shot("1", 0, 4, { kind: "sung", line: null, seconds: 9 }),
    shot("2", 4, 8, { plate: "media:med_0000000000000001" }),
    shot("3", 8, 12, { plate: "media:med_0000000000000001", action: "a slow-motion lens flare" }),
    shot("4", 12, 16, { framing: "TODO" }),
  ], { beats, banned: ["lens flare"] });
  assert.deepEqual(audit.gates.filter((g) => g.status === "fail").map((g) => g.id).sort(), ["banned", "clip_windows", "plates_unique", "todo", "words_typed"]);
  assert.equal(audit.pass, false);
});

test("a board drafts one shot per scene from the plan", () => {
  const shots = draftBoard([{ prompt: "Slow push-in on the cat", seconds: 6, image: "media:med_aaaaaaaaaaaaaaaa" }, { prompt: "the cat sings", seconds: 6, lipSync: true, with: ["MAYA"] }], [4.8, 4.8], [null, "oh oh"], { maya: "media:med_bbbbbbbbbbbbbbbb" });
  assert.deepEqual(shots.map((s) => [s.id, s.t0, s.t1, s.kind, s.plate, s.framing]), [["s1", 0, 4.8, "motion", "media:med_aaaaaaaaaaaaaaaa", "push-in"], ["s2", 4.8, 9.6, "sung", "media:med_bbbbbbbbbbbbbbbb", "TODO"]]);
  assert.equal(framingOf("an extreme close-up, handheld"), "extreme close-up, handheld", "the longer framing wins over the one inside it");
});

test("captions stay out of the platform's UI on a 9:16 screen", () => {
  assert.equal(insideSafeZone({ x: 100, y: 1200, w: 700, h: 200 }), true, "lower third, clear of the bottom 20 %");
  assert.equal(insideSafeZone({ x: 100, y: 1600, w: 700, h: 120 }), false, "under the caption bar");
  assert.equal(insideSafeZone({ x: 100, y: 100, w: 700, h: 100 }), false, "under the top bar");
  assert.equal(insideSafeZone({ x: 300, y: 1000, w: 700, h: 100 }), false, "under the right-hand buttons");
});

test("the master's loudness and the hook window", () => {
  assert.equal(loudnessVerdict({ I: -14.4, TP: -1.2 }).pass, true);
  assert.match(loudnessVerdict({ I: -9, TP: -1 }).reason ?? "", /-9\.0 LUFS/);
  assert.match(loudnessVerdict({ I: -14, TP: 0.5 }).reason ?? "", /true peak/);
  assert.equal(loudnessVerdict(null).pass, false, "unmeasured is not a pass");
  assert.deepEqual(hookWindow(95), { start: 0, seconds: 60, short: false });
  assert.deepEqual(hookWindow(12), { start: 0, seconds: 12, short: true });
});

test("sung coverage and cover proposals come from each take's cut point", () => {
  const takes = [{ scene: 0, seconds: 6, cutAt: null }, { scene: 2, seconds: 6, cutAt: 1.8 }];
  assert.deepEqual(sungCoverage(takes), [{ scene: 0, coverage: 1 }, { scene: 2, coverage: 0.3 }]);
  const covers = proposeCovers(takes);
  assert.deepEqual(covers.map((c) => [c.scene, c.from, c.to, c.options]), [[2, 1.8, 6, ["another_take", "motion_insert"]]]);
});

test("the AI label and posting copy always name AI, and never touch the network", () => {
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = (() => { throw new Error("no network in labels or copy"); }) as typeof fetch;
  try {
    assert.equal(toolName({ provider: "openrouter", model: "minimax/hailuo-3" }), "Hailuo 3 (minimax via openrouter)");
    assert.equal(toolName({ provider: "fake", model: "fake/i2v" }), "I2v (fake)", "letters and digits in a name stay together");
    const label = aiDisclosure([{ provider: "openrouter", model: "minimax/hailuo-3" }, { provider: "openrouter", model: "minimax/hailuo-3" }]);
    assert.deepEqual([label.required, label.tools], [true, ["Hailuo 3 (minimax via openrouter)"]]);
    const copy = postingCopy({ title: "Cat Rock", firstPrompt: "the cat plays guitar on a rooftop" }, label);
    assert.match(copy.text, /Made with AI: Hailuo 3 \(minimax via openrouter\)\./);
    assert.equal(copy.draft, true);
    assert.match(postingCopy({ title: "", firstPrompt: null }, aiDisclosure([])).text, /Made with AI: an AI video model\./, "the AI line is there even when no tool is known");
  } finally {
    globalThis.fetch = fetchBefore;
  }
});

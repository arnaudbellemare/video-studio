// QA gates (M1.1): cuts land on the beat, strobing fails the flash check while a beat cut or a fade does not,
// and the master tags (colour target, frame count, sound) are read from the file. A gate whose tool cannot run
// fails with a reason; it never passes.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { run, settings } from "../pipeline/env.ts";
import { cutsOnBeat } from "../pipeline/qa/cuts.ts";
import { flashGate } from "../pipeline/qa/flash.ts";
import { masterTagsGate } from "../pipeline/qa/tags.ts";
import { lipsyncGate } from "../pipeline/qa/lipsync.ts";
import { report } from "../pipeline/qa/types.ts";
import { wordsOnScreen } from "../pipeline/qa/words.ts";
import { reviewGates, reviewSchema } from "../server/review.ts";

const ff = (args: string[]) => run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args]);

test("cuts within 0.03 s of a beat pass, and one 0.05 s off fails by name", () => {
  const beats = [0, 0.5, 1, 1.5, 2, 2.5, 3];
  assert.equal(cutsOnBeat([0.98, 2.02], beats).status, "pass");
  const off = cutsOnBeat([1.0, 2.05], beats);
  assert.equal(off.status, "fail");
  assert.equal(off.offenders.length, 1);
  assert.match(off.offenders[0].note, /^cut 2 at 2\.050 s is 0\.050 s off/);
  assert.equal(cutsOnBeat([1], []).status, "fail", "no beat grid is a fail, not a skip");
});

test("a 5 Hz strobe fails the flash check, 2 Hz, a hard cut and a fade pass", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "qa-flash-"));
  try {
    // Luminance toggles black/white every 1/(2f) s, so f full flashes a second. floor(2ft) - 2*floor(ft) is 0 or 1
    // (written without commas, which ffmpeg's filter parsing would split on).
    const strobe = (hz: number, name: string) => ff(["-f", "lavfi", "-i", `nullsrc=size=192x108:rate=30:duration=3,geq=lum='20+215*(floor(T*${2 * hz})-2*floor(T*${hz}))':cb=128:cr=128`, "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(dir, name)]);
    await strobe(5, "strobe5.mp4");
    await strobe(2, "strobe2.mp4");
    await ff(["-f", "lavfi", "-i", "color=c=black:size=192x108:rate=30:duration=3", "-vf", "fade=t=in:st=0.5:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(dir, "fade.mp4")]);
    // One cut from a dark shot to a bright one and back a second later: two transitions, one flash.
    await ff(["-f", "lavfi", "-i", "nullsrc=size=192x108:rate=30:duration=3,geq=lum='20+215*(floor(T)-2*floor(T/2))':cb=128:cr=128", "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(dir, "cut.mp4")]);
    const five = await flashGate(path.join(dir, "strobe5.mp4"));
    assert.equal(five.status, "fail", JSON.stringify(five.metrics));
    assert.ok(Number(five.metrics.worstPerSecond) >= 4, `5 Hz reads ${five.metrics.worstPerSecond} flashes in the worst second`);
    assert.equal((await flashGate(path.join(dir, "strobe2.mp4"))).status, "pass");
    const fade = await flashGate(path.join(dir, "fade.mp4"));
    assert.deepEqual([fade.status, fade.metrics.transitions], ["pass", 0], "a slow fade is not a transition");
    assert.equal((await flashGate(path.join(dir, "cut.mp4"))).status, "pass");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("master tags: the declared colour target, matching frame count and a sound track", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "qa-tags-"));
  try {
    const picture = ["-f", "lavfi", "-i", "testsrc2=size=192x108:rate=24:duration=2"];
    const sound = ["-f", "lavfi", "-i", "sine=frequency=440:duration=2"];
    // With libx264 the colour description is written through its own options (the generic -color_* flags leave
    // primaries and transfer unset in this ffmpeg build).
    const tags = ["-x264-params", "colorprim=bt709:transfer=bt709:colormatrix=bt709", "-color_range", "tv"];
    await ff([...picture, ...sound, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path.join(dir, "untagged.mp4")]);
    await ff([...picture, ...sound, "-c:v", "libx264", "-pix_fmt", "yuv420p", ...tags, "-c:a", "aac", "-shortest", path.join(dir, "tagged.mp4")]);
    await ff([...picture, "-c:v", "libx264", "-pix_fmt", "yuv420p", ...tags, path.join(dir, "silent.mp4")]);
    const untagged = await masterTagsGate(path.join(dir, "untagged.mp4"));
    assert.equal(untagged.status, "fail");
    assert.match(untagged.reason ?? "", /colour primaries is not set, expected bt709/);
    const tagged = await masterTagsGate(path.join(dir, "tagged.mp4"));
    assert.equal(tagged.status, "pass", tagged.reason ?? "");
    assert.equal(tagged.metrics.frames, 48);
    const silent = await masterTagsGate(path.join(dir, "silent.mp4"));
    assert.deepEqual([silent.status, /no sound track/.test(silent.reason ?? "")], ["fail", true]);
    const noTool = await masterTagsGate(path.join(dir, "tagged.mp4"), undefined, "/nonexistent/ffprobe");
    assert.deepEqual([noTool.status, /ffprobe could not run/.test(noTool.reason ?? "")], ["fail", true], "a gate that cannot run fails");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a report passes only when it has gates and every gate passed", () => {
  const ok = cutsOnBeat([1], [1]);
  assert.equal(report("slp_x", 1, [ok]).pass, true);
  assert.equal(report("slp_x", 1, []).pass, false, "an empty report is not a pass");
  assert.equal(report("slp_x", 1, [ok, cutsOnBeat([1], [])]).pass, false);
});

test("words on screen: a caption track missing one sung word fails with that word", () => {
  const words = [{ text: "Here", start: 1, end: 1.4 }, { text: "we", start: 1.4, end: 1.6 }, { text: "go!", start: 1.6, end: 2.1 }];
  assert.equal(wordsOnScreen(words, [{ start: 0.9, end: 2.2, text: "Here we go" }]).status, "pass");
  const missing = wordsOnScreen(words, [{ start: 0.9, end: 1.65, text: "Here we" }]);
  assert.equal(missing.status, "fail");
  assert.deepEqual(missing.offenders.map((o) => o.note), ['word 3 "go!" at 1.60 s is not on screen']);
  const wrongText = wordsOnScreen(words, [{ start: 0.9, end: 2.2, text: "Here we are" }]);
  assert.deepEqual(wrongText.offenders.map((o) => o.note), ['word 3 "go!" at 1.60 s is not on screen'], "a caption on screen that lacks the word does not count");
  assert.equal(wordsOnScreen([], []).status, "fail", "no timed words is a fail, not a skip");
});

test("lip sync: a singing scene whose take could not be matched to the song fails", () => {
  assert.equal(lipsyncGate([{ scene: 0, take: 1, offset: 0.15 }]).status, "pass");
  const unmeasured = lipsyncGate([{ scene: 0, take: 1, offset: 0.15 }, { scene: 2, take: 2, offset: null }]);
  assert.deepEqual([unmeasured.status, unmeasured.offenders[0].scene], ["fail", 2]);
});

test("reviews: a missing review fails both gates, a placeholder is refused, a block fails safety", () => {
  const inCut = [{ scene: 0, take: 1, sheet: "aa" }, { scene: 1, take: 2, sheet: "bb" }];
  const review = (scene: number, take: number, verdict: "ok" | "fix" | "block", sheet: string) => ({ scene, take, verdict, notes: "a cat waves, nothing unsafe", reviewer: "t", sheetSha256: sheet, createdAt: "" });
  const none = reviewGates(inCut, []);
  assert.deepEqual(none.map((g) => [g.id, g.status]), [["review_present", "fail"], ["safety_scan", "fail"]], "a missing review is a fail, never a pass");
  assert.deepEqual(reviewGates(inCut, [review(0, 1, "ok", "aa"), review(1, 2, "ok", "bb")]).map((g) => g.status), ["pass", "pass"]);
  assert.equal(reviewGates(inCut, [review(0, 1, "ok", "aa"), review(1, 2, "ok", "OLD")])[0].status, "fail", "a review of an older sheet does not count");
  const blocked = reviewGates(inCut, [review(0, 1, "ok", "aa"), review(1, 2, "block", "bb")]);
  assert.deepEqual(blocked.map((g) => g.status), ["pass", "fail"]);
  for (const notes of ["", "ok", "LGTM", "todo", "looks good.", "looks good!!!!!!", "Nothing.........."]) assert.equal(reviewSchema.safeParse({ verdict: "ok", notes }).success, false, `"${notes}" is not a review`);
  assert.equal(reviewSchema.safeParse({ verdict: "ok", notes: "The cat waves; no faces, no text." }).success, true);
});

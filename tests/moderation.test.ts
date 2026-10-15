// The moderation ladder: refusals are classified from the provider's text, only allowed steps are offered (each at
// most once), a different image is always the person's choice, and no step can change the image to slip a filter.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { classifyDecline, isDecline, type LadderAttempt, LADDER_STEPS, nextStep, recordAttempt, runsAutomatically } from "../pipeline/moderation.ts";

test("refusals are classified from known provider strings; anything else is an ordinary failure", () => {
  const cases: [string, string][] = [
    ["InputImageSensitiveContentDetected.PrivacyInformation", "image_face"],
    ["InputTextSensitiveContentDetected: the prompt was flagged", "text"],
    ["the song is copyrighted audio and cannot be used", "audio_copyright"],
    ["InputAudioSensitiveContentDetected", "audio_sensitive"],
    ["Video generation failed: Request Moderated (Moderation Reasons: Hateful Content)", "moderated"],
    ["content_policy_violation: refused", "moderated"],
    ["the clip came back silent (no audio)", "silent"],
    ["upstream timeout after 120 s", "unknown"],
    ["", "unknown"],
  ];
  for (const [error, kind] of cases) assert.equal(classifyDecline(error), kind, error);
  assert.equal(isDecline("unknown"), false, "an unknown error is not treated as a filter decline");
});

test("the ladder offers only allowed steps for the kind of refusal, each once, and stops", () => {
  // A text refusal on a singing scene: reword, then the cutaway (no second provider configured).
  let tried: LadderStep[] = [];
  const walk = (kind: Parameters<typeof nextStep>[0]["kind"], sung: boolean, altProvider: boolean) => {
    tried = [];
    for (let step = nextStep({ kind, sung, tried, altProvider }); step; step = nextStep({ kind, sung, tried, altProvider })) tried.push(step);
    return tried;
  };
  assert.deepEqual(walk("text", true, false), ["reword", "cutaway"]);
  assert.deepEqual(walk("image_face", false, true), ["alt_provider_same_image", "ask_for_other_image"], "a face refusal never rewords the picture away");
  assert.deepEqual(walk("moderated", true, true), ["reword", "alt_provider_same_image", "ask_for_other_image", "cutaway"]);
  assert.deepEqual(walk("unknown", true, true), [], "an ordinary failure gets no ladder");
  for (const steps of [walk("text", true, true), walk("moderated", false, true), walk("silent", true, false)]) {
    assert.equal(new Set(steps).size, steps.length, "no step repeats");
    for (const s of steps) assert.ok(LADDER_STEPS.includes(s));
  }
  assert.equal(runsAutomatically("reword", "reword"), true);
  assert.equal(runsAutomatically("reword", "none"), false);
  assert.equal(runsAutomatically("cutaway", "reword"), false, "a cutaway changes the creative, so it is proposed, not run");
  assert.equal(runsAutomatically("alt_provider_same_image", "reword"), false);
});
type LadderStep = (typeof LADDER_STEPS)[number];

test("no recovery step may change the image, and none runs twice", () => {
  const attempt = (step: LadderStep, imageSha256: string | null): LadderAttempt => ({ step, take: 2, declineKind: "moderated", prompt: null, provider: "openrouter", imageSha256, outcome: "declined", at: "" });
  const one = recordAttempt([], attempt("reword", "abc"), "abc");
  assert.throws(() => recordAttempt(one, attempt("alt_provider_same_image", "def"), "abc"), /may not change the image/);
  assert.throws(() => recordAttempt(one, attempt("reword", "abc"), "abc"), /already ran/);
  const asked = recordAttempt(one, attempt("ask_for_other_image", "a-new-picture-the-person-chose"), "abc");
  assert.equal(asked.length, 2, "only the person choosing another image changes it");
});

test("the code has no image-editing path at all", () => {
  const source = readFileSync(path.join(import.meta.dirname, "..", "pipeline", "moderation.ts"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  for (const word of ["blur", "crop", "noise", "resize", "grade", "sharp(", "jimp", "canvas"]) assert.ok(!source.toLowerCase().includes(word), `moderation.ts must not touch images (${word})`);
});

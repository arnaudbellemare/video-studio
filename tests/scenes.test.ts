// The scene map, edits and input review of a render (pure: real template specs, no rendering).
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChanges, mediaFields, readPath, reviewInput, sceneMap, type Manifest } from "../server/scenes.ts";
import { TEMPLATES } from "../templates/registry.ts";

test("a beat film's scenes play on its beats, at the render's tempo", () => {
  const spec = TEMPLATES["moment-cut"];
  const manifest: Manifest = { template: "moment-cut", input: spec.example, inputProps: { take: { bpm: 120 } }, fps: 60, seconds: 14 };
  const scenes = sceneMap(spec, manifest);
  const payoff = scenes.find((s) => s.id === "payoff")!;
  assert.deepEqual([payoff.start, payoff.end], [8, 12], "beat 16 to beat 24 at 120 BPM");
  assert.equal(scenes.at(-1)!.end, 14);
  assert.ok(payoff.fields.includes("payoff"), "the scene names the input it is built from");
});

test("a voiced film's scenes follow its measured timeline, with their narration", () => {
  const spec = TEMPLATES["trust-film"];
  const n = spec.scenes.length;
  const timeline = { fps: 30, sceneStarts: Array.from({ length: n }, (_, i) => i * 90), sceneFrames: Array.from({ length: n }, () => 90), durationInFrames: n * 90 };
  const scenes = sceneMap(spec, { template: "trust-film", input: spec.example, inputProps: { timeline }, fps: 30, seconds: n * 3 });
  assert.deepEqual([scenes[2].start, scenes[2].end], [6, 9]);
  const never = scenes.find((s) => s.id === "never")!;
  assert.deepEqual(never.narration, ["And the agent that asks can never approve."]);
  assert.ok(never.fields.includes("scenes.never"), "its narration is editable at scenes.<id>");
});

test("pictures still from the template's example are flagged with the path to replace", () => {
  const spec = TEMPLATES["product-tour"];
  const manifest: Manifest = { template: "product-tour", input: spec.example, fps: 30, seconds: 45 };
  const scenes = sceneMap(spec, manifest);
  const flagged = reviewInput(spec, manifest, scenes).filter((s) => s.kind === "example-media");
  assert.ok(flagged.length >= 5, `the example screenshots are flagged (got ${flagged.length})`);
  const path = flagged[0].path!;
  const swapped = applyChanges(spec.example, [{ path, value: "media:med_0123456789abcdef" }]);
  const after = reviewInput(spec, { ...manifest, input: swapped }, sceneMap(spec, { ...manifest, input: swapped })).filter((s) => s.path === path);
  assert.deepEqual(after, [], "once replaced, that picture is no longer flagged");
  assert.equal(mediaFields(swapped, spec.example).find((m) => m.path === path)?.example, false);
});

test("the example product's name is flagged until it changes", () => {
  const spec = TEMPLATES["moment-cut"];
  const manifest: Manifest = { template: "moment-cut", input: spec.example, inputProps: { take: { bpm: 120 } }, fps: 60, seconds: 14 };
  assert.ok(reviewInput(spec, manifest, sceneMap(spec, manifest)).some((s) => s.kind === "example-copy" && s.path === "app.name"));
  const renamed = applyChanges(spec.example, [{ path: "app.name", value: "Company OS" }]);
  assert.ok(!reviewInput(spec, { ...manifest, input: renamed }, sceneMap(spec, manifest)).some((s) => s.path === "app.name"));
});

test("changes are applied by path on a copy, and unsafe paths are refused", () => {
  const input = { slots: { shots: [{ image: "a.png" }] } };
  const next = applyChanges(input, [{ path: "slots.shots[0].image", value: "b.png" }, { path: "slots.extra.list[1]", value: "x" }]);
  assert.equal(readPath(next, "slots.shots.0.image"), "b.png");
  assert.equal(readPath(next, "slots.extra.list[1]"), "x", "missing containers are created (an array for a numeric step)");
  assert.ok(Array.isArray(readPath(next, "slots.extra.list")));
  assert.equal(input.slots.shots[0].image, "a.png", "the original is untouched");
  assert.throws(() => applyChanges(input, [{ path: "__proto__.polluted", value: 1 }]), /invalid path/);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

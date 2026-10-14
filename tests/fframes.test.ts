// The fframes engine's studio side: staging the props' media for the binary, and the
// shader-launch plan that becomes its props file (no rendering: the binary is not needed).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { stageMedia } from "../pipeline/fframes.ts";
import { InputError, validate } from "../pipeline/run.ts";
import { scenesAt, template } from "../templates/shader-launch.ts";

test("media under media keys is staged by file name; text and other strings are left alone", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "fframes-stage-"));
  try {
    const downloaded = path.join(dir, "media-abc.png");
    await writeFile(downloaded, "png bytes");
    const files = new Map([["https://cdn.example.com/logo.png", downloaded]]);
    const props = {
      brand: "examples/shader-launch/lumenfold.svg",
      logo: "examples/shader-launch/lumenfold.svg",
      cards: [{ shot: "https://cdn.example.com/logo.png", title: "https://cdn.example.com/logo.png" }],
    };
    const staged = await stageMedia(props, files, path.join(dir, "media"));
    assert.equal(staged.brand, props.brand, "a path that is not under a media key is not media");
    assert.match(staged.logo as string, /^m-[0-9a-f]{12}\.svg$/, "a bundled file is named by file name");
    const card = (staged.cards as { shot: string; title: string }[])[0];
    assert.match(card.shot, /^m-[0-9a-f]{12}\.png$/, "a downloaded file is named by file name");
    assert.equal(card.title, props.cards[0].title, "text is never media");
    assert.deepEqual((await readdir(path.join(dir, "media"))).sort(), [card.shot, staged.logo].sort());
    assert.equal(await readFile(path.join(dir, "media", staged.logo as string), "utf8"), await readFile(path.join(import.meta.dirname, "../public/examples/shader-launch/lumenfold.svg"), "utf8"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the engine draws images only: a video under a media key is refused", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "fframes-stage-"));
  try {
    const clip = path.join(dir, "media-clip.mp4");
    await writeFile(clip, "mp4 bytes");
    await assert.rejects(stageMedia({ logo: "https://cdn.example.com/clip.mp4" }, new Map([["https://cdn.example.com/clip.mp4", clip]]), path.join(dir, "media")), InputError);
    assert.equal(existsSync(path.join(dir, "media", "media-clip.mp4")), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("shader-launch scenes follow each other on the beat grid of the tempo that plays", () => {
  const { input } = validate("shader-launch", { cards: [{ title: "One" }, { title: "Two", body: "Second." }], cardBeats: 4 });
  const at120 = scenesAt(input as never, 120);
  assert.deepEqual(at120.map((s) => [s.kind, s.start, s.seconds]), [["intro", 0, 4], ["card", 4, 2], ["card", 6, 2], ["outro", 8, 5]]);
  assert.deepEqual(at120.map((s) => s.kicker), [null, "01 / 02", "02 / 02", null]);
  const plan = template.plan(input as never);
  const props = (plan.props as (beat?: { bpm: number; trackPath: null; offset: number }) => Record<string, unknown>)({ bpm: 96, trackPath: null, offset: 0 });
  const scenes = props.scenes as { start: number; seconds: number }[];
  assert.equal(scenes.at(-1)!.start + scenes.at(-1)!.seconds, 26 * 60 / 96, "an uploaded track's tempo sets the cuts: 26 beats at 96 BPM");
  assert.deepEqual(Object.keys(props).sort(), ["brand", "format", "logo", "palette", "scenes", "shader"], "exactly the engine's props (the pipeline adds the watermark)");
});

test("shader-launch takes a shader from the library and colours, never shader code", () => {
  assert.throws(() => validate("shader-launch", { look: { shader: "half4 main(float2 c) { return half4(1); }", colors: ["#000000", "#ffffff"], base: "#000000", ink: "#ffffff", speed: 1, grain: 0 } }), InputError);
  assert.throws(() => validate("shader-launch", { look: { shader: "aurora", colors: ["red", "#ffffff"], base: "#000000", ink: "#ffffff", speed: 1, grain: 0 } }), InputError);
  assert.doesNotThrow(() => validate("shader-launch", template.example));
});

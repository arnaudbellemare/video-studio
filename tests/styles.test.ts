// Reel styles: the starter set loads and is well formed, and a malformed style file stops startup by name.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { settings } from "../pipeline/env.ts";
import { loadStyles } from "../server/styles.ts";

test("the starter styles load in picker order, each with a look, a tagline and a pace", () => {
  const styles = loadStyles(path.join(settings().root, "styles"));
  assert.deepEqual(styles.map((s) => s.id), ["plush-3d", "claymation", "anime", "vhs-90s", "neon-night", "cinematic", "phone-lofi"]);
  assert.ok(styles.every((s) => s.look.length >= 20 && s.tagline && ["calm", "music", "hype"].includes(s.pace)));
  assert.ok(styles.every((s) => !/\b(text|caption|logo|title)s?\b/i.test(s.look)), "a look never asks for on-screen text");
});

test("a malformed style file stops startup and names the file", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "styles-"));
  try {
    await writeFile(path.join(dir, "bad.json"), JSON.stringify({ id: "bad", order: 1, name: "Bad", tagline: "x", pace: "warp", look: "a look that is long enough to pass" }));
    assert.throws(() => loadStyles(dir), /styles\/bad\.json: pace/);
    await writeFile(path.join(dir, "bad.json"), JSON.stringify({ id: "other", order: 1, name: "Bad", tagline: "x", pace: "calm", look: "a look that is long enough to pass" }));
    assert.throws(() => loadStyles(dir), /its id must match the file name/);
    assert.deepEqual(loadStyles(path.join(dir, "missing")), [], "no styles folder, no styles");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

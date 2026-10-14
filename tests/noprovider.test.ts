// A studio with no video model configured still plans and quotes (approval then says generation
// is unavailable): the planner and the quote must agree on the clip lengths they allow.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { run, settings } from "../pipeline/env.ts";
import { openDb } from "../server/db.ts";
import { createKey } from "../server/keys.ts";
import { addMedia } from "../server/library.ts";
import { Studio, StudioError } from "../server/service.ts";

test("without a video model, a plan from the planner quotes as is", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "noprovider-"));
  try {
    const studio = new Studio(openDb(dataDir), { dataDir, publicUrl: "http://127.0.0.1:1", previewsPerHour: 5, urlTtlSeconds: 600, videoProvider: null, chat: { model: "none", perHour: 0, call: null } });
    const { key } = createKey(studio.db, "operator", null);
    const picture = path.join(dataDir, "pic.jpg");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:size=320x240", "-frames:v", "1", picture]);
    const item = addMedia(studio.db, dataDir, key.id, "upload", picture);
    const planned = await studio.planReel(key, { pictures: [item.ref], seconds: 15 });
    assert.deepEqual(planned.plan.scenes.map((s) => s.seconds), [5, 5, 5]);
    const quoted = studio.slopQuote(key, planned.plan);
    assert.equal(quoted.job.status, "quoted", "the quote accepts the planner's 5 s clips");
    assert.throws(() => studio.slopApprove(key, quoted.job.id, quoted.job.credits), (e: unknown) => e instanceof StudioError && (e.code === "generation_unavailable" || e.code === "rights_required"));
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

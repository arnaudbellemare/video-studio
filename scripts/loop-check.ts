// Loop check: the first and last frame of a looping template must match.
//   node scripts/loop-check.ts <compositionId> [props.json]
// Prints the PSNR between frame 0 and the last frame (inf = identical).
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { renderStill, selectComposition } from "@remotion/renderer";
import { run, settings } from "../pipeline/env.ts";
import { bundleFilms } from "../pipeline/render.ts";

const [id, propsPath] = process.argv.slice(2);
const inputProps = propsPath ? JSON.parse(await readFile(propsPath, "utf8")) : {};
const dir = await mkdtemp(path.join(os.tmpdir(), "loop-check-"));
try {
  const serveUrl = await bundleFilms();
  const composition = await selectComposition({ serveUrl, id, inputProps });
  const last = composition.durationInFrames - 1;
  for (const frame of [0, last]) await renderStill({ serveUrl, composition, inputProps, frame, output: path.join(dir, `${frame}.png`), imageFormat: "png" });
  const stats = path.join(dir, "psnr.log");
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", path.join(dir, "0.png"), "-i", path.join(dir, `${last}.png`), "-lavfi", `psnr=stats_file=${stats}`, "-f", "null", "-"]);
  const psnr = /psnr_avg:(\S+)/.exec(await readFile(stats, "utf8"))?.[1] ?? "unknown";
  console.log(`${id}: frame 0 vs ${last} PSNR ${psnr}`);
} finally {
  await rm(dir, { recursive: true, force: true });
}

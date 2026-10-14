// Frame probe: render chosen frames as PNG and print the colour of one pixel in each.
//   node scripts/frame-probe.ts <compositionId> <props.json|-> <x,y> <frame> [frame...]
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { renderStill, selectComposition } from "@remotion/renderer";
import { run, settings } from "../pipeline/env.ts";
import { bundleFilms } from "../pipeline/render.ts";

const [id, propsPath, xy, ...frameArgs] = process.argv.slice(2);
const inputProps = propsPath && propsPath !== "-" ? JSON.parse(await readFile(propsPath, "utf8")) : {};
const [x, y] = xy.split(",").map(Number);
const dir = await mkdtemp(path.join(os.tmpdir(), "frame-probe-"));
try {
  const serveUrl = await bundleFilms();
  const composition = await selectComposition({ serveUrl, id, inputProps });
  for (const frame of frameArgs.map(Number)) {
    const file = path.join(dir, `${frame}.png`);
    await renderStill({ serveUrl, composition, inputProps, frame, output: file, imageFormat: "png" });
    const rgb = await run(settings().ffmpeg, ["-v", "error", "-i", file, "-vf", `crop=1:1:${x}:${y},format=rgb24`, "-f", "rawvideo", "-"]).then(() => "");
    const buf = await new Promise<Buffer>((resolve, reject) => {
      import("node:child_process").then(({ execFile }) => execFile(settings().ffmpeg, ["-v", "error", "-i", file, "-vf", `crop=1:1:${x}:${y},format=rgb24`, "-f", "rawvideo", "-"], { encoding: "buffer" }, (err, out) => (err ? reject(err) : resolve(out))));
    });
    console.log(`frame ${frame}: rgb(${[...buf.subarray(0, 3)].join(",")})${rgb}`);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}

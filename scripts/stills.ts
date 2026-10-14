// Review stills: bundle once, render chosen frames of compositions, tile them.
//   node scripts/stills.ts --out dir [--props input-props.json] [--at 0.1,0.5,0.9] id [id...]
// --at takes fractions of the duration (default 0.15,0.5,0.85). Writes <id>-<i>.jpg
// and a contact sheet <out>/sheet.jpg (4 per row, 480 px wide).
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { renderStill, selectComposition } from "@remotion/renderer";
import { run, settings } from "../pipeline/env.ts";
import { bundleFilms } from "../pipeline/render.ts";

const argv = process.argv.slice(2);
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const out = path.resolve(opt("out") ?? "out/stills");
const propsPath = opt("props");
const at = (opt("at") ?? "0.15,0.5,0.85").split(",").map(Number);
const inputProps = propsPath ? JSON.parse(await readFile(propsPath, "utf8")) : {};
await mkdir(out, { recursive: true });
const serveUrl = await bundleFilms();
const files: string[] = [];
for (const id of argv) {
  const composition = await selectComposition({ serveUrl, id, inputProps });
  for (const [i, fraction] of at.entries()) {
    const frame = Math.min(composition.durationInFrames - 1, Math.round(composition.durationInFrames * fraction));
    const file = path.join(out, `${id}-${i}.jpg`);
    await renderStill({ serveUrl, composition, inputProps, frame, output: file, imageFormat: "jpeg", jpegQuality: 80, scale: 0.5 });
    files.push(file);
  }
  console.log(`${id}: ${composition.durationInFrames} frames @ ${composition.fps}fps`);
}
const perRow = 4;
const rows = Math.ceil(files.length / perRow);
await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...files.flatMap((f) => ["-i", f]), "-filter_complex",
  `${files.map((_, i) => `[${i}]scale=480:270[s${i}]`).join(";")};${files.map((_, i) => `[s${i}]`).join("")}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % perRow) * 480}_${Math.floor(i / perRow) * 270}`).join("|")}:fill=black`,
  "-frames:v", "1", path.join(out, "sheet.jpg")]).catch(async () => undefined);
console.log(`${files.length} stills, ${rows} rows -> ${path.join(out, "sheet.jpg")}`);

// Render exact frames of a composition as PNG (for pixel comparisons).
//   node scripts/still-png.ts <compositionId> <props.json|-> <outDir> <frame> [frame...]
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { renderStill, selectComposition } from "@remotion/renderer";
import { bundleFilms } from "../pipeline/render.ts";

const [id, propsPath, outDir, ...frames] = process.argv.slice(2);
const inputProps = propsPath && propsPath !== "-" ? JSON.parse(await readFile(propsPath, "utf8")) : {};
await mkdir(outDir, { recursive: true });
const serveUrl = await bundleFilms();
const composition = await selectComposition({ serveUrl, id, inputProps });
for (const frame of frames.map(Number)) await renderStill({ serveUrl, composition, inputProps, frame, output: path.join(outDir, `${id}-${frame}.png`), imageFormat: "png" });
console.log(`${frames.length} frames of ${id} (${composition.durationInFrames} total) -> ${outDir}`);

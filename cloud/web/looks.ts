// Applies a Look (looks-core.ts) to a finished video in the browser: every frame is decoded, drawn, changed and
// encoded again with Mediabunny's Conversion, and the original sound is carried over as it is. Nothing is sent to a
// model and nothing is charged; the result is a new MP4 the page saves as the person's own file.
import { ALL_FORMATS, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, Quality, UrlSource } from "mediabunny";
import { crt, crunch, fry, type LookId, LOOKS, pixelSort, rgbSplit } from "./looks-core.ts";

export { LOOKS, type LookId };

type Ctx = OffscreenCanvasRenderingContext2D;

/** Pixel sort runs at half size (its streaks are soft anyway) so a whole video stays quick; CRT and RGB split at full size; deep-fried has its own path. */
const WORK_SCALE: Record<LookId, number> = { "pixel-sort": 0.5, crt: 1, "rgb-split": 1, "deep-fried": 1 };

/** Changes the picture on `ctx` (width x height) in place with the look. */
export async function applyLook(look: LookId, ctx: Ctx, width: number, height: number): Promise<void> {
  if (look === "deep-fried") {
    // At half size (the crunch hides the softness and a whole video stays quick): colour pushed and sharpened, then
    // crushed in 8x8 blocks, and back up to full size without smoothing so the blocks stay hard.
    const w = Math.max(1, Math.round(width / 2)), h = Math.max(1, Math.round(height / 2));
    const small = new OffscreenCanvas(w, h);
    const sctx = small.getContext("2d", { willReadFrequently: true }) as Ctx;
    sctx.drawImage(ctx.canvas, 0, 0, w, h);
    const img = sctx.getImageData(0, 0, w, h);
    const fried = new ImageData(w, h);
    fry(img.data, fried.data, w, h);
    crunch(fried.data, img.data, w, h);
    sctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    return;
  }
  const scale = WORK_SCALE[look];
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  let work: Ctx = ctx;
  if (scale !== 1) {
    work = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true }) as Ctx;
    work.drawImage(ctx.canvas, 0, 0, w, h);
  }
  const img = work.getImageData(0, 0, w, h);
  if (look === "pixel-sort") pixelSort(img.data, w, h);
  else {
    const out = new ImageData(w, h);
    (look === "crt" ? crt : rgbSplit)(img.data, out.data, w, h);
    img.data.set(out.data);
  }
  work.putImageData(img, 0, 0);
  if (work !== ctx) ctx.drawImage(work.canvas, 0, 0, width, height);
}

/** One frame with the look, for the picker's preview: `source` drawn at most `max` pixels on its long side. */
export async function previewLook(look: LookId, source: CanvasImageSource & { videoWidth?: number; videoHeight?: number; width?: number | SVGAnimatedLength; height?: number | SVGAnimatedLength }, max = 720): Promise<OffscreenCanvas> {
  const sw = Number(source.videoWidth || source.width) || 720, sh = Number(source.videoHeight || source.height) || 1280;
  const k = Math.min(1, max / Math.max(sw, sh));
  const width = Math.round(sw * k), height = Math.round(sh * k);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true }) as Ctx;
  ctx.drawImage(source, 0, 0, width, height);
  await applyLook(look, ctx, width, height);
  return canvas;
}

/** The whole video with the look, as a new MP4 (same size, frame rate and sound). */
export async function renderLook(url: string, look: LookId, onProgress: (share: number) => void): Promise<Blob> {
  const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  let canvas: OffscreenCanvas | null = null;
  let ctx: Ctx | null = null;
  try {
    const conversion = await Conversion.init({
      input, output,
      video: {
        forceTranscode: true,
        quality: new Quality("high"),
        process: async (sample) => {
          const width = sample.displayWidth, height = sample.displayHeight;
          if (!canvas || canvas.width !== width || canvas.height !== height) {
            canvas = new OffscreenCanvas(width, height);
            ctx = canvas.getContext("2d", { willReadFrequently: true }) as Ctx;
          }
          sample.draw(ctx as Ctx, 0, 0, width, height);
          await applyLook(look, ctx as Ctx, width, height);
          return canvas;
        },
      },
    });
    if (!conversion.isValid) throw new Error("this video cannot be re-made in this browser; try Chrome or Edge");
    conversion.onProgress = (share) => onProgress(share);
    await conversion.execute();
  } finally {
    input.dispose();
  }
  return new Blob([(output.target as BufferTarget).buffer as ArrayBuffer], { type: "video/mp4" });
}

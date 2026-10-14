// Render stage: bundle the films once per process, then render a template's
// composition with the job's input props. Job audio is served to the renderer
// from a short-lived loopback file server under an unguessable path.
import { createReadStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { rm } from "node:fs/promises";
import { run, settings } from "./env.ts";

let bundled: Promise<string> | null = null;

/** A key for the current sources: every file's path, size and mtime under src/ and public/. */
function sourceKey(root: string): string {
  const hash = createHash("sha256");
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else { const st = statSync(full); hash.update(`${full}:${st.size}:${st.mtimeMs}\n`); }
    }
  };
  walk(path.join(root, "src"));
  walk(path.join(root, "public"));
  return hash.digest("hex").slice(0, 16);
}

/**
 * Webpack bundle of src/index.ts, cached per source version in data/bundles/<key>
 * and shared by every process (a bundle carries a copy of public/, ~170 MB, so
 * only the current version is kept). Built in a temp folder and renamed into place.
 */
export function bundleFilms(): Promise<string> {
  const { root, dataDir } = settings();
  bundled ??= (async () => {
    const cache = path.join(dataDir, "bundles");
    const key = sourceKey(root);
    const dir = path.join(cache, key);
    if (existsSync(path.join(dir, "index.html"))) return dir;
    mkdirSync(cache, { recursive: true });
    const tmp = path.join(cache, `.${key}-${process.pid}`);
    await bundle({ entryPoint: path.join(root, "src/index.ts"), publicDir: path.join(root, "public"), outDir: tmp });
    try {
      renameSync(tmp, dir);
    } catch {
      rmSync(tmp, { recursive: true, force: true }); // another process finished first
    }
    for (const old of readdirSync(cache)) if (old !== key && !old.startsWith(".")) rmSync(path.join(cache, old), { recursive: true, force: true });
    return dir;
  })();
  return bundled;
}

export type Served = { url: (file: string) => string; close: () => Promise<void> };

/** Serves files of one directory on 127.0.0.1 for the renderer to fetch. */
export async function serveDir(dir: string): Promise<Served> {
  const token = randomBytes(16).toString("hex");
  const server = createServer((req, res) => {
    const prefix = `/${token}/`;
    const url = req.url ?? "";
    const name = decodeURIComponent(url.startsWith(prefix) ? url.slice(prefix.length) : "");
    const file = path.join(dir, name);
    if (!name || name.includes("..") || path.dirname(file) !== dir || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": file.endsWith(".wav") ? "audio/wav" : file.endsWith(".jpg") ? "image/jpeg" : "application/octet-stream", "access-control-allow-origin": "*" });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: (file) => `http://127.0.0.1:${port}/${token}/${encodeURIComponent(path.basename(file))}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export type RenderRequest = {
  compositionId: string;
  inputProps: Record<string, unknown>;
  outputPath: string;
  posterPath?: string;
  posterFrame?: number;
  /** The film runs at 60 x subframes fps; each group of subframes is averaged into one output frame (motion blur). */
  subframes?: number;
  onProgress?: (progress: number) => void;
};

/**
 * Runs a step that launches Chrome, retrying once if Chrome was too slow to accept the
 * connection. The first launch of a freshly installed browser is slow on macOS (the
 * system scans the new binary) and can outlast the renderer's 25 s connect timeout.
 */
export async function withBrowserRetry<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (!/timed out .*connect to the browser/i.test(error instanceof Error ? error.message : String(error))) throw error;
    return step();
  }
}

type Browser = Awaited<ReturnType<typeof openBrowser>>;

/**
 * Runs a render's steps on one Chrome that we open (retrying a slow first launch) and
 * always close, so no browser outlives the render: left to itself, each renderer call
 * opened its own Chrome and some were never closed, keeping the process alive.
 */
export async function withBrowser<T>(work: (browser: Browser) => Promise<T>, open: () => Promise<Browser> = () => openBrowser("chrome")): Promise<T> {
  const browser = await withBrowserRetry(open);
  try {
    return await work(browser);
  } finally {
    await browser.close({ silent: true }).catch(() => undefined);
  }
}

export async function renderFilm(req: RenderRequest): Promise<{ durationInFrames: number; fps: number }> {
  const serveUrl = await bundleFilms();
  return withBrowser(async (browser) => {
    const composition = await selectComposition({ serveUrl, id: req.compositionId, inputProps: req.inputProps, puppeteerInstance: browser });
    const n = Math.max(1, Math.round(req.subframes ?? 1));
    const target = n > 1 ? req.outputPath.replace(/\.mp4$/, "-subframes.mp4") : req.outputPath;
    await renderMedia({
      serveUrl,
      composition,
      inputProps: req.inputProps,
      codec: "h264",
      crf: n > 1 ? 8 : 18,
      audioCodec: "aac",
      outputLocation: target,
      puppeteerInstance: browser,
      onProgress: ({ progress }) => req.onProgress?.(progress),
    });
    if (n > 1) {
      // Average each group of n subframes (the group ending on the output frame) and keep one in n.
      await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", target,
        "-vf", `tmix=frames=${n},select='eq(mod(n\\,${n})\\,${n - 1})',setpts=N/${composition.fps / n}/TB`,
        "-r", String(composition.fps / n), "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "copy", req.outputPath]);
      await rm(target, { force: true });
    }
    if (req.posterPath) {
      await renderStill({
        serveUrl,
        composition,
        inputProps: req.inputProps,
        frame: Math.min(composition.durationInFrames - 1, req.posterFrame !== undefined ? req.posterFrame * n : Math.floor(composition.durationInFrames * 0.9)),
        output: req.posterPath,
        imageFormat: "jpeg",
        jpegQuality: 90,
        puppeteerInstance: browser,
      });
    }
    return { durationInFrames: Math.round(composition.durationInFrames / n), fps: composition.fps / n };
  });
}

/** One frame, for fast previews before paying for a full render. */
export async function renderFrame(compositionId: string, inputProps: Record<string, unknown>, frame: number, output: string): Promise<void> {
  await renderFrames(compositionId, inputProps, [frame], [output]);
}

/** Several frames of one composition on one browser (a scene's filmstrip). */
export async function renderFrames(compositionId: string, inputProps: Record<string, unknown>, frames: number[], outputs: string[]): Promise<void> {
  const serveUrl = await bundleFilms();
  await withBrowser(async (browser) => {
    const composition = await selectComposition({ serveUrl, id: compositionId, inputProps, puppeteerInstance: browser });
    for (let i = 0; i < frames.length; i += 1) {
      await renderStill({ serveUrl, composition, inputProps, frame: Math.max(0, Math.min(composition.durationInFrames - 1, frames[i])), output: outputs[i], imageFormat: "jpeg", jpegQuality: 88, puppeteerInstance: browser });
    }
  });
}

/** Stills side by side, each scaled to one height: a filmstrip. */
export async function filmstrip(stills: string[], output: string, height = 360): Promise<void> {
  if (stills.length === 1) {
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", stills[0], "-vf", `scale=-2:${height}`, "-q:v", "4", output]);
    return;
  }
  const inputs = stills.flatMap((s) => ["-i", s]);
  const scaled = stills.map((_, i) => `[${i}:v]scale=-2:${height}[s${i}]`).join(";");
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...inputs, "-filter_complex", `${scaled};${stills.map((_, i) => `[s${i}]`).join("")}hstack=inputs=${stills.length}`, "-q:v", "4", output]);
}

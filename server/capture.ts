// capture_app: drives the user's running app in a headless browser (Remotion's own
// Chrome Headless Shell, through playwright-core) and saves screenshots and a screen
// recording to the media library. Local installs only: it opens whatever URL it is
// given, including localhost.
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { settings } from "../pipeline/env.ts";

export const CaptureSpec = z.object({
  url: z.string().url().refine((v) => /^https?:\/\//.test(v), "an http(s) URL, e.g. your dev server http://localhost:3000"),
  viewport: z.object({ width: z.number().int().min(320).max(2560), height: z.number().int().min(320).max(2560) }).default({ width: 1440, height: 900 }),
  record: z.boolean().default(true).describe("Also record the whole session as a screen recording."),
  pace: z.number().int().min(0).max(5000).default(700).describe("Milliseconds held after each action, so the recording shows every state long enough to watch."),
  steps: z.array(z.discriminatedUnion("do", [
    z.object({ do: z.literal("goto"), url: z.string().url() }),
    z.object({ do: z.literal("click"), target: z.string().describe("CSS selector, or text=Visible label") }),
    z.object({ do: z.literal("hover"), target: z.string() }),
    z.object({ do: z.literal("type"), target: z.string(), text: z.string().max(500), delayMs: z.number().int().min(0).max(300).default(45) }),
    z.object({ do: z.literal("press"), key: z.string().max(40).describe("e.g. Enter, Tab, Meta+K") }),
    z.object({ do: z.literal("scroll"), y: z.number().int() }),
    z.object({ do: z.literal("wait"), ms: z.number().int().min(0).max(10_000) }),
    z.object({ do: z.literal("screenshot"), name: z.string().max(60), fullPage: z.boolean().default(false) }),
  ])).max(60).default([{ do: "screenshot", name: "home", fullPage: false }]),
});
export type CaptureSpec = z.infer<typeof CaptureSpec>;
export type CaptureFile = { file: string; name: string; kind: "screenshot" | "recording" };

/** Remotion's Chrome Headless Shell (STUDIO_CHROME overrides). */
export function chromePath(): string {
  if (process.env.STUDIO_CHROME) return process.env.STUDIO_CHROME;
  const base = path.join(settings().root, "node_modules/.remotion/chrome-headless-shell");
  if (existsSync(base)) {
    const dirs = (at: string) => readdirSync(at, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    for (const platform of dirs(base)) {
      for (const dir of dirs(path.join(base, platform))) {
        for (const name of ["chrome-headless-shell", "chrome-headless-shell.exe"]) {
          const candidate = path.join(base, platform, dir, name);
          if (existsSync(candidate)) return candidate;
        }
      }
    }
  }
  throw new Error("Chrome Headless Shell not found; run `npx remotion browser ensure` (video-studio init does this)");
}

/** Runs the steps; returns the files (in a temp folder the caller must remove) and that folder. */
export async function captureApp(spec: CaptureSpec): Promise<{ dir: string; files: CaptureFile[] }> {
  const { chromium } = await import("playwright-core");
  const dir = await mkdtemp(path.join(os.tmpdir(), "studio-capture-"));
  const browser = await chromium.launch({ executablePath: chromePath(), headless: true });
  const files: CaptureFile[] = [];
  try {
    const context = await browser.newContext({
      viewport: spec.viewport,
      deviceScaleFactor: 2,
      ...(spec.record ? { recordVideo: { dir, size: spec.viewport } } : {}),
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(spec.url, { waitUntil: "networkidle" });
    await page.waitForTimeout(spec.pace);
    let shot = 0;
    for (const step of spec.steps) {
      if (step.do === "goto") await page.goto(step.url, { waitUntil: "networkidle" });
      else if (step.do === "click") await page.locator(step.target).first().click();
      else if (step.do === "hover") await page.locator(step.target).first().hover();
      else if (step.do === "type") await page.locator(step.target).first().pressSequentially(step.text, { delay: step.delayMs });
      else if (step.do === "press") await page.keyboard.press(step.key);
      else if (step.do === "scroll") await page.mouse.wheel(0, step.y);
      else if (step.do === "wait") await page.waitForTimeout(step.ms);
      else if (step.do === "screenshot") {
        shot += 1;
        const file = path.join(dir, `shot-${String(shot).padStart(2, "0")}.png`);
        await page.screenshot({ path: file, fullPage: step.fullPage });
        files.push({ file, name: step.name, kind: "screenshot" });
      }
      if (!["wait", "screenshot"].includes(step.do)) await page.waitForTimeout(spec.pace);
    }
    await context.close();
    if (spec.record) {
      const video = (await readdir(dir)).find((f) => f.endsWith(".webm"));
      if (video) files.push({ file: path.join(dir, video), name: "session", kind: "recording" });
    }
    return { dir, files };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  } finally {
    await browser.close();
  }
}

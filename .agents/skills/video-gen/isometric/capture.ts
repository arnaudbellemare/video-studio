// Record a CSS-animated HTML page into an MP4, one exact frame at a time.
//   FPS=60 SCALE=2 SECONDS=10 node .agents/skills/video-gen/isometric/capture.ts <page-url> <out.mp4>
// Every animation on the page is paused and set to each frame's time by hand, so frames
// are exact however slow the screenshots are. Only CSS animations and transitions are
// stepped; SMIL, JS timers and requestAnimationFrame loops are not. The page is 1920x1080
// CSS pixels (WIDTH, HEIGHT) captured at SCALE device pixels per CSS pixel. CHROME or
// STUDIO_CHROME picks the browser, defaulting to the installed Google Chrome.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright-core";

const [url, out] = process.argv.slice(2);
if (!url || !out) {
  console.error("usage: FPS=60 SCALE=2 SECONDS=10 node capture.ts <page-url> <out.mp4>");
  process.exit(1);
}
const env = (name: string, fallback: number) => Number(process.env[name] ?? fallback);
const fps = env("FPS", 60), scale = env("SCALE", 2), seconds = env("SECONDS", 10);
const width = env("WIDTH", 1920), height = env("HEIGHT", 1080);
const frames = Math.round(seconds * fps);
const executablePath = process.env.CHROME ?? process.env.STUDIO_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const ffmpeg = spawn(process.env.STUDIO_FFMPEG ?? "ffmpeg", [
  "-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-i", "-",
  "-c:v", "libx264", "-preset", "medium", "-crf", "12", "-pix_fmt", "yuv420p", out,
], { stdio: ["pipe", "inherit", "inherit"] });
const encoded = once(ffmpeg, "close").then(([code]) => {
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
});

const browser = await chromium.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  // Fonts come from Google Fonts, so wait for the network before the first frame.
  await page.goto(url, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => { for (const a of document.getAnimations()) a.pause(); });
  for (let i = 0; i < frames; i++) {
    await page.evaluate((ms) => { for (const a of document.getAnimations()) a.currentTime = ms; }, (i * 1000) / fps);
    if (!ffmpeg.stdin.write(await page.screenshot({ type: "png" }))) await once(ffmpeg.stdin, "drain");
    if (i % fps === fps - 1) process.stderr.write(`\r${i + 1}/${frames} frames`);
  }
  process.stderr.write("\n");
} finally {
  ffmpeg.stdin.end();
  await browser.close();
}
await encoded;
console.log(out);

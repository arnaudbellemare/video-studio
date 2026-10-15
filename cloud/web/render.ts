// Draws one frame of the reel: the background, the video inset with padding, rounded corners and a shadow,
// and the caption on top. The preview and the export call the same function, so the file matches the screen.
import { type Background, GRADIENTS, type Project } from "./project.ts";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** Draws the video frame into a destination rectangle (an <video> element or a decoded sample). */
export type FrameSource = { width: number; height: number; draw: (ctx: Ctx, x: number, y: number, w: number, h: number) => void };

function paintBackground(ctx: Ctx, width: number, height: number, background: Background, frame: FrameSource | null) {
  ctx.save();
  if (background.kind === "gradient") {
    const preset = GRADIENTS.find((g) => g.id === background.value) ?? GRADIENTS[0];
    const angle = (preset.angle * Math.PI) / 180;
    const r = Math.hypot(width, height) / 2;
    const [cx, cy] = [width / 2, height / 2];
    const gradient = ctx.createLinearGradient(cx - Math.sin(angle) * r, cy + Math.cos(angle) * r, cx + Math.sin(angle) * r, cy - Math.cos(angle) * r);
    preset.stops.forEach((stop, i) => gradient.addColorStop(i / Math.max(1, preset.stops.length - 1), stop));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  } else if (background.kind === "color") {
    ctx.fillStyle = background.value;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    if (background.kind === "blurred" && frame) {
      // The video itself, scaled to cover and blurred, behind the inset video.
      ctx.filter = `blur(${Math.round(Math.min(width, height) * 0.04)}px) brightness(0.8)`;
      const { x, y, w, h } = cover(frame.width, frame.height, -width * 0.1, -height * 0.1, width * 1.2, height * 1.2);
      frame.draw(ctx, x, y, w, h);
      ctx.filter = "none";
    }
  }
  ctx.restore();
}

/** The rectangle that covers (x, y, w, h) with a source of the given size, keeping its proportions. */
function cover(srcW: number, srcH: number, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / srcW, h / srcH);
  return { x: x + (w - srcW * scale) / 2, y: y + (h - srcH * scale) / 2, w: srcW * scale, h: srcH * scale };
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrap(ctx: Ctx, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

/** One frame at timeline time `t` (the caller picks the matching video frame). */
export function drawFrame(ctx: Ctx, width: number, height: number, project: Project, frame: FrameSource | null, caption: string | null) {
  const { background } = project;
  ctx.clearRect(0, 0, width, height);
  paintBackground(ctx, width, height, background, frame);
  const short = Math.min(width, height);
  const pad = background.kind === "none" ? 0 : (background.padding / 100) * short;
  const inner = { x: pad, y: pad, w: width - pad * 2, h: height - pad * 2 };
  const radius = background.kind === "none" ? 0 : (background.radius / 100) * short;
  if (frame) {
    ctx.save();
    if (background.shadow > 0 && pad > 0) {
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = (background.shadow / 100) * short * 1.5;
      ctx.shadowOffsetY = (background.shadow / 100) * short * 0.4;
      ctx.fillStyle = "#000";
      roundedRect(ctx, inner.x, inner.y, inner.w, inner.h, radius);
      ctx.fill();
    }
    ctx.restore();
    ctx.save();
    roundedRect(ctx, inner.x, inner.y, inner.w, inner.h, radius);
    ctx.clip();
    const r = cover(frame.width, frame.height, inner.x, inner.y, inner.w, inner.h);
    frame.draw(ctx, r.x, r.y, r.w, r.h);
    ctx.restore();
  }
  if (caption) {
    ctx.save();
    const size = Math.round(short * 0.058);
    ctx.font = `800 ${size}px Inter, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.lineJoin = "round";
    const lines = wrap(ctx, caption, inner.w * 0.86);
    const lineHeight = size * 1.18;
    let y = inner.y + inner.h - short * 0.09 - (lines.length - 1) * lineHeight;
    for (const line of lines) {
      ctx.lineWidth = size * 0.18;
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.strokeText(line, width / 2, y);
      ctx.fillStyle = "#fff";
      ctx.fillText(line, width / 2, y);
      y += lineHeight;
    }
    ctx.restore();
  }
}

/** A <video> element as a frame source. */
export const videoFrame = (video: HTMLVideoElement): FrameSource | null =>
  video.videoWidth ? { width: video.videoWidth, height: video.videoHeight, draw: (ctx, x, y, w, h) => ctx.drawImage(video, x, y, w, h) } : null;

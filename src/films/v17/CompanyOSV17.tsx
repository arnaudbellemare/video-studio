import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AbsoluteFill, Audio, Sequence, continueRender, delayRender, useCurrentFrame } from "remotion";
import { GMONO, SANS } from "../v16/kit";
import { audioSrc, filmInput } from "../input";
import { useStage, type Stage } from "../stage";
import { COS_LOGO, Logo } from "../../brand/Logo";
import { BrandMark, COS_LOGO_PATH, mediaSrc, type Brand } from "../../brand/BrandMark";
import { V17_DEFAULT_BEATS, V17_DEFAULT_COPY, v17Config, type StrikeBeat } from "./defaults";

/**
 * Version XVII: "Struck objects." After Daniel White's cuelume film: every
 * Company OS action is a physical object built from stacked contour lines. A
 * clay dot drops and strikes it, the object flushes warm and settles, and one
 * synthesized struck sound plays (python/generate-company-os-v17-strikes.py,
 * driven by the same frame plan). Captions are calls (prefix.fn(arg); the original film
 * uses real Company OS MCP tool names with simplified arguments) or, in "text" mode,
 * plain sentences. The end card is the brand: a struck wordmark, or the customer's logo
 * as a stacked slab. No voice.
 */

const GIVEN = filmInput("v17") as { beats?: StrikeBeat[]; copy?: Partial<typeof V17_DEFAULT_COPY> & { captions?: "call" | "text" }; brand?: Brand };
const COPY = { ...V17_DEFAULT_COPY, ...(GIVEN.copy ?? {}) };
/** The customer's brand; absent (the original film, Remotion Studio) the wide film ends on the wordmark and a story on the COS logo. */
const BRAND: Brand | null = GIVEN.brand ?? null;
const TEXT_CAPTIONS = COPY.captions === "text";
/** This render's objects and wordmark timing (or the original film's). */
const BEATS = v17Config(GIVEN.beats ?? V17_DEFAULT_BEATS, COPY.brand);
const STRIKES = audioSrc("strikes", "company-os-v17/strikes.wav");

export const V17_FPS = BEATS.fps;
export const V17_DURATION_FRAMES = BEATS.end.total;

type V3 = [number, number, number];
type P2 = [number, number];
type Line = { pts: V3[]; closed: boolean; bright: number; heatAt: number; order: number; fill?: boolean; bias?: number };
type Model = { lines: Line[]; yaw: number; pitch: number; hits: V3[]; dy: number; k: number };

const BG = "#121110";
const BASE = [236, 232, 225];
const hexRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** The struck-dot colour, the warm flush and the caption highlight; a brand accent replaces all three. */
const ACCENT = BRAND?.accent ?? null;
const CLAY = ACCENT ?? "#c96f4a";
const HOT = ACCENT ? hexRgb(ACCENT) : [222, 118, 80];
const MARK = ACCENT ? `rgba(${hexRgb(ACCENT).join(",")},.5)` : "rgba(201,111,74,.5)";
/** Where objects are drawn: centre and scale. 16:9 keeps the original (960, 450); a 9:16 story centres them in the safe area above the caption. */
type Center = { x: number; y: number; s: number };
const centerOf = (st: Stage): Center => (st.tall ? { x: st.cx, y: st.safe.top + (st.H - st.safe.bottom - st.safe.top) * 0.42, s: 1.2 } : { x: 960, y: 450, s: 1 });
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const mixRgb = (a: number[], b: number[], k: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",")})`;

/* ------------------------------ geometry ------------------------------ */

function project([x, y, z]: V3, yaw: number, pitch: number, k: number, c: Center): V3 {
  const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
  const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
  const y2 = y * Math.cos(pitch) + z1 * Math.sin(pitch);
  const z2 = -y * Math.sin(pitch) + z1 * Math.cos(pitch);
  const s = 1 / (1 - z2 / 3200);
  return [c.x + x1 * s * k * c.s, c.y + y2 * s * k * c.s, z2];
}
const rrect = (w: number, h: number, r: number, n = 10): P2[] => {
  const pts: P2[] = [];
  const corners: [number, number, number][] = [[w / 2 - r, -h / 2 + r, -Math.PI / 2], [w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI]];
  for (const [cx, cy, a0] of corners) for (let i = 0; i <= n; i += 1) { const a = a0 + (i / n) * (Math.PI / 2); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
};
const circle = (r: number, n = 64, cx = 0, cy = 0): P2[] => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)] as P2);
const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 24): P2[] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as P2; });
const shift = (pts: P2[], du: number, dv: number): P2[] => pts.map(([u, v]) => [u + du, v + dv]);
/** A shape standing upright facing the viewer, at depth d. */
const wall = (pts: P2[], d: number): V3[] => pts.map(([u, v]) => [u, v, d]);
/** A shape lying flat at height h, scaled about its centre. */
const ground = (pts: P2[], h: number, s = 1, du = 0, dv = 0): V3[] => pts.map(([u, v]) => [u * s + du, -h, v * s + dv]);
/** The first fraction p (by length) of an open polyline. */
function partial(pts: P2[], p: number): P2[] {
  if (p <= 0) return [];
  const seg = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
  let left = seg.reduce((a, b) => a + b, 0) * clamp01(p);
  const out: P2[] = [pts[0]];
  for (let i = 0; i < seg.length && left > 0; i += 1) {
    const k = Math.min(1, left / seg[i]);
    out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]);
    left -= seg[i];
  }
  return out;
}
const spring = (ts: number, tau: number, period: number) => (ts < 0 ? 0 : Math.exp(-ts / tau) * Math.cos(ts / period));

/* ------------------------------ the objects ------------------------------ */

function request(ts: number, t: number): Model {
  const n = 14, lines: Line[] = [];
  const body = rrect(400, 260, 20);
  for (let k = 0; k < n; k += 1) lines.push({ pts: wall(body, (k - (n - 1) / 2) * 4), closed: true, bright: k / (n - 1), heatAt: (n - 1 - k) * 0.8, fill: true, order: k });
  const front = ((n - 1) / 2) * 4;
  lines.push({ pts: wall([[-186, -122], [0, 22], [186, -122]], front), closed: false, bright: 1, heatAt: 0, order: n, bias: 1 });
  lines.push({ pts: wall(circle(18, 40, 0, 22), front), closed: true, bright: 1, heatAt: 2, order: n, bias: 2, fill: true });
  return { lines, yaw: 0.5 * Math.sin(t / 110) - 0.2, pitch: 0.14, hits: [[0, -130, front]], dy: 20 + (ts > 0 ? 16 * Math.exp(-ts / 12) * Math.sin(ts / 3.5) : 0), k: 1.6 };
}

function task(ts: number, t: number): Model {
  const n = 18, lines: Line[] = [];
  const sp = 7 * (1 - 0.4 * spring(ts, 9, 4.5));
  const base = rrect(330, 330, 48);
  for (let k = 0; k < n; k += 1) lines.push({ pts: ground(base, k * sp, 1 - 0.17 * (k / (n - 1)) ** 1.4), closed: true, bright: k / (n - 1), heatAt: (n - 1 - k) * 0.7, order: k });
  const top = (n - 1) * sp;
  const detail = (pts: P2[], closed: boolean, heatAt: number) => lines.push({ pts: ground(pts, top), closed, bright: 1, heatAt, order: n, bias: 1 });
  detail(rrect(56, 56, 12, 6).map(([u, v]) => [u - 80, v - 56] as P2), true, 0);
  detail(rrect(56, 56, 12, 6).map(([u, v]) => [u - 80, v + 44] as P2), true, 4);
  detail([[-30, -66], [96, -66]], false, 2);
  detail([[-30, -44], [50, -44]], false, 3);
  detail([[-30, 34], [84, 34]], false, 5);
  detail([[-30, 56], [30, 56]], false, 6);
  const check = partial([[-96, -58], [-84, -44], [-60, -72]], (ts - 14) / 14);
  if (check.length > 1) detail(check, false, 14);
  return { lines, yaw: 0.72 + 0.25 * Math.sin(t / 140), pitch: 0.62, hits: [[-80, -top, -56]], dy: 70, k: 1.55 };
}

function limit(ts: number, t: number): Model {
  const lift = ts < 0 ? 46 : ts < 5 ? 46 * (1 - ts / 5) : 7 * Math.exp(-(ts - 5) / 8) * Math.abs(Math.sin((ts - 5) / 3));
  const n = 12, lines: Line[] = [];
  const OY = 40;
  const body = shift(rrect(300, 230, 34), 0, 60 + OY);
  const C = -150 - lift + OY, L = -40 - lift + OY;
  const shackle: P2[] = [[-92, L], ...arc(0, C, 92, Math.PI, Math.PI * 2), [92, L], [62, L], ...arc(0, C, 62, Math.PI * 2, Math.PI), [-62, L]];
  for (let k = 0; k < n; k += 1) {
    const d = (k - (n - 1) / 2) * 5;
    lines.push({ pts: wall(body, d), closed: true, bright: k / (n - 1), heatAt: 3 + (n - 1 - k) * 0.6, fill: true, order: k });
    if (k >= 3 && k <= 8) lines.push({ pts: wall(shackle, d), closed: true, bright: k / (n - 1), heatAt: (8 - k) * 0.5, fill: true, order: k, bias: -0.5 });
  }
  const front = ((n - 1) / 2) * 5;
  lines.push({ pts: wall(circle(18, 32, 0, 40 + OY), front), closed: true, bright: 1, heatAt: 5, order: n, bias: 1, fill: true });
  lines.push({ pts: wall(shift(rrect(12, 40, 6, 4), 0, 74 + OY), front), closed: true, bright: 1, heatAt: 5, order: n, bias: 1.5, fill: true });
  return { lines, yaw: 0.4 * Math.sin(t / 120) + 0.25, pitch: 0.1, hits: [[0, -150 - 46 + OY - 92, 0]], dy: 10, k: 1.12 };
}

function approve(ts: number, t: number): Model {
  const n = 16, lines: Line[] = [];
  const sp = 6 * (1 - 0.6 * spring(ts, 8, 4));
  const base = rrect(480, 180, 90, 14);
  for (let k = 0; k < n; k += 1) lines.push({ pts: ground(base, k * sp, 1 - 0.1 * (k / (n - 1)) ** 1.4), closed: true, bright: k / (n - 1), heatAt: (n - 1 - k) * 0.7, order: k });
  const top = (n - 1) * sp;
  const check = partial([[-54, 0], [-14, 34], [60, -38]], (ts - 6) / 16);
  if (check.length > 1) lines.push({ pts: ground(check, top), closed: false, bright: 1, heatAt: 6, order: n, bias: 1 });
  return { lines, yaw: 0.5 + 0.2 * Math.sin(t / 150), pitch: 0.66, hits: [[0, -top, 0]], dy: 50, k: 1.5 };
}

const SLIP: P2[] = [[-210, -62], [190, -62], ...Array.from({ length: 11 }, (_, i) => [190 + (i % 2) * 20, -62 + i * 12.4] as P2), [-210, 62]];
const SLIPS = [{ h: 0, du: 70, dv: 70 }, { h: 44, du: 0, dv: 0 }, { h: 88, du: -70, dv: -70 }];
function receipt(ts: number, t: number): Model {
  const hits = BEATS.beats.find((b) => b.id === "receipt")?.hits ?? [0, 11, 22];
  const slide = 190 * easeOut((ts - 40) / 45);
  const lines: Line[] = [];
  SLIPS.forEach(({ h, du, dv }, j) => {
    const heatAt = hits[2 - j];
    for (let k = 0; k < 5; k += 1) lines.push({ pts: ground(SLIP, h + k * 3, 1, du + (j === 2 ? slide : 0), dv), closed: true, bright: 0.45 + 0.55 * (k / 4), heatAt, fill: true, order: j * 5 + k });
  });
  const tops: V3[] = [2, 1, 0].map((j) => [SLIPS[j].du, -(SLIPS[j].h + 12), SLIPS[j].dv]);
  return { lines, yaw: 0.5 + 0.15 * Math.sin(t / 130), pitch: 0.55, hits: tops, dy: 40, k: 1.5 };
}

function replay(ts: number, t: number): Model {
  const N = BEATS.ringCount, R = 210, r = 60;
  const spinAt = (f: number, s: number) => 0.0035 * f - (s > 0 ? 0.9 * (1 - Math.exp(-s / 25)) : 0);
  const spin = spinAt(t, ts);
  const spinStrike = spinAt(BEATS.strike, 0);
  let front = 0;
  for (let j = 1; j < N; j += 1) if (Math.sin((2 * Math.PI * j) / N + spinStrike) > Math.sin((2 * Math.PI * front) / N + spinStrike)) front = j;
  const lines: Line[] = [];
  for (let j = 0; j < N; j += 1) {
    const a = (2 * Math.PI * j) / N + spin;
    const pts: V3[] = Array.from({ length: 40 }, (_, i) => { const p = (i / 40) * Math.PI * 2; return [(R + r * Math.cos(p)) * Math.cos(a), -r * Math.sin(p), (R + r * Math.cos(p)) * Math.sin(a)]; });
    lines.push({ pts, closed: true, bright: (Math.sin(a) + 1) / 2, heatAt: ((j - front + N) % N) * BEATS.ringGap, order: j });
  }
  const af = (2 * Math.PI * front) / N + spinStrike;
  return { lines, yaw: 0, pitch: 0.5, hits: [[R * Math.cos(af), -r, R * Math.sin(af)]], dy: 20, k: 1.45 };
}

function memory(ts: number, t: number): Model {
  const n = 26, R = 215, lines: Line[] = [];
  for (let k = 0; k < n; k += 1) {
    const u = -1.36 + (2.72 * k) / (n - 1);
    const wobble = ts > 0 ? 0.07 * Math.exp(-ts / 22) * Math.sin(ts / 3.4 - (n - 1 - k) * 0.45) : 0;
    lines.push({ pts: ground(circle(R * Math.cos(u) * (1 + wobble), 72), R * Math.sin(u)), closed: true, bright: 0.55 + 0.45 * (k / (n - 1)), heatAt: (n - 1 - k) * 1.1, order: k });
  }
  return { lines, yaw: 0, pitch: 0.3 + 0.05 * Math.sin(t / 70), hits: [[0, -R * Math.sin(1.36), 0]], dy: 20, k: 1.3 };
}

/** A smartphone; the strike lands a notification banner on its screen. */
function phone(ts: number, t: number): Model {
  const n = 10, lines: Line[] = [];
  const body = rrect(210, 400, 44, 10);
  for (let k = 0; k < n; k += 1) lines.push({ pts: wall(body, (k - (n - 1) / 2) * 4), closed: true, bright: k / (n - 1), heatAt: 1 + (n - 1 - k) * 0.8, fill: true, order: k });
  const front = ((n - 1) / 2) * 4;
  const on = (pts: P2[], closed: boolean, heatAt: number, bias = 1) => lines.push({ pts: wall(pts, front), closed, bright: 1, heatAt, order: n, bias });
  on(rrect(182, 352, 30, 8), true, 3);
  on([[-24, -168], [24, -168]], false, 2);
  on([[-38, 168], [38, 168]], false, 4);
  const by = -100;
  const banner = rrect(150, 58, 15, 6).map(([u, v]) => [u, v + by] as P2);
  const outline = partial([...banner, banner[0]], (ts - 2) / 16);
  if (outline.length > 1) on(outline, false, 6, 2);
  const icon = partial([...circle(11, 20, -52, by), [-41, by]], (ts - 10) / 10);
  if (icon.length > 1) on(icon, false, 9, 2);
  const l1 = partial([[-30, by - 8], [58, by - 8]], (ts - 12) / 10);
  const l2 = partial([[-30, by + 10], [26, by + 10]], (ts - 16) / 10);
  if (l1.length > 1) on(l1, false, 11, 2);
  if (l2.length > 1) on(l2, false, 13, 2);
  const jolt = ts > 0 ? 12 * Math.exp(-ts / 9) * Math.sin(ts / 2.6) : 0;
  return { lines, yaw: 0.2 * Math.sin(t / 120) - 0.5, pitch: 0.12, hits: [[0, by - 14, front]], dy: 12 + jolt, k: 1.25 };
}

/** A bar chart of stacked contour bars; the last bar dips, then shoots up when struck. */
function chart(ts: number, t: number): Model {
  const sp = 6, lines: Line[] = [];
  const xs = [-135, -45, 45, 135];
  const start = [70, 105, 140, 100];
  const rise = 100 + 140 * easeOut(ts / 22);
  const heights = [70, 105, 140, rise];
  const plate = rrect(420, 120, 18);
  lines.push({ pts: ground(plate, 0), closed: true, bright: 0.45, heatAt: 8, order: 0 });
  lines.push({ pts: ground(plate, 5), closed: true, bright: 0.7, heatAt: 8, order: 1 });
  const foot = rrect(64, 64, 9, 4);
  heights.forEach((h, i) => {
    const l0 = Math.floor(start[i] / sp);
    const top = Math.floor(h / sp);
    for (let k = 0; k <= top; k += 1) {
      const heatAt = i === 3 ? (k <= l0 ? 1 + (l0 - k) * 0.7 : 5) : 5 + Math.abs(i - 3) * 6 + (l0 - k) * 0.5;
      lines.push({ pts: ground(foot, 10 + k * sp, 1, xs[i], 0), closed: true, bright: 0.35 + 0.65 * (k / 40), heatAt, fill: true, order: 2 + k });
    }
    lines.push({ pts: ground(foot, 10 + h, 1, xs[i], 0), closed: true, bright: 1, heatAt: i === 3 ? 1 : 5 + Math.abs(i - 3) * 6, fill: true, order: 2 + top + 1, bias: 1 });
  });
  return { lines, yaw: 0.55 + 0.2 * Math.sin(t / 150), pitch: 0.6, hits: [[135, -(10 + start[3]), 0]], dy: 30, k: 1.3 };
}

/** A cardboard box: stacked contour rings with a taped lid that pops when struck. */
function box(ts: number, t: number): Model {
  const n = 18, sp = 8, lines: Line[] = [];
  const lift = ts < 0 ? 0 : 36 * Math.exp(-ts / 15) * Math.abs(Math.sin(ts / 4.2));
  const body = rrect(250, 250, 14);
  for (let k = 0; k < n; k += 1) lines.push({ pts: ground(body, k * sp), closed: true, bright: k / (n - 1), heatAt: 4 + (n - 1 - k) * 0.7, fill: true, order: k });
  const lid = rrect(274, 274, 16);
  const lidBase = (n - 1) * sp + 4;
  const top = lidBase + 3 * 5;
  for (let j = 0; j < 4; j += 1) lines.push({ pts: ground(lid, lidBase + j * 5 + lift), closed: true, bright: 0.7 + 0.3 * (j / 3), heatAt: 1 + (3 - j) * 0.8, fill: true, order: n + j });
  const tape = (u: number) => lines.push({ pts: ground([[u, -137], [u, 137]], top + lift), closed: false, bright: 1, heatAt: 0, order: n + 4, bias: 1 });
  tape(-27);
  tape(27);
  lines.push({ pts: ground(rrect(54, 60, 6, 3), top + lift, 1, 0, 60), closed: true, bright: 1, heatAt: 3, order: n + 4, bias: 1 });
  return { lines, yaw: 0.68 + 0.22 * Math.sin(t / 140), pitch: 0.58, hits: [[0, -top, 0]], dy: 60, k: 1.4 };
}

const BUILD: Record<string, (ts: number, t: number) => Model> = { request, task, limit, approve, receipt, replay, memory, phone, chart, box };

/* ------------------------------ rendering ------------------------------ */

const heatOf = (ts: number, at: number) => (ts >= at ? Math.exp(-(ts - at) / 30) : 0);

const Render: React.FC<{ model: Model; ts: number; build: number; scatter: number }> = ({ model, ts, build, scatter }) => {
  const st = useStage();
  const c = centerOf(st);
  const maxOrder = Math.max(...model.lines.map((line) => line.order));
  const drawn = model.lines.map((line, i) => {
    const pts = line.pts.map((p) => project(p, model.yaw, model.pitch, model.k, c));
    const z = pts.reduce((a, p) => a + p[2], 0) / pts.length + (line.bias ?? 0);
    return { line, pts, z, i };
  }).sort((a, b) => a.z - b.z);
  return (
    <svg width={st.W} height={st.H} style={{ position: "absolute", inset: 0 }}>
      {drawn.map(({ line, pts, i }) => {
        const vis = clamp01(build * (maxOrder + 8) - line.order);
        if (vis <= 0) return null;
        const heat = heatOf(ts, line.heatAt);
        const sx = (hash(i) * 2 - 1) * 90 * scatter, sy = (hash(i + 7) * 2 - 1) * 60 * scatter + model.dy * model.k * c.s;
        const d = pts.map((p, j) => `${j ? "L" : "M"}${(p[0] + sx).toFixed(1)},${(p[1] + sy).toFixed(1)}`).join("") + (line.closed ? "Z" : "");
        const bright = 0.3 + 0.7 * line.bright;
        return (
          // Fills only hide the lines behind them, so they are fully on or off: a background-coloured
          // fill at a very low opacity rounds towards black in Chrome and darkens the frame.
          <path key={i} d={d} fill={line.fill ? BG : "none"} stroke={mixRgb(BASE, HOT, heat)} strokeOpacity={Math.min(1, bright + heat) * vis * (1 - scatter)}
            fillOpacity={vis * (1 - scatter) >= 0.3 ? 1 : 0} strokeWidth={1.5 + heat * 0.9} strokeLinejoin="round" strokeLinecap="round" />
        );
      })}
    </svg>
  );
};

/** The clay dot: falls onto the first hit, hops between hits, bounces off the last. */
const Dot: React.FC<{ targets: { x: number; y: number }[]; hits: number[]; ts: number; settle?: boolean }> = ({ targets, hits, ts, settle }) => {
  const { W, H } = useStage();
  const first = hits[0], last = hits[hits.length - 1];
  let x: number, y: number, opacity = 1, squash = 0;
  if (ts < first - 16) return null;
  if (ts <= first) {
    const p = (ts - (first - 16)) / 16;
    x = targets[0].x; y = targets[0].y - 520 * (1 - p * p);
  } else if (ts <= last) {
    let i = 0;
    while (i < hits.length - 1 && ts > hits[i + 1]) i += 1;
    const a = targets[i], b = targets[i + 1], q = (ts - hits[i]) / (hits[i + 1] - hits[i]);
    x = a.x + (b.x - a.x) * q; y = a.y + (b.y - a.y) * q - 36 * 4 * q * (1 - q);
  } else if (settle) {
    x = targets[targets.length - 1].x; y = targets[targets.length - 1].y;
  } else {
    const q = (ts - last) / 18;
    if (q > 1) return null;
    x = targets[targets.length - 1].x + q * 30; y = targets[targets.length - 1].y - 44 * 4 * q * (1 - q) * 1.2; opacity = 1 - q;
  }
  for (const h of hits) if (ts >= h && ts < h + 4) squash = 1 - (ts - h) / 4;
  return (
    <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
      <ellipse cx={x} cy={y - 11 + squash * 3} rx={11 + squash * 4} ry={11 - squash * 4} fill={CLAY} opacity={opacity} />
    </svg>
  );
};

type Part = { s: string; color: string; role: "prefix" | "plain" | "mark" };
/** The caption as coloured parts: a call `prefix.fn(arg)` (the argument marked) or a plain sentence (its last word marked). */
function captionParts(spec: StrikeBeat): Part[] {
  if (TEXT_CAPTIONS) {
    const text = spec.text ?? "";
    const cut = text.lastIndexOf(" ") + 1;
    const parts: Part[] = [{ s: text.slice(0, cut), color: "#ebe7df", role: "plain" }, { s: text.slice(cut), color: "#ffffff", role: "mark" }];
    return parts.filter((p) => p.s.length);
  }
  return [
    ...(COPY.prefix ? [{ s: COPY.prefix, color: "#6f6a62", role: "prefix" as const }] : []),
    { s: spec.fn, color: "#ebe7df", role: "plain" as const },
    { s: "(", color: "#8a8478", role: "plain" as const },
    { s: spec.arg, color: "#ffffff", role: "mark" as const },
    { s: ")", color: "#8a8478", role: "plain" as const },
  ];
}

const Caption: React.FC<{ spec: StrikeBeat; f: number }> = ({ spec, f }) => {
  const st = useStage();
  const parts = captionParts(spec);
  const total = parts.reduce((a, p) => a + p.s.length, 0);
  const shown = Math.floor(clamp01((f - 4) / (total * 1.1)) * total);
  const exit = clamp01((f - 178) / 16);
  const mark = easeOut((f - BEATS.strike) / 12);
  // Long captions shrink to the frame (Geist Mono is 0.6 em wide); the original sizes fit as they were.
  const stacked = st.tall && parts[0]?.role === "prefix";
  const widest = stacked ? Math.max(parts[0].s.length * 0.72, total - parts[0].s.length) : total;
  const size = Math.min(st.tall ? 42 : 54, (st.tall ? st.W - 2 * st.safe.side : st.W * 0.92) / (Math.max(1, widest) * 0.6));
  let seen = 0;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top: st.tall ? st.H - st.safe.bottom - 190 : 860, textAlign: "center", fontFamily: GMONO, fontSize: size, lineHeight: st.tall ? 1.35 : undefined, letterSpacing: "-0.01em", opacity: 1 - exit, transform: `translateY(${exit * 26}px)`, whiteSpace: "pre" }}>
      {parts.map(({ s: text, color, role }, pi) => {
        const start = seen;
        seen += text.length;
        const chars = text.split("").map((ch, ci) => (
          <span key={ci} style={{ position: "relative", visibility: start + ci < shown ? "visible" : "hidden" }}>
            {start + ci === shown && f >= 4 ? <span style={{ position: "absolute", left: 0, top: "0.1em", width: 4, height: "0.96em", background: "#ebe7df", visibility: "visible" }} /> : null}
            {ch}
          </span>
        ));
        return (
          <span key={pi} style={{ color, position: "relative", fontSize: st.tall && role === "prefix" ? "0.72em" : undefined }}>
            {role === "mark" ? <span style={{ position: "absolute", left: -6, right: -6, top: "8%", bottom: "4%", borderRadius: 6, background: MARK, transformOrigin: "0 50%", transform: `scaleX(${mark})` }} /> : null}
            <span style={{ position: "relative" }}>{chars}</span>
            {st.tall && role === "prefix" ? "\n" : null}
          </span>
        );
      })}
    </div>
  );
};

/** Frames the next object starts assembling before its beat, over the previous one's scatter. */
const OVERLAP = 12;

const Beat: React.FC<{ index: number; lead: number }> = ({ index, lead }) => {
  const f = useCurrentFrame() - lead;
  const spec = BEATS.beats[index];
  const build = BUILD[spec.id];
  const ts = f - BEATS.strike;
  const model = build(ts, f);
  const c = centerOf(useStage());
  const targets = spec.hits.map((h, i) => {
    const m = build(h, BEATS.strike + h);
    const [x, y] = project(m.hits[Math.min(i, m.hits.length - 1)], m.yaw, m.pitch, m.k, c);
    return { x, y: y + m.dy * m.k * c.s };
  });
  const scatter = easeOut((f - 180) / 20);
  return (
    <AbsoluteFill>
      <Render model={model} ts={ts} build={clamp01((f + 12) / 28)} scatter={scatter} />
      {scatter < 0.2 ? <Dot targets={targets} hits={spec.hits} ts={ts} /> : null}
      <Caption spec={spec} f={f} />
    </AbsoluteFill>
  );
};

/* ------------------------------ end: the wordmark ------------------------------ */

const WORD = COPY.brand;
const End: React.FC = () => {
  const f = useCurrentFrame();
  const st = useStage();
  // A story narrows the wordmark to the frame and sets it in the upper safe area; a long name shrinks to fit.
  const BASE_SIZE = st.tall ? 134 : 210;
  const maxWidth = st.tall ? st.W - 2 * st.safe.side : st.W * 0.88;
  const [SIZE, setSize] = useState(BASE_SIZE);
  const BASELINE = st.tall ? Math.round(st.safe.top + (st.H - st.safe.bottom - st.safe.top) * 0.5) : 560;
  const ref = useRef<SVGTextElement>(null);
  const [handle] = useState(() => delayRender("measure the V17 wordmark"));
  const [letters, setLetters] = useState<{ x: number; right: number; top: number; index: number }[] | null>(null);
  useLayoutEffect(() => {
    document.fonts.ready.then(() => {
      const el = ref.current;
      if (el) {
        const width = el.getComputedTextLength();
        if (SIZE === BASE_SIZE && width > maxWidth) {
          setSize((BASE_SIZE * maxWidth) / width);
          return;
        }
        const found: { x: number; right: number; top: number; index: number }[] = [];
        for (let i = 0; i < WORD.length; i += 1) {
          if (WORD[i] === " ") continue;
          const box = el.getExtentOfChar(i);
          found.push({ x: box.x + box.width / 2, right: box.x + box.width, top: BASELINE - (/[A-Z]/.test(WORD[i]) ? 0.73 : 0.55) * SIZE, index: i });
        }
        setLetters(found);
      }
      continueRender(handle);
    });
  }, [handle, SIZE]);
  const { firstHit, hitGap, settle, subline } = BEATS.end;
  const hits = letters ? letters.map((_, i) => firstHit + i * hitGap) : [];
  const heat = (charIndex: number) => {
    const i = letters?.findIndex((l) => l.index === charIndex) ?? -1;
    return i < 0 ? 0 : heatOf(f, hits[i]) * 0.9;
  };
  const LAYERS = 12;
  const tagline = COPY.tagline;
  const typed = Math.floor(clamp01((f - subline) / (tagline.length * 1.3)) * tagline.length);
  const lastLetter = letters?.[letters.length - 1];
  const settleTarget = lastLetter ? { x: lastLetter.right + 30, y: BASELINE } : null;
  return (
    <AbsoluteFill>
      <svg width={st.W} height={st.H} style={{ position: "absolute", inset: 0 }}>
        {Array.from({ length: LAYERS }, (_, n) => LAYERS - 1 - n).map((layer) => {
          const vis = clamp01((f - (LAYERS - 1 - layer) * 3) / 8);
          const bright = 0.25 + 0.75 * (1 - layer / (LAYERS - 1));
          return (
            <text key={layer} ref={layer === 0 ? ref : undefined} x={st.W / 2 - 20 * (SIZE / 210)} y={BASELINE} textAnchor="middle" fontFamily={SANS} fontWeight={600} fontSize={SIZE} letterSpacing="-0.02em"
              transform={`translate(${-layer * 1.5}, ${layer * 1.1})`} fill={layer === 0 ? BG : "none"} strokeWidth={1.3} strokeLinejoin="round" opacity={vis}>
              {WORD.split("").map((ch, i) => {
                const h = heat(i);
                return <tspan key={i} stroke={mixRgb(BASE, HOT, h)} strokeOpacity={Math.min(1, bright + h)}>{ch}</tspan>;
              })}
            </text>
          );
        })}
      </svg>
      {letters && settleTarget ? (
        <Dot targets={[...letters.map((l) => ({ x: l.x, y: l.top })), settleTarget]} hits={[...hits, settle]} ts={f} settle />
      ) : null}
      <div style={{ position: "absolute", left: 0, right: 0, top: BASELINE + 130 * (SIZE / 210) + (st.tall ? 10 : 0), textAlign: "center", fontFamily: GMONO, fontSize: st.tall ? 30 : 32, color: "#8d877d", whiteSpace: "pre" }}>
        {tagline.split("").map((ch, i) => <span key={i} style={{ visibility: i < typed ? "visible" : "hidden" }}>{ch}</span>)}
      </div>
    </AbsoluteFill>
  );
};

/** The logo image's width over its height, measured once it loads (3 until then or when it cannot be read). */
const useImageRatio = (src: string | null): number | null => {
  const [handle] = useState(() => (src ? delayRender("measure the V17 logo") : null));
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    if (!src || handle === null) return;
    const image = new window.Image();
    const done = (r: number) => { setRatio(r); continueRender(handle); };
    image.onload = () => done(image.naturalWidth > 0 && image.naturalHeight > 0 ? image.naturalWidth / image.naturalHeight : 3);
    image.onerror = () => done(3);
    image.src = mediaSrc(src);
  }, [src, handle]);
  return ratio;
};

/**
 * The logo end card: the brand's logo as a stacked slab (like the film's contour objects).
 * The clay dot hops across its top edge on the same beats as the wordmark's strikes
 * (one per letter of the brand name, so the strike sounds stay in sync), flushing the
 * logo under each hit, then settles at its end. The bundled COS logo flushes letter by
 * letter; any other logo image flushes around the dot.
 */
const EndLogo: React.FC<{ logo: string }> = ({ logo }) => {
  const f = useCurrentFrame();
  const st = useStage();
  const isCos = logo === COS_LOGO_PATH;
  const measured = useImageRatio(isCos ? null : logo);
  const aspect = isCos ? COS_LOGO.width / COS_LOGO.height : measured ?? 3;
  const widthAt = (h: number) => (isCos ? (COS_LOGO.width * h) / COS_LOGO.height : h * aspect);
  const maxWidth = st.tall ? st.W - 2 * st.safe.side : st.W * 0.6;
  let H = st.tall ? 190 : 220;
  let W = widthAt(H);
  if (W > maxWidth) { W = maxWidth; H = W / aspect; }
  const left = st.cx - W / 2;
  const top = Math.round(st.safe.top + (st.H - st.safe.bottom - st.safe.top) * 0.5 - H / 2 - 40);
  const { firstHit, hitGap, settle, subline } = BEATS.end;
  const count = WORD.replace(/ /g, "").length;
  const hits = Array.from({ length: count }, (_, j) => firstHit + j * hitGap);
  const hitX = (j: number) => left + (W * (j + 0.5)) / count;
  // The letter under a hit, from the logo's letter spans.
  const letterAt = (x: number) => {
    const u = ((x - left) / W) * COS_LOGO.width;
    const i = COS_LOGO.letters.findIndex((l) => u >= l.x && u <= l.x + l.width);
    return i >= 0 ? i : COS_LOGO.letters.reduce((best, l, k) => (Math.abs(u - (l.x + l.width / 2)) < Math.abs(u - (COS_LOGO.letters[best].x + COS_LOGO.letters[best].width / 2)) ? k : best), 0);
  };
  const heat = (letter: number) => Math.max(0, ...hits.map((h, j) => (letterAt(hitX(j)) === letter ? heatOf(f, h) * 0.9 : 0)));
  const brand: Brand = { name: WORD, logo, accent: BRAND?.accent ?? null };
  // The flush on an image: a warm copy of the logo, shown through a soft mask around each hit that is still warm.
  const flushed = hits.map((h, j) => ({ x: hitX(j) - left, heat: heatOf(f, h) * 0.9 })).filter((hit) => hit.heat > 0.01);
  const radius = Math.max(H * 0.6, (W / count) * 1.6);
  const flushMask = flushed.map((hit) => `radial-gradient(circle at ${hit.x.toFixed(1)}px 50%, rgba(0,0,0,${hit.heat.toFixed(3)}) 0px, rgba(0,0,0,0) ${radius.toFixed(1)}px)`).join(",");
  const LAYERS = 10;
  const tagline = COPY.tagline;
  const typed = Math.floor(clamp01((f - subline) / (tagline.length * 1.3)) * tagline.length);
  return (
    <AbsoluteFill>
      {isCos ? null : (
        <svg width={0} height={0} style={{ position: "absolute" }}>
          <filter id="v17-flush" colorInterpolationFilters="sRGB">
            <feFlood floodColor={`rgb(${HOT.join(",")})`} result="flush" />
            <feComposite in="flush" in2="SourceAlpha" operator="in" />
          </filter>
        </svg>
      )}
      {Array.from({ length: LAYERS }, (_, n) => LAYERS - 1 - n).map((layer) => {
        const vis = clamp01((f - (LAYERS - 1 - layer) * 3) / 8);
        const shade = 0.22 + 0.5 * (1 - layer / (LAYERS - 1));
        // Behind the front layer the logo is a silhouette in the slab's grey.
        const grey = (18 + (BASE[0] - 18) * shade) / 255;
        return (
          <div key={layer} style={{ position: "absolute", left, top, width: W, height: H, opacity: vis, transform: `translate(${-layer * 1.6}px, ${layer * 1.3}px)` }}>
            {isCos ? (
              <Logo height={H} color={mixRgb([18, 17, 16], BASE, shade)} letterColor={layer === 0 ? (i) => mixRgb(BASE, HOT, Math.min(1, heat(i))) : undefined} />
            ) : (
              <>
                <BrandMark brand={brand} height={H} color="#ffffff" style={layer === 0 ? undefined : { filter: `brightness(0) invert(1) brightness(${grey.toFixed(3)})` }} />
                {layer === 0 && flushed.length ? (
                  <BrandMark brand={brand} height={H} color="#ffffff" style={{ position: "absolute", left: 0, top: 0, filter: "url(#v17-flush)", WebkitMaskImage: flushMask, maskImage: flushMask }} />
                ) : null}
              </>
            )}
          </div>
        );
      })}
      <Dot targets={[...hits.map((_, j) => ({ x: hitX(j), y: top + 4 })), { x: left + W + 30, y: top + H }]} hits={[...hits, settle]} ts={f} settle />
      <div style={{ position: "absolute", left: 0, right: 0, top: top + H + 70, textAlign: "center", fontFamily: GMONO, fontSize: st.tall ? 30 : 32, color: "#8d877d", whiteSpace: "pre" }}>
        {tagline.split("").map((ch, i) => <span key={i} style={{ visibility: i < typed ? "visible" : "hidden" }}>{ch}</span>)}
      </div>
    </AbsoluteFill>
  );
};

/** The end card: the customer's logo when there is one, else the struck wordmark. The original film keeps its wordmark (16:9) and its COS logo (story). */
const EndCard: React.FC = () => {
  const st = useStage();
  const logo = BRAND ? BRAND.logo : st.tall ? COS_LOGO_PATH : null;
  return logo ? <EndLogo logo={logo} /> : <End />;
};

/* ------------------------------ the film ------------------------------ */

export const CompanyOSV17: React.FC = () => (
  <AbsoluteFill style={{ background: BG }}>
    {STRIKES ? <Audio src={STRIKES} /> : null}
    {BEATS.beats.map((spec, i) => (
      <Sequence key={`${spec.id}-${i}`} from={i * BEATS.beat - (i ? OVERLAP : 0)} durationInFrames={BEATS.beat + (i ? OVERLAP : 0)}>
        <Beat index={i} lead={i ? OVERLAP : 0} />
      </Sequence>
    ))}
    <Sequence from={BEATS.end.start} durationInFrames={BEATS.end.total - BEATS.end.start}>
      <EndCard />
    </Sequence>
  </AbsoluteFill>
);

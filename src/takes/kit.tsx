import React from "react";
import { loadFont as loadGeist } from "@remotion/google-fonts/Geist";
import { loadFont as loadGeistMono } from "@remotion/google-fonts/GeistMono";

/**
 * Take kit: the grammar of the continuous-take films. Everything is a pure
 * function of time (seconds): closed-form springs, eased camera keys with zoom
 * in log space, a beat grid, a keystroke rhythm and a cursor path. No state is
 * carried between frames, so any frame renders on its own.
 */

const geist = loadGeist("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] });
const geistMono = loadGeistMono("normal", { weights: ["400", "500"], subsets: ["latin"] });
export const GEIST = `${geist.fontFamily}, Inter, -apple-system, 'Helvetica Neue', sans-serif`;
export const GEIST_MONO = `${geistMono.fontFamily}, 'SF Mono', Menlo, monospace`;

export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const easeInOut = (x: number) => { const k = clamp01(x); return k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; };
export const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
export const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/* ------------------------------ springs ------------------------------ */

export type SpringCfg = { freq?: number; damping?: number };

/**
 * Step response of a damped spring, 0 before t = 0 and settling at 1.
 * `freq` is the natural frequency in Hz, `damping` the damping ratio (0.7-0.9
 * gives the "tiny overshoot at most" look; 1 is critically damped).
 */
export function spring01(t: number, { freq = 2.6, damping = 0.8 }: SpringCfg = {}): number {
  if (t <= 0) return 0;
  const w = 2 * Math.PI * freq;
  if (damping >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);
  const wd = w * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * w * t) * (Math.cos(wd * t) + (damping / Math.sqrt(1 - damping * damping)) * Math.sin(wd * t));
}

export type Change = { at: number; to: number } & SpringCfg;

/** A value that changes target many times: the sum of one spring per change, still a pure function of time. */
export function springs(t: number, from: number, changes: Change[], cfg: SpringCfg = {}): number {
  let value = from;
  let prev = from;
  for (const change of changes) {
    value += (change.to - prev) * spring01(t - change.at, { ...cfg, ...change });
    prev = change.to;
  }
  return value;
}

/* ------------------------------ beat grid ------------------------------ */

export type Grid = { bpm: number; start: number };
export const beatLength = (grid: Grid) => 60 / grid.bpm;
export const beatTime = (grid: Grid, beat: number) => grid.start + beat * beatLength(grid);

/* ------------------------------ camera ------------------------------ */

/** [time, zoom, x, y]: at `time` the camera centres stage point (x, y) at `zoom`. */
export type CamKey = [number, number, number, number];

/** One move per segment, eased; zoom interpolates in log space so zooms feel even. */
export function cameraAt(t: number, keys: CamKey[]): { zoom: number; x: number; y: number } {
  if (t <= keys[0][0]) return { zoom: keys[0][1], x: keys[0][2], y: keys[0][3] };
  for (let i = 1; i < keys.length; i += 1) {
    const [t1, z1, x1, y1] = keys[i];
    const [t0, z0, x0, y0] = keys[i - 1];
    if (t <= t1) {
      const k = easeInOut((t - t0) / Math.max(1e-6, t1 - t0));
      return { zoom: Math.exp(lerp(Math.log(z0), Math.log(z1), k)), x: lerp(x0, x1, k), y: lerp(y0, y1, k) };
    }
  }
  const last = keys[keys.length - 1];
  return { zoom: last[1], x: last[2], y: last[3] };
}

export const Camera: React.FC<{ t: number; keys: CamKey[]; width: number; height: number; children: React.ReactNode }> = ({ t, keys, width, height, children }) => {
  const { zoom, x, y } = cameraAt(t, keys);
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width, height, transformOrigin: "0 0", transform: `translate(${width / 2}px, ${height / 2}px) scale(${zoom}) translate(${-x}px, ${-y}px)` }}>
      {children}
    </div>
  );
};

/* ------------------------------ typing ------------------------------ */

/** When each character of `text` is typed: a human rhythm (faster inside words, a beat after spaces). */
export function keystrokes(text: string, start: number, cps = 13, seed = 7): number[] {
  const times: number[] = [];
  let at = start;
  for (let i = 0; i < text.length; i += 1) {
    times.push(at);
    const base = 1 / cps;
    const jitter = (hash(seed * 31 + i) - 0.5) * base * 0.7;
    const pause = text[i] === " " ? base * 0.9 : /[,.]/.test(text[i]) ? base * 2.2 : 0;
    at += base + jitter + pause;
  }
  return times;
}
export const typedCount = (t: number, times: number[]) => times.filter((at) => at <= t).length;

/* ------------------------------ cursor ------------------------------ */

/** A cursor key: be at (x, y) at time t; `click` presses there (down just before, up just after). */
export type CursorKey = { t: number; x: number; y: number; click?: boolean; hold?: number };

export function cursorAt(t: number, keys: CursorKey[]): { x: number; y: number; press: number } {
  if (!keys.length) return { x: 0, y: 0, press: 0 };
  let x = keys[0].x;
  let y = keys[0].y;
  if (t >= keys[keys.length - 1].t) {
    x = keys[keys.length - 1].x;
    y = keys[keys.length - 1].y;
  } else {
    for (let i = 1; i < keys.length; i += 1) {
      if (t <= keys[i].t) {
        const a = keys[i - 1];
        const b = keys[i];
        // A held key (drag) moves linearly under the finger; free moves ease.
        const k = a.hold ? clamp01((t - a.t) / (b.t - a.t)) : easeInOut((t - a.t) / (b.t - a.t));
        x = lerp(a.x, b.x, k);
        y = lerp(a.y, b.y, k);
        break;
      }
    }
  }
  let press = 0;
  for (const key of keys) {
    if (key.click) press = Math.max(press, clamp01(1 - Math.abs(t - key.t) / 0.07));
    if (key.hold && t >= key.t - 0.05 && t <= key.t + key.hold + 0.05) press = Math.max(press, 1);
  }
  return { x, y, press };
}

/** macOS-style arrow pointer, tip at (x, y); presses shrink it slightly. */
export const Pointer: React.FC<{ x: number; y: number; press: number; size?: number; opacity?: number }> = ({ x, y, press, size = 34, opacity = 1 }) => (
  <svg width={size} height={size * 1.4} viewBox="0 0 20 28" style={{ position: "absolute", left: x, top: y, opacity, transformOrigin: "0 0", transform: `scale(${1 - press * 0.12})`, filter: "drop-shadow(0 2px 3px rgba(0,0,0,.28))", overflow: "visible" }}>
    <path d="M1 1 L1 22 L6.2 17.2 L9.6 25.4 L13.2 23.9 L9.8 15.8 L16.8 15.8 Z" fill="#0e0e10" stroke="#fff" strokeWidth={1.6} strokeLinejoin="round" />
  </svg>
);

/* ------------------------------ text ------------------------------ */

/** Words rise out of a mask line, one after another; a spring settles each one. */
export const Rise: React.FC<{ text: string; t: number; at: number; stagger?: number; style?: React.CSSProperties; exitAt?: number }> = ({ text, t, at, stagger = 0.06, style, exitAt }) => (
  <span style={{ display: "inline-flex", flexWrap: "wrap", columnGap: "0.26em", ...style }}>
    {text.split(" ").map((word, i) => {
      const inK = spring01(t - at - i * stagger, { freq: 2.2, damping: 0.86 });
      const outK = exitAt === undefined ? 0 : easeInOut((t - exitAt - i * stagger * 0.6) / 0.28);
      return (
        <span key={i} style={{ display: "inline-block", overflow: "hidden", paddingBottom: "0.08em", marginBottom: "-0.08em" }}>
          <span style={{ display: "inline-block", transform: `translateY(${(1 - inK) * 105 - outK * 105}%)` }}>{word}</span>
        </span>
      );
    })}
  </span>
);

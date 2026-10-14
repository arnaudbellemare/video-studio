import React from "react";
import { GMONO } from "../v5/kit";

/**
 * Line-art objects in the manner of V17's struck objects (a ring for replay, a sphere
 * for memory), drawn as projected 3D polylines. Each line glows hot when a hit
 * reaches it, so the object answers the story's beats. Also the typed code caption
 * that names the call behind a scene (the caption's mark takes the accent as "r,g,b"). Everything is a pure function of the
 * frame.
 */

type V3 = [number, number, number];
type Line = { pts: V3[]; bright: number; delay: number };
type RGB = [number, number, number];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const mixRgb = (a: RGB, b: RGB, k: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",")})`;

function project([x, y, z]: V3, yaw: number, pitch: number): V3 {
  const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
  const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
  const y2 = y * Math.cos(pitch) + z1 * Math.sin(pitch);
  const z2 = -y * Math.sin(pitch) + z1 * Math.cos(pitch);
  const s = 1 / (1 - z2 / 3200);
  return [x1 * s, y2 * s, z2];
}

/** A torus of rings (replay): `spin` turns it about its axis. */
function ring(spin: number, count = 26, R = 210, r = 62): Line[] {
  return Array.from({ length: count }, (_, j) => {
    const a = (2 * Math.PI * j) / count + spin;
    const pts: V3[] = Array.from({ length: 44 }, (_, i) => {
      const p = (i / 44) * Math.PI * 2;
      return [(R + r * Math.cos(p)) * Math.cos(a), -r * Math.sin(p), (R + r * Math.cos(p)) * Math.sin(a)];
    });
    return { pts, bright: (Math.sin(a) + 1) / 2, delay: j * 0.9 };
  });
}

/** A sphere of latitude circles (memory), top to bottom. */
function sphere(count = 26, R = 215): Line[] {
  return Array.from({ length: count }, (_, k) => {
    const u = -1.36 + (2.72 * k) / (count - 1);
    const pts: V3[] = Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * Math.PI * 2;
      return [R * Math.cos(u) * Math.cos(a), -R * Math.sin(u), R * Math.cos(u) * Math.sin(a)];
    });
    return { pts, bright: 0.45 + 0.55 * (k / (count - 1)), delay: (count - 1 - k) * 1.1 };
  });
}

export const LineObject: React.FC<{
  kind: "ring" | "sphere";
  t: number;
  /** Frames at which a hit sends a glow through the lines. */
  hits: number[];
  cx: number;
  cy: number;
  scale: number;
  base: RGB;
  hot: RGB;
  opacity: number;
  /** Build-in progress 0..1 (lines appear in order). */
  build?: number;
}> = ({ kind, t, hits, cx, cy, scale, base, hot, opacity, build = 1 }) => {
  const lines = kind === "ring" ? ring(0.0035 * t) : sphere();
  const yaw = kind === "ring" ? 0 : 0.004 * t;
  const pitch = kind === "ring" ? 0.5 : 0.32 + 0.04 * Math.sin(t / 70);
  const drawn = lines.map((line, i) => {
    const pts = line.pts.map((p) => project(p, yaw, pitch));
    return { line, pts, i, z: pts.reduce((a, p) => a + p[2], 0) / pts.length };
  }).sort((a, b) => a.z - b.z);
  return (
    <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
      {drawn.map(({ line, pts, i }) => {
        const vis = clamp01(build * (lines.length + 6) - i);
        if (vis <= 0) return null;
        const heat = Math.max(0, ...hits.map((h) => { const d = t - h - line.delay; return d >= 0 ? Math.exp(-d / 26) : 0; }));
        const d = pts.map((p, j) => `${j ? "L" : "M"}${(cx + p[0] * scale).toFixed(1)},${(cy + p[1] * scale).toFixed(1)}`).join("") + "Z";
        return <path key={i} d={d} fill="none" stroke={mixRgb(base, hot, heat)} strokeOpacity={Math.min(1, opacity * (0.35 + 0.65 * line.bright) + heat * 0.7) * vis} strokeWidth={1.4 + heat * 0.9} strokeLinejoin="round" />;
      })}
    </svg>
  );
};

/** `prefix.fn("arg")` typed out; the argument is marked when its cue lands. */
export const CodeCaption: React.FC<{ prefix: string; fn: string; arg: string; t: number; start: number; markAt: number; dark: boolean; y?: number; x?: number; size?: number; align?: "center" | "left"; accent?: string }> = ({ prefix, fn, arg, t, start, markAt, dark, y = 972, x = 0, size = 28, align = "center", accent = "201,111,74" }) => {
  const parts: [string, string][] = dark
    ? [[prefix, "#6f6a62"], [fn, "#ebe7df"], ["(", "#8a8478"], [`"${arg}"`, "#ffffff"], [")", "#8a8478"]]
    : [[prefix, "#9a9287"], [fn, "#1f1e1c"], ["(", "#9a9287"], [`"${arg}"`, "#1f1e1c"], [")", "#9a9287"]];
  const total = parts.reduce((a, [s]) => a + s.length, 0);
  const shown = Math.floor(clamp01((t - start) / (total * 1.4)) * total);
  const mark = clamp01((t - markAt) / 12);
  const markEase = 1 - (1 - mark) ** 3;
  let seen = 0;
  return (
    <div style={{ position: "absolute", left: align === "center" ? 0 : x, right: align === "center" ? 0 : undefined, top: y, textAlign: align, fontFamily: GMONO, fontSize: size, whiteSpace: "pre", opacity: t >= start ? 1 : 0 }}>
      {parts.map(([text, color], pi) => {
        const from = seen;
        seen += text.length;
        return (
          <span key={pi} style={{ color, position: "relative" }}>
            {pi === 3 ? <span style={{ position: "absolute", left: -4, right: -4, top: "6%", bottom: "2%", borderRadius: 5, background: `rgba(${accent},.45)`, transformOrigin: "0 50%", transform: `scaleX(${markEase})` }} /> : null}
            <span style={{ position: "relative" }}>
              {text.split("").map((ch, ci) => (
                <span key={ci} style={{ visibility: from + ci < shown ? "visible" : "hidden" }}>{ch}</span>
              ))}
            </span>
          </span>
        );
      })}
    </div>
  );
};

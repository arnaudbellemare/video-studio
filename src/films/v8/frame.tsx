import React from "react";
import { Logo } from "../../brand/Logo";
import { Bend, HorizonGlow } from "../v5/acts";
import { EdgeWord, Grain, LINE_Y, Relief, SERIF, q, type Material } from "../v5/kit";
import { useStage, type Stage } from "../stage";
import { S } from "./slots";

/**
 * The frame V8 renders into. 16:9 keeps every original constant and the original v5 pieces,
 * so that output is unchanged; 9:16 (Instagram Stories) swaps in native-vertical versions of
 * the textured horizon, the glow, the bending line and the grain, drawn at the real frame size
 * instead of a 1920x1080 canvas. Text and key elements stay inside Meta's Stories safe zone
 * (src/films/stage.ts); only backgrounds run below it.
 */

/** Where the horizon lives in the tall frame. */
export const TALL = {
  /** Edge of the textured material (intro montage). */
  edge: 1030,
  /** The flat line the beige page collapses into, which then bends onto the horizon. */
  line: 900,
  /** Top of the dark planet when `rise` is 0. */
  base: 1230,
  rx: 1100,
  ry: 640,
  /** Curvature radius of the montage's textured edge. */
  reliefR: 1000,
};

export const useFrame = (): Stage => useStage();

/** The line the beige page collapses into. */
export const lineY = (st: Stage) => (st.tall ? TALL.line : LINE_Y);

/** Rim of the dark planet in the tall frame at x. */
export function rimTall(W: number, x: number, rise: number): { y: number; angle: number } {
  const u = (x - W / 2) / TALL.rx;
  const root = Math.sqrt(Math.max(0.0001, 1 - u * u));
  const y = TALL.base + TALL.ry - rise - TALL.ry * root;
  const slope = (TALL.ry * u) / (TALL.rx * root);
  return { y, angle: (Math.atan(slope) * 180) / Math.PI };
}

export const Grain8: React.FC<{ frame: number; opacity?: number }> = ({ frame, opacity }) => {
  const st = useStage();
  if (!st.tall) return <Grain frame={frame} opacity={opacity} />;
  const o = opacity ?? 0.07;
  return (
    <svg width={st.W} height={st.H} style={{ position: "absolute", inset: 0, opacity: o, mixBlendMode: "overlay", pointerEvents: "none" }}>
      <filter id="v8-grain">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={frame % 40} />
      </filter>
      <rect width={st.W} height={st.H} filter="url(#v8-grain)" />
    </svg>
  );
};

export const HorizonGlow8: React.FC<{ rise: number; strength: number }> = ({ rise, strength }) => {
  const st = useStage();
  if (!st.tall) return <HorizonGlow rise={rise} strength={strength} />;
  const top = TALL.base - rise;
  return (
    <svg width={st.W} height={st.H} style={{ position: "absolute", inset: 0 }}>
      <defs>
        <radialGradient id="v8-hz" cx="50%" cy="0%" r="75%">
          <stop offset="0" stopColor="#f6c08a" stopOpacity={0.95 * strength} />
          <stop offset="0.14" stopColor="#e2683b" stopOpacity={0.75 * strength} />
          <stop offset="0.38" stopColor="#557fa3" stopOpacity={0.4 * strength} />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <filter id="v8-hz-blur"><feGaussianBlur stdDeviation="20" /></filter>
      </defs>
      <rect width={st.W} height={st.H} fill="#050607" />
      <ellipse cx={st.W / 2} cy={top - 12 + TALL.ry} rx={TALL.rx} ry={TALL.ry} fill="url(#v8-hz)" filter="url(#v8-hz-blur)" />
      <ellipse cx={st.W / 2} cy={top + TALL.ry} rx={TALL.rx} ry={TALL.ry} fill="#050607" />
    </svg>
  );
};

/** The flat line bends back onto the horizon's rim, then settles into a faint rim light. */
export const Bend8: React.FC<{ t: number }> = ({ t }) => {
  const st = useStage();
  if (!st.tall) return <Bend t={t} />;
  const k = q(t, 0, 40);
  const rise = k * 120;
  const points: string[] = [];
  for (let x = -60; x <= st.W + 60; x += 30) {
    const y = TALL.line + (rimTall(st.W, x, rise).y - TALL.line) * k;
    points.push(`${x},${y.toFixed(1)}`);
  }
  const settle = q(t, 30, 20);
  return (
    <>
      <HorizonGlow8 rise={rise} strength={k} />
      <svg width={st.W} height={st.H} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <linearGradient id="v8-bend-fade" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity={0.15 + 0.85 * (1 - settle)} />
            <stop offset="0.5" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity={0.15 + 0.85 * (1 - settle)} />
          </linearGradient>
        </defs>
        <polyline points={points.join(" ")} stroke="url(#v8-bend-fade)" strokeWidth={2 - settle} fill="none" opacity={1 - settle * 0.55} />
      </svg>
    </>
  );
};

/** V5's lit-relief material below a curved edge, at the tall frame's size and edge height. */
export const Relief8: React.FC<{ m: Material; id: string; push: number }> = ({ m, id, push }) => {
  const st = useStage();
  if (!st.tall) return <Relief m={m} id={id} push={push} />;
  const { W, H } = st;
  const R = TALL.reliefR;
  const cx = W / 2;
  const edge = TALL.edge;
  const lit = m.light === "specular" ? (
    <feSpecularLighting in="n" surfaceScale={m.relief} specularConstant="1.1" specularExponent="18" lightingColor="#ffffff" result="l">
      <feDistantLight azimuth={m.azimuth ?? 225} elevation={m.elevation ?? 38} />
    </feSpecularLighting>
  ) : (
    <feDiffuseLighting in="n" surfaceScale={m.relief} diffuseConstant="1.05" lightingColor="#ffffff" result="l">
      <feDistantLight azimuth={m.azimuth ?? 225} elevation={m.elevation ?? 42} />
    </feDiffuseLighting>
  );
  return (
    <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
      <defs>
        <filter id={`mat-${id}`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency={m.freq} numOctaves={m.octaves ?? 4} seed={id.length * 13 + 3} result="n" />
          {lit}
          <feFlood floodColor={m.base} result="c" />
          {m.light === "specular" ? (
            <feComposite in="l" in2="c" operator="arithmetic" k1="0" k2="0.55" k3="1" k4="-0.12" />
          ) : (
            <feBlend in="c" in2="l" mode="multiply" />
          )}
        </filter>
        <filter id={`ink-${id}`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.009" numOctaves="5" seed="11" />
          <feColorMatrix type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncR type="discrete" tableValues="0.1 0.1 0.94 0.94 0.94" />
            <feFuncG type="discrete" tableValues="0.1 0.1 0.9 0.9 0.9" />
            <feFuncB type="discrete" tableValues="0.1 0.1 0.82 0.82 0.82" />
          </feComponentTransfer>
        </filter>
        <pattern id={`lines-${id}`} width="120" height="120" patternUnits="userSpaceOnUse" patternTransform="rotate(14)">
          <path d="M0 0 V120 M36 0 V120 M0 52 H120" stroke="#f7f7f2" strokeWidth="2.6" opacity="0.8" />
        </pattern>
        <pattern id={`cells-${id}`} width="84" height="74" patternUnits="userSpaceOnUse">
          <circle cx="42" cy="37" r="28" fill="none" stroke="#3b6f62" strokeWidth="2.5" />
          <circle cx="42" cy="37" r="10" fill="#4aa58c" opacity="0.75" />
          <circle cx="0" cy="0" r="28" fill="none" stroke="#3b6f62" strokeWidth="2.5" />
          <circle cx="84" cy="74" r="28" fill="none" stroke="#3b6f62" strokeWidth="2.5" />
        </pattern>
        <clipPath id={`edge-${id}`}>
          <circle cx={cx} cy={edge + R} r={R} />
        </clipPath>
        <filter id={`glow-${id}`}><feGaussianBlur stdDeviation="7" /></filter>
      </defs>
      <rect width={W} height={H} fill={m.sky} />
      <g transform={`translate(${cx} ${edge}) scale(${push}) translate(${-cx} ${-edge})`}>
        <g clipPath={`url(#edge-${id})`}>
          {m.pattern === "ink" ? <rect width={W} height={H} filter={`url(#ink-${id})`} /> : <rect width={W} height={H} filter={`url(#mat-${id})`} />}
          {m.pattern === "lines" ? <rect width={W} height={H} fill={`url(#lines-${id})`} /> : null}
          {m.pattern === "cells" ? <rect width={W} height={H} fill={`url(#cells-${id})`} /> : null}
        </g>
        <circle cx={cx} cy={edge + R} r={R} fill="none" stroke={m.rim} strokeWidth="10" opacity={0.55} filter={`url(#glow-${id})`} />
        <circle cx={cx} cy={edge + R} r={R} fill="none" stroke={m.rim} strokeWidth="1.6" opacity={0.85} />
      </g>
    </svg>
  );
};

/** The serif phrase riding just above the edge (wraps to two lines on a phone). */
export const EdgeWord8: React.FC<{ text: string; t: number; color: string }> = ({ text, t, color }) => {
  const st = useStage();
  if (!st.tall) return <EdgeWord text={text} t={t} color={color} />;
  const v = q(t, 0, 5);
  return (
    <div
      style={{
        position: "absolute",
        left: st.safe.side,
        right: st.safe.side,
        bottom: st.H - (TALL.edge - 34),
        textAlign: "center",
        fontFamily: SERIF,
        fontSize: 124,
        lineHeight: 1.02,
        letterSpacing: "-0.01em",
        textWrap: "balance",
        color,
        opacity: v,
        filter: v < 0.97 ? `blur(${(1 - v) * 10}px)` : undefined,
        transform: `translate3d(0, ${(1 - v) * 20 - t * 0.5}px, 0)`,
        textShadow: color === "#f3f0e8" ? "0 2px 30px rgba(0,0,0,.5)" : "0 2px 30px rgba(255,255,255,.35)",
      }}
    >
      {text}
    </div>
  );
};

/** The mark and the name: side by side on a wide frame, stacked on a tall one. */
export const Lockup: React.FC<{ tall: boolean; markSize: number; radius: number; nameSize: number; style?: React.CSSProperties }> = ({ tall, markSize, radius, nameSize, style }) => (tall ? (
  // A story shows the COS logo; the 16:9 film keeps its mark and serif name.
  <div style={{ display: "inline-flex", ...style }}>
    <Logo height={Math.round(nameSize * 1.1)} color="#f3f0e8" />
  </div>
) : (
  <div style={{ display: "inline-flex", flexDirection: "row", alignItems: "center", gap: 28, ...style }}>
    <div style={{ width: markSize, height: markSize, borderRadius: radius, background: "#f3f0e8", transform: "rotate(-8deg)" }} />
    <span style={{ fontFamily: SERIF, fontSize: nameSize, lineHeight: 1, color: "#f3f0e8" }}>{S.brand}</span>
  </div>
));

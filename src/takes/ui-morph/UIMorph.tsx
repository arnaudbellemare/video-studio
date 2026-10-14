import React from "react";
import { AbsoluteFill, Audio, useCurrentFrame } from "remotion";
import { audioSrc, filmInput } from "../../films/input";
import { Camera, clamp01, cursorAt, easeInOut, easeOut, GEIST, GEIST_MONO, Pointer, spring01, springs, type CamKey, type CursorKey } from "../kit";
import { CANVAS, commandKeystrokes, DEFAULT_INPUT, geometry, INK, OFF, schedule, type StateId, type UIMorphInput } from "./schedule";

/**
 * UI morph loop: one shape, never cut. Every state is the same element
 * morphing its size, radius and colour while its content swaps with a short
 * blur; a cursor drives each change on the beat; the camera zooms so each state
 * fills the frame; the last frame is the first, so it loops.
 */

const given = filmInput("take-ui-morph") as { take?: Partial<UIMorphInput>; motionBlur?: number };
const INPUT: UIMorphInput = { ...DEFAULT_INPUT, ...(given.take ?? {}), copy: { ...DEFAULT_INPUT.copy, ...(given.take?.copy ?? {}) } };
const S = schedule(INPUT);
const B = S.beat;
/** Rendered at 60 fps x subframes; the pipeline blends each group of subframes into one 60 fps frame (motion blur). */
export const UI_MORPH_SUBFRAMES = Math.max(1, Math.round(given.motionBlur ?? 1));
export const UI_MORPH_FPS = 60 * UI_MORPH_SUBFRAMES;
export const UI_MORPH_SIZE = 1440;
export const UI_MORPH_DURATION = Math.round(S.total * UI_MORPH_FPS);

const C = UI_MORPH_SIZE / 2;
const SOUNDTRACK = audioSrc("soundtrack", "takes/ui-morph/soundtrack.wav");
const accent = INPUT.accent;
const G = S.states.map((slot) => geometry(slot.id, accent));
const first = G[0];

/* ------------------------------ timing helpers ------------------------------ */

const slotOf = (id: StateId) => S.states.find((slot) => slot.id === id);
/** Content presence of state i: swaps in just after its morph starts, out just before the next. */
function presence(i: number, t: number): number {
  const slot = S.states[i];
  const end = i === S.states.length - 1 ? S.returnAt : slot.end;
  const inK = i === 0 && t < slot.end ? 1 : easeOut((t - (slot.start + 0.06)) / 0.16);
  const outK = easeInOut((t - (end - 0.03)) / 0.11);
  const back = i === 0 ? easeOut((t - (S.returnAt + 0.06)) / 0.16) : 0;
  return Math.max(clamp01(inK - outK), back);
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, k: number) => `rgb(${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k)).join(",")})`;

/* ------------------------------ geometry over time ------------------------------ */

const changesOf = (key: "w" | "h" | "r") => [
  ...S.states.slice(1).map((slot, i) => ({ at: slot.start, to: G[i + 1][key] })),
  // The return settles harder so the last frame matches the first (loop).
  { at: S.returnAt, to: first[key], freq: 3.6, damping: 0.9 },
];

function background(t: number): string {
  // A state's colour as it ends: the toggle ends switched on.
  const endBg = (i: number) => (S.states[i].id === "toggle" ? accent ?? INK : G[i].bg);
  const points = [...S.states.map((slot, i) => ({ at: slot.start, bg: G[i].bg, from: i > 0 ? endBg(i - 1) : G[0].bg })), { at: S.returnAt, bg: first.bg, from: endBg(S.states.length - 1) }];
  let from = points[0].bg;
  let to = points[0].bg;
  let k = 1;
  for (let i = 1; i < points.length; i += 1) {
    if (t >= points[i].at) {
      from = points[i].from;
      to = points[i].bg;
      k = easeInOut((t - points[i].at) / 0.2);
    }
  }
  // The toggle's track turns on when clicked.
  const toggle = slotOf("toggle");
  if (toggle && t >= toggle.start + B && t < toggle.end) return mix(OFF, accent ?? INK, easeInOut((t - toggle.start - B) / 0.18));
  return mix(from, to, k);
}

/* ------------------------------ player layout ------------------------------ */

const PL = { pad: 36, art: 200, play: 76 };
const trackLeft = PL.pad + PL.art + 36;
const trackWidth = geometry("player", null).w - trackLeft - PL.pad - PL.play - 32;
const PLAYER_START = 0.18;
const SCRUB_TO = 0.74;

/* ------------------------------ slider layout ------------------------------ */

const SL = { left: 116, right: 48, knob: 44 };
const sliderTrack = geometry("slider", null).w - SL.left - SL.right;

const stage = (id: StateId, x: number, y: number) => { const g = geometry(id, accent); return { x: C - g.w / 2 + x, y: C - g.h / 2 + y }; };

/* ------------------------------ chart ------------------------------ */

const CH = { left: 52, right: 52, top: 236, bottom: 60 };
function chartXY(i: number, g = geometry("chart", null)) {
  const pts = INPUT.copy.chart.points;
  const lo = Math.min(...pts), hi = Math.max(...pts);
  const x = CH.left + ((g.w - CH.left - CH.right) * i) / (pts.length - 1);
  const y = CH.top + (g.h - CH.top - CH.bottom) * (1 - (pts[i] - lo) / Math.max(1e-6, hi - lo));
  return { x, y };
}
function chartPoint(i: number) {
  const p = chartXY(Math.min(i, INPUT.copy.chart.points.length - 1));
  return stage("chart", p.x, p.y);
}

/* ------------------------------ cursor path ------------------------------ */

const REST = stage("button", 300, 78);

const CURSOR: CursorKey[] = (() => {
  const keys: CursorKey[] = [{ t: 0, ...REST }];
  for (const slot of S.states) {
    const at = (beats: number) => slot.start + beats * B;
    switch (slot.id) {
      case "button": keys.push({ t: slot.end - B * 0.1, ...REST }, { t: slot.end, ...REST, click: true }); break;
      case "loader": keys.push({ t: at(1.4), x: C + 180, y: C + 150 }); break;
      case "check": break;
      case "island": keys.push({ t: at(1.6), x: C + 250, y: C + 160 }); break;
      case "player": {
        const play = stage("player", geometry("player", null).w - PL.pad - PL.play / 2, geometry("player", null).h / 2);
        const knobAt = PLAYER_START + (2 - 1) * B * 0.04;
        const knob = stage("player", trackLeft + trackWidth * knobAt, 204);
        const to = stage("player", trackLeft + trackWidth * SCRUB_TO, 204);
        keys.push({ t: at(0.7), ...play }, { t: at(1), ...play, click: true }, { t: at(1.7), ...knob }, { t: at(2), ...knob, hold: B * 1.9 }, { t: at(3.9), ...to }, { t: at(4.4), x: to.x + 60, y: to.y + 70 });
        break;
      }
      case "slider": {
        const grab = stage("slider", SL.left + sliderTrack * 0.4, 48);
        const max = stage("slider", SL.left + sliderTrack, 48);
        keys.push({ t: at(0.35), ...grab }, { t: at(0.5), ...grab, hold: B * 1.75 }, { t: at(1.6), ...max }, { t: at(2.25), x: max.x + 150, y: max.y }, { t: at(2.8), x: max.x + 110, y: max.y + 90 });
        break;
      }
      case "toggle": { const knob = stage("toggle", 66, 66); keys.push({ t: at(0.75), ...knob }, { t: at(1), ...knob, click: true }, { t: at(1.6), x: knob.x + 70, y: knob.y + 80 }); break; }
      case "tabs": {
        const tab = (i: number) => stage("tabs", 12 + ((geometry("tabs", null).w - 24) / 4) * (i + 0.5), 56);
        keys.push({ t: at(0.75), ...tab(1) }, { t: at(1), ...tab(1), click: true }, { t: at(1.75), ...tab(2) }, { t: at(2), ...tab(2), click: true }, { t: at(2.7), x: tab(2).x + 40, y: tab(2).y + 90 });
        break;
      }
      case "chart": { const p = chartPoint(6); keys.push({ t: at(1.7), x: p.x + 8, y: p.y + 10 }, { t: at(2), x: p.x + 8, y: p.y + 10 }); break; }
      case "command": keys.push({ t: at(0.4), x: C + 300, y: C + 200 }); break;
      case "toast": keys.push({ t: at(0.5), x: C + 300, y: C + 150 }); break;
    }
  }
  keys.push({ t: S.total - B * 0.2, ...REST }, { t: S.total, ...REST });
  return keys.sort((a, b) => a.t - b.t);
})();

/* ------------------------------ state content ------------------------------ */

type Ctx = { t: number; lt: number; w: number; h: number };

const Button: React.FC<Ctx> = () => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, height: "100%", color: "#fff", fontFamily: GEIST, fontSize: 36, fontWeight: 600, letterSpacing: "-0.01em" }}>
    {INPUT.copy.button}
    <svg width="28" height="28" viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" stroke="#fff" strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </div>
);

const Loader: React.FC<Ctx> = ({ lt }) => (
  <svg width="100%" height="100%" viewBox="0 0 112 112"><circle cx="56" cy="56" r="28" stroke="rgba(255,255,255,.2)" strokeWidth={6} fill="none" />
    <circle cx="56" cy="56" r="28" stroke="#fff" strokeWidth={6} fill="none" strokeLinecap="round" strokeDasharray="60 200" transform={`rotate(${lt * 420 - 90} 56 56)`} /></svg>
);

const Check: React.FC<Ctx> = ({ lt }) => {
  const k = easeOut((lt - 0.05) / 0.26);
  return <svg width="100%" height="100%" viewBox="0 0 112 112"><path d="M36 58 L50 72 L78 42" stroke="#fff" strokeWidth={8} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - k} /></svg>;
};

const Island: React.FC<Ctx> = ({ lt }) => {
  const pop = spring01(lt - 0.12, { freq: 3, damping: 0.62 });
  return (
    <div style={{ display: "flex", alignItems: "center", height: "100%", padding: "0 26px", gap: 18, fontFamily: GEIST, color: "#fff" }}>
      <div style={{ width: 60, height: 60, borderRadius: 30, background: accent ?? "#2c2c31", display: "grid", placeItems: "center", transform: `scale(${pop})` }}>
        <svg width="30" height="30" viewBox="0 0 24 24"><path d="M12 4v12M7 11l5 5 5-5M5 20h14" stroke="#fff" strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </div>
      <span style={{ fontSize: 30, fontWeight: 500, flex: 1 }}>{INPUT.copy.island.label}</span>
      <span style={{ fontSize: 32, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{INPUT.copy.island.value}</span>
    </div>
  );
};

const quad = (pts: number[][]) => `M${pts.map((p) => p.join(" ")).join(" L")} Z`;
const lerpPts = (a: number[][], b: number[][], k: number) => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * k, p[1] + (b[i][1] - p[1]) * k]);
const PLAY = [[[0, 0], [0.5, 0.25], [0.5, 0.75], [0, 1]], [[0.5, 0.25], [1, 0.5], [1, 0.5], [0.5, 0.75]]];
const PAUSE = [[[0.06, 0], [0.38, 0], [0.38, 1], [0.06, 1]], [[0.62, 0], [0.94, 0], [0.94, 1], [0.62, 1]]];

function playerProgress(lt: number): number {
  const drag = { from: 2 * B, to: 3.9 * B };
  const playing = (x: number) => PLAYER_START + Math.max(0, x - B) * 0.04;
  if (lt < drag.from) return playing(lt);
  const start = playing(drag.from);
  if (lt <= drag.to) return start + (SCRUB_TO - start) * clamp01((lt - drag.from) / (drag.to - drag.from));
  return SCRUB_TO + Math.max(0, lt - drag.to) * 0.04;
}

const Player: React.FC<Ctx> = ({ lt }) => {
  const k = spring01(lt - B, { freq: 3.2, damping: 0.7 });
  const p = playerProgress(lt);
  const held = lt >= 2 * B - 0.05 && lt <= 3.95 * B;
  const knob = spring01(lt - 1.7 * B, { freq: 3 }) * (1 - spring01(lt - 4.1 * B, { freq: 3 }));
  const art = accent ? `linear-gradient(135deg, ${accent}, #1b1b1f)` : "linear-gradient(135deg, #5b5b63, #1b1b1f)";
  const seconds = (x: number) => { const s = Math.round(x * 220); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  return (
    <div style={{ position: "absolute", inset: 0, fontFamily: GEIST, color: "#fff" }}>
      <div style={{ position: "absolute", left: PL.pad, top: PL.pad, width: PL.art, height: PL.art, borderRadius: 28, background: art }}>
        <svg width="100%" height="100%" viewBox="0 0 200 200" style={{ opacity: 0.55 }}>{[0, 1, 2, 3].map((i) => <circle key={i} cx="140" cy="60" r={24 + i * 26} stroke="#fff" strokeOpacity={0.35 - i * 0.07} fill="none" strokeWidth={2} />)}</svg>
      </div>
      <div style={{ position: "absolute", left: trackLeft, top: 64, fontSize: 36, fontWeight: 600, letterSpacing: "-0.01em" }}>{INPUT.copy.player.title}</div>
      <div style={{ position: "absolute", left: trackLeft, top: 112, fontSize: 26, color: "#9a9aa2" }}>{INPUT.copy.player.artist}</div>
      <div style={{ position: "absolute", left: trackLeft, top: 200, width: trackWidth, height: 8, borderRadius: 4, background: "#34343a" }}>
        <div style={{ width: `${p * 100}%`, height: "100%", borderRadius: 4, background: "#fff" }} />
        <div style={{ position: "absolute", left: `calc(${p * 100}% - ${11 + (held ? 3 : 0)}px)`, top: -7 - (held ? 3 : 0), width: 22 + (held ? 6 : 0), height: 22 + (held ? 6 : 0), borderRadius: 16, background: "#fff", transform: `scale(${knob})` }} />
      </div>
      <div style={{ position: "absolute", left: trackLeft, top: 222, width: trackWidth, display: "flex", justifyContent: "space-between", fontFamily: GEIST_MONO, fontSize: 19, color: "#8a8a92" }}><span>{seconds(p)}</span><span>3:40</span></div>
      <div style={{ position: "absolute", right: PL.pad, top: (272 - PL.play) / 2, width: PL.play, height: PL.play, borderRadius: PL.play / 2, background: "#fff", display: "grid", placeItems: "center", transform: `scale(${1 - 0.08 * clamp01(1 - Math.abs(lt - B) / 0.08)})` }}>
        <svg width="30" height="30" viewBox="-0.1 -0.1 1.2 1.2" style={{ marginLeft: 4 * (1 - k) }}>
          {[0, 1].map((i) => <path key={i} d={quad(lerpPts(PLAY[i], PAUSE[i], k))} fill={INK} />)}
        </svg>
      </div>
    </div>
  );
};

/** Slider level and rubber-band stretch while dragged past the end (local time). */
function sliderState(lt: number): { level: number; stretch: number } {
  const pressAt = 0.5 * B, maxAt = 1.6 * B, overAt = 2.25 * B;
  if (lt < pressAt) return { level: 0.4, stretch: 0 };
  if (lt < maxAt) return { level: 0.4 + 0.6 * clamp01((lt - pressAt) / (maxAt - pressAt)), stretch: 0 };
  const overMax = 150 * 0.32;
  if (lt < overAt) return { level: 1, stretch: overMax * clamp01((lt - maxAt) / (overAt - maxAt)) };
  return { level: 1, stretch: overMax * (1 - spring01(lt - overAt, { freq: 3.4, damping: 0.42 })) };
}

const Slider: React.FC<Ctx> = ({ lt, w }) => {
  const { level } = sliderState(lt);
  const track = w - SL.left - SL.right;
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <svg width="44" height="44" viewBox="0 0 24 24" style={{ position: "absolute", left: 44, top: 26 }}><path d="M4 9v6h4l5 4V5L8 9H4z" fill={INK} /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" stroke={INK} strokeWidth={2} fill="none" strokeLinecap="round" /></svg>
      <div style={{ position: "absolute", left: SL.left, top: 41, width: track, height: 14, borderRadius: 7, background: "#e4e2dc" }}>
        <div style={{ width: `${level * 100}%`, height: "100%", borderRadius: 7, background: INK }} />
        <div style={{ position: "absolute", left: `calc(${level * 100}% - ${SL.knob / 2}px)`, top: -15, width: SL.knob, height: SL.knob, borderRadius: SL.knob / 2, background: "#fff", boxShadow: "0 2px 10px rgba(0,0,0,.22)" }} />
      </div>
    </div>
  );
};

const Toggle: React.FC<Ctx> = ({ lt }) => {
  const click = B;
  const left = springs(lt, 12, [{ at: click, to: 116 }], { freq: 2.1, damping: 0.82 });
  const right = springs(lt, 120, [{ at: click, to: 224 }], { freq: 3.8, damping: 0.8 });
  return <div style={{ position: "absolute", left, top: 12, width: right - left, height: 108, borderRadius: 54, background: "#fff", boxShadow: "0 3px 10px rgba(0,0,0,.18)" }} />;
};

const Tabs: React.FC<Ctx> = ({ lt, w }) => {
  const tabW = (w - 24) / 4;
  // Leading edge on a quick spring, trailing edge on a slower one: the pill stretches as it travels.
  const left = springs(lt, 12, [{ at: B, to: 12 + tabW, freq: 1.9 }, { at: 2 * B, to: 12 + 2 * tabW, freq: 1.9 }], { damping: 0.85 });
  const right = springs(lt, 12 + tabW, [{ at: B, to: 12 + 2 * tabW, freq: 3.6 }, { at: 2 * B, to: 12 + 3 * tabW, freq: 3.6 }], { damping: 0.8 });
  const labels = (color: string) => INPUT.copy.tabs.map((label, i) => <div key={i} style={{ position: "absolute", left: 12 + i * tabW, top: 0, width: tabW, height: 112, display: "grid", placeItems: "center", fontFamily: GEIST, fontSize: 28, fontWeight: 500, color }}>{label}</div>);
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      {labels("#6b6b70")}
      <div style={{ position: "absolute", left, top: 12, width: right - left, height: 88, borderRadius: 44, background: INK, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: -left, top: -12, width: w, height: 112 }}>{labels("#fff")}</div>
      </div>
    </div>
  );
};

const Chart: React.FC<Ctx> = ({ lt, w, h }) => {
  const pts = INPUT.copy.chart.points.map((_, i) => chartXY(i, { ...geometry("chart", null), w, h }));
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("");
  const draw = easeInOut((lt - 0.1) / (1.2 * B));
  const hover = spring01(lt - 2 * B, { freq: 3.2, damping: 0.66 });
  const p6 = pts[Math.min(6, pts.length - 1)];
  return (
    <div style={{ position: "absolute", inset: 0, fontFamily: GEIST }}>
      <div style={{ position: "absolute", left: 52, top: 52, fontSize: 26, color: "#6b6b70" }}>{INPUT.copy.chart.title}</div>
      <div style={{ position: "absolute", left: 52, top: 92, fontSize: 64, fontWeight: 600, letterSpacing: "-0.02em", color: INK, fontVariantNumeric: "tabular-nums" }}>{INPUT.copy.chart.value}</div>
      <svg width={w} height={h} style={{ position: "absolute", inset: 0 }}>
        <defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={INK} stopOpacity={0.1} /><stop offset="1" stopColor={INK} stopOpacity={0} /></linearGradient></defs>
        {[0, 1, 2].map((i) => <line key={i} x1={52} x2={w - 52} y1={CH.top + ((h - CH.top - CH.bottom) * i) / 2} y2={CH.top + ((h - CH.top - CH.bottom) * i) / 2} stroke="#ecebe6" strokeWidth={2} />)}
        <path d={`${d} L${pts[pts.length - 1].x},${h - CH.bottom} L${pts[0].x},${h - CH.bottom} Z`} fill="url(#area)" opacity={easeOut((lt - 1.1 * B) / (0.5 * B))} />
        <path d={d} stroke={accent ?? INK} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - draw} />
        {hover > 0.01 ? <>
          <line x1={p6.x} x2={p6.x} y1={p6.y} y2={h - CH.bottom} stroke={INK} strokeOpacity={0.25 * clamp01(hover)} strokeWidth={2} strokeDasharray="4 6" />
          <circle cx={p6.x} cy={p6.y} r={11 * hover} fill={INK} stroke="#fff" strokeWidth={4} />
        </> : null}
      </svg>
      {hover > 0.01 ? (
        <div style={{ position: "absolute", left: p6.x, top: p6.y - 30, transform: `translate(-50%, -100%) scale(${0.6 + 0.4 * hover})`, transformOrigin: "50% 100%", opacity: clamp01(hover * 1.4), padding: "12px 18px", borderRadius: 16, background: INK, color: "#fff", fontSize: 24, fontWeight: 500, whiteSpace: "nowrap" }}>{INPUT.copy.chart.tooltip}</div>
      ) : null}
    </div>
  );
};

const Command: React.FC<Ctx> = ({ lt }) => {
  const { query, items } = INPUT.copy.command;
  const keys = commandKeystrokes(query, B);
  const typed = keys.filter((at) => at <= lt).length;
  const enter = 2.5 * B;
  // Each row's slot in the filtered list after every keystroke; rows spring between slots.
  const listAfter = (n: number) => items.filter((item) => item.toLowerCase().includes(query.slice(0, n).toLowerCase()));
  const rowY = (item: string) => {
    const slotAt = (n: number) => { const i = listAfter(n).indexOf(item); return i < 0 ? items.length : i; };
    return springs(lt, slotAt(0) * 64, keys.map((at, k) => ({ at, to: slotAt(k + 1) * 64 })), { freq: 3.2, damping: 0.86 });
  };
  const shown = (item: string) => springs(lt, 1, keys.map((at, k) => ({ at, to: listAfter(k + 1).includes(item) ? 1 : 0 })), { freq: 3.6, damping: 1 });
  const selected = listAfter(typed)[0];
  const flash = clamp01(1 - Math.abs(lt - enter - 0.06) / 0.14);
  return (
    <div style={{ position: "absolute", inset: 0, fontFamily: GEIST, color: "#fff" }}>
      <div style={{ position: "absolute", left: 32, right: 32, top: 26, height: 64, display: "flex", alignItems: "center", gap: 16 }}>
        <svg width="30" height="30" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" stroke="#8a8a92" strokeWidth={2.2} fill="none" /><path d="M16 16l4 4" stroke="#8a8a92" strokeWidth={2.2} strokeLinecap="round" /></svg>
        <span style={{ fontSize: 32, flex: 1 }}>{query.slice(0, typed)}<span style={{ display: "inline-block", width: 3, height: 34, marginLeft: 2, verticalAlign: "-6px", background: "#fff", opacity: typed < query.length || Math.floor(lt * 2.5) % 2 === 0 ? 1 : 0 }} /></span>
        <span style={{ fontFamily: GEIST_MONO, fontSize: 20, color: "#8a8a92", border: "1.5px solid #3a3a40", borderRadius: 8, padding: "4px 10px" }}>⌘K</span>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 110, height: 1.5, background: "#2a2a2f" }} />
      <div style={{ position: "absolute", left: 16, right: 16, top: 124, bottom: 16, overflow: "hidden" }}>
        {items.map((item) => {
          const on = item === selected;
          const o = shown(item);
          return (
            <div key={item} style={{ position: "absolute", left: 0, right: 0, top: rowY(item), height: 58, borderRadius: 14, display: "flex", alignItems: "center", gap: 16, padding: "0 18px", opacity: o, background: on ? (flash > 0 ? mix("#2a2a2f", "#ffffff", flash) : "#2a2a2f") : "transparent", color: on && flash > 0.5 ? INK : "#fff", fontSize: 27 }}>
              <span style={{ width: 30, height: 30, borderRadius: 9, background: on ? accent ?? "#fff" : "#2f2f35", opacity: on ? 1 : 0.9 }} />
              {item}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const Toast: React.FC<Ctx> = ({ lt }) => {
  const k = easeOut((lt - 0.12) / 0.3);
  return (
    <div style={{ display: "flex", alignItems: "center", height: "100%", padding: "0 30px 0 24px", gap: 18, fontFamily: GEIST, color: "#fff" }}>
      <svg width="56" height="56" viewBox="0 0 56 56"><circle cx="28" cy="28" r="28" fill={accent ?? "#fff"} /><path d="M17 29 L25 37 L40 21" stroke={accent ? "#fff" : INK} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - k} /></svg>
      <span style={{ fontSize: 30, fontWeight: 500, flex: 1 }}>{INPUT.copy.toast}</span>
      <span style={{ fontSize: 26, color: "#8a8a92" }}>Undo</span>
    </div>
  );
};

const CONTENT: Record<StateId, React.FC<Ctx>> = { button: Button, loader: Loader, check: Check, island: Island, player: Player, slider: Slider, toggle: Toggle, tabs: Tabs, chart: Chart, command: Command, toast: Toast };

/* ------------------------------ the film ------------------------------ */

const zoomFor = (g: { w: number; h: number }) => Math.max(1, Math.min(2.3, (UI_MORPH_SIZE * 0.7) / g.w, (UI_MORPH_SIZE * 0.6) / g.h));
const CAMERA: CamKey[] = (() => {
  const keys: CamKey[] = [[0, zoomFor(first), C, C]];
  S.states.slice(1).forEach((slot, i) => {
    keys.push([slot.start, zoomFor(G[i]), C, C], [slot.start + 0.42, zoomFor(G[i + 1]), C, C]);
  });
  keys.push([S.returnAt, zoomFor(G[G.length - 1]), C, C], [S.returnAt + 0.42, zoomFor(first), C, C]);
  return keys;
})();

const Frame: React.FC = () => {
  const t = useCurrentFrame() / UI_MORPH_FPS;
  const slider = slotOf("slider");
  const stretch = slider && t >= slider.start && t < slider.end ? sliderState(t - slider.start).stretch : 0;
  const w = springs(t, first.w, changesOf("w")) + stretch;
  const h = springs(t, first.h, changesOf("h"));
  const r = Math.min(springs(t, first.r, changesOf("r")), h / 2);
  const cursor = cursorAt(t, CURSOR);
  return (
    <AbsoluteFill style={{ background: CANVAS }}>
      <Camera t={t} keys={CAMERA} width={UI_MORPH_SIZE} height={UI_MORPH_SIZE}>
        <div style={{ position: "absolute", left: C - w / 2 + stretch / 2, top: C - h / 2, width: w, height: h, borderRadius: r, background: background(t), overflow: "hidden", boxShadow: "0 18px 50px rgba(20,18,12,.14), 0 3px 10px rgba(20,18,12,.08)" }}>
          {S.states.map((slot, i) => {
            const p = presence(i, t);
            if (p <= 0.001) return null;
            const Content = CONTENT[slot.id];
            const lt = i === 0 && t >= S.returnAt ? t - S.returnAt : t - slot.start;
            return (
              <div key={slot.id} style={{ position: "absolute", left: 0, top: 0, width: G[i].w + (slot.id === "slider" ? stretch : 0), height: G[i].h, opacity: p, filter: p < 1 ? `blur(${(1 - p) * 10}px)` : undefined, transform: `translate(${(w - G[i].w - (slot.id === "slider" ? stretch : 0)) / 2}px, ${(h - G[i].h) / 2}px)` }}>
                <Content t={t} lt={lt} w={G[i].w} h={G[i].h} />
              </div>
            );
          })}
        </div>
        <Pointer x={cursor.x} y={cursor.y} press={cursor.press} size={26} />
      </Camera>
    </AbsoluteFill>
  );
};

export const UIMorph: React.FC = () => (
  <AbsoluteFill style={{ background: CANVAS }}>
    {SOUNDTRACK ? <Audio src={SOUNDTRACK} /> : null}
    <Frame />
  </AbsoluteFill>
);


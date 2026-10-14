import React from "react";
import { Audio, Sequence, staticFile } from "remotion";
import { Sparkles } from "lucide-react";
import { SANS } from "../v3/kit";
import { useStage } from "../stage";
import { V21_SCENES, V21_WORDS } from "./story";
import { V21_SCENE_FRAMES, V21_SCENE_STARTS } from "./timeline";

/**
 * V21 kit: Apple-style primitives. Monochrome type (ink, two greys), white cards with
 * soft depth, and colour only where the interface itself would use it (a switch, a
 * primary button). Everything is a pure function of the frame.
 */

export { SANS };
export const INK = "#1d1d1f";
export const GREY = "#6e6e73";
export const GREY2 = "#a1a1a6";
export const HAIR = "rgba(0,0,0,0.08)";
export const PAPER = "#fbfbfd";
export const WELL = "#f5f5f7";
export const BLUE = "#0071e3";
export const GREEN = "#34c759";

export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const smooth = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
export const quint = (k: number) => 1 - (1 - k) ** 5;
export const ramp = (t: number, from: number, length: number) => clamp01((t - from) / length);
/** Eased 0..1 from `from` over `length` frames (quint out). */
export const inn = (t: number, from: number, length = 18) => quint(ramp(t, from, length));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export const S = V21_SCENE_STARTS;
export type Word = { text: string; at: number };
export const indexOf = (id: string) => V21_SCENES.findIndex((scene) => scene.id === id);
export const start = (id: string) => S[indexOf(id)];
export const end = (id: string) => S[indexOf(id)] + V21_SCENE_FRAMES[indexOf(id)];
/** A scene's words with absolute frames, per sentence. */
export const wordsOf = (scene: number): Word[][] => (V21_WORDS[scene] ?? []).map((line) => line.map((word) => ({ ...word, at: word.at + S[scene] })));

/**
 * Absolute frame at which a cue word is spoken. `anchor` is the film's original cue;
 * a render may rename it (scene anchors), and a cue the narration never says falls at
 * its share of the scene's words so the animation still runs in order.
 */
export function cue(id: string, anchor: string): number {
  const scene = indexOf(id);
  const original = (V21_SCENES[scene] as unknown as { anchors: readonly string[] }).anchors;
  const all = wordsOf(scene).flat();
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const found = all.find((word) => norm(word.text).startsWith(norm(anchor)));
  if (found) return found.at;
  const i = Math.max(0, original.indexOf(anchor));
  return all.length ? all[Math.round(((i + 0.5) / Math.max(1, original.length)) * (all.length - 1))].at : S[scene];
}

/** Words arrive on their spoken frame: rise, unblur, and settle from grey to ink (or white). */
export const Spoken: React.FC<{ line: Word[]; t: number; size: number; dark?: boolean; weight?: number; align?: "center" | "left" }> = ({ line, t, size, dark = false, weight = 600, align = "center" }) => (
  <div style={{ fontFamily: SANS, fontSize: size, fontWeight: weight, letterSpacing: "-0.04em", lineHeight: 1.1, textAlign: align }}>
    {line.map((word, i) => {
      const appear = quint(ramp(t, word.at - 4, 9));
      const settle = ramp(t, word.at, 14);
      const from = dark ? [80, 80, 84] : [200, 200, 204];
      const to = dark ? [245, 245, 247] : [29, 29, 31];
      return (
        <span key={i} style={{
          display: "inline-block", marginRight: "0.24em", opacity: appear,
          color: `rgb(${from.map((f, k) => Math.round(f + (to[k] - f) * settle)).join(",")})`,
          transform: `translateY(${(1 - appear) * size * 0.18}px)`, filter: appear < 0.98 ? `blur(${(1 - appear) * 10}px)` : undefined,
        }}>
          {word.text}
        </span>
      );
    })}
  </div>
);

export const Card: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ background: "#ffffff", borderRadius: 30, boxShadow: "0 1px 2px rgba(0,0,0,.04), 0 18px 50px rgba(0,0,0,.08), 0 50px 120px rgba(0,0,0,.06)", outline: `1px solid ${HAIR}`, fontFamily: SANS, color: INK, ...style }}>
    {children}
  </div>
);

/** People are solid ink circles with initials; agents are soft tiles with a spark. */
export const Avatar: React.FC<{ initials?: string; agent?: boolean; size?: number }> = ({ initials = "", agent, size = 56 }) =>
  agent ? (
    <div style={{ width: size, height: size, borderRadius: size * 0.3, background: WELL, outline: `1px solid ${HAIR}`, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
      <Sparkles size={size * 0.5} color={INK} strokeWidth={1.8} />
    </div>
  ) : (
    <div style={{ width: size, height: size, borderRadius: size / 2, background: INK, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontWeight: 600, fontSize: size * 0.36, letterSpacing: "-0.02em", flex: "none" }}>
      {initials}
    </div>
  );

export const Pill: React.FC<{ children: React.ReactNode; strong?: boolean; style?: React.CSSProperties }> = ({ children, strong, style }) => (
  <div style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "8px 18px", borderRadius: 999, background: strong ? INK : WELL, color: strong ? "#fff" : INK, fontFamily: SANS, fontSize: 24, fontWeight: 500, letterSpacing: "-0.01em", whiteSpace: "nowrap", ...style }}>
    {children}
  </div>
);

/** An iOS-style switch; `on` 0..1. */
export const Switch: React.FC<{ on: number }> = ({ on }) => (
  <div style={{ width: 84, height: 50, borderRadius: 25, background: "#e9e9eb", position: "relative", flex: "none" }}>
    <div style={{ position: "absolute", inset: 0, borderRadius: 25, background: GREEN, opacity: on }} />
    <div style={{ position: "absolute", top: 3, left: 3 + on * 34, width: 44, height: 44, borderRadius: 22, background: "#fff", boxShadow: "0 3px 8px rgba(0,0,0,.18)" }} />
  </div>
);

/** A pointer: the person's arrow, or the agent's spark badge. `press` 0..1 dips it. */
export const Pointer: React.FC<{ x: number; y: number; agent?: boolean; press?: number; opacity?: number }> = ({ x, y, agent, press = 0, opacity = 1 }) => (
  <div style={{ position: "absolute", left: x, top: y, opacity, transform: `scale(${1 - press * 0.12})`, transformOrigin: "0 0", pointerEvents: "none" }}>
    <svg width="40" height="52" viewBox="0 0 20 26" style={{ filter: "drop-shadow(0 4px 8px rgba(0,0,0,.25))" }}>
      <path d="M1 1 L1 20 L6 15.5 L9.5 23.5 L13 22 L9.6 14.2 L16 14.2 Z" fill={INK} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
    {agent ? (
      <div style={{ position: "absolute", left: 30, top: 40, display: "flex", alignItems: "center", gap: 8, padding: "6px 14px 6px 8px", borderRadius: 999, background: "#fff", boxShadow: "0 6px 20px rgba(0,0,0,.14)", fontFamily: SANS, fontSize: 22, fontWeight: 500, color: INK, whiteSpace: "nowrap" }}>
        <Avatar agent size={30} />
        Finance Agent
      </div>
    ) : null}
  </div>
);

export const Sfx: React.FC<{ at: number; name: "click" | "pop" | "chime" | "whoosh"; volume?: number }> = ({ at, name, volume = 0.35 }) => (
  <Sequence from={Math.max(0, Math.round(at))} durationInFrames={60} layout="none">
    <Audio src={staticFile(`company-os-v6/${name}.wav`)} volume={volume} />
  </Sequence>
);

/**
 * Layout for the frame being rendered. Wide (16:9): the 1920x1080 stage. Tall (9:16,
 * Instagram): everything inside Meta's safe zone (top 14%, bottom 35%, 80 px sides),
 * with the caption at the top of it and the vignette centred below.
 */
export type Geo = { tall: boolean; W: number; H: number; CX: number; CY: number; cardW: number; captionTop: number; side: number };
export function useGeo(): Geo {
  const st = useStage();
  if (st.tall) return { tall: true, W: st.W, H: st.H, CX: st.W / 2, CY: 830, cardW: st.W - 2 * st.safe.side, captionTop: st.safe.top + 8, side: st.safe.side };
  return { tall: false, W: 1920, H: 1080, CX: 960, CY: 620, cardW: 1000, captionTop: 84, side: 0 };
}

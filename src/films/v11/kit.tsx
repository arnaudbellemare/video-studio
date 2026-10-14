import React from "react";
import { Audio, Sequence, interpolate, staticFile } from "remotion";
import { quart } from "../keynote/kit";
import { L, SANS, SERIF } from "../v3/kit";
import { GMONO } from "../v5/kit";
import { V11_SCENES, v11Anchor } from "./story";
import { V11_SENTENCE_ENDS, V11_SENTENCE_STARTS } from "./timeline";
import { V11_WORDS } from "./words";

/**
 * V11 kit (V7 and V10): voice-driven typography. Each word appears as it is spoken and
 * settles from grey to ink (or grey to white on dark). A render carries measured
 * word times (words.ts); the original film's are estimated from word length and
 * punctuation between the measured sentence start and end.
 */

export { L, SANS, SERIF, GMONO };

export const WARM = "#f4f2ee";
export const INK7 = "#16150f";
export const FUTURE = "#bdb8ad";
export const NIGHT = "#07080a";

export function w(t: number, delay: number, length = 10): number {
  return interpolate(t, [delay, delay + length], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: quart });
}

export type Word = { text: string; at: number };

/** Start frame (scene-relative) of every word, per sentence: measured, else estimated. */
export function wordsFor(sceneIndex: number): Word[][] {
  const measured = V11_WORDS?.[sceneIndex];
  if (measured) return measured.map((sentence) => sentence.map((word) => ({ text: word.text, at: word.at })));
  const scene = V11_SCENES[sceneIndex];
  return scene.sentences.map((sentence, s) => {
    const start = V11_SENTENCE_STARTS[sceneIndex][s];
    const end = V11_SENTENCE_ENDS[sceneIndex][s];
    const words = sentence.split(" ");
    const weights = words.map((word) => word.replace(/[^\w']/g, "").length + 2.2 + (/[,.;?]$/.test(word) ? 3.2 : 0));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let consumed = 0;
    return words.map((text, i) => {
      const at = start + ((end - start) * consumed) / total;
      consumed += weights[i];
      return { text, at: Math.round(at) };
    });
  });
}

/**
 * Frame of a cue word. `match` is the original film's cue word; a render may
 * remap it (scene `anchors`). A cue the narration never says falls at its share
 * of the scene's spoken words, so animations still arrive in order.
 */
export function wordAt(sceneIndex: number, match: string): number {
  const cue = v11Anchor(sceneIndex, match).toLowerCase();
  for (const sentence of wordsFor(sceneIndex)) {
    const found = sentence.find((word) => word.text.toLowerCase().startsWith(cue));
    if (found) return found.at;
  }
  const all = wordsFor(sceneIndex).flat();
  const cues = V11_SCENES[sceneIndex].anchors as readonly string[];
  const position = cues.indexOf(v11Anchor(sceneIndex, match));
  if (!all.length || position < 0) return 0;
  return all[Math.round(((position + 0.5) / cues.length) * (all.length - 1))].at;
}

/** Voice-synced text: words appear on their beat and darken as they land. */
export const Spoken: React.FC<{
  words: Word[];
  t: number;
  size?: number;
  dark?: boolean;
  align?: "left" | "center";
  weight?: number;
  lineHeight?: number;
  style?: React.CSSProperties;
  serif?: boolean;
}> = ({ words, t, size = 56, dark, align = "center", weight = 500, lineHeight = 1.18, style, serif }) => (
  <div style={{ fontFamily: serif ? SERIF : SANS, fontSize: size, fontWeight: serif ? 400 : weight, letterSpacing: serif ? "-0.01em" : "-0.03em", lineHeight, textAlign: align, ...style }}>
    {words.map((word, i) => {
      const appear = w(t, word.at - 3, 6);
      const settle = w(t, word.at, 12);
      const from = dark ? [92, 92, 96] : [189, 184, 173];
      const to = dark ? [245, 244, 240] : [22, 21, 15];
      const c = from.map((f, k) => Math.round(f + (to[k] - f) * settle));
      return (
        <span key={i} style={{ display: "inline-block", marginRight: "0.25em", opacity: appear, color: `rgb(${c.join(",")})`, filter: appear < 0.98 ? `blur(${(1 - appear) * 8}px)` : undefined, transform: `translateY(${(1 - appear) * 10}px)` }}>
          {word.text}
        </span>
      );
    })}
  </div>
);

/** A giant word sweeping across frame with a horizontal motion smear. */
export const Sweep: React.FC<{ text: string; t: number; start: number; length?: number; color?: string; size?: number; y?: number }> = ({ text, t, start, length = 40, color = INK7, size = 300, y = 360 }) => {
  if (t < start - 2 || t > start + length + 2) return null;
  const k = interpolate(t, [start, start + length], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const eased = k < 0.5 ? 0.5 * Math.pow(k * 2, 0.6) : 1 - 0.5 * Math.pow((1 - k) * 2, 0.6);
  const x = 1920 - eased * 3200;
  const speed = Math.abs(0.6 * Math.pow(Math.max(0.001, k < 0.5 ? k * 2 : (1 - k) * 2), -0.4));
  const smear = Math.min(60, speed * 18);
  return (
    <div style={{ position: "absolute", left: 0, top: y, width: 1920, height: size * 1.2, overflow: "visible" }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} style={{ position: "absolute", left: x + i * smear, top: 0, fontFamily: SANS, fontSize: size, fontWeight: 600, letterSpacing: "-0.05em", color, whiteSpace: "nowrap", opacity: i === 0 ? 0.9 : 0.16, filter: `blur(${2 + i * 2}px)` }}>
          {text}
        </div>
      ))}
    </div>
  );
};

/**
 * A phrase that arrives like Sweep (motion-smeared, from the right), then
 * decelerates and rests where it can be read, drifting slowly, until it leaves
 * with the same smear. The trails fade out as the phrase slows, so the held
 * frame is crisp.
 */
export const Settle: React.FC<{ text: string; t: number; enter: number; exit?: number; enterLength?: number; exitLength?: number; color?: string; size?: number; y?: number; drift?: number; width?: number; align?: "center" | "left" }> = ({
  text, t, enter, exit = Infinity, enterLength = 20, exitLength = 16, color = INK7, size = 220, y = 360, drift = 0.35, width = 1920, align = "center",
}) => {
  const position = (f: number) => {
    const inK = interpolate(f, [enter, enter + enterLength], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    const arrive = 2400 * Math.pow(1 - inK, 3);
    const rest = -Math.max(0, f - (enter + enterLength)) * drift;
    const outK = Number.isFinite(exit) ? interpolate(f, [exit, exit + exitLength], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 0;
    return arrive + rest - 3000 * Math.pow(outK, 2.6);
  };
  if (t < enter - 1 || t > exit + exitLength + 1) return null;
  const x = position(t);
  const speed = Math.abs(x - position(t - 1));
  const smear = Math.min(60, speed * 0.35);
  const trail = Math.min(1, speed / 40);
  return (
    <div style={{ position: "absolute", left: 0, top: y, width, height: size * 1.2, overflow: "visible" }}>
      {[0, 1, 2, 3, 4].map((i) => (i === 0 || trail > 0.02) && (
        <div key={i} style={{ position: "absolute", left: 0, width, top: 0, textAlign: align, transform: `translateX(${x + i * smear}px)`, fontFamily: SANS, fontSize: size, fontWeight: 600, letterSpacing: "-0.05em", lineHeight: 1.05, color, whiteSpace: "nowrap", opacity: i === 0 ? 0.92 : 0.16 * trail, filter: i === 0 ? (speed > 8 ? `blur(${Math.min(6, speed / 30)}px)` : undefined) : `blur(${2 + i * 2}px)` }}>
          {text}
        </div>
      ))}
    </div>
  );
};

/** Text typed with a blinking cursor. */
export const Typed: React.FC<{ text: string; t: number; start: number; cps?: number; size?: number; color?: string }> = ({ text, t, start, cps = 0.9, size = 64, color = INK7 }) => {
  const shown = text.slice(0, Math.max(0, Math.floor((t - start) * cps)));
  return (
    <span style={{ fontFamily: SANS, fontSize: size, fontWeight: 500, letterSpacing: "-0.03em", color }}>
      {shown}
      <span style={{ display: "inline-block", width: 3, height: size * 0.9, marginLeft: 4, verticalAlign: "-0.1em", background: color, opacity: Math.floor(t / 14) % 2 === 0 ? 1 : 0 }} />
    </span>
  );
};

/** Dense particle wave with perspective, for the cold open. */
export const ParticleField: React.FC<{ t: number; intensity?: number; color?: string }> = ({ t, intensity = 1, color = "#e8f0ff" }) => {
  const dots: React.ReactNode[] = [];
  const cols = 70;
  const rows = 26;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const u = c / (cols - 1);
      const depth = r / (rows - 1);
      const wave = Math.sin(u * 7 + t / 18 + depth * 3) * 40 + Math.cos(u * 3 - t / 30) * 30;
      const persp = 0.35 + depth * 0.95;
      const x = 960 + (u - 0.5) * 2400 * persp;
      const y = 300 + depth * 560 + wave * persp * 0.8;
      const bright = 0.15 + 0.6 * depth * (0.5 + 0.5 * Math.sin(u * 11 + t / 9 + r));
      dots.push(<circle key={`${r}-${c}`} cx={x} cy={y} r={0.8 + depth * 1.6} fill={color} opacity={bright * intensity} />);
    }
  }
  return (
    <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
      {dots}
    </svg>
  );
};

export const TextWall: React.FC<{ t: number; phrase: string; opacity?: number }> = ({ t, phrase, opacity = 1 }) => (
  <div style={{ position: "absolute", inset: -40, overflow: "hidden", opacity }}>
    {Array.from({ length: 34 }, (_, row) => (
      <div key={row} style={{ whiteSpace: "nowrap", fontFamily: SANS, fontSize: 30, lineHeight: "34px", color: "rgba(255,255,255,.1)", transform: `translateX(${(row % 2 ? -1 : 1) * (t * 0.6) - 200}px)` }}>
        {Array.from({ length: 12 }, () => phrase).join("     ")}
      </div>
    ))}
  </div>
);

export const Sfx: React.FC<{ at: number; src: string; volume?: number }> = ({ at, src, volume = 0.5 }) => (
  <Sequence from={Math.max(0, Math.round(at))} durationInFrames={60} layout="none">
    <Audio src={staticFile(`company-os-v6/${src}.wav`)} volume={volume} />
  </Sequence>
);

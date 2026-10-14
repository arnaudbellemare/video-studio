import React from "react";
import { AbsoluteFill, Audio, Img, staticFile, useCurrentFrame } from "remotion";
import { Logo } from "../../brand/Logo";
import { audioSrc } from "../input";
import { SANS } from "../v3/kit";
import { V20_SCREEN, type V20Spot, type V20View } from "./defaults";
import { V20_SCENES, V20_SHOTS, V20_WORDS } from "./story";
import { V20_DURATION_FRAMES, V20_SCENE_FRAMES, V20_SCENE_STARTS } from "./timeline";

/**
 * Version XX, "Accountable". Apple's product-film grammar: one idea per shot, said in
 * few words, then shown on the real product. Big type on white or black; the product
 * floats in its own window; a soft spotlight dims everything except the words that
 * prove the claim; the camera only moves when the narration names something.
 * Screens are live captures of the Harlow & Co. demo company (never real data).
 */

const VOICEOVER = audioSrc("voiceover", "company-os-v20/voiceover.wav");
const MUSIC = audioSrc("music", "company-os-v20/music.wav");

const S = V20_SCENE_STARTS;
const INK = "#1d1d1f";
const LIGHT = "#f5f5f7";
const WHITE = "#fbfbfd";
const BLACK = "#000000";
/** Apple-style gradient for the word that carries a statement. */
const GRADIENT = "linear-gradient(90deg, #0a84ff 0%, #8e5cff 38%, #ef4e7b 72%, #ff8a3d 100%)";

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const quint = (k: number) => 1 - (1 - k) ** 5;
const ramp = (t: number, from: number, length: number) => clamp01((t - from) / length);

type Word = { text: string; at: number };
const words = (scene: number): Word[][] => V20_WORDS[scene] ?? [];
/** Absolute frame of a cue word in a scene (falls back to its share of the scene's words). */
function cue(scene: number, anchor: string): number {
  const all = words(scene).flat();
  const found = all.find((word) => word.text.toLowerCase().replace(/[^a-z]/g, "").startsWith(anchor.toLowerCase()));
  if (found) return S[scene] + found.at;
  const anchors = V20_SCENES[scene].anchors;
  const i = anchors.indexOf(anchor);
  return S[scene] + (all.length ? all[Math.round(((i + 0.5) / Math.max(1, anchors.length)) * (all.length - 1))].at : 0);
}
const sceneEnd = (scene: number) => S[scene] + V20_SCENE_FRAMES[scene];
function sceneAt(frame: number): number {
  let index = 0;
  for (let i = 0; i < S.length; i += 1) if (frame >= S[i]) index = i;
  return index;
}
const background = (scene: number) => {
  const s = V20_SCENES[scene];
  return s.dark ? BLACK : s.kind === "product" ? LIGHT : WHITE;
};
const mix = (a: string, b: string, k: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * k)).join(",")})`;
};

/* ------------------------------ type ------------------------------ */

/** Words arrive on their spoken frame (rise, unblur, grey to ink); cue words take the gradient. */
const Spoken: React.FC<{ line: Word[]; t: number; size: number; dark: boolean; accents?: readonly string[]; weight?: number; align?: "center" | "left" }> = ({ line, t, size, dark, accents = [], weight = 600, align = "center" }) => (
  <div style={{ fontFamily: SANS, fontSize: size, fontWeight: weight, letterSpacing: "-0.045em", lineHeight: 1.08, textAlign: align }}>
    {line.map((word, i) => {
      const appear = quint(ramp(t, word.at - 4, 9));
      const settle = ramp(t, word.at, 14);
      const accent = accents.some((a) => word.text.toLowerCase().replace(/[^a-z]/g, "").startsWith(a.toLowerCase()));
      const from = dark ? [86, 86, 90] : [196, 196, 200];
      const to = dark ? [245, 245, 247] : [29, 29, 31];
      const color = `rgb(${from.map((f, k) => Math.round(f + (to[k] - f) * settle)).join(",")})`;
      return (
        <span key={i} style={{
          display: "inline-block", marginRight: "0.24em", opacity: appear,
          transform: `translateY(${(1 - appear) * size * 0.18}px)`, filter: appear < 0.98 ? `blur(${(1 - appear) * 10}px)` : undefined,
          ...(accent && settle > 0 ? { backgroundImage: GRADIENT, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextFillColor: "transparent" } : { color }),
        }}>
          {word.text}
        </span>
      );
    })}
  </div>
);

/** Fade and soften a block as its scene ends. */
const exitStyle = (t: number, end: number, length = 10): React.CSSProperties => {
  const k = ramp(t, end - length, length);
  return { opacity: 1 - k, filter: k > 0.01 ? `blur(${k * 8}px)` : undefined, transform: `scale(${1 - k * 0.02})` };
};

const Statement: React.FC<{ scene: number; t: number }> = ({ scene, t }) => {
  const s = V20_SCENES[scene];
  const lines = words(scene).map((line) => line.map((word) => ({ ...word, at: word.at + S[scene] })));
  const letters = s.sentences.join(" ").length;
  const size = letters > 48 ? 96 : letters > 30 ? 112 : 132;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", ...exitStyle(t, sceneEnd(scene)) }}>
      <div style={{ width: 1500, display: "flex", flexDirection: "column", gap: size * 0.28 }}>
        {lines.map((line, i) => <Spoken key={i} line={line} t={t} size={size} dark={s.dark} accents={s.anchors} />)}
      </div>
    </AbsoluteFill>
  );
};

const LogoReveal: React.FC<{ scene: number; t: number; height: number; y?: number; tagline?: boolean }> = ({ scene, t, height, y = 0, tagline }) => {
  const s = V20_SCENES[scene];
  const start = s.anchors.length ? cue(scene, s.anchors[0]) - 8 : S[scene] + (words(scene)[0]?.[0]?.at ?? 0) - 6;
  const second = (words(scene)[1] ?? []).map((word) => ({ ...word, at: word.at + S[scene] }));
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", ...(tagline ? {} : exitStyle(t, sceneEnd(scene), 12)) }}>
      <div style={{ transform: `translateY(${y}px)`, display: "flex", flexDirection: "column", alignItems: "center", gap: 64 }}>
        <Logo height={height} color={INK} progress={(i) => quint(ramp(t, start + i * 5, 22))} />
        {tagline ? <Spoken line={second} t={t} size={76} dark={false} weight={600} /> : null}
      </div>
    </AbsoluteFill>
  );
};

const Values: React.FC<{ scene: number; t: number }> = ({ scene, t }) => {
  const all = words(scene).flat().map((word) => ({ ...word, at: word.at + S[scene] }));
  // One line per phrase ("Your servers." / "Your data." / "Your rules.").
  const lines: Word[][] = [];
  for (const word of all) {
    if (!lines.length || /[.]$/.test(lines[lines.length - 1].at(-1)?.text ?? "")) lines.push([]);
    lines[lines.length - 1].push(word);
  }
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", ...exitStyle(t, sceneEnd(scene), 14) }}>
      <div style={{ width: 980, display: "flex", flexDirection: "column", gap: 18 }}>
        {lines.map((line, i) => <Spoken key={i} line={line} t={t} size={150} dark accents={V20_SCENES[scene].anchors} align="left" />)}
      </div>
    </AbsoluteFill>
  );
};

/* ------------------------------ the product window ------------------------------ */

const BASE = 0.8;
const CENTER = { x: 960, y: 614 };
const productScenes = V20_SCENES.map((s, i) => (s.kind === "product" ? i : -1)).filter((i) => i >= 0);
const shotOf = (scene: number) => V20_SHOTS[(V20_SCENES[scene] as { shot?: string }).shot ?? "home"];

/** Camera keyframes over the whole film: hold, then glide to the view each cue word names. */
const CAMERA: [number, V20View][] = (() => {
  const keys: [number, V20View][] = [];
  const push = (frame: number, view: V20View) => {
    if (keys.length && frame <= keys[keys.length - 1][0]) return;
    keys.push([frame, view]);
  };
  for (const scene of productScenes) {
    const shot = shotOf(scene);
    const previous = keys.length ? keys[keys.length - 1][1] : shot.views[0];
    if (V20_SCENES[scene - 1]?.kind === "product") {
      push(S[scene], previous);
      push(S[scene] + 30, shot.views[0]);
    } else {
      push(S[scene] - 1, shot.views[0]);
    }
    V20_SCENES[scene].anchors.forEach((anchor, k) => {
      const view = shot.views[k + 1];
      if (!view) return;
      const at = cue(scene, anchor);
      push(at - 6, keys[keys.length - 1][1]);
      push(at + 24, view);
    });
  }
  return keys;
})();

function camera(t: number): V20View {
  if (!CAMERA.length) return { cx: V20_SCREEN.width / 2, cy: V20_SCREEN.height / 2, z: 1 };
  if (t <= CAMERA[0][0]) return CAMERA[0][1];
  for (let i = 1; i < CAMERA.length; i += 1) {
    const [t1, v1] = CAMERA[i];
    if (t <= t1) {
      const [t0, v0] = CAMERA[i - 1];
      const k = smooth(clamp01((t - t0) / Math.max(1, t1 - t0)));
      return { cx: v0.cx + (v1.cx - v0.cx) * k, cy: v0.cy + (v1.cy - v0.cy) * k, z: Math.exp(Math.log(v0.z) + (Math.log(v1.z) - Math.log(v0.z)) * k) };
    }
  }
  return CAMERA[CAMERA.length - 1][1];
}

/** The spotlight in a product scene: which rectangle, and how strongly the rest is dimmed. */
function spotlight(scene: number, t: number): { rect: V20Spot; amount: number } | null {
  const shot = shotOf(scene);
  const anchors = V20_SCENES[scene].anchors;
  if (!anchors.length || !shot.spots[0]) return null;
  const at = anchors.map((anchor) => cue(scene, anchor));
  let rect = shot.spots[0] as V20Spot;
  for (let k = 1; k < anchors.length; k += 1) {
    const next = shot.spots[k];
    if (!next) continue;
    const m = smooth(ramp(t, at[k] - 2, 16));
    rect = { x: rect.x + (next.x - rect.x) * m, y: rect.y + (next.y - rect.y) * m, w: rect.w + (next.w - rect.w) * m, h: rect.h + (next.h - rect.h) * m };
  }
  const amount = smooth(ramp(t, at[0] - 2, 16)) * (1 - smooth(ramp(t, sceneEnd(scene) - 6, 12)));
  return amount > 0.001 ? { rect, amount } : null;
}

const Screen: React.FC<{ image: string; opacity: number; spot: { rect: V20Spot; amount: number } | null }> = ({ image, opacity, spot }) => {
  const { width, height } = V20_SCREEN;
  const pad = 10;
  return (
    <div style={{ position: "absolute", inset: 0, opacity }}>
      <Img src={/^https?:\/\//.test(image) ? image : staticFile(image)} style={{ width, height, display: "block", objectFit: "cover" }} />
      {spot ? (
        <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
          <defs>
            <filter id="feather" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="7" /></filter>
            <mask id="hole">
              <rect width={width} height={height} fill="white" />
              <rect x={spot.rect.x - pad} y={spot.rect.y - pad} width={spot.rect.w + pad * 2} height={spot.rect.h + pad * 2} rx={14} fill="black" filter="url(#feather)" />
            </mask>
          </defs>
          <rect width={width} height={height} fill={`rgba(8,8,12,${0.3 * spot.amount})`} mask="url(#hole)" />
        </svg>
      ) : null}
    </div>
  );
};

const ProductWindow: React.FC<{ t: number }> = ({ t }) => {
  const scene = sceneAt(t);
  const kind = V20_SCENES[scene].kind;
  // Visible through product scenes; rises in when a product run begins, leaves as a statement takes over.
  let presence = 0;
  let rise = 0;
  if (kind === "product") {
    const firstOfRun = V20_SCENES[scene - 1]?.kind !== "product";
    const enter = firstOfRun ? quint(ramp(t, S[scene] + 2, 32)) : 1;
    presence = enter;
    rise = 1 - enter;
  } else if (V20_SCENES[scene - 1]?.kind === "product") {
    presence = 1 - smooth(ramp(t, S[scene], 16));
  }
  if (presence <= 0.001) return null;

  const view = camera(t);
  const s = BASE * view.z;
  const left = CENTER.x - view.cx * s;
  const top = CENTER.y - view.cy * s + rise * 140;
  const current = kind === "product" ? scene : scene - 1;
  const previous = current - 1;
  const crossfade = V20_SCENES[previous]?.kind === "product" && current === scene ? smooth(ramp(t, S[current], 14)) : 1;
  const prevShot = V20_SCENES[previous]?.kind === "product" ? shotOf(previous) : null;
  return (
    <AbsoluteFill style={{ perspective: 2200 }}>
      <div style={{
        position: "absolute", left, top, width: V20_SCREEN.width, height: V20_SCREEN.height,
        transform: `scale(${s}) rotateX(${rise * 16}deg)`, transformOrigin: "0 0",
        borderRadius: 16, overflow: "hidden", opacity: presence,
        boxShadow: "0 1px 0 rgba(0,0,0,.04), 0 30px 80px rgba(0,0,0,.14), 0 80px 160px rgba(0,0,0,.10)",
        outline: "1px solid rgba(0,0,0,.08)",
        filter: kind !== "product" ? `blur(${(1 - presence) * 6}px)` : undefined,
      }}>
        {prevShot && crossfade < 1 && prevShot.image !== shotOf(current).image ? <Screen image={prevShot.image} opacity={1} spot={spotlight(previous, t)} /> : null}
        <Screen image={shotOf(current).image} opacity={prevShot && prevShot.image !== shotOf(current).image ? crossfade : 1} spot={spotlight(current, t)} />
      </div>
    </AbsoluteFill>
  );
};

/** The spoken line above the product, on a band that keeps it legible over the zoomed window. */
const Caption: React.FC<{ t: number; bg: string }> = ({ t, bg }) => {
  const scene = sceneAt(t);
  if (V20_SCENES[scene].kind !== "product") return null;
  const line = words(scene).flat().map((word) => ({ ...word, at: word.at + S[scene] }));
  const enter = ramp(t, S[scene], 8);
  return (
    <>
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 250, background: `linear-gradient(${bg} 62%, ${bg.replace("rgb(", "rgba(").replace(")", ",0)")})` }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 78, opacity: enter, ...exitStyle(t, sceneEnd(scene), 8) }}>
        <Spoken line={line} t={t} size={62} dark={false} accents={V20_SCENES[scene].anchors} />
      </div>
    </>
  );
};

/* ------------------------------ the film ------------------------------ */

export const CompanyOSV20: React.FC = () => {
  const t = useCurrentFrame();
  const scene = sceneAt(t);
  const bgFrom = scene > 0 ? background(scene - 1) : background(0);
  const bg = mix(bgFrom, background(scene), smooth(ramp(t, S[scene], 18)));
  const kind = V20_SCENES[scene].kind;
  return (
    <AbsoluteFill style={{ background: bg, overflow: "hidden" }}>
      {VOICEOVER ? <Audio src={VOICEOVER} /> : null}
      {MUSIC ? <Audio src={MUSIC} /> : null}
      <ProductWindow t={t} />
      <Caption t={t} bg={bg} />
      {kind === "statement" ? <Statement scene={scene} t={t} /> : null}
      {kind === "logo" ? <LogoReveal scene={scene} t={t} height={210} /> : null}
      {kind === "values" ? <Values scene={scene} t={t} /> : null}
      {kind === "end" ? <LogoReveal scene={scene} t={t} height={170} y={-20} tagline /> : null}
    </AbsoluteFill>
  );
};

export const V20_DURATION = V20_DURATION_FRAMES;

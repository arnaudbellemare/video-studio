import React from "react";
import { AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { Bell, Bot, Calendar, Camera, Check, FileText, Image as ImageIcon, Mail, MessageCircle, Phone, ShieldCheck, ShoppingCart, Star, X as Cross } from "lucide-react";
import { audioSrc } from "../input";
import { SANS, SERIF } from "../v3/kit";
import { GMONO } from "../v5/kit";
import { Sfx } from "../v16/kit";
import { clamp01, easeInOut, hash, lerp, Pointer, spring01, springs } from "../../takes/kit";
import { BrandMark } from "../../brand/BrandMark";
import { ProductShot } from "../../brand/ProductShot";
import { BRAND, S } from "./slots";
import { V19_SCENES, v19Anchor } from "./story";
import { V19_DURATION_FRAMES, V19_FPS, V19_SCENE_FRAMES, V19_SCENE_STARTS, V19_SENTENCE_ENDS, V19_SENTENCE_STARTS } from "./timeline";
import { V19_WORDS, wordAt, type Word } from "./words";

/**
 * Version XIX, "Canvas": one continuous camera over an infinite canvas. It opens in the
 * dark on a single email, pulls back through a deep field of conversations, loses the
 * email among them, then gathers everything into it as warm light floods out. From
 * there the camera follows the email along one line of the canvas: it becomes a task,
 * an agent gathers evidence inside its limits, one person approves, and a receipt and
 * a memory close the line. A last pull-out shows it as one lane among many, and the
 * film irises into the name on the horizon. There are no cuts. 60 fps.
 */

export { V19_DURATION_FRAMES, V19_FPS };
const FPS = V19_FPS;
const sec = (s: number) => s * FPS;
/** Absolute frame of a scene's cue word. */
const cue = (scene: number, match: string) => V19_SCENE_STARTS[scene] + wordAt(scene, match, v19Anchor);
const start = (scene: number) => V19_SCENE_STARTS[scene];
const sp = (t: number, from: number, freq = 2.2, damping = 0.84) => spring01((t - from) / FPS, { freq, damping });

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** Blend two #rrggbb colours; returns #rrggbb so blends can be blended again. */
const mix = (a: string, b: string, k: number) => `#${hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * clamp01(k)).toString(16).padStart(2, "0")).join("")}`;

const INK = "#1d1d1f";
const PAPER = "#f1efeb";
const NIGHT = "#0b0b0c";
/** The brand's accent replaces the film's clay highlights (beams, dots, memory, "cannot" chips, the horizon). */
const CLAY = BRAND.accent ?? "#c96f4a";
const CLAY_LIT = BRAND.accent ? mix(BRAND.accent, "#ffffff", 0.4) : "#e8a37f";
const CLAY_WASH = BRAND.accent ? mix(BRAND.accent, "#ffffff", 0.9) : "#fdf1ec";
const CLAY_EDGE = BRAND.accent ? mix(BRAND.accent, "#ffffff", 0.6) : "#efc9b8";
const VOICEOVER = audioSrc("voiceover", "company-os-v19/voiceover.wav");
const MUSIC = audioSrc("music", "company-os-v19/music.wav");
/**
 * The frame and where things go in it: 16:9 for the original cut, 4:5 for feed cuts, and
 * 9:16 for Reels, laid out inside Meta's Reels safe zone ("leaving at least 14% of the top,
 * 35% of the bottom, and 6% on each side", facebook.com/business/ads-guide/update/video/instagram-reels)
 * because Instagram's header, caption and action buttons sit over the video there.
 */
type Frame = {
  W: number;
  H: number;
  portrait: boolean;
  /** Where the camera's target lands on screen. */
  focus: { x: number; y: number };
  stripTop: number;
  captionTop: number;
  captionSide: number;
  displayTop: number;
  displaySide: number;
  /** Vertical centre of the end card's logo and lines. */
  endCy: number;
};
function frameOf(W: number, H: number): Frame {
  if (H / W >= 1.7) {
    const top = H * 0.14, bottom = H * 0.35, side = Math.max(80, W * 0.06);
    const stripTop = top + 8, captionTop = H - bottom - 150;
    return { W, H, portrait: true, focus: { x: W / 2, y: (stripTop + 80 + captionTop) / 2 }, stripTop, captionTop, captionSide: side, displayTop: top + 130, displaySide: side, endCy: (top + H - bottom) / 2 - 40 };
  }
  if (H > W) return { W, H, portrait: true, focus: { x: W / 2, y: H * 0.45 }, stripTop: 48, captionTop: H - 250, captionSide: 70, displayTop: H * 0.27, displaySide: 60, endCy: H * 0.42 };
  return { W, H, portrait: false, focus: { x: W / 2, y: H * 0.4185 }, stripTop: 30, captionTop: H - 180, captionSide: 0, displayTop: 330, displaySide: 160, endCy: H / 2 };
}


/* ------------------------------ the canvas ------------------------------ */

/** Card centres on the canvas (world px): one line, left to right. */
const X = { email: 0, task: 900, agent: 1800, approval: 2700, receipt: 3600 };
const CARD_W = 640;
const LANE_GAP = 560;

type Cam = { x: number; y: number; z: number };

/** One camera for the whole film: each move is a critically damped spring, zoom moves in log space. */
function camera(t: number, f: Frame): Cam {
  const s = t / FPS;
  const at = (frame: number) => frame / FPS;
  const moves: { at: number; x: number; y: number; z: number; f?: number }[] = [
    // A portrait frame is narrower: open wide enough that the whole email reads on frame 0.
    { at: at(cue(0, "email") - 26), x: 0, y: 0, z: f.portrait ? 1.22 : 1.5, f: 0.5 },
    { at: at(cue(1, "hundreds") - 16), x: 0, y: 40, z: 0.36, f: 0.42 },
    { at: at(start(2)), x: 260, y: -80, z: 0.44, f: 0.3 },
    { at: at(cue(3, "company") - 14), x: 0, y: 0, z: 1.2, f: 0.5 },
    { at: at(cue(4, "task") - 20), x: X.task / 2, y: 20, z: 0.8, f: 0.5 },
    { at: at(cue(4, "owner") - 24), x: X.task, y: 0, z: 1.28, f: 0.5 },
    { at: at(start(5)), x: X.agent, y: 10, z: 1.22, f: 0.5 },
    { at: at(start(6)), x: X.approval, y: 0, z: 1.3, f: 0.5 },
    { at: at(cue(6, "decide") + 70), x: X.approval, y: 0, z: 1.18, f: 0.45 },
    { at: at(start(7)), x: X.receipt, y: 60, z: 1.02, f: 0.5 },
    { at: at(cue(8, "every") - 16), x: X.agent, y: 30, z: 0.235, f: 0.42 },
  ];
  const changes = (key: "x" | "y") => moves.map((m) => ({ at: m.at, to: m[key], freq: m.f ?? 0.5, damping: 1 }));
  return {
    x: springs(s, f.portrait ? 0 : -60, changes("x")),
    y: springs(s, -20, changes("y")),
    z: Math.exp(springs(s, Math.log(f.portrait ? 1.42 : 2.3), moves.map((m) => ({ at: m.at, to: Math.log(m.z), freq: m.f ?? 0.5, damping: 1 })))),
  };
}
const toScreen = (f: Frame, cam: Cam, x: number, y: number) => ({ x: f.focus.x + (x - cam.x) * cam.z, y: f.focus.y + (y - cam.y) * cam.z });

/* ------------------------------ captions ------------------------------ */

/** The spoken sentence, word by word, at the foot of the frame: each word rises with a small tilt. */
const Caption: React.FC<{ t: number; light: number; f: Frame }> = ({ t, light, f }) => {
  const color = mix("#f5f5f7", INK, light);
  const dim = mix("#5a5a5e", "#c9c5bd", light);
  const out: React.ReactNode[] = [];
  V19_SCENES.forEach((scene, s) => {
    if (scene.id === "end") return;
    scene.sentences.forEach((_, n) => {
      const display = scene.id === "crowd" && n === 0;
      const words: Word[] = V19_WORDS[s][n] ?? [];
      const from = start(s) + V19_SENTENCE_STARTS[s][n] - 8;
      const nextStart = n + 1 < scene.sentences.length ? start(s) + V19_SENTENCE_STARTS[s][n + 1] : start(s) + V19_SCENE_FRAMES[s];
      const until = n + 1 < scene.sentences.length ? nextStart - 4 : nextStart + 6;
      if (t < from || t > until + 10) return;
      const fade = 1 - clamp01((t - until) / 10);
      out.push(
        <div key={`${s}-${n}`} style={display
          ? { position: "absolute", left: f.displaySide, right: f.displaySide, top: f.displayTop, display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: f.portrait ? 26 : 34, opacity: fade, transform: `scale(${1 + 0.04 * clamp01((t - from) / sec(3))})`, fontFamily: SANS, fontSize: f.portrait ? 118 : 150, fontWeight: 700, letterSpacing: "-0.055em", lineHeight: 1.02, textShadow: "0 10px 60px rgba(0,0,0,.8)" }
          : { position: "absolute", left: f.captionSide, right: f.captionSide, top: f.captionTop, display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: f.portrait ? 14 : 13, opacity: fade, transform: `translateY(${(1 - fade) * -12}px)`, fontFamily: SANS, fontSize: f.portrait ? 54 : 46, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.14, textShadow: light > 0.5 ? `0 0 24px ${PAPER}, 0 0 12px ${PAPER}` : "0 2px 20px rgba(0,0,0,.8)" }}>
          {words.map((word, i) => {
            const at = start(s) + word.at;
            const k = sp(t, at - 3, 2.4, 0.84);
            const settle = clamp01((t - at) / sec(0.35));
            return (
              <span key={i} style={{ display: "inline-block", overflow: "hidden", paddingBottom: display ? 24 : 8, marginBottom: display ? -24 : -8 }}>
                <span style={{ display: "inline-block", transformOrigin: "0% 100%", transform: `translateY(${(1 - k) * 105}%) rotate(${(1 - k) * 6}deg)`, color: mix(dim, color, settle) }}>{word.text}</span>
              </span>
            );
          })}
        </div>,
      );
    });
  });
  return <>{out}</>;
};

/* ------------------------------ cards ------------------------------ */

const cardStyle = (k: number, light = 1): React.CSSProperties => ({
  position: "absolute",
  width: CARD_W,
  borderRadius: 22,
  background: mix("#141416", "#ffffff", light),
  border: `1px solid ${mix("#2a2a2d", "#e6e2da", light)}`,
  boxShadow: `0 30px 70px rgba(${light > 0.5 ? "60,45,25,.12" : "0,0,0,.5"}), 0 2px 6px rgba(60,45,25,.05)`,
  padding: "28px 32px",
  fontFamily: SANS,
  opacity: clamp01(k * 1.5),
  transform: `translateY(${(1 - k) * 44}px) scale(${0.94 + 0.06 * k})`,
});

/** A canvas frame label above a card, like a node name on a design canvas. */
const Label: React.FC<{ x: number; y: number; text: string; k: number; light?: number }> = ({ x, y, text, k, light = 1 }) => (
  <div style={{ position: "absolute", left: x - CARD_W / 2, top: y - 38, fontFamily: GMONO, fontSize: 17, color: mix("#6e6e73", "#9a9287", light), opacity: clamp01(k * 1.5) }}>{text}</div>
);

const Chip: React.FC<{ children: React.ReactNode; k?: number; style?: React.CSSProperties }> = ({ children, k = 1, style }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 40, padding: "0 14px", borderRadius: 20, background: "#faf8f4", border: "1px solid #e6e2da", fontSize: 18, color: "#3a3833", opacity: clamp01(k * 1.5), transform: `scale(${0.85 + 0.15 * k})`, ...style }}>{children}</span>
);

/** Height of the picture inside a card that shows the customer's screenshot or recording (the card adds an 8 px frame). */
const SHOT_H = { item: 300, record: 380, worker: 380, decision: 380, proof: 340, learning: 260 };

/**
 * A card that shows the customer's screenshot or screen recording instead of its mock
 * content. Recordings start playing when the card appears (`from`, a frame).
 */
const ShotCard: React.FC<{ src: string; k: number; x: number; top: number; height: number; from: number; light?: number; style?: React.CSSProperties }> = ({ src, k, x, top, height, from, light = 1, style }) => (
  <div style={{ ...cardStyle(k, light), left: x - CARD_W / 2, top, width: CARD_W + 48, padding: 8, ...style }}>
    <Sequence from={Math.max(0, Math.round(from))} layout="none">
      <ProductShot src={src} radius={15} background={mix("#141416", "#ffffff", light)} style={{ height, filter: light < 1 ? `brightness(${(0.5 + 0.5 * light).toFixed(3)})` : undefined }} />
    </Sequence>
  </div>
);

/** The opening item card; with `reveal` (a world radius), only the part inside the flood circle is drawn, so the light card is wiped in by the light itself. */
const ItemCard: React.FC<{ t: number; light: number; fade: number; blur: number; reveal?: number; label?: boolean }> = ({ t, light, fade, blur, reveal, label = true }) => {
  const E = S.item;
  const ink = mix("#f5f5f7", INK, light), sub = mix("#8e8e93", "#6e6e73", light);
  const top = E.shot ? -150 : -130;
  const wipe: React.CSSProperties = { opacity: fade, filter: blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : undefined, clipPath: reveal !== undefined ? `circle(${reveal.toFixed(1)}px at ${CARD_W / 2}px ${-top}px)` : undefined };
  return (
    <>
      {label ? <Label x={X.email} y={top} text={S.labels.item} k={sp(t, 10)} light={light} /> : null}
      {E.shot ? <ShotCard src={E.shot} k={1} x={X.email} top={top} height={SHOT_H.item} from={0} light={light} style={wipe} /> : (
      <div style={{ ...cardStyle(1, light), left: X.email - CARD_W / 2, top, ...wipe }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ width: 44, height: 44, borderRadius: 22, background: mix("#2a2a2d", INK, light), color: "#fff", display: "grid", placeItems: "center", fontSize: 15, fontWeight: 700 }}>{E.initials}</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 20, fontWeight: 600, color: ink }}>{E.who}</div>
            <div style={{ fontSize: 15, color: sub }}>{E.meta}</div>
          </div>
          <span style={{ fontFamily: GMONO, fontSize: 18, color: ink }}>{E.tag}</span>
        </div>
        <div style={{ marginTop: 16, fontSize: 24, fontWeight: 600, color: ink }}>{E.title}</div>
        <div style={{ marginTop: 8, fontSize: 18, lineHeight: 1.45, color: sub }}>{E.body}</div>
        <div style={{ marginTop: 14, display: "inline-flex", alignItems: "center", gap: 8, height: 34, padding: "0 12px", borderRadius: 10, border: `1px solid ${mix("#2a2a2d", "#e6e2da", light)}`, fontFamily: GMONO, fontSize: 15, color: sub }}>
          <FileText size={15} color={sub} /> {E.attachment}
        </div>
      </div>
      )}
    </>
  );
};

const RecordCard: React.FC<{ t: number }> = ({ t }) => {
  const T = S.record;
  const k = sp(t, cue(4, "task") - 6, 2.2, 0.8);
  const owner = sp(t, cue(4, "owner") - 4, 2.8, 0.62);
  const due = sp(t, cue(4, "date") - 4, 2.8, 0.62);
  const top = T.shot ? -192 : -110;
  return (
    <>
      <Label x={X.task} y={top} text={S.labels.record} k={k} />
      {T.shot ? <ShotCard src={T.shot} k={k} x={X.task} top={top} height={SHOT_H.record} from={cue(4, "task") - 6} /> : (
      <div style={{ ...cardStyle(k), left: X.task - CARD_W / 2, top }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontFamily: GMONO, fontSize: 15, letterSpacing: "0.14em", color: "#9a9287" }}>{T.label}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 30, padding: "0 12px", borderRadius: 15, background: "#f3f1ec", fontSize: 15, fontWeight: 600, color: "#3a3833" }}><span style={{ width: 8, height: 8, borderRadius: 4, background: CLAY }} />{T.status}</span>
        </div>
        <div style={{ marginTop: 12, fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em", color: INK }}>{T.title}</div>
        <div style={{ marginTop: 18, display: "flex", gap: 10 }}>
          <Chip k={owner}><span style={{ width: 28, height: 28, marginLeft: -8, borderRadius: 14, background: INK, color: "#fff", display: "grid", placeItems: "center", fontSize: 11, fontWeight: 700 }}>{T.personInitials}</span>{T.person}</Chip>
          <Chip k={due}>{T.due}</Chip>
        </div>
        <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 8, fontSize: 16, color: "#8a857b" }}><Mail size={15} color="#8a857b" /> {T.source}</div>
      </div>
      )}
    </>
  );
};

const WorkerCard: React.FC<{ t: number }> = ({ t }) => {
  const A = S.worker;
  const k = sp(t, start(5) + 6, 2.2, 0.8);
  const evidence = cue(5, "evidence");
  const limits = cue(5, "limits");
  const top = A.shot ? -196 : -170;
  return (
    <>
      <Label x={X.agent} y={top} text={S.labels.worker} k={k} />
      {A.shot ? <ShotCard src={A.shot} k={k} x={X.agent} top={top} height={SHOT_H.worker} from={start(5) + 6} /> : (
      <div style={{ ...cardStyle(k), left: X.agent - CARD_W / 2, top }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ width: 40, height: 40, borderRadius: 12, background: INK, display: "grid", placeItems: "center" }}><Bot size={20} color="#fff" /></span>
          <span style={{ fontSize: 21, fontWeight: 600, color: INK }}>{A.name}</span>
          <span style={{ fontSize: 16, color: "#9a9287" }}>{A.context}</span>
        </div>
        <div style={{ marginTop: 14 }}>
          {A.steps.map((step, j) => {
            const done = sp(t, evidence + j * sec(0.38), 3, 0.6);
            const on = t >= evidence + j * sec(0.38);
            return (
              <div key={j} style={{ display: "flex", alignItems: "center", gap: 14, height: 52, borderTop: "1px solid #f0ede7", opacity: 0.35 + 0.65 * (on ? 1 : 0) }}>
                <span style={{ width: 26, height: 26, borderRadius: 13, border: `2px solid ${on ? INK : "#d8d3ca"}`, background: on ? INK : "#fff", display: "grid", placeItems: "center", transform: `scale(${on ? 0.85 + 0.15 * done : 0.85})` }}>{on ? <Check size={14} color="#fff" strokeWidth={3} /> : null}</span>
                <span style={{ fontSize: 20, color: INK }}>{step}</span>
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 14, fontFamily: GMONO, fontSize: 14, letterSpacing: "0.16em", color: "#9a9287" }}>{A.limitsLabel}</div>
        <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
          {A.limits.map((limit, j) => {
            const c = sp(t, limits + j * sec(0.2), 2.8, 0.62);
            return (
              <Chip key={j} k={c} style={{ height: 36, fontSize: 16, background: limit.allowed ? "#faf8f4" : CLAY_WASH, borderColor: limit.allowed ? "#e6e2da" : CLAY_EDGE }}>
                {limit.allowed ? <Check size={15} color={INK} strokeWidth={3} /> : <Cross size={15} color={CLAY} strokeWidth={3} />}{limit.text}
              </Chip>
            );
          })}
        </div>
      </div>
      )}
    </>
  );
};

const DecisionCard: React.FC<{ t: number }> = ({ t }) => {
  const A = S.decision;
  const k = sp(t, start(6) + 6, 2.2, 0.8);
  const click = cue(6, "decide") + sec(0.4);
  const pressed = t >= click;
  const done = sp(t, click, 2.8, 0.62);
  const u = easeInOut((t - (click - sec(0.9))) / sec(0.8));
  const press = clamp01(1 - Math.abs(t - click) / 5);
  const top = A.shot ? -203 : -150;
  return (
    <>
      <Label x={X.approval} y={top} text={S.labels.decision} k={k} />
      {A.shot ? <ShotCard src={A.shot} k={k} x={X.approval} top={top} height={SHOT_H.decision} from={start(6) + 6} /> : (
      <div style={{ ...cardStyle(k), left: X.approval - CARD_W / 2, top }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ width: 44, height: 44, borderRadius: 22, background: INK, color: "#fff", display: "grid", placeItems: "center", fontSize: 15, fontWeight: 700 }}>{A.initials}</span>
          <div>
            <div style={{ fontSize: 20, fontWeight: 600, color: INK }}>{A.name}</div>
            <div style={{ fontSize: 15, color: "#8a857b" }}>{A.role}</div>
          </div>
        </div>
        <div style={{ marginTop: 18, fontSize: 26, fontWeight: 600, lineHeight: 1.3, letterSpacing: "-0.01em", color: INK }}>{A.question}</div>
        <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8, fontSize: 17, color: "#6e6e73" }}><ShieldCheck size={17} color="#6e6e73" /> {A.evidence}</div>
        <div style={{ marginTop: 22, display: "flex", gap: 12 }}>
          <div style={{ position: "relative", zIndex: 2, height: 54, padding: "0 26px", borderRadius: 14, background: pressed ? mix(INK, "#2f9e55", done) : INK, color: "#fff", display: "flex", alignItems: "center", gap: 10, fontSize: 20, fontWeight: 600, transform: `scale(${1 - 0.05 * press + 0.04 * (pressed ? Math.sin(Math.min(1, done) * Math.PI) : 0)})` }}>
            {pressed ? <Check size={19} color="#fff" strokeWidth={3} /> : null}{pressed ? A.done : A.approve}
            {/* The cursor is anchored to the button, so its tip always lands on it whatever the copy's length. */}
            {t > click - sec(1) && t < click + sec(1) ? (
              <div style={{ position: "absolute", left: "58%", top: "58%", width: 0, height: 0 }}>
                <Pointer x={lerp(300, 0, u)} y={lerp(190, 0, u)} press={press} size={28} opacity={clamp01((click + sec(1) - t) / sec(0.3))} />
              </div>
            ) : null}
          </div>
          <div style={{ height: 54, padding: "0 22px", borderRadius: 14, background: "#f3f1ec", color: "#3a3833", display: "grid", placeItems: "center", fontSize: 20, fontWeight: 600, opacity: 1 - 0.5 * done }}>{A.decline}</div>
        </div>
      </div>
      )}
    </>
  );
};

const ProofCard: React.FC<{ t: number }> = ({ t }) => {
  const R = S.proof;
  const at = cue(7, "receipt");
  const k = sp(t, at - 12, 2.2, 0.8);
  const rowAt = (i: number) => at - 4 + i * sec(0.22);
  const signed = sp(t, rowAt(R.rows.length) + 6, 3, 0.55);
  return (
    <>
      <Label x={X.receipt} y={-250} text={S.labels.proof} k={k} />
      {R.shot ? <ShotCard src={R.shot} k={k} x={X.receipt} top={-250} height={SHOT_H.proof} from={at - 12} /> : (
      <div style={{ ...cardStyle(k), left: X.receipt - CARD_W / 2, top: -250, padding: "24px 30px 18px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 22, fontWeight: 600, color: INK }}>{R.title}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 30, padding: "0 12px", borderRadius: 15, background: signed > 0.02 ? INK : "#f3f1ec", color: signed > 0.02 ? "#fff" : "#9a9287", fontSize: 15, fontWeight: 600, transform: `scale(${signed > 0.02 ? 0.9 + 0.1 * signed : 1})` }}>{signed > 0.02 ? <Check size={14} color="#fff" strokeWidth={3} /> : null}{R.status}</span>
        </div>
        <div style={{ marginTop: 10 }}>
          {R.rows.map((row, i) => {
            const r = sp(t, rowAt(i), 2.6, 0.8);
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 18, height: 50, borderTop: "1px solid #f0ede7", opacity: clamp01(r * 1.4), transform: `translateX(${(1 - r) * 16}px)` }}>
                <span style={{ fontFamily: GMONO, fontSize: 16, color: "#9a9287", width: 52 }}>{row.time}</span>
                <span style={{ fontSize: 19, color: INK }}>{row.text}</span>
              </div>
            );
          })}
        </div>
      </div>
      )}
    </>
  );
};

const LearningCard: React.FC<{ t: number }> = ({ t }) => {
  const M = S.learning;
  const at = cue(7, "remembers");
  const k = sp(t, at - 8, 2, 0.8);
  const parts = M.text.split(" ");
  const underline = easeInOut((t - at - sec(1)) / sec(0.6));
  return (
    <>
      <Label x={X.receipt} y={200} text={S.labels.learning} k={k} />
      {M.shot ? <ShotCard src={M.shot} k={k} x={X.receipt} top={200} height={SHOT_H.learning} from={at - 8} /> : (
      <div style={{ ...cardStyle(k), left: X.receipt - CARD_W / 2, top: 200, background: "#fffdf8" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: GMONO, fontSize: 15, letterSpacing: "0.12em", color: CLAY }}><span style={{ width: 9, height: 9, borderRadius: 5, background: CLAY }} />{M.label.toUpperCase()}</div>
        <div style={{ position: "relative", marginTop: 12, fontFamily: SERIF, fontSize: 32, lineHeight: 1.22, color: "#1f1e1c" }}>
          {parts.map((word, i) => {
            const w = clamp01((t - at - (i / parts.length) * sec(1)) / 8);
            return <span key={i} style={{ opacity: w, filter: w < 1 ? `blur(${(1 - w) * 4}px)` : undefined }}>{word}{i < parts.length - 1 ? " " : ""}</span>;
          })}
          <svg width="420" height="20" viewBox="0 0 420 20" style={{ position: "absolute", left: 0, bottom: -16 }}>
            <path d="M3 12 C 90 3, 190 18, 290 8 S 390 7, 417 10" stroke={CLAY} strokeWidth={3.5} fill="none" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - underline} />
          </svg>
        </div>
        <div style={{ marginTop: 26, fontSize: 16, color: "#8a857b", opacity: underline }}>{M.note}</div>
      </div>
      )}
    </>
  );
};

/** A beam from one card to the next: the track draws, a warm head rides it, then it rests as a thin line. */
const Beam: React.FC<{ t: number; from: number; to: number; y: number; at: number }> = ({ t, from, to, y, at }) => {
  const draw = easeInOut((t - at) / sec(0.55));
  if (draw <= 0) return null;
  const x0 = from + CARD_W / 2 + 12, x1 = to - CARD_W / 2 - 12;
  const head = x0 + (x1 - x0) * draw;
  return (
    <svg style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} width="1" height="1">
      <line x1={x0} y1={y} x2={head} y2={y} stroke="#cfc9bf" strokeWidth={2.5} strokeLinecap="round" />
      {draw < 1 ? <line x1={Math.max(x0, head - 90)} y1={y} x2={head} y2={y} stroke={CLAY} strokeWidth={4} strokeLinecap="round" opacity={Math.sin(draw * Math.PI)} /> : null}
      <circle cx={x0} cy={y} r={6} fill="#cfc9bf" />
      <circle cx={head} cy={y} r={draw < 1 ? 7 : 6} fill={draw < 1 ? CLAY : "#cfc9bf"} />
    </svg>
  );
};

/* ------------------------------ the field of conversations ------------------------------ */

const FIELD_ICON = { mail: Mail, phone: Phone, chat: MessageCircle, file: FileText, camera: Camera, calendar: Calendar, bell: Bell, cart: ShoppingCart, image: ImageIcon, star: Star };
const KIND_ICONS = [0, 1, 2, 3].map((i) => FIELD_ICON[S.fieldIcons[i] ?? (["mail", "phone", "chat", "file"] as const)[i]]);
const KIND_CUES = [null, "calls", "chats", "files"] as const;
type FieldChip = { x: number; y: number; d: number; text: string; kind: number };
/** A deep field of conversations around the email: grid cells with jitter and depth, the middle left clear. */
const FIELD: FieldChip[] = (() => {
  const out: FieldChip[] = [];
  let n = 0;
  for (let r = -5; r <= 5; r += 1) {
    for (let c = -5; c <= 5; c += 1) {
      const x = c * 640 + (hash(r * 31 + c) - 0.5) * 260 + (r % 2 ? 320 : 0);
      const y = r * 340 + (hash(r * 17 + c * 5) - 0.5) * 140;
      if (Math.abs(x) < 560 && Math.abs(y) < 300) continue;
      out.push({ x, y, d: 0.62 + hash(r * 7 + c * 13) * 0.76, text: "", kind: n % 4 });
      n += 1;
    }
  }
  return out.map((chip, i) => ({ ...chip, text: S.field[i % S.field.length] }));
})();

const Field: React.FC<{ t: number; cam: Cam }> = ({ t, cam }) => {
  const appear = cue(1, "hundreds") - 30;
  const lost = cue(2, "lost");
  const gather = cue(3, "company") - 16;
  if (t < appear - 10 || t > gather + sec(1.6)) return null;
  const kindAt = KIND_CUES.map((c) => (c ? cue(1, c) : null));
  return (
    <>
      {FIELD.map((chip, i) => {
        const dist = Math.hypot(chip.x, chip.y);
        const k = sp(t, appear + (dist / 3200) * 40 + hash(i) * 14, 1.6, 0.84);
        // The field drifts slowly; nearer chips drift more (parallax).
        const driftX = Math.sin(t / 90 + i) * 16 * chip.d;
        const driftY = Math.cos(t / 110 + i * 1.3) * 10 * chip.d;
        // Gathered into the email: nearest first, pulled in on an accelerating curve.
        const g = easeInOut((t - gather - (dist / 3200) * 26) / sec(0.75));
        const wx = lerp(chip.x + driftX, 0, g * g), wy = lerp(chip.y + driftY, 0, g * g);
        // Depth: place the chip as if at depth d from the camera, scaled and blurred away from the focal plane.
        const px = cam.x + (wx - cam.x) * chip.d, py = cam.y + (wy - cam.y) * chip.d;
        const blur = Math.abs(chip.d - 1) * 7;
        const at = kindAt[chip.kind];
        const lit = at === null ? 0 : sp(t, at - 4, 2.6, 0.8) * (1 - sp(t, at + sec(0.9), 1.4, 1));
        const Icon = KIND_ICONS[chip.kind];
        const fade = 1 - 0.5 * sp(t, lost - 20, 0.8, 1);
        return (
          <div key={i} style={{ position: "absolute", left: px, top: py, transform: `translate(-50%, -50%) scale(${chip.d * (0.9 + 0.1 * k) * (1 - 0.7 * g)})`, opacity: clamp01(k * 1.4) * fade * (1 - g), filter: blur > 0.4 ? `blur(${blur.toFixed(1)}px)` : undefined, display: "flex", alignItems: "center", gap: 18, height: 96, padding: "0 34px", borderRadius: 48, background: mix("#141416", "#1c1c1f", lit), border: `1.5px solid ${mix("#2a2a2d", "#8a8a8e", lit)}`, whiteSpace: "nowrap", fontFamily: SANS, fontSize: 40, color: mix("#8e8e93", "#f5f5f7", lit) }}>
            <Icon size={38} color={lit > 0.3 ? CLAY_LIT : "#6e6e73"} />
            {chip.text}
          </div>
        );
      })}
    </>
  );
};

/* ------------------------------ lanes (the pull-out) ------------------------------ */

const Lanes: React.FC<{ t: number }> = ({ t }) => {
  const from = cue(8, "every") - 10;
  if (t < from - 10) return null;
  const xs = [X.email, X.task, X.agent, X.approval, X.receipt];
  const offsets = [-3, -2, -1, 1, 2, 3];
  return (
    <>
      {S.lanes.slice(0, 6).map((title, l) => {
        const y = offsets[l] * LANE_GAP;
        const delay = from + Math.abs(offsets[l]) * 8 + (l % 2) * 4;
        return (
          <React.Fragment key={l}>
            {xs.slice(0, -1).map((x, s) => (
              <Beam key={`b${s}`} t={t} from={x} to={xs[s + 1]} y={y} at={delay + s * 9 + 6} />
            ))}
            {xs.map((x, s) => {
              const k = sp(t, delay + s * 9, 2.2, 0.8);
              const Icon = [Mail, FileText, Bot, Check, ShieldCheck][s];
              return (
                <div key={s} style={{ ...cardStyle(k), left: x - CARD_W / 2, top: y - 90, height: 180, padding: "30px 34px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <span style={{ width: 52, height: 52, borderRadius: 14, background: s === 3 ? "#2f9e55" : INK, display: "grid", placeItems: "center" }}><Icon size={26} color="#fff" /></span>
                    <span style={{ fontFamily: GMONO, fontSize: 22, letterSpacing: "0.12em", color: "#9a9287" }}>{(S.laneStages[s] ?? "").toUpperCase()}</span>
                  </div>
                  <div style={{ marginTop: 18, fontSize: 38, fontWeight: 600, letterSpacing: "-0.02em", color: INK, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div>
                </div>
              );
            })}
          </React.Fragment>
        );
      })}
    </>
  );
};

/* ------------------------------ the end ------------------------------ */

/** The horizon glow of the end card (as in film V5); with a brand accent the warm band takes its colour. */
const Horizon: React.FC<{ rise: number }> = ({ rise }) => {
  const [core, band] = BRAND.accent ? [mix(BRAND.accent, "#ffffff", 0.6), mix(BRAND.accent, "#ffffff", 0.22)] : ["#f6c08a", "#e2683b"];
  return (
    <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
      <defs>
        <radialGradient id="v19-hz" cx="50%" cy="0%" r="75%">
          <stop offset="0" stopColor={core} stopOpacity={0.95} />
          <stop offset="0.14" stopColor={band} stopOpacity={0.75} />
          <stop offset="0.38" stopColor="#557fa3" stopOpacity={0.4} />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <filter id="v19-hz-blur"><feGaussianBlur stdDeviation="20" /></filter>
      </defs>
      <rect width="1920" height="1080" fill="#050607" />
      <ellipse cx="960" cy={1540 - rise} rx="1560" ry="640" fill="url(#v19-hz)" filter="url(#v19-hz-blur)" />
      <ellipse cx="960" cy={1552 - rise} rx="1560" ry="640" fill="#050607" />
    </svg>
  );
};

const End: React.FC<{ t: number; f: Frame }> = ({ t, f }) => {
  const s0 = start(9);
  const local = t - s0;
  const words = V19_WORDS[9];
  const first = words[0]?.[0]?.at ?? sec(0.3);
  const tag = words[1]?.[0]?.at ?? first + sec(1);
  const dur = V19_SCENE_FRAMES[9];
  const rise = 40 + 110 * spring01(local / FPS / 1.6, { freq: 0.6, damping: 1 });
  const line = sp(local, tag - 4, 1.9, 0.9);
  const cta = S.cta ? sp(local, (words[1]?.[words[1].length - 1]?.at ?? tag) + sec(0.6), 1.8, 0.86) : 0;
  // The horizon is drawn for 16:9; scale it to cover any frame, anchored to the bottom.
  const gs = Math.max(f.W / 1920, f.H / 1080);
  const fs = Math.min(1, f.W / 1300);
  const cy = f.endCy;
  return (
    <>
      <div style={{ position: "absolute", left: (f.W - 1920 * gs) / 2, top: f.H - 1080 * gs, width: 1920, height: 1080, transformOrigin: "0 0", transform: `scale(${gs})` }}>
        <Horizon rise={rise + 10 * easeInOut(local / Math.max(1, dur))} />
      </div>
      <AbsoluteFill style={{ transform: `scale(${1 + 0.025 * easeInOut(local / Math.max(1, dur))})` }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: cy - (f.portrait ? 190 : 200) * fs, display: "flex", justifyContent: "center" }}>
          <BrandMark brand={BRAND} height={(f.portrait ? 150 : 176) * fs} color="#f3f0e8" font={SANS} progress={(i) => sp(local, first - 10 + i * 5, 2.3, 0.7)} />
        </div>
        <div style={{ position: "absolute", left: 40, right: 40, top: cy + 44 * fs, overflow: "hidden", textAlign: "center" }}>
          <div style={{ fontFamily: SANS, fontSize: f.portrait ? 44 : 38, fontWeight: 500, letterSpacing: "-0.02em", color: "#b8b4ab", transform: `translateY(${(1 - line) * 110}%)` }}>{S.tagline}</div>
        </div>
        {S.cta ? (
          <div style={{ position: "absolute", left: 60, right: 60, top: cy + 44 * fs + (f.portrait ? 110 : 90), display: "flex", justifyContent: "center", opacity: clamp01(cta * 1.4), transform: `translateY(${(1 - cta) * 18}px)` }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 14, padding: "16px 26px", borderRadius: 999, background: "rgba(255,255,255,.07)", border: "1px solid rgba(255,255,255,.18)", fontFamily: SANS, fontSize: f.portrait ? 38 : 32, fontWeight: 600, letterSpacing: "-0.01em", color: "#f3f0e8" }}>
              <MessageCircle size={f.portrait ? 34 : 28} color={CLAY_LIT} /> {S.cta}
            </div>
          </div>
        ) : null}
      </AbsoluteFill>
    </>
  );
};

/* ------------------------------ the title strip ------------------------------ */

/** A title kept on every frame (feed cuts): feed rankers judge a video from a few sampled frames, its text and its transcript. */
const Strip: React.FC<{ f: Frame; opacity: number }> = ({ f, opacity }) => (S.strip ? (
  <div style={{ position: "absolute", left: 0, right: 0, top: f.stripTop, display: "flex", justifyContent: "center", opacity }}>
    <div style={{ display: "inline-flex", alignItems: "center", gap: 14, height: f.portrait ? 72 : 56, padding: f.portrait ? "0 30px 0 22px" : "0 24px 0 18px", borderRadius: 999, background: "rgba(14,14,16,.78)", border: "1px solid rgba(255,255,255,.12)", boxShadow: "0 10px 30px rgba(0,0,0,.25)", fontFamily: SANS, fontSize: f.portrait ? 30 : 24, fontWeight: 600, letterSpacing: "-0.01em", color: "#f5f5f7", whiteSpace: "nowrap" }}>
      <BrandMark brand={BRAND} height={f.portrait ? 24 : 19} color="#f5f5f7" font={SANS} />
      <span style={{ width: 1, height: f.portrait ? 30 : 24, background: "rgba(255,255,255,.22)" }} />
      {S.strip}
    </div>
  </div>
) : null);

/* ------------------------------ the film ------------------------------ */

const FilmFrame: React.FC<{ t: number; f: Frame }> = ({ t, f }) => {
  const cam = camera(t, f);
  // Light floods out of the email as everything is gathered into it.
  // It starts once the last conversation has been gathered in (the farthest arrive ~1 s after the cue).
  const floodAt = cue(3, "company") + sec(1.0);
  const email = toScreen(f, cam, X.email, 0);
  const far = Math.max(...[[0, 0], [f.W, 0], [0, f.H], [f.W, f.H]].map(([x, y]) => Math.hypot(x - email.x, y - email.y))) * 1.05;
  const flood = easeInOut((t - floodAt) / sec(0.7));
  // Sized past the farthest corner so no corner is left dark while the ease settles.
  const radius = flood * far * 1.3;
  // The email sinks into the crowd when it is lost, and comes back sharp when it is gathered.
  const lostAt = cue(2, "lost");
  const sink = sp(t, lostAt - 18, 1.2, 1) * (1 - sp(t, cue(3, "company") - 10, 1.8, 1));
  // Under the big "hundreds" type the email steps back so the two never fight.
  const crowdLine = start(1) + V19_SENTENCE_STARTS[1][0];
  const underType = sp(t, crowdLine - 10, 1.8, 1) * (1 - sp(t, start(1) + (V19_SENTENCE_STARTS[1][1] ?? V19_SCENE_FRAMES[1]) - 6, 1.8, 1));
  // The iris into the end card.
  const irisAt = start(9) - sec(0.2);
  const irisMax = Math.hypot(f.W, f.H) / 2 + 20;
  const iris = easeInOut((t - irisAt) / sec(0.6)) * irisMax;
  const covered = flood >= 1;
  return (
    <>
      <AbsoluteFill style={{ background: NIGHT }} />
      {radius > 0 ? <div style={{ position: "absolute", left: email.x - radius, top: email.y - radius, width: radius * 2, height: radius * 2, borderRadius: "50%", background: PAPER }} /> : null}
      {covered ? <AbsoluteFill style={{ background: PAPER }} /> : null}
      <AbsoluteFill style={{ background: `radial-gradient(60% 60% at 50% 42%, rgba(255,255,255,${0.7 * clamp01((t - floodAt - sec(0.7)) / sec(0.5))}), rgba(255,255,255,0) 70%)` }} />
      <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformOrigin: "0 0", transform: `translate(${f.focus.x - cam.x * cam.z}px, ${f.focus.y - cam.y * cam.z}px) scale(${cam.z})` }}>
        <Field t={t} cam={cam} />
        <Beam t={t} from={X.email} to={X.task} y={0} at={cue(4, "task") - 16} />
        <Beam t={t} from={X.task} to={X.agent} y={0} at={start(5) - 8} />
        <Beam t={t} from={X.agent} to={X.approval} y={0} at={start(6) - 8} />
        <Beam t={t} from={X.approval} to={X.receipt} y={0} at={cue(7, "receipt") - 26} />
        <Lanes t={t} />
        {covered ? null : <ItemCard t={t} light={0} fade={(1 - 0.55 * sink) * (1 - 0.7 * underType) * (1 - clamp01((radius / cam.z - 420) / 300))} blur={3.5 * sink + 2 * underType} />}
        {radius > 0 ? <ItemCard t={t} light={1} fade={1} blur={0} reveal={covered ? undefined : radius / cam.z} label={covered} /> : null}
        <RecordCard t={t} />
        <WorkerCard t={t} />
        <DecisionCard t={t} />
        <ProofCard t={t} />
        <LearningCard t={t} />
      </div>
      <Caption t={t} f={f} light={covered ? 1 : clamp01((radius - Math.hypot(f.W / 2 - email.x, f.captionTop + 25 - email.y) + 120) / 240)} />
      {iris > 0 ? (
        <AbsoluteFill style={{ clipPath: `circle(${iris.toFixed(1)}px at 50% 50%)` }}>
          <End t={t} f={f} />
        </AbsoluteFill>
      ) : null}
      <Strip f={f} opacity={1 - clamp01(iris / irisMax)} />
    </>
  );
};

export const CompanyOSV19: React.FC = () => {
  const t = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const f = frameOf(width, height);
  return (
    <AbsoluteFill style={{ background: NIGHT, overflow: "hidden" }}>
      {VOICEOVER ? <Audio src={VOICEOVER} /> : null}
      {MUSIC ? <Audio src={MUSIC} volume={0.5} /> : null}
      <FilmFrame t={t} f={f} />
      <Sfx at={cue(1, "hundreds") - 20} src="whoosh" volume={0.18} />
      <Sfx at={cue(3, "company") - 14} src="swarm" volume={0.22} />
      <Sfx at={cue(3, "company") + sec(1.0)} src="chime" volume={0.25} />
      <Sfx at={cue(4, "task") - 6} src="pop" volume={0.25} />
      <Sfx at={cue(4, "owner") - 4} src="click" volume={0.25} />
      <Sfx at={cue(4, "date") - 4} src="click" volume={0.25} />
      <Sfx at={start(5) + 6} src="pop" volume={0.22} />
      <Sfx at={start(6) + 6} src="pop" volume={0.22} />
      <Sfx at={cue(6, "decide") + sec(0.4)} src="click" volume={0.5} />
      <Sfx at={cue(6, "decide") + sec(0.4) + 4} src="chime" volume={0.28} />
      <Sfx at={cue(7, "receipt") - 12} src="pop" volume={0.22} />
      <Sfx at={cue(7, "remembers") - 8} src="pop" volume={0.22} />
      <Sfx at={cue(8, "every") - 16} src="whoosh" volume={0.2} />
    </AbsoluteFill>
  );
};

/** Sentence bounds, exported for the template's music cues. */
export { V19_SENTENCE_ENDS };

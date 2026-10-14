import React from "react";
import { AbsoluteFill, Audio, Img, staticFile, useCurrentFrame } from "remotion";
import { audioSrc, filmInput } from "../../films/input";
import { clamp01, easeInOut, easeOut, GEIST, lerp, spring01 } from "../kit";
import { BEATS, beatSeconds, DEFAULT_INPUT, durationSeconds, type MomentCutInput, type Post, type Reaction } from "./schedule";

/**
 * Moment cut: a relatable moment told in product UI and reactions, cut on the beat.
 * Vertical 1080x1920, everything inside Instagram's safe zone (top 14%, bottom 35%).
 * Cards float with a little depth and settle with a spring; captions are big and
 * blunt; the world flips dark when the limit hits; the payoff lands on the drop.
 */

const given = filmInput("take-moment-cut") as { take?: Partial<MomentCutInput>; motionBlur?: number };
const I: MomentCutInput = {
  ...DEFAULT_INPUT,
  ...(given.take ?? {}),
  app: { ...DEFAULT_INPUT.app, ...(given.take?.app ?? {}) },
  meter: { ...DEFAULT_INPUT.meter, ...(given.take?.meter ?? {}) },
  rival: { ...DEFAULT_INPUT.rival, ...(given.take?.rival ?? {}) },
  payoff: { ...DEFAULT_INPUT.payoff, ...(given.take?.payoff ?? {}) },
  outro: { ...DEFAULT_INPUT.outro, ...(given.take?.outro ?? {}) },
  colors: { ...DEFAULT_INPUT.colors, ...(given.take?.colors ?? {}) },
};
const B = beatSeconds(I.bpm);
const at = (beat: number) => beat * B;
export const MOMENT_CUT_SUBFRAMES = Math.max(1, Math.round(given.motionBlur ?? 1));
export const MOMENT_CUT_FPS = 60 * MOMENT_CUT_SUBFRAMES;
export const MOMENT_CUT_DURATION = Math.round(durationSeconds(I.bpm) * MOMENT_CUT_FPS);
const SOUNDTRACK = audioSrc("soundtrack", "takes/moment-cut/soundtrack.wav");

const LIGHT = "#efeff1";
const DARK = "#1c1c1e";
const INK = "#1d1d1f";
const GREY = "#8e8e93";
const { accent: BLUE, alarm: RED, good: GREEN } = I.colors;
const CX = 540;
const src = (image: string) => (/^https?:\/\//.test(image) ? image : staticFile(image));
const win = (t: number, from: number, to: number) => t >= at(from) && t < at(to);
/** A spring from 0 to 1 starting at `beat` (seconds based). */
const pop = (t: number, beat: number, freq = 3.2, damping = 0.62) => spring01(t - at(beat), { freq, damping });

/* ------------------------------ pieces ------------------------------ */

const AppIcon: React.FC<{ glyph: string; color: string; icon: string | null; size: number; dark?: boolean }> = ({ glyph, color, icon, size, dark }) => (
  <div style={{ width: size, height: size, borderRadius: size * 0.24, background: icon ? "#fff" : color, boxShadow: `0 ${size * 0.08}px ${size * 0.22}px rgba(0,0,0,${dark ? 0.5 : 0.18}), inset 0 0 0 1px rgba(255,255,255,.15)`, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flex: "none" }}>
    {icon ? <Img src={src(icon)} style={{ width: "100%", height: "100%", objectFit: "contain", padding: size * 0.14, boxSizing: "border-box" }} /> : <span style={{ fontSize: size * 0.56, color: "#fff", fontWeight: 700, lineHeight: 1 }}>{glyph}</span>}
  </div>
);

const Card: React.FC<{ children: React.ReactNode; style?: React.CSSProperties; tint?: string }> = ({ children, style, tint = "#ffffff" }) => (
  <div style={{ background: tint, borderRadius: 34, padding: "34px 40px", boxShadow: "0 2px 4px rgba(0,0,0,.05), 0 26px 70px rgba(0,0,0,.16)", fontFamily: GEIST, color: INK, ...style }}>{children}</div>
);

/** A reaction: the customer's image, or one of our drawn stickers. */
const ReactionShot: React.FC<{ reaction: Reaction; size: number; t: number; from: number }> = ({ reaction, size, t, from }) => {
  const k = pop(t, from, 3.4, 0.55);
  const wobble = Math.sin((t - at(from)) * 9) * 3 * Math.exp(-(t - at(from)) * 3);
  return (
    <div style={{ width: size, height: size * 0.82, borderRadius: 40, overflow: "hidden", boxShadow: "0 30px 80px rgba(0,0,0,.35)", transform: `scale(${lerp(0.4, 1, k)}) rotate(${lerp(-10, -2, k) + wobble}deg)`, opacity: clamp01(k * 3) }}>
      {reaction.image ? <Img src={src(reaction.image)} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <Sticker kind={reaction.sticker} t={t - at(from)} />}
    </div>
  );
};

/** Drawn reaction stickers: a face on a soft backdrop, with a little motion. */
const Sticker: React.FC<{ kind: Reaction["sticker"]; t: number }> = ({ kind, t }) => {
  const bg = kind === "despair" ? ["#2b4a7a", "#16243d"] : kind === "cheer" ? ["#ffd36b", "#ff9a3d"] : ["#d9d4cc", "#a89f93"];
  const tear = (t * 1.6) % 1;
  return (
    <svg viewBox="0 0 400 328" width="100%" height="100%">
      <defs><linearGradient id={`g-${kind}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={bg[0]} /><stop offset="1" stopColor={bg[1]} /></linearGradient></defs>
      <rect width="400" height="328" fill={`url(#g-${kind})`} />
      <circle cx="200" cy="170" r="112" fill="#ffd9a8" stroke="#1d1d1f" strokeWidth="6" />
      {kind === "stare" ? (
        <g stroke="#1d1d1f" strokeWidth="8" strokeLinecap="round" fill="none">
          <line x1="150" y1="150" x2="178" y2="150" /><line x1="222" y1="150" x2="250" y2="150" />
          <line x1="168" y1="215" x2="232" y2="215" />
          <path d={`M 290 ${110 + tear * 30} q 10 18 0 26 q -10 -8 0 -26`} fill="#8fd3ff" stroke="#1d1d1f" strokeWidth="4" />
        </g>
      ) : kind === "despair" ? (
        <g stroke="#1d1d1f" strokeWidth="7" strokeLinecap="round" fill="none">
          <path d="M 140 140 q 20 -14 40 0" /><path d="M 220 140 q 20 -14 40 0" />
          <ellipse cx="200" cy="222" rx="30" ry="36" fill="#1d1d1f" />
          <path d={`M 160 ${160 + tear * 60} v 20`} stroke="#8fd3ff" strokeWidth="10" /><path d={`M 240 ${160 + ((tear + 0.5) % 1) * 60} v 20`} stroke="#8fd3ff" strokeWidth="10" />
        </g>
      ) : (
        <g stroke="#1d1d1f" strokeWidth="7" strokeLinecap="round" fill="none">
          <path d="M 145 150 q 18 -22 36 0" /><path d="M 219 150 q 18 -22 36 0" />
          <path d="M 150 200 q 50 60 100 0 z" fill="#1d1d1f" />
        </g>
      )}
    </svg>
  );
};

const MeterRow: React.FC<{ label: string; note: string; resets: string; fill: number; alarm: number }> = ({ label, note, resets, fill, alarm }) => (
  <div style={{ marginTop: 26 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
      <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em" }}>{label}</div>
      <div style={{ fontSize: 26, color: alarm > 0.5 ? RED : GREY, fontVariantNumeric: "tabular-nums" }}>{note}</div>
    </div>
    <div style={{ fontSize: 22, color: GREY, marginTop: 4 }}>{resets}</div>
    <div style={{ height: 12, borderRadius: 6, background: "rgba(0,0,0,.08)", marginTop: 14, overflow: "hidden" }}>
      <div style={{ width: `${fill * 100}%`, height: "100%", borderRadius: 6, background: alarm > 0.5 ? RED : BLUE }} />
    </div>
  </div>
);

const Caption: React.FC<{ text: string; t: number; beat: number; y: number; color: string }> = ({ text, t, beat, y, color }) => {
  const k = pop(t, beat, 3.6, 0.7);
  return (
    <div style={{ position: "absolute", left: 80, right: 80, top: y, textAlign: "center", fontFamily: GEIST, fontSize: 76, fontWeight: 700, letterSpacing: "-0.045em", color, opacity: clamp01(k * 2), transform: `translateY(${(1 - k) * 40}px) scale(${lerp(0.9, 1, k)})` }}>{text}</div>
  );
};

const PostCard: React.FC<{ post: Post; style?: React.CSSProperties }> = ({ post, style }) => (
  <Card style={{ width: 860, padding: "36px 40px 30px", ...style }}>
    <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
      <div style={{ width: 70, height: 70, borderRadius: 35, background: "#e3e3e8", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 700 }}>{post.initials}</div>
      <div style={{ flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 30, fontWeight: 700 }}>{post.name}<span style={{ width: 22, height: 22, borderRadius: 11, background: BLUE, display: "inline-block" }} /></div>
        <div style={{ fontSize: 24, color: GREY }}>{post.handle}</div>
      </div>
      <div style={{ fontSize: 34, color: GREY, letterSpacing: 2 }}>···</div>
    </div>
    <div style={{ fontSize: 36, lineHeight: 1.35, marginTop: 24, whiteSpace: "pre-wrap", fontFamily: post.text.includes("\n") ? "'SF Mono', Menlo, monospace" : GEIST }}>{post.text}</div>
    <div style={{ fontSize: 22, color: GREY, marginTop: 22 }}>{post.time}</div>
    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18, paddingTop: 18, borderTop: "1px solid rgba(0,0,0,.08)", fontSize: 24, color: GREY }}>
      {["Replies", "Reposts", "Likes", "Views"].map((label, i) => <span key={label}><b style={{ color: INK }}>{post.stats[i]}</b> {label}</span>)}
    </div>
  </Card>
);

const CounterCard: React.FC<{ n: number; expires: string; lit: number }> = ({ n, expires, lit }) => (
  <Card style={{ width: 840, padding: "28px 36px" }} tint={`rgba(${lerp(255, 222, lit)},${lerp(255, 247, lit)},${lerp(255, 228, lit)},1)`}>
    <div style={{ display: "flex", gap: 28, fontSize: 26, fontWeight: 600 }}>
      <span>{I.payoff.available} <span style={{ fontVariantNumeric: "tabular-nums" }}>{n}</span></span>
      <span style={{ color: GREY, fontWeight: 500 }}>{I.payoff.history}</span>
    </div>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 20 }}>
      <div>
        <div style={{ fontSize: 30, fontWeight: 600 }}>{I.payoff.item}</div>
        <div style={{ fontSize: 22, color: GREY, marginTop: 4 }}>{expires}</div>
      </div>
      <div style={{ padding: "12px 24px", borderRadius: 999, background: "rgba(0,0,0,.06)", fontSize: 24, fontWeight: 600 }}>{I.payoff.action}</div>
    </div>
  </Card>
);

/* ------------------------------ the film ------------------------------ */

export const MomentCut: React.FC = () => {
  const t = useCurrentFrame() / MOMENT_CUT_FPS;
  const dark = win(t, BEATS.full, BEATS.rival) ? 1 : 0;
  const bg = dark ? DARK : LIGHT;

  // Act 1: the app and its limits.
  const actA = win(t, BEATS.icon, BEATS.reactA);
  const iconIn = pop(t, BEATS.icon, 3.8, 0.55);
  const iconUp = easeInOut((t - at(BEATS.card - 0.15)) / (B * 0.7));
  const cardIn = pop(t, BEATS.card, 3.2, 0.7);
  const fill = easeInOut((t - at(BEATS.fillFrom)) / (at(BEATS.full) - at(BEATS.fillFrom)));
  const full = t >= at(BEATS.full) ? 1 : 0;
  const hit = t >= at(BEATS.full) ? Math.exp(-(t - at(BEATS.full)) * 7) : 0;

  // Act 2: the other app is no better.
  const actB = win(t, BEATS.rival, BEATS.post1);
  const rivalIn = pop(t, BEATS.rival, 3.8, 0.55);
  const rivalUp = easeInOut((t - at(BEATS.cardB - 0.15)) / (B * 0.7));
  const cardBIn = pop(t, BEATS.cardB, 3.2, 0.7);

  // Act 3: people ask; Act 4: the payoff.
  const postsOn = win(t, BEATS.post1, BEATS.drop);
  const payoffOn = t >= at(BEATS.drop);
  const stampIn = pop(t, BEATS.drop, 3.4, 0.5);
  const countIndex = BEATS.counts.filter((beat) => t >= at(beat)).length - 1;
  const endIn = easeOut((t - at(BEATS.end)) / (B * 1.2));
  const flash = t >= at(BEATS.drop) ? Math.exp(-(t - at(BEATS.drop)) * 9) : 0;

  return (
    <AbsoluteFill style={{ background: bg, overflow: "hidden", fontFamily: GEIST }}>
      {SOUNDTRACK ? <Audio src={SOUNDTRACK} /> : null}

      {actA ? (
        <>
          <div style={{ position: "absolute", left: CX, top: lerp(760, 420, iconUp), transform: `translate(-50%, -50%) scale(${lerp(0.3, 1, iconIn) * lerp(1.9, 1, iconUp)}) rotate(${(1 - iconIn) * -14}deg)`, opacity: clamp01(iconIn * 3) }}>
            <AppIcon glyph={I.app.glyph} color={I.app.color} icon={I.app.icon} size={200} dark={dark > 0} />
          </div>
          {t >= at(BEATS.card - 0.2) ? (
            <div style={{ position: "absolute", left: CX, top: 800, transform: `translate(-50%, -50%) perspective(1600px) rotateX(${(1 - cardIn) * 24}deg) scale(${lerp(0.8, 1, cardIn) * (1 + hit * 0.04)}) translateX(${Math.sin(t * 60) * hit * 14}px)`, opacity: clamp01(cardIn * 2.5) }}>
              <div style={{ fontSize: 26, color: dark ? "#8e8e93" : GREY, marginBottom: 14, marginLeft: 8 }}>{I.meter.title}</div>
              <Card style={{ width: 860 }} tint={full ? "#f6d4d4" : "#ffffff"}>
                {I.meter.rows.slice(0, 3).map((row, i) => {
                  const value = full ? 1 : lerp(row.from, 1, fill * 0.97);
                  return <MeterRow key={i} label={row.label} resets={row.resets} note={full ? I.meter.full : `${Math.round(value * 100)}% ${I.meter.used}`} fill={value} alarm={full} />;
                })}
              </Card>
            </div>
          ) : null}
          {t >= at(BEATS.laterA) ? <Caption text={I.laterA} t={t} beat={BEATS.laterA} y={1060} color={full ? "#f2a3a3" : RED} /> : null}
        </>
      ) : null}

      {win(t, BEATS.reactA, BEATS.rival) ? (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingBottom: 400 }}>
          <ReactionShot reaction={I.reactionA} size={680} t={t} from={BEATS.reactA} />
        </AbsoluteFill>
      ) : null}

      {actB ? (
        <>
          <div style={{ position: "absolute", left: CX, top: lerp(760, 360, rivalUp), transform: `translate(-50%, -50%) scale(${lerp(0.3, 1, rivalIn) * lerp(1.9, 1, rivalUp)}) rotate(${(1 - rivalIn) * 14}deg)`, opacity: clamp01(rivalIn * 3) }}>
            <AppIcon glyph={I.rival.glyph} color={I.rival.color} icon={I.rival.icon} size={180} />
          </div>
          {t >= at(BEATS.cardB - 0.2) ? (
            <div style={{ position: "absolute", left: CX, top: 590, transform: `translate(-50%, -50%) perspective(1600px) rotateX(${(1 - cardBIn) * 24}deg) scale(${lerp(0.8, 1, cardBIn)})`, opacity: clamp01(cardBIn * 2.5) }}>
              <div style={{ fontSize: 26, color: GREY, marginBottom: 14, marginLeft: 8 }}>{I.rival.title}</div>
              <Card style={{ width: 860 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                  <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em" }}>{I.rival.row}</div>
                  <div style={{ fontSize: 26, color: GREY }}>{I.rival.remaining}</div>
                </div>
                <div style={{ fontSize: 22, color: GREY, marginTop: 4 }}>{I.rival.resets}</div>
                <div style={{ height: 12, borderRadius: 6, background: "rgba(47,107,255,.15)", marginTop: 14 }} />
              </Card>
            </div>
          ) : null}
          {t >= at(BEATS.laterB) ? <Caption text={I.laterB} t={t} beat={BEATS.laterB} y={712} color={RED} /> : null}
          {t >= at(BEATS.reactB) ? (
            <div style={{ position: "absolute", left: CX, top: 1022, transform: "translate(-50%, -50%)" }}>
              <ReactionShot reaction={I.reactionB} size={480} t={t} from={BEATS.reactB} />
            </div>
          ) : null}
        </>
      ) : null}

      {postsOn ? I.posts.slice(0, 2).map((post, i) => {
        const beat = i === 0 ? BEATS.post1 : BEATS.post2;
        if (t < at(beat)) return null;
        const k = pop(t, beat, 3, 0.66);
        const pushed = i === 0 ? easeInOut((t - at(BEATS.post2)) / (B * 0.6)) : 0;
        return (
          <div key={i} style={{ position: "absolute", left: CX, top: 760, transform: `translate(-50%, -50%) translate(${(1 - k) * 700 - pushed * 60}px, ${-pushed * 60}px) rotate(${lerp(8, i ? 3 : -3, k)}deg) scale(${1 - pushed * 0.08})`, opacity: 1 - pushed * 0.55, zIndex: i }}>
            <PostCard post={post} />
          </div>
        );
      }) : null}

      {payoffOn ? (
        <>
          {/* The counters stack: each new card slides in below and the stack rises. */}
          <div style={{ position: "absolute", left: CX, top: 900 - endIn * 120, transform: `scale(${1 - endIn * 0.18})` }}>
            {BEATS.counts.map((beat, i) => {
              if (t < at(beat)) return null;
              const k = pop(t, beat, 3.4, 0.7);
              const offset = (i - countIndex) * 190;
              return (
                <div key={i} style={{ position: "absolute", left: 0, top: offset, transform: `translate(-50%, -50%) translateY(${(1 - k) * 220}px) scale(${lerp(0.9, 1, k) * (i === countIndex ? 1 : 0.94)})`, opacity: clamp01(k * 2) * (i === countIndex ? 1 : i === countIndex - 1 ? 0.5 : 0) }}>
                  <CounterCard n={I.payoff.counts[i] ?? 0} expires={I.payoff.expires[i] ?? ""} lit={i === countIndex ? 1 : 0} />
                </div>
              );
            })}
          </div>
          {/* The payoff word slams in on the drop and settles above the stack. */}
          <div style={{ position: "absolute", left: CX, top: lerp(700, 470, easeInOut((t - at(BEATS.drop + 1)) / (B * 1.2))) - endIn * 120, transform: `translate(-50%, -50%) scale(${lerp(2.2, 1, stampIn)}) rotate(${(1 - stampIn) * -6}deg)`, opacity: clamp01(stampIn * 3) * (1 - endIn * 0.2) }}>
            <div style={{ padding: "18px 56px", borderRadius: 28, background: GREEN, color: "#fff", fontSize: 120, fontWeight: 800, letterSpacing: "-0.05em", boxShadow: `0 30px 80px ${GREEN}66` }}>{I.payoff.word}</div>
          </div>
          <AbsoluteFill style={{ background: "#fff", opacity: flash * 0.8 }} />
          {t >= at(BEATS.end) ? (
            <div style={{ position: "absolute", left: 80, right: 80, top: 1030, display: "flex", flexDirection: "column", alignItems: "center", gap: 26, opacity: endIn, transform: `translateY(${(1 - endIn) * 40}px)` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
                <AppIcon glyph={I.outro.glyph ?? I.app.glyph} color={I.outro.color ?? I.app.color} icon={I.outro.icon !== undefined ? I.outro.icon : I.app.icon} size={96} />
                <div style={{ fontSize: 64, fontWeight: 700, letterSpacing: "-0.04em", color: INK }}>{I.outro.name ?? I.app.name}</div>
              </div>
              <div style={{ fontSize: 40, fontWeight: 500, color: GREY, letterSpacing: "-0.02em", textAlign: "center" }}>{I.outro.line}</div>
            </div>
          ) : null}
        </>
      ) : null}

      {/* A white hit on the dark flip. */}
      <AbsoluteFill style={{ background: "#fff", opacity: hit * 0.35, pointerEvents: "none" }} />
    </AbsoluteFill>
  );
};

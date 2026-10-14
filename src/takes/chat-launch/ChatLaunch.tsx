import React from "react";
import { AbsoluteFill, Audio, Img, staticFile, useCurrentFrame } from "remotion";
import { audioSrc, filmInput } from "../../films/input";
import { SERIF } from "../../films/v3/kit";
import { Camera, clamp01, cursorAt, easeInOut, easeOut, GEIST, lerp, Pointer, Rise, spring01, springs, type CamKey, type CursorKey } from "../kit";
import { BEATS, beatSeconds, DEFAULT_INPUT, durationSeconds, requestKeystrokes, type ChatLaunchInput } from "./schedule";

/**
 * Chat launch: a 15 s product film in one continuous take. Every scene is made
 * out of the previous one: the typed message becomes the bubble, the send
 * button becomes the wok, a lime flood carries the cards and shrinks back into
 * the bubble, the order button grows into the page. 2D, warm white, black UI,
 * one lime accent, Geist; a serif only for the product name.
 */

const given = filmInput("take-chat-launch") as { take?: Partial<ChatLaunchInput>; motionBlur?: number };
const I: ChatLaunchInput = {
  ...DEFAULT_INPUT,
  ...(given.take ?? {}),
  product: { ...DEFAULT_INPUT.product, ...(given.take?.product ?? {}) },
  thinking: { ...DEFAULT_INPUT.thinking, ...(given.take?.thinking ?? {}) },
  reply: { ...DEFAULT_INPUT.reply, ...(given.take?.reply ?? {}) },
  outro: { ...DEFAULT_INPUT.outro, ...(given.take?.outro ?? {}) },
  colors: { ...DEFAULT_INPUT.colors, ...(given.take?.colors ?? {}) },
};
const B = beatSeconds(I.bpm);
const at = (beat: number) => beat * B;
/** Rendered at 60 fps x subframes; the pipeline blends each group of subframes into one 60 fps frame (motion blur). */
export const CHAT_LAUNCH_SUBFRAMES = Math.max(1, Math.round(given.motionBlur ?? 1));
export const CHAT_LAUNCH_FPS = 60 * CHAT_LAUNCH_SUBFRAMES;
export const CHAT_LAUNCH_DURATION = Math.round(durationSeconds(I.bpm) * CHAT_LAUNCH_FPS);
const SOUNDTRACK = audioSrc("soundtrack", "takes/chat-launch/soundtrack.wav");

const CANVAS = "#f5f5f2";
const INK = "#0e0e10";
const { accent: LIME, warm: ORANGE, send: BLUE } = I.colors;
const src = (image: string) => (/^https?:\/\//.test(image) ? image : staticFile(image));

/* ------------------------------ world layout ------------------------------ */

const SX = 746, SY = 90, SW = 428, SH = 900, SR = 47, BEZEL = 11;
const COMPOSER = { x: SX + 14, y: SY + SH - 18 - 116, w: SW - 28, h: 116 };
const SEND = { x: COMPOSER.x + COMPOSER.w - 14 - 40, y: COMPOSER.y + COMPOSER.h - 14 - 40, d: 40 };
const BUBBLE = { x: SX + SW - 14 - 318, y: SY + 104, w: 318, h: 3 * 23 + 26, r: 22 };
const WOK = { x: 960, y: 520, r: 92 };
const CARD = { w: 330, h: 440, pitch: 364 };
const CHAT_CARD = { x: SX + 14, y: BUBBLE.y + BUBBLE.h + 18, w: 300, h: 112 };
const REPLY = { x: SX + 18, y: CHAT_CARD.y + CHAT_CARD.h + 22, w: 372 };
const PILLS = { y: REPLY.y + 150, h: 46 };
const ORDER = { x: SX + 18, y: PILLS.y, w: 148, h: PILLS.h };

/* ------------------------------ camera ------------------------------ */

const orderCenter = { x: ORDER.x + ORDER.w / 2, y: ORDER.y + ORDER.h / 2 };
const CAMERA: CamKey[] = [
  [0, 3.0, 960, COMPOSER.y + COMPOSER.h / 2 - 6],
  [at(BEATS.send) - 0.05, 3.22, 960, COMPOSER.y + COMPOSER.h / 2 - 6],
  [at(BEATS.pullEnd), 1.02, 960, 540],
  [at(BEATS.shrink), 1.07, 960, 530],
  [at(BEATS.flyTo) + 0.2, 1.14, 960, 470],
  [at(BEATS.grow), 1.16, 960, 470],
  [at(BEATS.grown), 1.75, orderCenter.x + 60, orderCenter.y],
];

/* ------------------------------ helpers ------------------------------ */

const rect = (r: { x: number; y: number; w: number; h: number }) => ({ left: r.x, top: r.y, width: r.w, height: r.h });
const lerpRect = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, k: number) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) });
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mixColor = (a: string, b: string, k: number) => `rgb(${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * clamp01(k))).join(",")})`;
const KEYS = requestKeystrokes(I);

/* ------------------------------ phone ------------------------------ */

const StatusBar: React.FC = () => (
  <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 50, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 34px", fontFamily: GEIST, fontSize: 16, fontWeight: 600, color: INK }}>
    <span>9:41</span>
    <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
      <svg width="18" height="11" viewBox="0 0 18 11">{[0, 1, 2, 3].map((i) => <rect key={i} x={i * 4.6} y={8 - i * 2.6} width="3.2" height={3 + i * 2.6} rx="1" fill={INK} />)}</svg>
      <svg width="16" height="12" viewBox="0 0 16 12"><path d="M8 11.2 L10.4 8.6 A3.4 3.4 0 0 0 5.6 8.6 Z M8 3 A8.6 8.6 0 0 1 14.2 5.6 L12.8 7 A6.6 6.6 0 0 0 3.2 7 L1.8 5.6 A8.6 8.6 0 0 1 8 3 Z" fill={INK} /></svg>
      <svg width="26" height="12" viewBox="0 0 26 12"><rect x="0.5" y="0.5" width="22" height="11" rx="3.2" fill="none" stroke={INK} strokeOpacity={0.4} /><rect x="2.2" y="2.2" width="17" height="7.6" rx="1.8" fill={INK} /><rect x="23.6" y="4" width="1.6" height="4" rx="0.8" fill={INK} fillOpacity={0.4} /></svg>
    </span>
  </div>
);

const Phone: React.FC<{ t: number; children: React.ReactNode }> = ({ t, children }) => {
  const grow = spring01(t - at(BEATS.send) - 0.08, { freq: 2.4, damping: 0.86 });
  const b = BEZEL * grow;
  return (
    <>
      <div style={{ position: "absolute", left: SX - b, top: SY - b, width: SW + 2 * b, height: SH + 2 * b, borderRadius: SR + b, background: INK, boxShadow: grow > 0.01 ? `0 ${30 * grow}px ${70 * grow}px rgba(20,18,12,${0.18 * grow})` : undefined }} />
      <div style={{ position: "absolute", ...rect({ x: SX, y: SY, w: SW, h: SH }), borderRadius: SR, background: "#fff", overflow: "hidden" }}>
        <StatusBar />
        <div style={{ position: "absolute", left: 0, right: 0, top: 50, height: 40, display: "grid", placeItems: "center", fontFamily: GEIST, fontSize: 17, fontWeight: 600, color: INK }}>{I.product.name}</div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 92, height: 1, background: "#efede8" }} />
        <div style={{ position: "absolute", left: -SX, top: -SY }}>{children}</div>
      </div>
    </>
  );
};

/* ------------------------------ ask: composer, glow, message ------------------------------ */

const Glow: React.FC<{ t: number }> = ({ t }) => {
  const fade = 1 - easeInOut((t - at(BEATS.send)) / 0.35);
  if (fade <= 0) return null;
  const angle = (t * 90) % 360;
  return <div style={{ position: "absolute", ...rect({ x: COMPOSER.x - 10, y: COMPOSER.y - 10, w: COMPOSER.w + 20, h: COMPOSER.h + 20 }), borderRadius: 36, background: `conic-gradient(from ${angle}deg, #ff7ac6, #ff9a3c, ${LIME}, #43d9f5, #8b5cf6, #ff7ac6)`, filter: "blur(16px)", opacity: 0.85 * fade }} />;
};

/** The typed message: a composer that becomes the lime bubble when sent. */
const Message: React.FC<{ t: number }> = ({ t }) => {
  const k = spring01(t - at(BEATS.send), { freq: 1.6, damping: 0.9 });
  const fill = easeOut((t - at(BEATS.send)) / 0.32);
  const box = lerpRect(COMPOSER, BUBBLE, k);
  // Hidden only once the flood has grown over it (0.2 s into the flood), until the flood shrinks back into it.
  const hideAtShrink = t >= at(BEATS.drop) + 0.2 && t < at(BEATS.shrink) + 0.42;
  if (hideAtShrink) return null;
  const typed = KEYS.map((line) => line.filter((kt) => kt <= t).length);
  const caretLine = typed.findIndex((n, i) => n < I.request[i].length);
  const sent = t >= at(BEATS.send);
  const ripple = Math.hypot(box.w, box.h) * fill * 1.05;
  const origin = { x: lerp(SEND.x + SEND.d / 2 - COMPOSER.x, BUBBLE.w - 20, k), y: lerp(SEND.y + SEND.d / 2 - COMPOSER.y, BUBBLE.h - 20, k) };
  return (
    <div style={{ position: "absolute", ...rect(box), borderRadius: lerp(26, BUBBLE.r, k), background: "#fff", border: sent ? undefined : "1px solid #e8e6df", overflow: "hidden", boxShadow: sent ? undefined : "0 8px 26px rgba(20,18,12,.08)" }}>
      {sent ? <div style={{ position: "absolute", left: origin.x - ripple, top: origin.y - ripple, width: ripple * 2, height: ripple * 2, borderRadius: ripple, background: LIME }} /> : null}
      <div style={{ position: "absolute", left: lerp(18, 16, k), top: lerp(20, 13, k), fontFamily: GEIST, fontSize: lerp(18, 17, k), lineHeight: `${lerp(24, 23, k)}px`, color: INK, whiteSpace: "pre" }}>
        {I.request.map((line, i) => (
          <div key={i}>
            {sent ? line : line.slice(0, typed[i])}
            {!sent && i === caretLine ? <span style={{ display: "inline-block", width: 2, height: 20, marginLeft: 1, verticalAlign: "-4px", background: BLUE, opacity: Math.floor(t * 3) % 2 === 0 || typed[i] > 0 ? 1 : 0 }} /> : null}
          </div>
        ))}
      </div>
    </div>
  );
};

/** The composer left behind after sending: empty, with a placeholder. */
const EmptyComposer: React.FC<{ t: number }> = ({ t }) => {
  const k = easeOut((t - at(BEATS.send) - 0.25) / 0.3);
  if (k <= 0) return null;
  return (
    <div style={{ position: "absolute", ...rect({ x: COMPOSER.x, y: COMPOSER.y + 58, w: COMPOSER.w, h: 58 }), borderRadius: 29, border: "1px solid #e8e6df", background: "#fff", transform: `scale(${0.96 + 0.04 * k})`, opacity: k, fontFamily: GEIST, fontSize: 17, color: "#a3a19a", display: "flex", alignItems: "center", paddingLeft: 20 }}>Ask anything</div>
  );
};

/* ------------------------------ think: send button -> wok ------------------------------ */

const INGREDIENTS = [LIME, ORANGE, "#e8413c", "#3fb36b", "#ffd23f", "#ffffff"];

const Think: React.FC<{ t: number }> = ({ t }) => {
  if (t >= at(BEATS.drop) + 0.4) return null;
  const k = spring01(t - at(BEATS.wokFrom), { freq: 2.0, damping: 0.86 });
  const cx = lerp(SEND.x + SEND.d / 2, WOK.x, k);
  const cy = lerp(SEND.y + SEND.d / 2, WOK.y, k);
  const r = lerp(SEND.d / 2, WOK.r, k);
  // The colour turns in the first frames of the morph, so it never sits on the muddy RGB midpoint.
  const color = mixColor(BLUE, I.thinking.object === "wok" ? ORANGE : INK, clamp01(k * 3.5));
  const tilt = BEATS.tosses.reduce((a, beat) => a + 7 * Math.sin(Math.max(0, t - at(beat)) * 14) * Math.exp(-Math.max(0, t - at(beat)) * 6) * (t >= at(beat) ? 1 : 0), 0);
  const label = easeOut((t - at(BEATS.wokTo)) / 0.3);
  const shimmer = ((t * 0.9) % 1.6) - 0.3;
  return (
    <>
      <svg style={{ position: "absolute", left: cx - 220, top: cy - 260, overflow: "visible" }} width={440} height={400}>
        <g transform={`translate(220 260) rotate(${tilt})`}>
          {I.thinking.object === "wok" ? (
            <>
              {/* the round button opens into a bowl: its top half is cut away as it grows */}
              <clipPath id="bowl"><rect x={-r - 2} y={-r * (1 - k)} width={2 * r + 4} height={2 * r} /></clipPath>
              <circle r={r} fill={color} clipPath="url(#bowl)" />
              <rect x={r - 4} y={-8 * k} width={120 * k} height={10 * k} rx={5} fill={color} />
              {k < 0.4 ? <path d={`M${-6} ${3} L0 ${-5} L${6} ${3}`} stroke="#fff" strokeWidth={2.4} fill="none" strokeLinecap="round" opacity={1 - k * 2.5} /> : null}
            </>
          ) : (
            <circle r={r * 0.34} fill={color} />
          )}
          {INGREDIENTS.map((c, i) => {
            if (I.thinking.object === "orbit") {
              const a = t * 2.4 + (i / INGREDIENTS.length) * Math.PI * 2;
              const pulse = BEATS.tosses.reduce((acc, beat) => acc + (t >= at(beat) ? Math.exp(-(t - at(beat)) * 5) * 26 : 0), 0);
              return <circle key={i} cx={Math.cos(a) * (r * 0.8 + pulse) * k} cy={Math.sin(a) * (r * 0.8 + pulse) * k} r={11 * k} fill={c} stroke={c === "#ffffff" ? "#d8d6cf" : undefined} />;
            }
            // Each toss throws the six ingredients on a parabola and catches them.
            let y = -r * 0.25, x = (i - 2.5) * 22;
            for (const beat of BEATS.tosses) {
              const u = (t - at(beat)) / (B * 0.92);
              if (u >= 0 && u <= 1) {
                y += -4 * (110 + (i % 3) * 22) * u * (1 - u);
                x += Math.sin(i * 2.1 + beat) * 30 * u * (1 - u) * 4;
              }
            }
            return <rect key={i} x={x - 9} y={y - 9} width={18} height={18} rx={i % 2 ? 9 : 5} fill={c} stroke={c === "#ffffff" ? "#d8d6cf" : undefined} opacity={clamp01(k * 2 - 1)} transform={`rotate(${(t * 220 + i * 60) % 360} ${x} ${y})`} />;
          })}
        </g>
      </svg>
      <div style={{ position: "absolute", left: WOK.x - 200, top: WOK.y + WOK.r + 34, width: 400, textAlign: "center", fontFamily: GEIST, fontSize: 19, fontWeight: 500, opacity: label, backgroundImage: `linear-gradient(90deg, #8e8c85 ${shimmer * 100 - 20}%, ${INK} ${shimmer * 100}%, #8e8c85 ${shimmer * 100 + 20}%)`, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{I.thinking.label}</div>
    </>
  );
};

/* ------------------------------ drop: flood and cards ------------------------------ */

/** The lime flood: out of the wok on the drop, back into the user's bubble on the shrink. */
const Flood: React.FC<{ t: number }> = ({ t }) => {
  const out = easeInOut((t - at(BEATS.drop)) / 0.35);
  if (out <= 0) return null;
  const back = spring01(t - at(BEATS.shrink), { freq: 2.1, damping: 0.92 });
  if (back >= 0.999) return null;
  const R = lerp(WOK.r, 1500, out);
  const cover = { x: WOK.x - R, y: WOK.y - R, w: 2 * R, h: 2 * R };
  const box = back > 0 ? lerpRect({ x: -400, y: -300, w: 2720, h: 1680 }, BUBBLE, back) : cover;
  const radius = back > 0 ? lerp(0, BUBBLE.r, back) : R;
  return (
    <div style={{ position: "absolute", ...rect(box), borderRadius: radius, background: LIME, overflow: "hidden" }}>
      {/* the flood carries the bubble's words back into the bubble */}
      {back > 0 ? (
        <div style={{ position: "absolute", left: 16, top: 13, fontFamily: GEIST, fontSize: 17, lineHeight: "23px", color: INK, whiteSpace: "pre", opacity: clamp01(back * 1.6 - 0.4), transform: `translate(${(1 - back) * (box.w / 2 - 150)}px, ${(1 - back) * (box.h / 2 - 40)}px)` }}>
          {I.request.map((line, i) => <div key={i}>{line}</div>)}
        </div>
      ) : null}
    </div>
  );
};

const strip = I.cards.map((_, i) => i);
const startCenter = I.chosen + 3 <= I.cards.length - 1 ? I.chosen + 3 : Math.max(0, I.chosen - 3);

const CardFace: React.FC<{ card: (typeof I.cards)[number]; k: number; lifted?: number }> = ({ card, k }) => {
  // k = 0: tall card (330x440); k = 1: compact chat card (300x112).
  const photo = { x: lerp(0, 8, k), y: lerp(0, 8, k), w: lerp(CARD.w, 96, k), h: lerp(250, 96, k), r: lerp(0, 16, k) };
  const textX = lerp(24, 118, k);
  return (
    <>
      <div style={{ position: "absolute", ...rect(photo), borderRadius: photo.r, overflow: "hidden", background: "#2a2a2e" }}>
        <Img src={src(card.image)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </div>
      <div style={{ position: "absolute", left: textX, top: lerp(270, 14, k), right: 16, fontFamily: GEIST, fontSize: lerp(27, 18, k), fontWeight: 600, color: "#fff", letterSpacing: "-0.01em", whiteSpace: "nowrap" }}>{card.name}</div>
      <div style={{ position: "absolute", left: textX, top: lerp(310, 42, k), right: 16, fontFamily: GEIST, fontSize: lerp(17, 13.5, k), color: "#a1a1a8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{card.description}</div>
      <div style={{ position: "absolute", left: textX, right: lerp(24, 14, k), top: lerp(390, 72, k), display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: GEIST }}>
        <span style={{ fontSize: lerp(23, 16, k), fontWeight: 600, color: "#fff" }}>{card.price}</span>
        {card.rating ? <span style={{ fontSize: lerp(18, 13, k), fontWeight: 600, color: LIME }}>★ {card.rating}</span> : null}
      </div>
    </>
  );
};

const Cards: React.FC<{ t: number }> = ({ t }) => {
  if (t < at(BEATS.drop)) return null;
  const center = springs(t, startCenter, [{ at: at(BEATS.slideFrom), to: I.chosen }], { freq: 1.1, damping: 0.92 });
  const back = spring01(t - at(BEATS.shrink), { freq: 2.3, damping: 0.9 });
  const fly = spring01(t - at(BEATS.shrink) - 0.05, { freq: 1.7, damping: 0.86 });
  const lift = spring01(t - at(BEATS.lift), { freq: 2.6, damping: 0.62 });
  return (
    <>
      {strip.map((i) => {
        const chosen = i === I.chosen;
        const pop = spring01(t - at(BEATS.drop) - 0.08 - Math.abs(i - startCenter) * 0.045, { freq: 2.4, damping: 0.72 });
        const x = 960 + (i - center) * CARD.pitch;
        const y = 540 - (chosen ? 26 * lift : 0);
        const big = { x: lerp(960, x, pop) - (CARD.w / 2) * pop, y: lerp(540, y, pop) - (CARD.h / 2) * pop, w: CARD.w * pop, h: CARD.h * pop };
        if (chosen) {
          const box = lerpRect(big, CHAT_CARD, fly);
          return (
            <div key={i} style={{ position: "absolute", ...rect(box), borderRadius: lerp(28, 20, fly), background: INK, overflow: "hidden", boxShadow: `0 ${16 + 20 * lift * (1 - fly)}px ${40 + 30 * lift * (1 - fly)}px rgba(0,0,0,${0.22 + 0.12 * lift * (1 - fly)})`, zIndex: 3 }}>
              <div style={{ position: "absolute", left: 0, top: 0, width: lerp(CARD.w, CHAT_CARD.w, fly), height: lerp(CARD.h, CHAT_CARD.h, fly), transformOrigin: "0 0", transform: `scale(${box.w / lerp(CARD.w, CHAT_CARD.w, fly)})` }}>
                <CardFace card={I.cards[i]} k={fly} />
              </div>
            </div>
          );
        }
        const s = pop * (1 - back);
        if (s <= 0.001) return null;
        return (
          <div key={i} style={{ position: "absolute", left: lerp(960, x, s) - (CARD.w / 2) * s, top: lerp(540, y, s) - (CARD.h / 2) * s, width: CARD.w, height: CARD.h, transformOrigin: "0 0", transform: `scale(${s})`, borderRadius: 28, background: INK, overflow: "hidden", boxShadow: "0 16px 40px rgba(0,0,0,.2)" }}>
            <CardFace card={I.cards[i]} k={0} />
          </div>
        );
      })}
      {lift > 0.01 && fly < 0.3 ? (() => {
        const p = spring01(t - at(BEATS.lift) - 0.05, { freq: 3, damping: 0.6 }) * (1 - clamp01(fly * 4));
        return <div style={{ position: "absolute", left: 960 - 80, top: 540 - CARD.h / 2 - 26 * lift - 62, width: 160, height: 42, borderRadius: 21, background: INK, color: LIME, fontFamily: GEIST, fontSize: 18, fontWeight: 600, display: "grid", placeItems: "center", transform: `scale(${p})`, zIndex: 4 }}>{I.bestMatch}</div>;
      })() : null}
    </>
  );
};

/* ------------------------------ chat: reply and actions ------------------------------ */

const Reply: React.FC<{ t: number }> = ({ t }) => {
  if (t < at(BEATS.found)) return null;
  const pill = (delay: number) => spring01(t - at(BEATS.pills) - delay, { freq: 2.8, damping: 0.66 });
  return (
    <>
      <div style={{ position: "absolute", left: REPLY.x, top: REPLY.y, width: REPLY.w, fontFamily: GEIST, fontSize: 17, lineHeight: "24px", color: INK }}>
        <Rise text={I.reply.found} t={t} at={at(BEATS.found)} stagger={0.025} />
      </div>
      <div style={{ position: "absolute", left: REPLY.x, top: REPLY.y + 90, width: REPLY.w, fontFamily: GEIST, fontSize: 17, lineHeight: "24px", color: INK, fontWeight: 500 }}>
        <Rise text={I.reply.ask} t={t} at={at(BEATS.ask)} stagger={0.03} />
      </div>
      <div style={{ position: "absolute", left: ORDER.x + ORDER.w + 12, top: PILLS.y, height: PILLS.h, padding: "0 20px", borderRadius: PILLS.h / 2, border: `1.5px solid ${INK}`, display: "grid", placeItems: "center", fontFamily: GEIST, fontSize: 16, fontWeight: 600, color: INK, transform: `scale(${pill(B * 0.25)})` }}>{I.reply.secondary}</div>
    </>
  );
};

/** The order button: pops in, is clicked, spins, confirms, then grows into the whole page. */
const OrderButton: React.FC<{ t: number }> = ({ t }) => {
  if (t < at(BEATS.pills)) return null;
  const pop = spring01(t - at(BEATS.pills), { freq: 2.8, damping: 0.66 });
  const press = clamp01(1 - Math.abs(t - at(BEATS.click)) / 0.09);
  const grow = easeInOut((t - at(BEATS.grow)) / (at(BEATS.grown) - at(BEATS.grow)));
  const full = { x: -300, y: -400, w: 2520, h: 1880 };
  const box = lerpRect(ORDER, full, grow);
  const spinning = t >= at(BEATS.click) && t < at(BEATS.ordered);
  const done = t >= at(BEATS.ordered);
  const labelSize = lerp(16, 56, easeInOut((t - at(BEATS.grow)) / (at(BEATS.grown) - at(BEATS.grow) + 0.2)));
  const out = easeInOut((t - at(BEATS.labelOut)) / 0.32);
  const swap = easeOut((t - at(BEATS.ordered)) / 0.22);
  return (
    <div style={{ position: "absolute", ...rect(box), borderRadius: box.h / 2, background: INK, transform: `scale(${pop * (1 - press * 0.06)})`, transformOrigin: "50% 50%", display: "grid", placeItems: "center", overflow: "hidden", zIndex: 6 }}>
      <div style={{ overflow: "hidden", padding: "0.1em 0" }}>
        <div style={{ fontFamily: GEIST, fontSize: labelSize, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: labelSize * 0.35, transform: `translateY(${-out * 130}%)` }}>
          {spinning ? (
            <svg width={20} height={20} viewBox="0 0 20 20"><circle cx="10" cy="10" r="7" stroke="rgba(255,255,255,.25)" strokeWidth={2.6} fill="none" /><circle cx="10" cy="10" r="7" stroke="#fff" strokeWidth={2.6} fill="none" strokeLinecap="round" strokeDasharray="14 60" transform={`rotate(${(t - at(BEATS.click)) * 540} 10 10)`} /></svg>
          ) : done ? (
            <>
              <svg width={labelSize * 1.05} height={labelSize * 1.05} viewBox="0 0 20 20"><path d="M4 10.5 L8.3 14.5 L16 6" stroke={LIME} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - swap} /></svg>
              <span style={{ display: "inline-block", transform: `translateY(${(1 - swap) * 40}%)`, opacity: swap }}>{I.reply.done}</span>
            </>
          ) : I.reply.primary}
        </div>
      </div>
    </div>
  );
};

/* ------------------------------ outro (screen space) ------------------------------ */

const ROUTE = [[640, 760], [760, 700], [820, 610], [960, 580], [1060, 500], [1180, 470], [1250, 390]];
const routeLengths = ROUTE.slice(1).map((p, i) => Math.hypot(p[0] - ROUTE[i][0], p[1] - ROUTE[i][1]));
const routeTotal = routeLengths.reduce((a, b) => a + b, 0);
function routePoint(u: number): [number, number] {
  let left = routeTotal * clamp01(u);
  for (let i = 0; i < routeLengths.length; i += 1) {
    if (left <= routeLengths[i]) { const k = left / routeLengths[i]; return [lerp(ROUTE[i][0], ROUTE[i + 1][0], k), lerp(ROUTE[i][1], ROUTE[i + 1][1], k)]; }
    left -= routeLengths[i];
  }
  return ROUTE[ROUTE.length - 1] as [number, number];
}

const Outro: React.FC<{ t: number }> = ({ t }) => {
  if (t < at(BEATS.labelOut) + 0.3) return null;
  const draw = easeInOut((t - at(BEATS.routeFrom)) / (B * 0.9));
  const ride = easeInOut((t - at(BEATS.routeFrom) - B * 0.4) / (at(BEATS.routeTo) - at(BEATS.routeFrom) - B * 0.4));
  const routeOut = easeInOut((t - at(BEATS.mark)) / 0.35);
  const markK = spring01(t - at(BEATS.mark), { freq: 2.2, damping: 0.8 });
  const pinPop = spring01(t - at(BEATS.routeFrom) - B * 0.3, { freq: 2.8, damping: 0.62 });
  const end = ROUTE[ROUTE.length - 1];
  const wordW = I.product.name.length * 58 + 40;
  const markTarget = { x: 960 - (wordW + 110) / 2 + 46, y: 560 };
  const markX = lerp(end[0], markTarget.x, markK), markY = lerp(end[1] - 34, markTarget.y, markK);
  const wipe = easeInOut((t - at(BEATS.wordmark)) / 0.5);
  const d = ROUTE.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ");
  const [dx, dy] = routePoint(ride);
  const initial = I.product.name.trim().charAt(0).toUpperCase();
  return (
    <AbsoluteFill style={{ background: INK }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 440, textAlign: "center", fontFamily: GEIST, fontSize: 92, fontWeight: 600, letterSpacing: "-0.03em", color: "#fff" }}>
        <Rise text={I.outro.line1} t={t} at={at(BEATS.line1)} exitAt={at(BEATS.line2) - 0.3} style={{ justifyContent: "center" }} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 440, textAlign: "center", fontFamily: GEIST, fontSize: 92, fontWeight: 600, letterSpacing: "-0.03em", color: "#fff" }}>
        <Rise text={I.outro.line2} t={t} at={at(BEATS.line2)} exitAt={at(BEATS.routeFrom) - 0.3} style={{ justifyContent: "center" }} />
      </div>
      {t >= at(BEATS.routeFrom) ? (
        <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
          <path d={d} stroke="#3a3a40" strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - draw} opacity={1 - routeOut} />
          <path d={d} stroke={LIME} strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - ride} opacity={1 - routeOut} />
          {ride < 1 ? <circle cx={dx} cy={dy} r={11} fill={LIME} /> : null}
          {/* the pin: a circle over a point; the point retracts as the pin becomes the mark */}
          <g transform={`translate(${markX} ${markY}) scale(${pinPop * lerp(1, 1.35, markK)})`}>
            <circle r={26} fill={LIME} />
            <path d={`M -15 18 L 15 18 L 0 ${lerp(44, 18, markK)} Z`} fill={LIME} />
          </g>
        </svg>
      ) : null}
      {markK > 0.02 ? (
        <div style={{ position: "absolute", left: markX - 34, top: markY - 38, width: 68, height: 68, display: "grid", placeItems: "center", fontFamily: SERIF, fontSize: 48, color: INK, opacity: clamp01(markK * 2 - 0.6) }}>
          {I.product.mark ? <Img src={src(I.product.mark)} style={{ width: 52, height: 52, objectFit: "contain" }} /> : initial}
        </div>
      ) : null}
      {wipe > 0 ? (
        <div style={{ position: "absolute", left: markTarget.x + 52, top: 470, height: 200, width: wordW + 40, overflow: "hidden" }}>
          <div style={{ transform: `translateX(${(wipe - 1) * (wordW + 60)}px)` }}>
            <div style={{ fontFamily: GEIST, fontSize: 24, color: "#8e8c85", letterSpacing: "0.02em", marginTop: 6 }}>{I.outro.madeWith}</div>
            <div style={{ fontFamily: SERIF, fontSize: 118, lineHeight: 1, color: "#fff", marginTop: 2 }}>{I.product.name}</div>
          </div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/* ------------------------------ the film ------------------------------ */

const CURSOR: CursorKey[] = [
  { t: at(BEATS.pills) - 0.4, x: 1330, y: 900 },
  { t: at(BEATS.click) - 0.12, x: orderCenter.x + 14, y: orderCenter.y + 6 },
  { t: at(BEATS.click), x: orderCenter.x + 14, y: orderCenter.y + 6, click: true },
  { t: at(BEATS.grow) + 0.1, x: orderCenter.x + 30, y: orderCenter.y + 20 },
  { t: at(BEATS.grow) + 0.7, x: 1420, y: 980 },
];

const Frame: React.FC = () => {
  const t = useCurrentFrame() / CHAT_LAUNCH_FPS;
  const cursor = cursorAt(t, CURSOR);
  const cursorOn = t > at(BEATS.pills) - 0.4 && t < at(BEATS.grow) + 0.7;
  return (
    <AbsoluteFill style={{ background: CANVAS }}>
      {t < at(BEATS.labelOut) + 0.4 ? (
        <Camera t={t} keys={CAMERA} width={1920} height={1080}>
          <Glow t={t} />
          <Phone t={t}>
            <Message t={t} />
            <EmptyComposer t={t} />
            <Reply t={t} />
          </Phone>
          <Think t={t} />
          <Flood t={t} />
          <Cards t={t} />
          <OrderButton t={t} />
          {cursorOn ? <Pointer x={cursor.x} y={cursor.y} press={cursor.press} size={24} /> : null}
        </Camera>
      ) : null}
      <Outro t={t} />
    </AbsoluteFill>
  );
};

export const ChatLaunch: React.FC = () => (
  <AbsoluteFill style={{ background: CANVAS }}>
    {SOUNDTRACK ? <Audio src={SOUNDTRACK} /> : null}
    <Frame />
  </AbsoluteFill>
);

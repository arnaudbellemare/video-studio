import React from "react";
import { AbsoluteFill, Audio, Sequence, useCurrentFrame } from "remotion";
import { Bell, Bot, Calendar, Check, ChartColumn, Clock, CornerDownLeft, CreditCard, Dumbbell, FileSearch, Globe, Heart, Layers, Link2, Mail, MessageCircle, Package, PenLine, Phone, PiggyBank, Receipt, Repeat, ShieldCheck, Sparkles, Store, Target, TrendingUp, Users, Wallet, Zap, type LucideIcon } from "lucide-react";
import { BrandMark } from "../../brand/BrandMark";
import { ProductShot } from "../../brand/ProductShot";
import { audioSrc } from "../input";
import { SANS, SERIF } from "../v3/kit";
import { HorizonGlow } from "../v5/acts";
import { GMONO } from "../v5/kit";
import { Sfx } from "../v16/kit";
import { clamp01, easeInOut, keystrokes, lerp, Pointer, spring01, springs } from "../../takes/kit";
import type { V18IconName } from "./defaults";
import { LAPTOP, Laptop3D, SCREEN, screenPoint, type Cam } from "./Laptop";
import { CodeCaption, LineObject } from "./LineArt";
import { S } from "./slots";
import { V18_SCENES, v18Anchor, type V18SceneId } from "./story";
import { V18_DURATION_FRAMES, V18_FPS, V18_SCENE_FRAMES, V18_SCENE_STARTS, V18_SENTENCE_ENDS, V18_SENTENCE_STARTS } from "./timeline";
import { V18_WORDS, wordAt as wordAtRaw, type Word } from "./words";

/**
 * Version XVIII, "Keynote": Company OS introduced the way the best launch films do
 * it, one visual language per chapter: an Apple cold open in big type, an OpenAI
 * "Introducing" with a glowing composer, a Vercel-precise system diagram and deploy
 * log, Shopify Editions-style cards, a ChatGPT answer that streams with sources, an
 * Apple product hero for the one click that matters, and an Anthropic paper page for
 * memory. Every transition changes shape; nothing fades through black. 60 fps.
 */

export { V18_DURATION_FRAMES, V18_FPS };
type P = { t: number; index: number; dur: number };
const FPS = V18_FPS;
const sec = (s: number) => s * FPS;
const at = (index: number, match: string) => wordAtRaw(index, match, v18Anchor);
const sp = (t: number, from: number, freq = 2.1, damping = 0.84) => spring01((t - from) / FPS, { freq, damping });

const INK = "#1d1d1f";
/** The accent: the customer's colour when set, else the film's own clay. */
const CLAY = S.accent ?? "#c96f4a";
const CLAY_LIST = [1, 3, 5].map((i) => parseInt(CLAY.slice(i, i + 2), 16)) as [number, number, number];
/** The accent as "r,g,b" for rgba(). */
const CLAY_RGB = CLAY_LIST.join(",");
/** The pale tint behind accent chips (the film's own blush when there is no custom accent). */
const CLAY_TINT = S.accent ? `rgb(${CLAY_LIST.map((v) => Math.round(v + (255 - v) * 0.92)).join(",")})` : "#fbf3ee";
const VOICEOVER = audioSrc("voiceover", "company-os-v18/voiceover.wav");
const MUSIC = audioSrc("music", "company-os-v18/music.wav");

/** The icons a node, request or card can take by name. */
const ICONS: Record<V18IconName, LucideIcon> = {
  target: Target, users: Users, bot: Bot, shield: ShieldCheck, calendar: Calendar, mail: Mail, message: MessageCircle, phone: Phone, file: FileSearch, pen: PenLine, link: Link2,
  wallet: Wallet, card: CreditCard, chart: ChartColumn, piggy: PiggyBank, dumbbell: Dumbbell, sparkles: Sparkles, layers: Layers, zap: Zap, globe: Globe, package: Package,
  clock: Clock, receipt: Receipt, heart: Heart, store: Store, bell: Bell, repeat: Repeat, trend: TrendingUp,
};
const iconOf = (name: V18IconName | undefined, fallback: LucideIcon): LucideIcon => (name ? ICONS[name] : fallback);
/** The customer's brand. With no logo the film keeps its own wordmark: the accent mark and the name in serif. */
const BRAND = { name: S.brand, logo: S.logo, accent: S.accent };

/* ------------------------------ type ------------------------------ */

/** Words rise out of a mask line on the frame each is spoken, settling from dim to full. */
const Line: React.FC<{ words: Word[]; t: number; size: number; color: string; dim?: string; weight?: number; serif?: boolean; align?: "left" | "center"; tracking?: string; lineHeight?: number; width?: number }> = ({ words, t, size, color, dim, weight = 600, serif, align = "left", tracking = "-0.035em", lineHeight = 1.08, width }) => (
  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: align === "center" ? "center" : "flex-start", columnGap: `${size * 0.26}px`, width, fontFamily: serif ? SERIF : SANS, fontSize: size, fontWeight: serif ? 400 : weight, letterSpacing: serif ? "-0.01em" : tracking, lineHeight }}>
    {words.map((word, i) => {
      const k = sp(t, word.at - 3, 2.4, 0.86);
      const settle = clamp01((t - word.at) / sec(0.35));
      return (
        <span key={i} style={{ display: "inline-block", overflow: "hidden", paddingBottom: size * 0.12, marginBottom: -size * 0.12 }}>
          <span style={{ display: "inline-block", transformOrigin: "0% 100%", transform: `translateY(${(1 - k) * 105}%) rotate(${(1 - k) * 6}deg)`, color: dim && settle < 1 ? mix(dim, color, settle) : color }}>{word.text}</span>
        </span>
      );
    })}
  </div>
);

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a: string, b: string, k: number) => `rgb(${hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * k)).join(",")})`;

/** The horizon glow: the film's own sunrise, or the same glow in the customer's accent. */
const Horizon: React.FC<{ rise: number; strength: number }> = ({ rise, strength }) => {
  if (!S.accent) return <HorizonGlow rise={rise} strength={strength} />;
  const light = `rgb(${CLAY_LIST.map((v) => Math.round(v + (255 - v) * 0.55)).join(",")})`;
  return (
    <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
      <defs>
        <radialGradient id="v18-hz" cx="50%" cy="0%" r="75%">
          <stop offset="0" stopColor={light} stopOpacity={0.95 * strength} />
          <stop offset="0.14" stopColor={CLAY} stopOpacity={0.75 * strength} />
          <stop offset="0.38" stopColor={mix("#557fa3", CLAY, 0.5)} stopOpacity={0.4 * strength} />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <filter id="v18-hz-blur"><feGaussianBlur stdDeviation="20" /></filter>
      </defs>
      <rect width="1920" height="1080" fill="#050607" />
      <ellipse cx="960" cy={1540 - rise} rx="1560" ry="640" fill="url(#v18-hz)" filter="url(#v18-hz-blur)" />
      <ellipse cx="960" cy={1552 - rise} rx="1560" ry="640" fill="#050607" />
    </svg>
  );
};

/* ------------------------------ 1. open (Apple) ------------------------------ */

function Open({ t, index }: P) {
  const [s1, s2] = V18_WORDS[index];
  const lift = s2 ? sp(t, s2[0].at - 8, 1.6, 0.9) : 0;
  return (
    <>
      <Horizon rise={spring01(t / FPS / 2.5, { freq: 0.5, damping: 1 }) * 70} strength={0.45 + 0.25 * lift} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 430 - lift * 80, opacity: 1 - lift * 0.62 }}>
        <Line words={s1} t={t} size={92} color="#f5f5f7" align="center" />
      </div>
      {s2 ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: 470 + (1 - lift) * 30 }}>
          <Line words={s2} t={t} size={92} color="#f5f5f7" align="center" />
        </div>
      ) : null}
    </>
  );
}

/* ------------------------------ 2. introducing (OpenAI) ------------------------------ */

function Introducing({ t, index }: P) {
  const words = V18_WORDS[index][0];
  const name = at(index, "company");
  const intro = sp(t, (words[0]?.at ?? sec(0.3)) - 4);
  const mark = sp(t, name - 6, 2.4, 0.66);
  const word = sp(t, name - 2, 2.2, 0.86);
  // The composer rises as the name lands, then types its line at a human pace; the scene
  // holds (template HOLD) until the whole line has been on screen for over a second.
  const composerAt = name + sec(0.35);
  const composer = sp(t, composerAt, 1.8, 0.88);
  const angle = (t / FPS) * 70;
  const keys = keystrokes(S.composerPlaceholder, (composerAt + sec(0.35)) / FPS, 18, 3).map((seconds) => seconds * FPS);
  const typed = keys.filter((k) => k <= t).length;
  const ready = sp(t, keys[keys.length - 1] + 4, 2.6, 0.7);
  return (
    <>
      <AbsoluteFill style={{ background: "#fbfbfd" }} />
      <AbsoluteFill style={{ background: `radial-gradient(55% 45% at 50% 100%, rgba(${CLAY_RGB},.10), transparent 70%)` }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 300, textAlign: "center", fontFamily: SANS, fontSize: 34, fontWeight: 500, color: "#86868b", opacity: intro, transform: `translateY(${(1 - intro) * 20}px)` }}>{S.introducing}</div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 372, display: "flex", justifyContent: "center", alignItems: "center", gap: 34 }}>
        {BRAND.logo ? (
          <div style={{ overflow: "hidden", padding: "0 20px 18px" }}>
            <div style={{ transform: `translateY(${(1 - word) * 110}%)` }}><BrandMark brand={BRAND} height={150} color={INK} font={SERIF} weight={400} /></div>
          </div>
        ) : (
          <>
            <div style={{ width: 96, height: 96, borderRadius: 26, background: CLAY, transform: `rotate(${-8 - (1 - mark) * 70}deg) scale(${mark})` }} />
            <div style={{ overflow: "hidden", paddingBottom: 18 }}>
              <div style={{ fontFamily: SERIF, fontSize: 168, lineHeight: 1, color: INK, transform: `translateY(${(1 - word) * 110}%)` }}>{S.brand}</div>
            </div>
          </>
        )}
      </div>
      <div style={{ position: "absolute", left: 960 - 430, top: 690, width: 860, height: 78, opacity: Math.min(1, composer * 1.4), transform: `translateY(${(1 - composer) * 40}px)` }}>
        <div style={{ position: "absolute", inset: -8, borderRadius: 48, background: `conic-gradient(from ${angle}deg, #ff8fc7, #ffb36b, #d7f46a, #6ee0ff, #a58bff, #ff8fc7)`, filter: "blur(18px)", opacity: 0.55 }} />
        <div style={{ position: "absolute", inset: 0, borderRadius: 40, background: "#fff", border: "1px solid #e5e5ea", display: "flex", alignItems: "center", padding: "0 14px 0 30px", fontFamily: SANS, fontSize: 26, color: INK }}>
          <span style={{ flex: 1 }}>{S.composerPlaceholder.slice(0, typed)}<span style={{ display: "inline-block", width: 2, height: 30, marginLeft: 2, verticalAlign: "-6px", background: INK, opacity: Math.floor(t / 30) % 2 === 0 ? 1 : 0.15 }} /></span>
          <div style={{ width: 50, height: 50, borderRadius: 25, background: mix("#d9d9de", INK, ready), display: "grid", placeItems: "center", transform: `scale(${1 + 0.08 * Math.sin(Math.min(1, ready) * Math.PI)})` }}><CornerDownLeft size={22} color="#fff" /></div>
        </div>
      </div>
      <Sfx at={name - 4} src="chime" volume={0.3} />
    </>
  );
}

/* ------------------------------ 3. the system (Vercel) ------------------------------ */

const Grid: React.FC<{ spot?: string }> = ({ spot = "50% 45%" }) => (
  <>
    <AbsoluteFill style={{ background: "#000" }} />
    <AbsoluteFill style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.055) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.055) 1px, transparent 1px)", backgroundSize: "64px 64px", backgroundPosition: "32px 12px", WebkitMaskImage: `radial-gradient(60% 60% at ${spot}, #000 20%, transparent 75%)`, maskImage: `radial-gradient(60% 60% at ${spot}, #000 20%, transparent 75%)` }} />
  </>
);

const NODE_ICONS = [Target, Users, Bot, ShieldCheck];
const NODE_CUES = ["goals", "people", "agents", "rules"] as const;
const NODE_X = [384, 768, 1152, 1536];

function System({ t, index }: P) {
  const words = V18_WORDS[index][0];
  const lit = NODE_CUES.map((cue) => sp(t, at(index, cue) - 6, 2.4, 0.8));
  const record = sp(t, at(index, "rules") + sec(0.25), 1.8, 0.9);
  const flow = (t / FPS) * 90;
  return (
    <>
      <Grid />
      <div style={{ position: "absolute", left: 214, top: 150, width: 1560 }}>
        <Line words={words} t={t} size={50} color="#ededed" dim="#555555" tracking="-0.03em" />
      </div>
      <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
        <defs>
          <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="1" stopColor={CLAY} stopOpacity="0.9" />
          </linearGradient>
        </defs>
        {NODE_X.map((x, i) => (
          <g key={i}>
            <line x1={x} y1={610} x2={x} y2={790} stroke="#262626" strokeWidth={1.5} />
            <line x1={x} y1={610} x2={x} y2={610 + 180 * lit[i]} stroke="url(#beam)" strokeWidth={2} strokeDasharray="10 14" strokeDashoffset={-flow} opacity={lit[i]} />
          </g>
        ))}
      </svg>
      {NODE_X.map((x, i) => {
        const node = S.nodes[i] ?? { label: "", detail: "" };
        const Icon = iconOf(node.icon, NODE_ICONS[i]);
        const k = lit[i];
        return (
          <div key={i} style={{ position: "absolute", left: x - 170, top: 440, width: 340, height: 170, borderRadius: 22, background: "#0a0a0a", border: `1px solid ${mix("#262626", "#f5f5f5", k * 0.55)}`, boxShadow: k > 0.05 ? `0 0 ${40 * k}px rgba(255,255,255,${0.08 * k}), inset 0 1px 0 rgba(255,255,255,${0.08 * k})` : undefined, padding: "28px 30px", transform: `translateY(${(1 - sp(t, sec(0.15) + i * 5)) * 30}px)`, opacity: sp(t, sec(0.15) + i * 5) }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <Icon size={28} color={mix("#6e6e73", "#ffffff", k)} strokeWidth={1.8} />
              <span style={{ fontFamily: SANS, fontSize: 34, fontWeight: 600, color: mix("#8a8a8a", "#ffffff", k) }}>{node.label}</span>
            </div>
            <div style={{ marginTop: 22, fontFamily: GMONO, fontSize: 19, color: mix("#4a4a4a", "#a1a1a6", k) }}>{node.detail}</div>
          </div>
        );
      })}
      <div style={{ position: "absolute", left: 214, top: 790, width: 1492, height: 116, borderRadius: 22, border: `1px solid ${mix("#262626", "#bdbdbd", record)}`, background: "#0a0a0a", overflow: "hidden", opacity: sp(t, sec(0.3)) }}>
        <div style={{ position: "absolute", inset: 0, background: `linear-gradient(90deg, transparent ${(flow % 200) - 60}%, rgba(${CLAY_RGB},${0.28 * record}) ${(flow % 200) - 30}%, transparent ${flow % 200}%)` }} />
        <div style={{ position: "absolute", left: 32, top: 0, bottom: 0, display: "flex", alignItems: "center", gap: 16, fontFamily: GMONO, fontSize: 28, color: mix("#6e6e73", "#ffffff", record) }}>
          <span style={{ width: 12, height: 12, borderRadius: 6, background: record > 0.5 ? "#3ddc84" : "#3a3a3a", boxShadow: record > 0.5 ? "0 0 14px #3ddc84" : undefined }} />
          {S.record}
        </div>
      </div>
    </>
  );
}

/* ------------------------------ 4. requests (Vercel) ------------------------------ */

const REQUEST_ICONS = [Mail, Phone, MessageCircle];
/** Left: three incoming messages. Right: the task they become. */
const REQ = { x: 150, w: 600, h: 116, y0: 420, gap: 26 };
const TASK = { x: 1030, y: 410, w: 740, h: 420 };
/** Where each request's beam enters the task card (the "from" chips row). */
const beamEnd = (i: number) => ({ x: TASK.x, y: TASK.y + 190 + (i - 1) * 22 });
const reqY = (i: number) => REQ.y0 + i * (REQ.h + REQ.gap);

function Requests({ t, index }: P) {
  const words = V18_WORDS[index][0];
  const request = at(index, "request");
  const ownerAt = at(index, "owner");
  const dueAt = at(index, "deadline");
  // Each request is sent a beat apart from the cue word and lands 0.5 s later.
  const sendAt = (i: number) => request + i * 14;
  const landAt = (i: number) => sendAt(i) + sec(0.5);
  const card = sp(t, request + 6, 1.9, 0.86);
  const owner = sp(t, ownerAt - 4, 2.6, 0.66);
  const due = sp(t, dueAt - 4, 2.6, 0.66);
  const state = t >= dueAt ? 2 : t >= ownerAt ? 1 : 0;
  const statePop = sp(t, state === 2 ? dueAt : state === 1 ? ownerAt : 0, 3, 0.6);
  // A soft pulse around the task card each time a request lands.
  const glow = Math.max(0, ...[0, 1, 2].map((i) => { const d = (t - landAt(i)) / sec(0.5); return d >= 0 && d < 1 ? 1 - d : 0; }));
  return (
    <>
      <Grid spot="55% 58%" />
      <div style={{ position: "absolute", left: REQ.x, top: 170, width: 1640 }}>
        <Line words={words} t={t} size={54} color="#ededed" dim="#4a4a4a" tracking="-0.03em" />
      </div>

      {/* beams: a dim track draws from each message to the task, a bright pulse rides it */}
      <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
        <defs>
          <linearGradient id="pulse" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="0.7" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="1" stopColor={CLAY} stopOpacity="1" />
          </linearGradient>
        </defs>
        {[0, 1, 2].map((i) => {
          const from = { x: REQ.x + REQ.w, y: reqY(i) + REQ.h / 2 };
          const to = beamEnd(i);
          const d = `M${from.x} ${from.y} C ${from.x + 150} ${from.y}, ${to.x - 150} ${to.y}, ${to.x} ${to.y}`;
          const draw = easeInOut((t - sendAt(i)) / sec(0.5));
          const fade = clamp01((t - landAt(i)) / sec(0.35));
          return (
            <g key={i}>
              <path d={d} stroke="#2e2e2e" strokeWidth={1.5} fill="none" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - draw} />
              {draw > 0 && fade < 1 ? <path d={d} stroke="url(#pulse)" strokeWidth={3} fill="none" strokeLinecap="round" pathLength={1} strokeDasharray="0.16 2" strokeDashoffset={0.16 - draw * 1.16} opacity={1 - fade} /> : null}
              <circle cx={to.x} cy={to.y} r={4} fill="#ededed" opacity={draw >= 1 ? 1 - fade * 0.6 : 0} />
            </g>
          );
        })}
      </svg>

      {/* incoming messages */}
      {S.requests.map((item, i) => {
        const Icon = iconOf(item.icon, REQUEST_ICONS[i % REQUEST_ICONS.length]);
        const k = sp(t, 4 + i * 7, 1.9, 0.84);
        const sent = sp(t, sendAt(i), 2.4, 0.9);
        return (
          <div key={i} style={{ position: "absolute", left: REQ.x, top: reqY(i), width: REQ.w, height: REQ.h, borderRadius: 18, background: "#0b0b0b", border: `1px solid ${mix("#2a2a2a", "#1c1c1c", sent)}`, display: "flex", alignItems: "center", gap: 20, padding: "0 24px", opacity: clamp01(k * 1.4) * (1 - 0.45 * sent), transform: `translateX(${(1 - k) * -60}px)` }}>
            <div style={{ width: 54, height: 54, borderRadius: 14, background: "#161616", border: "1px solid #2a2a2a", display: "grid", placeItems: "center", flexShrink: 0 }}><Icon size={24} color="#d4d4d4" strokeWidth={1.8} /></div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
                <span style={{ fontFamily: SANS, fontSize: 24, fontWeight: 600, color: "#ededed" }}>{item.from}</span>
                <span style={{ fontFamily: GMONO, fontSize: 14, letterSpacing: "0.12em", color: "#6e6e73" }}>{item.kind.toUpperCase()}</span>
              </div>
              <div style={{ marginTop: 6, fontFamily: SANS, fontSize: 20, color: "#8a8a8a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.text}</div>
            </div>
            <div style={{ width: 30, height: 30, borderRadius: 15, border: "1px solid #3a3a3a", background: sent > 0.5 ? "#ededed" : "transparent", display: "grid", placeItems: "center", transform: `scale(${0.8 + 0.2 * sent})` }}>
              {sent > 0.5 ? <Check size={16} color="#000" strokeWidth={3} /> : null}
            </div>
          </div>
        );
      })}

      {/* the task */}
      <div style={{ position: "absolute", left: TASK.x, top: TASK.y, width: TASK.w, height: TASK.h, borderRadius: 26, background: "linear-gradient(180deg, #111 0%, #0a0a0a 100%)", border: "1px solid #2e2e2e", boxShadow: `0 40px 100px rgba(0,0,0,.7), 0 0 ${60 * glow}px rgba(${CLAY_RGB},${0.22 * glow}), inset 0 1px 0 rgba(255,255,255,.07)`, padding: "36px 42px", opacity: clamp01(card * 1.5), transform: `translateY(${(1 - card) * 40}px) scale(${0.95 + 0.05 * card})` }}>
        <div style={{ position: "absolute", left: 40, right: 40, top: -1, height: 1, background: "linear-gradient(90deg, transparent, rgba(255,255,255,.55), transparent)" }} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontFamily: GMONO, fontSize: 17, letterSpacing: "0.16em", color: "#8a8a8a" }}>{S.task.label}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 34, padding: "0 14px", borderRadius: 17, border: "1px solid #333", background: state === 2 ? "#ededed" : "#151515", color: state === 2 ? "#000" : "#d4d4d4", fontFamily: SANS, fontSize: 16, fontWeight: 600, transform: `scale(${0.92 + 0.08 * statePop})` }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: state === 2 ? "#000" : state === 1 ? "#ededed" : "#6e6e73" }} />
            {S.task.states[state]}
          </span>
        </div>
        <div style={{ overflow: "hidden", marginTop: 16, paddingBottom: 6 }}>
          <div style={{ fontFamily: SANS, fontSize: 46, fontWeight: 600, letterSpacing: "-0.03em", color: "#fff", transform: `translateY(${(1 - sp(t, request + 12, 2.2, 0.88)) * 110}%)` }}>{S.task.title}</div>
        </div>
        <div style={{ marginTop: 22, fontFamily: GMONO, fontSize: 14, letterSpacing: "0.16em", color: "#6e6e73" }}>{S.task.fromLabel}</div>
        <div style={{ marginTop: 12, display: "flex", gap: 10 }}>
          {S.requests.map((item, i) => {
            const Icon = iconOf(item.icon, REQUEST_ICONS[i % REQUEST_ICONS.length]);
            const k = sp(t, landAt(i) - 2, 3, 0.62);
            return (
              <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 40, padding: "0 14px", borderRadius: 12, background: "#161616", border: "1px solid #2e2e2e", fontFamily: SANS, fontSize: 18, color: "#d4d4d4", opacity: clamp01(k * 1.6), transform: `translateX(${(1 - k) * -24}px) scale(${0.85 + 0.15 * k})` }}>
                <Icon size={16} color="#a1a1a6" /> {item.from}
              </span>
            );
          })}
        </div>
        <div style={{ height: 1, background: "#222", margin: "28px 0 26px" }} />
        <div style={{ display: "flex", gap: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, height: 56, padding: "0 20px 0 8px", borderRadius: 28, background: "#161616", border: `1px solid ${mix("#2e2e2e", "#8a8a8a", owner)}`, fontFamily: SANS, fontSize: 22, color: "#ededed", opacity: 0.25 + 0.75 * owner, transform: `scale(${0.94 + 0.06 * owner})` }}>
            <span style={{ width: 40, height: 40, borderRadius: 20, background: owner > 0.02 ? "#ededed" : "#2a2a2a", color: "#000", display: "grid", placeItems: "center", fontSize: 15, fontWeight: 700 }}>{owner > 0.02 ? S.task.ownerInitials : ""}</span>
            {owner > 0.02 ? S.task.owner : S.task.unassigned}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, height: 56, padding: "0 20px", borderRadius: 28, background: "#161616", border: `1px solid ${mix("#2e2e2e", "#8a8a8a", due)}`, fontFamily: SANS, fontSize: 22, color: "#ededed", opacity: 0.25 + 0.75 * due, transform: `scale(${0.94 + 0.06 * due})` }}>
            <Calendar size={20} color={due > 0.02 ? CLAY : "#6e6e73"} /> {due > 0.02 ? S.task.due : S.task.noDue}
          </div>
        </div>
      </div>
      {S.calls.requests ? <CodeCaption prefix={S.calls.requests.prefix ?? ""} fn={S.calls.requests.fn} arg={S.calls.requests.arg} accent={CLAY_RGB} t={t} start={request - 10} markAt={landAt(0)} dark /> : null}
      {[0, 1, 2].map((i) => <Sfx key={i} at={landAt(i)} src="click" volume={0.16} />)}
      <Sfx at={ownerAt - 4} src="pop" volume={0.3} />
      <Sfx at={dueAt - 4} src="pop" volume={0.3} />
    </>
  );
}

/* ------------------------------ 5. agents (product cards at work) ------------------------------ */

const AGENT_ICONS = [FileSearch, PenLine, Link2];
const AGENT_CUES = ["read", "draft", "match"] as const;
const CARD_W = 540, CARD_H = 450, CARD_GAP = 36, CARD_TOP = 430;

/** A deterministic spinner: a ring with a gap, turning with the frame. */
const Spinner: React.FC<{ t: number; size?: number }> = ({ t, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" style={{ transform: `rotate(${(t / FPS) * 400}deg)` }}>
    <circle cx="10" cy="10" r="7.5" stroke="#d2d2d7" strokeWidth="2.5" fill="none" />
    <path d="M10 2.5 A7.5 7.5 0 0 1 17.5 10" stroke={INK} strokeWidth="2.5" fill="none" strokeLinecap="round" />
  </svg>
);

/** Queued, then working from the agent's cue, then done when its work finishes. */
const Status: React.FC<{ t: number; start: number; end: number }> = ({ t, start, end }) => {
  const state = t < start ? "queued" : t < end ? "working" : "done";
  const pop = sp(t, end, 3, 0.6);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, height: 34, padding: "0 14px", borderRadius: 17, background: state === "done" ? INK : "#f2f2f4", color: state === "done" ? "#fff" : "#6e6e73", fontFamily: SANS, fontSize: 16, fontWeight: 600, transform: state === "done" ? `scale(${0.9 + 0.1 * pop})` : undefined }}>
      {state === "working" ? <Spinner t={t} size={16} /> : state === "done" ? <Check size={16} color="#fff" strokeWidth={3} /> : <span style={{ width: 8, height: 8, borderRadius: 4, background: "#c7c7cc" }} />}
      {S.agentStatus[state]}
    </div>
  );
};

/** Read: the real email, its key phrases marked as the agent reads them, then the fields lift out. */
const ReadWork: React.FC<{ t: number; start: number }> = ({ t, start }) => {
  const E = S.agentWork.email;
  const markAt = (i: number) => start + sec(0.15) + i * sec(0.32);
  // Split the body around the marked phrases so each can be highlighted in turn.
  const pieces: { text: string; mark: number }[] = [];
  let rest = E.body;
  E.marks.forEach((phrase, i) => {
    const at = rest.toLowerCase().indexOf(phrase.toLowerCase());
    if (at < 0) return;
    pieces.push({ text: rest.slice(0, at), mark: -1 }, { text: rest.slice(at, at + phrase.length), mark: i });
    rest = rest.slice(at + phrase.length);
  });
  pieces.push({ text: rest, mark: -1 });
  return (
    <div style={{ height: 206 }}>
      <div style={{ borderRadius: 14, background: "#f7f7f9", border: "1px solid #ececf0", padding: "12px 16px 12px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ width: 28, height: 28, borderRadius: 14, background: INK, color: "#fff", display: "grid", placeItems: "center", fontFamily: SANS, fontSize: 11, fontWeight: 700 }}>{E.initials}</span>
          <span style={{ fontFamily: SANS, fontSize: 15, fontWeight: 600, color: INK }}>{E.from}</span>
        </div>
        <div style={{ marginTop: 6, fontFamily: SANS, fontSize: 16, fontWeight: 600, color: INK, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{E.subject}</div>
        <div style={{ marginTop: 3, fontFamily: SANS, fontSize: 14.5, lineHeight: 1.4, color: "#6e6e73", height: 41, overflow: "hidden" }}>
          {pieces.map((piece, i) => {
            if (piece.mark < 0) return <span key={i}>{piece.text}</span>;
            const k = easeInOut((t - markAt(piece.mark)) / sec(0.28));
            return <span key={i} style={{ color: k > 0.5 ? INK : undefined, fontWeight: k > 0.5 ? 600 : undefined, backgroundImage: `linear-gradient(rgba(${CLAY_RGB},.28), rgba(${CLAY_RGB},.28))`, backgroundRepeat: "no-repeat", backgroundSize: `${k * 100}% 100%`, borderRadius: 3 }}>{piece.text}</span>;
          })}
        </div>
        <div style={{ marginTop: 8, display: "inline-flex", alignItems: "center", gap: 6, height: 26, padding: "0 10px", borderRadius: 8, background: "#fff", border: "1px solid #e3e3e8", fontFamily: GMONO, fontSize: 12.5, color: "#3c3c43" }}>
          <FileSearch size={13} color="#8e8e93" /> {E.attachment}
        </div>
      </div>
      <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "nowrap" }}>
        {S.agentWork.fields.map((field, i) => {
          const k = sp(t, markAt(E.marks.length) + i * sec(0.2), 2.6, 0.72);
          return <span key={i} style={{ padding: "7px 12px", borderRadius: 10, border: "1px solid #e3e3e8", background: "#fff", fontFamily: GMONO, fontSize: 15, color: INK, whiteSpace: "nowrap", opacity: clamp01(k * 1.5), transform: `translateY(${(1 - k) * -22}px) scale(${0.85 + 0.15 * k})` }}>{field}</span>;
        })}
      </div>
    </div>
  );
};

/** Draft: the reply writes itself at a human rhythm, with a caret. */
const DraftWork: React.FC<{ t: number; start: number }> = ({ t, start }) => {
  const keys = keystrokes(S.agentWork.reply, (start + sec(0.15)) / FPS, 34, 11).map((s) => s * FPS);
  const typed = keys.filter((k) => k <= t).length;
  const typing = typed > 0 && typed < S.agentWork.reply.length;
  return (
    <div style={{ height: 206, borderRadius: 14, border: "1px solid #e3e3e8", background: "#fff", padding: "18px 20px", fontFamily: SANS, fontSize: 21, lineHeight: 1.45, color: INK }}>
      <div style={{ fontFamily: GMONO, fontSize: 13, letterSpacing: "0.1em", color: "#8e8e93", marginBottom: 8 }}>{S.agentWork.replyTo}</div>
      {S.agentWork.reply.slice(0, typed)}
      <span style={{ display: "inline-block", width: 2, height: 24, marginLeft: 1, verticalAlign: "-5px", background: INK, opacity: typing || Math.floor(t / 28) % 2 === 0 ? 1 : 0 }} />
    </div>
  );
};

/** Match: two records, a bracket draws between them, and a check lands where they meet. */
const MatchWork: React.FC<{ t: number; start: number }> = ({ t, start }) => {
  const [a, b] = S.agentWork.match;
  const draw = easeInOut((t - start - sec(0.35)) / sec(0.6));
  const check = sp(t, start + sec(0.95), 3, 0.6);
  const row = (item: { label: string; value: string }, i: number) => {
    const k = sp(t, start + i * sec(0.18), 2.4, 0.8);
    const lit = clamp01((t - start - sec(0.3) - i * sec(0.3)) / sec(0.2));
    return (
      <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: 64, padding: "0 20px", borderRadius: 14, background: "#f5f5f7", marginBottom: i === 0 ? 30 : 0, opacity: 0.35 + 0.65 * k, transform: `translateX(${(1 - k) * (i ? 30 : -30)}px)` }}>
        <span style={{ fontFamily: SANS, fontSize: 21, fontWeight: 600, color: INK }}>{item.label}</span>
        <span style={{ fontFamily: GMONO, fontSize: 20, color: INK, boxShadow: `inset 0 -${Math.round(3 * lit)}px 0 ${INK}` }}>{item.value}</span>
      </div>
    );
  };
  return (
    <div style={{ position: "relative", height: 206, paddingRight: 64 }}>
      {row(a, 0)}
      {row(b, 1)}
      <svg width="60" height="158" viewBox="0 0 60 158" style={{ position: "absolute", right: 0, top: 0 }}>
        <path d="M4 32 H30 V126 H4" stroke={INK} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - draw} />
      </svg>
      <div style={{ position: "absolute", right: 12, top: 61, width: 36, height: 36, borderRadius: 18, background: INK, display: "grid", placeItems: "center", transform: `scale(${check})` }}>
        <Check size={20} color="#fff" strokeWidth={3} />
      </div>
    </div>
  );
};

const WORK = [ReadWork, DraftWork, MatchWork];
/** How long each agent works after its cue, in frames (the Draft card types its reply). */
const workFrames = (i: number) => (i === 1 ? sec(0.3) + Math.round((S.agentWork.reply.length / 34) * FPS * 1.25) : i === 0 ? sec(1.6) : sec(1.3));

function Agents({ t, index }: P) {
  const [s1, s2] = V18_WORDS[index];
  const cues = AGENT_CUES.map((cue) => at(index, cue));
  const left = (1920 - (3 * CARD_W + 2 * CARD_GAP)) / 2;
  return (
    <>
      <AbsoluteFill style={{ background: "#f5f5f7" }} />
      <div style={{ position: "absolute", left, top: 118, width: 1500 }}>
        <Line words={s1} t={t} size={92} color={INK} dim="#c7c7cc" />
        {s2 ? <div style={{ marginTop: 14 }}><Line words={s2} t={t} size={40} color="#6e6e73" dim="#d2d2d7" weight={500} /></div> : null}
      </div>
      <div style={{ position: "absolute", inset: 0, perspective: 1800 }}>
        {S.agents.map((copy, i) => {
          const Icon = iconOf(copy.icon, AGENT_ICONS[i]);
          const Work = WORK[i];
          const k = sp(t, (s1?.[0]?.at ?? 20) + 10 + i * 7, 1.5, 0.84);
          const start = cues[i];
          const end = start + workFrames(i);
          const focus = clamp01(sp(t, start - 4, 2, 0.85) - sp(t, end + sec(0.2), 2, 0.9) * (i < 2 ? 1 : 0));
          return (
            <div key={i} style={{ position: "absolute", left: left + i * (CARD_W + CARD_GAP), top: CARD_TOP, width: CARD_W, height: CARD_H, borderRadius: 30, background: "#fff", border: `1px solid ${mix("#e5e5ea", "#1d1d1f", focus * 0.35)}`, boxShadow: `0 ${10 + 30 * focus}px ${30 + 50 * focus}px rgba(0,0,0,${0.05 + 0.08 * focus})`, padding: "28px 30px", opacity: clamp01(k * 1.4), transform: `translateY(${(1 - k) * 140 - focus * 14}px) rotateX(${(1 - k) * 28}deg) scale(${0.97 + 0.03 * k + 0.02 * focus})`, transformOrigin: "50% 100%" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 12, background: INK, display: "grid", placeItems: "center" }}><Icon size={20} color="#fff" strokeWidth={2} /></div>
                  <span style={{ fontFamily: SANS, fontSize: 18, fontWeight: 600, color: "#6e6e73" }}>{copy.agent}</span>
                </div>
                <Status t={t} start={start} end={end} />
              </div>
              <div style={{ marginTop: 26, fontFamily: SANS, fontSize: 52, fontWeight: 700, letterSpacing: "-0.04em", color: INK }}>{copy.verb}</div>
              <div style={{ marginTop: 2, marginBottom: 22, fontFamily: SANS, fontSize: 21, color: "#6e6e73" }}>{copy.detail}</div>
              {copy.shot ? <ProductShot src={copy.shot} radius={14} background="#f5f5f7" style={{ height: 206, border: "1px solid #e3e3e8", boxSizing: "border-box" }} /> : <Work t={t} start={start} />}
            </div>
          );
        })}
      </div>
      {S.calls.agents ? <CodeCaption prefix={S.calls.agents.prefix ?? ""} fn={S.calls.agents.fn} arg={S.calls.agents.arg} accent={CLAY_RGB} t={t} start={cues[0] - 24} markAt={cues[0]} dark={false} y={930} /> : null}
      {cues.map((cue, i) => <Sfx key={i} at={cue - 2} src="click" volume={0.22} />)}
      {cues.map((cue, i) => <Sfx key={`done-${i}`} at={cue + workFrames(i)} src="pop" volume={0.2} />)}
    </>
  );
}

/* ------------------------------ 6. ask (ChatGPT) ------------------------------ */

function Ask({ t, index }: P) {
  const question = S.question;
  const keys = keystrokes(question, 0.1, 20, 5).map((seconds) => seconds * FPS);
  const typed = keys.filter((k) => k <= t).length;
  const sent = keys[keys.length - 1] + sec(0.3);
  const up = sp(t, sent, 1.9, 0.9);
  const streamFrom = sent + sec(0.45);
  const shown = Math.max(0, Math.floor(((t - streamFrom) / FPS) * 55));
  const sources = sp(t, Math.max(at(index, "check"), streamFrom + sec(0.8)) - 4, 2.4, 0.72);
  const thinking = t > sent && t < streamFrom;
  const lineOut = sp(t, sent - 6, 2.2, 0.9);
  const words = V18_WORDS[index][0];
  return (
    <>
      <AbsoluteFill style={{ background: "#ffffff" }} />
      {lineOut < 0.99 ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: 400, opacity: 1 - lineOut, transform: `translateY(${-lineOut * 60}px)` }}>
          <Line words={words} t={t} size={72} color="#0d0d0d" dim="#c7c7cc" align="center" />
        </div>
      ) : null}
      {BRAND.logo ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: 56, display: "flex", justifyContent: "center", opacity: sp(t, 0) }}><BrandMark brand={BRAND} height={40} color="#0d0d0d" /></div>
      ) : (
        <div style={{ position: "absolute", left: 0, right: 0, top: 70, textAlign: "center", fontFamily: SANS, fontSize: 22, fontWeight: 600, color: "#0d0d0d", opacity: sp(t, 0) }}>{S.brand}</div>
      )}
      {up > 0.02 ? (
        <div style={{ position: "absolute", right: 380, top: lerp(820, 250, up), maxWidth: 820, padding: "20px 30px", borderRadius: 30, background: "#f4f4f4", fontFamily: SANS, fontSize: 36, color: "#0d0d0d", opacity: up }}>{question}</div>
      ) : null}
      {thinking ? <div style={{ position: "absolute", left: 380, top: 400, width: 26, height: 26, borderRadius: 13, background: "#0d0d0d", transform: `scale(${0.7 + 0.3 * Math.abs(Math.sin((t / FPS) * 6))})` }} /> : null}
      {t >= streamFrom ? (
        <div style={{ position: "absolute", left: 380, top: 380, width: 1160, fontFamily: SANS, fontSize: 42, lineHeight: 1.45, letterSpacing: "-0.01em", color: "#0d0d0d" }}>
          {S.answer.slice(0, shown)}
          {shown < S.answer.length ? <span style={{ display: "inline-block", width: 16, height: 16, marginLeft: 6, borderRadius: 8, background: "#0d0d0d", verticalAlign: "0px" }} /> : null}
          <div style={{ marginTop: 28, display: "flex", gap: 12, opacity: sources, transform: `translateY(${(1 - sources) * 14}px)` }}>
            {S.sources.map((source, i) => (
              <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "10px 18px", borderRadius: 999, border: "1px solid #e5e5e5", background: "#fafafa", fontFamily: GMONO, fontSize: 21, color: "#3c3c43", opacity: clamp01(sources * 1.6 - i * 0.25) }}>
                <Link2 size={16} color="#8e8e93" /> {source}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      <div style={{ position: "absolute", left: 960 - 460, top: 890, width: 920, height: 76, borderRadius: 38, background: "#fff", border: "1px solid #e5e5e5", boxShadow: "0 12px 34px rgba(0,0,0,.08)", display: "flex", alignItems: "center", padding: "0 12px 0 30px", fontFamily: SANS, fontSize: 28, color: "#0d0d0d" }}>
        <span style={{ flex: 1, color: t < sent ? "#0d0d0d" : "#9b9b9b" }}>
          {t < sent ? question.slice(0, typed) : S.composerPlaceholder}
          {t < sent ? <span style={{ display: "inline-block", width: 2, height: 30, marginLeft: 2, verticalAlign: "-6px", background: "#0d0d0d" }} /> : null}
        </span>
        <div style={{ width: 52, height: 52, borderRadius: 26, background: t < sent && typed > 0 ? "#0d0d0d" : "#d9d9d9", display: "grid", placeItems: "center", transform: `scale(${1 - 0.1 * clamp01(1 - Math.abs(t - sent) / 5)})` }}><CornerDownLeft size={22} color="#fff" /></div>
      </div>
      {keys.map((k, i) => (i % 2 === 0 ? <Sfx key={i} at={Math.round(k)} src="click" volume={0.06} /> : null))}
      <Sfx at={Math.round(sent)} src="pop" volume={0.3} />
    </>
  );
}

/* ------------------------------ 7. approve (the laptop hero) ------------------------------ */

/** Where the approval sheet and its Approve button sit on the laptop's screen (screen px). */
const SHEET = { x: 208, y: 112, w: 644 };
const APPROVE_BUTTON = { x: SHEET.x + 40 + 252 + 156, y: SHEET.y + 288 };

/** The screen: an abstract product window, dimmed behind the approval sheet. */
const ApprovalScreen: React.FC<{ t: number; yes: number; sheetAt: number }> = ({ t, yes, sheetAt }) => {
  const pressed = t >= yes;
  const done = sp(t, yes, 2.6, 0.7);
  const sheet = sp(t, sheetAt, 2, 0.82);
  const cursorIn = easeInOut((t - (yes - sec(1.1))) / sec(0.95));
  const press = clamp01(1 - Math.abs(t - yes) / 5);
  const cx = lerp(SCREEN.W - 80, APPROVE_BUTTON.x + 30, cursorIn), cy = lerp(SCREEN.H + 20, APPROVE_BUTTON.y + 6, cursorIn);
  return (
    <AbsoluteFill style={{ background: "linear-gradient(160deg, #f7f7f9, #eceef2)", fontFamily: SANS }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 34, display: "flex", alignItems: "center", gap: 8, padding: "0 16px", background: "rgba(255,255,255,.8)", borderBottom: "1px solid #e3e3e8" }}>
        {[0, 1, 2].map((i) => <span key={i} style={{ width: 11, height: 11, borderRadius: 6, background: "#d1d1d6" }} />)}
        {BRAND.logo ? <span style={{ marginLeft: 12, display: "flex" }}><BrandMark brand={BRAND} height={20} color="#3c3c43" /></span> : <span style={{ marginLeft: 12, fontSize: 14, fontWeight: 600, color: "#3c3c43" }}>{S.brand}</span>}
      </div>
      <div style={{ position: "absolute", left: 0, top: 34, bottom: 0, width: 190, background: "#f1f1f4", borderRight: "1px solid #e3e3e8", padding: "20px 16px" }}>
        {[0.8, 0.62, 0.7, 0.54, 0.66].map((w, i) => <div key={i} style={{ height: 12, width: `${w * 100}%`, borderRadius: 6, background: i === 1 ? "#c7c7cc" : "#dcdce1", marginBottom: 18 }} />)}
      </div>
      <div style={{ position: "absolute", left: 220, right: 30, top: 64 }}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, height: 70, borderBottom: "1px solid #e6e6ea" }}>
            <span style={{ width: 30, height: 30, borderRadius: 15, background: "#dcdce1" }} />
            <span style={{ height: 12, width: 220 + ((i * 53) % 140), borderRadius: 6, background: "#d8d8dd" }} />
            <span style={{ marginLeft: "auto", height: 12, width: 90, borderRadius: 6, background: "#e2e2e6" }} />
          </div>
        ))}
      </div>
      <AbsoluteFill style={{ background: `rgba(20,20,24,${0.22 * sheet})` }} />
      <div style={{ position: "absolute", left: SHEET.x, top: SHEET.y, width: SHEET.w, borderRadius: 26, background: "#fff", boxShadow: "0 30px 80px rgba(0,0,0,.22)", padding: "36px 40px", opacity: clamp01(sheet * 1.6), transform: `translateY(${(1 - sheet) * 40}px) scale(${0.94 + 0.06 * sheet})` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 19, color: "#8e8e93" }}><ShieldCheck size={20} color={INK} /> {S.approval.kicker}</div>
        <div style={{ marginTop: 12, fontSize: 34, fontWeight: 600, color: INK }}>{S.approval.title}</div>
        <div style={{ marginTop: 4, fontSize: 68, fontWeight: 600, letterSpacing: "-0.03em", color: INK }}>{S.approval.amount}</div>
        <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8, fontSize: 21, color: "#3c3c43" }}><Check size={20} color={INK} /> {S.approval.note}</div>
        <div style={{ marginTop: 26, display: "flex", gap: 12 }}>
          <div style={{ flex: 1, height: 66, borderRadius: 18, background: "#f2f2f7", display: "grid", placeItems: "center", fontSize: 23, fontWeight: 600, color: "#3c3c43", opacity: 1 - done * 0.5 }}>{S.approval.decline}</div>
          <div style={{ flex: 1.3, height: 66, borderRadius: 18, background: pressed ? mix(INK, "#2f9e55", done) : INK, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 23, fontWeight: 600, color: "#fff", transform: `scale(${1 - 0.05 * press + 0.04 * (pressed ? Math.sin(Math.min(1, done) * Math.PI) : 0)})` }}>
            {pressed ? <><Check size={22} color="#fff" strokeWidth={3} /> {S.approval.done}</> : S.approval.approve}
          </div>
        </div>
      </div>
      {t > yes - sec(1.15) && t < yes + sec(1) ? <Pointer x={cx} y={cy} press={press} size={30} opacity={clamp01((yes + sec(1) - t) / sec(0.3))} /> : null}
    </AbsoluteFill>
  );
};

function Approve({ t, index }: P) {
  const words = V18_WORDS[index][0];
  const yes = at(index, "yes");
  const s = t / FPS, yesS = yes / FPS;
  // The lid opens on a slow spring with a hint of settle; the screen wakes as it passes upright.
  const open = spring01(s - 0.1, { freq: 0.85, damping: 0.8 });
  const wake = easeInOut((open - 0.55) / 0.4);
  // One continuous camera: a high three-quarter view of the closed laptop, round to the
  // front as it opens, in close on the sheet for the click, then a breath back.
  const card = screenPoint(SHEET.x + SHEET.w / 2 + 40, SHEET.y + 190);
  const mid = screenPoint(SCREEN.W / 2, SCREEN.H / 2);
  const pushAt = Math.max(1.3, yesS - 1.5);
  const moves = (from: number, first: number, push: number, after: number) => springs(s, from, [
    { at: 0, to: first, freq: 0.5, damping: 1 },
    { at: pushAt, to: push, freq: 0.62, damping: 1 },
    { at: yesS + 0.45, to: after, freq: 0.45, damping: 1 },
  ]);
  const cam: Cam = {
    rx: moves(46, 15, 5, 8),
    ry: moves(-38, -14, -2, -7),
    zoom: moves(-640, -170, 560, 380),
    tx: moves(0, mid.x, card.x, mid.x * 0.5 + card.x * 0.5),
    ty: moves(-60, mid.y, card.y, mid.y * 0.5 + card.y * 0.5),
    tz: moves(LAPTOP.D * 0.45, mid.z, card.z, mid.z),
  };
  const headline = 1 - sp(t, pushAt * FPS + sec(0.2), 1.6, 1) + sp(t, yes + sec(0.6), 1.6, 1);
  return (
    <>
      <AbsoluteFill style={{ background: "radial-gradient(80% 70% at 50% 40%, #ffffff 0%, #f2f2f5 60%, #e8e8ec 100%)" }} />
      <Laptop3D open={open} wake={wake} cam={cam}>
        {S.shot ? <ProductShot src={S.shot} background="#fff" style={{ position: "absolute", inset: 0 }} /> : <ApprovalScreen t={t} yes={yes} sheetAt={sec(1.25)} />}
      </Laptop3D>
      <div style={{ position: "absolute", left: 0, right: 0, top: 86, opacity: clamp01(headline), transform: `translateY(${(1 - clamp01(headline)) * -20}px)` }}>
        <Line words={words} t={t} size={64} color={INK} dim="#c7c7cc" align="center" />
      </div>
      <Sfx at={sec(0.25)} src="whoosh" volume={0.12} />
      <Sfx at={yes} src="click" volume={0.5} />
      <Sfx at={yes + 4} src="chime" volume={0.3} />
    </>
  );
}

/* ------------------------------ 8. replay (the receipt) ------------------------------ */

/** A step by software (an agent, a bot, an assistant) rather than a person: the row says so with `bot`, else the name does. */
const isAgent = (who: string, bot?: boolean) => bot ?? /agent|bot|assistant/i.test(who);
const initials = (who: string) => who.split(/\s+/).map((part) => part[0] ?? "").join("").slice(0, 2).toUpperCase();
const RECEIPT = { x: 930, y: 214, w: 840, rowH: 84 };
/** The rail's x inside the receipt body: the centre of each row's 14 px dot slot (32 px padding + 7). */
const RAIL_X = 39;

function Replay({ t, index, dur }: P) {
  const words = V18_WORDS[index][0];
  const recorded = at(index, "recorded");
  const whoAt = at(index, "who");
  const whyAt = at(index, "why");
  const rows = S.log;
  const last = rows.length - 1;
  const card = sp(t, 4, 1.4, 0.86);
  // Steps light in order from the cue word, a beat apart.
  const litAt = (i: number) => recorded + i * sec(0.42);
  const who = sp(t, whoAt - 4, 2.4, 0.8);
  const expand = sp(t, whyAt - 4, 1.5, 0.9);
  const signed = sp(t, whyAt + sec(1.1), 3, 0.55);
  const push = easeInOut(t / Math.max(1, dur));
  return (
    <>
      <AbsoluteFill style={{ background: "#f1efeb" }} />
      <AbsoluteFill style={{ background: "radial-gradient(60% 60% at 68% 45%, #ffffff 0%, rgba(255,255,255,0) 70%)" }} />
      <div style={{ position: "absolute", left: 150, top: 330, width: 680 }}>
        <Line words={words} t={t} size={50} color="#1d1d1f" dim="#c9c5bd" tracking="-0.03em" lineHeight={1.14} />
      </div>
      {S.calls.replay ? <CodeCaption prefix={S.calls.replay.prefix ?? ""} fn={S.calls.replay.fn} arg={S.calls.replay.arg} accent={CLAY_RGB} t={t} start={recorded} markAt={whyAt} dark={false} align="left" x={150} y={690} size={24} /> : null}
      <div style={{ position: "absolute", inset: 0, perspective: 2200, perspectiveOrigin: "70% 45%" }}>
        <div style={{ position: "absolute", left: RECEIPT.x, top: RECEIPT.y, width: RECEIPT.w, borderRadius: 22, background: "#ffffff", border: "1px solid #e6e2da", boxShadow: "0 40px 90px rgba(60,45,25,.12), 0 2px 6px rgba(60,45,25,.05)", opacity: clamp01(card * 1.5), transformOrigin: "50% 0%", transform: `translateY(${(1 - card) * 60}px) rotateX(${(1 - card) * 14}deg) rotateY(${-6 + 3 * push}deg) scale(${0.985 + 0.03 * push})` }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "26px 32px 20px", borderBottom: "1px solid #efece6" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 36, height: 36, borderRadius: 10, background: "#1d1d1f", display: "grid", placeItems: "center" }}><FileSearch size={18} color="#fff" /></div>
              <div>
                <div style={{ fontFamily: SANS, fontSize: 22, fontWeight: 600, color: "#1d1d1f" }}>{S.receipt.title}</div>
                <div style={{ fontFamily: SANS, fontSize: 16, color: "#8a857b" }}>{S.receipt.subtitle}</div>
              </div>
            </div>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 36, padding: "0 16px", borderRadius: 18, background: signed > 0.02 ? "#1d1d1f" : "#f3f1ec", color: signed > 0.02 ? "#fff" : "#8a857b", fontFamily: SANS, fontSize: 16, fontWeight: 600, transform: `scale(${0.9 + 0.1 * (signed > 0.02 ? signed : 1)}) rotate(${(1 - Math.min(1, signed)) * (signed > 0.02 ? -6 : 0)}deg)` }}>
              {signed > 0.02 ? <Check size={16} color="#fff" strokeWidth={3} /> : <span style={{ width: 8, height: 8, borderRadius: 4, background: "#c9c5bd" }} />}
              {signed > 0.02 ? S.receipt.signed : S.receipt.open}
            </span>
          </div>
          <div style={{ position: "relative", padding: "10px 32px 18px" }}>
            {/* the timeline rail: drawn once, above the rows, so the line runs exactly through every
                dot and never dims with them; each segment fills as the next step lights */}
            <div style={{ position: "absolute", left: RAIL_X - 1, top: 10 + RECEIPT.rowH / 2, width: 2, height: last * RECEIPT.rowH, background: "#e6e1d8", zIndex: 2 }} />
            <div style={{ position: "absolute", left: RAIL_X - 1, top: 10 + RECEIPT.rowH / 2, width: 2, zIndex: 2, background: "#1d1d1f", height: rows.slice(0, last).reduce((sum, _, i) => sum + easeInOut((t - litAt(i)) / (litAt(i + 1) - litAt(i))) * RECEIPT.rowH, 0) }} />
            {rows.slice(0, last).map((_, i) => {
              const u = (t - litAt(i)) / (litAt(i + 1) - litAt(i));
              if (u <= 0 || u >= 1) return null;
              const y = 10 + RECEIPT.rowH / 2 + (i + easeInOut(u)) * RECEIPT.rowH;
              return <div key={`head-${i}`} style={{ position: "absolute", left: RAIL_X - 3, top: y - 26, width: 6, height: 26, borderRadius: 3, zIndex: 2, background: `linear-gradient(180deg, rgba(${CLAY_RGB},0), rgba(${CLAY_RGB},.95))`, boxShadow: `0 6px 14px rgba(${CLAY_RGB},.45)`, opacity: Math.sin(u * Math.PI) }} />;
            })}
            {rows.map((_, i) => {
              const pop = sp(t, litAt(i), 3.2, 0.55);
              const on = t >= litAt(i);
              const ring = clamp01((t - litAt(i)) / sec(0.5));
              const why = i === last ? expand : 0;
              const cy = 10 + i * RECEIPT.rowH + RECEIPT.rowH / 2;
              return (
                <div key={i} style={{ position: "absolute", left: RAIL_X, top: cy, width: 0, height: 0, zIndex: 3 }}>
                  {on && ring < 1 ? <div style={{ position: "absolute", left: -8 - 10 * ring, top: -8 - 10 * ring, width: 16 + 20 * ring, height: 16 + 20 * ring, borderRadius: "50%", border: `2px solid rgba(29,29,31,${0.35 * (1 - ring)})` }} /> : null}
                  {why > 0.02 ? <div style={{ position: "absolute", left: -14, top: -14, width: 28, height: 28, borderRadius: 14, background: `rgba(${CLAY_RGB},${0.22 * why})` }} /> : null}
                  <div style={{ position: "absolute", left: -8, top: -8, width: 16, height: 16, borderRadius: 8, boxSizing: "border-box", border: `2px solid ${on ? "#1d1d1f" : "#cfcac1"}`, background: on ? (why > 0.5 ? CLAY : "#1d1d1f") : "#ffffff", transform: `scale(${on ? 0.85 + 0.15 * pop : 0.85})` }} />
                </div>
              );
            })}
            {rows.map((row, i) => {
              const lit = sp(t, litAt(i), 2.6, 0.8);
              const isWhy = i === last;
              const dim = isWhy ? 0 : expand * 0.5;
              const agent = isAgent(row.who, row.bot);
              return (
                <div key={i} style={{ position: "relative", borderRadius: 14, background: isWhy ? `rgba(${CLAY_RGB},${0.06 * expand})` : "transparent", margin: "0 -14px", padding: "0 14px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 22, height: RECEIPT.rowH, opacity: (0.3 + 0.7 * lit) * (1 - dim) }}>
                    <span style={{ width: 14, flexShrink: 0 }} />
                    <span style={{ width: 96, fontFamily: GMONO, fontSize: 19, color: "#8a857b" }}>{row.time}</span>
                    <span style={{ flex: 1, fontFamily: SANS, fontSize: 24, color: "#1d1d1f", transform: `translateX(${(1 - lit) * 12}px)` }}>{row.what}</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 10, height: 40, padding: "0 14px 0 5px", borderRadius: 20, border: `1px solid ${mix("#ece8e1", "#1d1d1f", who * 0.6)}`, background: "#fff", fontFamily: SANS, fontSize: 17, fontWeight: 600, color: "#3a3833", transform: `scale(${0.92 + 0.08 * who})` }}>
                      <span style={{ width: 30, height: 30, borderRadius: 15, background: agent ? "#f3f1ec" : "#1d1d1f", display: "grid", placeItems: "center" }}>
                        {agent ? <Bot size={16} color="#3a3833" /> : <span style={{ fontSize: 12, fontWeight: 700, color: "#fff" }}>{initials(row.who)}</span>}
                      </span>
                      {row.who}
                    </span>
                  </div>
                  {isWhy ? (
                    <div style={{ height: 172 * expand, overflow: "hidden" }}>
                      <div style={{ padding: "2px 0 22px 132px", opacity: clamp01((expand - 0.25) / 0.75), transform: `translateY(${(1 - expand) * 12}px)` }}>
                        <div style={{ fontFamily: GMONO, fontSize: 15, letterSpacing: "0.18em", color: CLAY }}>{S.why.label}</div>
                        <div style={{ marginTop: 8, fontFamily: SANS, fontSize: 26, fontWeight: 500, lineHeight: 1.3, letterSpacing: "-0.01em", color: "#1d1d1f" }}>{S.why.text}</div>
                        <div style={{ marginTop: 14, display: "flex", gap: 10 }}>
                          {S.why.evidence.map((item, e) => {
                            const c = sp(t, whyAt + sec(0.4) + e * 5, 2.6, 0.7);
                            return <span key={e} style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 34, padding: "0 14px", borderRadius: 10, background: "#faf8f4", border: "1px solid #e6e2da", fontFamily: GMONO, fontSize: 15, color: "#3a3833", opacity: c, transform: `scale(${0.85 + 0.15 * c})` }}><Link2 size={14} color="#8a857b" /> {item}</span>;
                          })}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {rows.map((_, i) => <Sfx key={i} at={litAt(i)} src="click" volume={0.12} />)}
      <Sfx at={whyAt - 4} src="pop" volume={0.22} />
      <Sfx at={whyAt + sec(1.1)} src="chime" volume={0.22} />
    </>
  );
}

/* ------------------------------ 9. memory (paper, and the next time) ------------------------------ */

/** Words appear one after another, like a line being written. */
const Written: React.FC<{ text: string; t: number; start: number; length: number }> = ({ text, t, start, length }) => {
  const parts = text.split(" ");
  return (
    <>
      {parts.map((word, i) => {
        const k = clamp01((t - start - (i / parts.length) * length) / 8);
        return <span key={i} style={{ opacity: k, filter: k < 1 ? `blur(${(1 - k) * 4}px)` : undefined }}>{word}{i < parts.length - 1 ? " " : ""}</span>;
      })}
    </>
  );
};

function Memory({ t, index }: P) {
  const words = V18_WORDS[index][0];
  const learns = at(index, "learns");
  const s = t / FPS;
  const card = sp(t, learns - 6, 1.6, 0.84);
  const writeAt = learns + 4;
  const writeLen = sec(1.1);
  const underline = easeInOut((t - writeAt - writeLen) / sec(0.6));
  const nextAt = writeAt + writeLen + sec(0.9);
  const next = sp(t, nextAt, 1.5, 0.84);
  const link = easeInOut((t - nextAt - sec(0.35)) / sec(0.6));
  const applied = sp(t, nextAt + sec(0.55), 2.8, 0.62);
  const matched = sp(t, nextAt + sec(1.15), 2.8, 0.62);
  const rack = sp(t, nextAt, 1.1, 1);
  const cam = {
    ry: springs(s, -26, [{ at: 0, to: -17, freq: 0.3, damping: 1 }, { at: nextAt / FPS, to: -11, freq: 0.4, damping: 1 }]),
    rx: springs(s, 10, [{ at: 0, to: 6, freq: 0.3, damping: 1 }]),
    z: springs(s, -160, [{ at: 0, to: -40, freq: 0.3, damping: 1 }, { at: nextAt / FPS, to: 30, freq: 0.4, damping: 1 }]),
    y: springs(s, 0, [{ at: nextAt / FPS, to: -70, freq: 0.4, damping: 1 }]),
  };
  const N = S.memory.next;
  return (
    <>
      <AbsoluteFill style={{ background: "#f3efe6" }} />
      <AbsoluteFill style={{ background: `radial-gradient(55% 60% at 72% 48%, rgba(${CLAY_RGB},.10), transparent 70%)` }} />
      <LineObject kind="sphere" t={t} hits={[writeAt, nextAt + sec(0.55)]} cx={1380} cy={560} scale={1.7} base={[31, 30, 28]} hot={CLAY_LIST} opacity={0.12} build={sp(t, 0, 0.7, 1)} />
      <div style={{ position: "absolute", left: 150, top: 330, width: 740 }}>
        <Line words={words} t={t} size={92} color="#1f1e1c" dim="#cbc3b4" serif lineHeight={1.05} />
      </div>
      <div style={{ position: "absolute", inset: 0, perspective: 1900, perspectiveOrigin: "72% 50%" }}>
        <div style={{ position: "absolute", left: 960, top: 230, width: 820, height: 640, transformStyle: "preserve-3d", transform: `translateY(${cam.y}px) translateZ(${cam.z}px) rotateX(${cam.rx}deg) rotateY(${cam.ry}deg)` }}>
          {/* the memory, written and underlined */}
          <div style={{ position: "absolute", left: 40, top: 40, width: 680, padding: "40px 44px 36px", borderRadius: 14, background: "#fffdf8", boxShadow: "0 40px 90px rgba(70,50,30,.16)", opacity: clamp01(card * 1.5), transform: `translateY(${(1 - card) * 70}px) rotateZ(${-1.5 + (1 - card) * 3}deg)`, filter: rack > 0.05 ? `blur(${(1.8 * rack).toFixed(2)}px)` : undefined }}>
            <div style={{ fontFamily: GMONO, fontSize: 16, letterSpacing: "0.2em", color: CLAY }}>{S.memory.label}</div>
            <div style={{ position: "relative", marginTop: 16, fontFamily: SERIF, fontSize: 40, lineHeight: 1.22, color: "#1f1e1c" }}>
              <Written text={S.memory.text} t={t} start={writeAt} length={writeLen} />
              <svg width="560" height="24" viewBox="0 0 560 24" style={{ position: "absolute", left: 0, bottom: -20 }}>
                <path d="M4 14 C 120 4, 260 22, 380 10 S 520 8, 556 12" stroke={CLAY} strokeWidth={4} fill="none" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - underline} />
              </svg>
            </div>
            <div style={{ marginTop: 34, fontFamily: SANS, fontSize: 19, color: "#7a7468", opacity: underline }}>{S.memory.note}</div>
          </div>
          {/* the thread from the memory to the next task */}
          <svg width="820" height="640" style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
            <path d="M 110 330 C 110 420, 150 470, 212 488" stroke={CLAY} strokeWidth={2.5} strokeDasharray="6 8" fill="none" opacity={link > 0 ? 0.9 : 0} pathLength={1} style={{ strokeDasharray: `${link} 1` }} />
          </svg>
          {/* the next time: a new invoice arrives and the memory is applied */}
          <div style={{ position: "absolute", left: 200, top: 420, width: 600, padding: "28px 32px", borderRadius: 18, background: "#ffffff", border: "1px solid #ebe5d8", boxShadow: "0 50px 100px rgba(70,50,30,.22)", opacity: clamp01(next * 1.5), transform: `translate3d(${(1 - next) * 160}px, ${(1 - next) * 20}px, 70px)` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontFamily: GMONO, fontSize: 15, letterSpacing: "0.16em", color: "#8a8378" }}>{N.label}</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 32, padding: "0 12px", borderRadius: 16, background: CLAY_TINT, border: `1px solid ${CLAY}`, fontFamily: SANS, fontSize: 15, fontWeight: 600, color: "#1f1e1c", opacity: applied, transform: `scale(${0.8 + 0.2 * applied})` }}>
                <span style={{ width: 8, height: 8, borderRadius: 4, background: CLAY }} /> {N.applied}
              </span>
            </div>
            <div style={{ marginTop: 10, fontFamily: SANS, fontSize: 30, fontWeight: 600, letterSpacing: "-0.02em", color: "#1f1e1c" }}>{N.title}</div>
            <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 12, fontFamily: SANS, fontSize: 21, color: "#3a3833", opacity: clamp01(matched * 1.4), transform: `translateY(${(1 - matched) * 10}px)` }}>
              <span style={{ width: 30, height: 30, borderRadius: 15, background: "#1f1e1c", display: "grid", placeItems: "center", transform: `scale(${matched})` }}><Check size={17} color="#fff" strokeWidth={3} /></span>
              {N.result}
            </div>
          </div>
        </div>
      </div>
      {S.calls.memory ? <CodeCaption prefix={S.calls.memory.prefix ?? ""} fn={S.calls.memory.fn} arg={S.calls.memory.arg} accent={CLAY_RGB} t={t} start={learns} markAt={nextAt + sec(0.55)} dark={false} align="left" x={150} y={760} size={26} /> : null}
      <Sfx at={nextAt} src="whoosh" volume={0.12} />
      <Sfx at={nextAt + sec(0.55)} src="pop" volume={0.25} />
      <Sfx at={nextAt + sec(1.15)} src="click" volume={0.3} />
    </>
  );
}

/* ------------------------------ 10. end (the horizon) ------------------------------ */

function End({ t, index, dur }: P) {
  const sentences = V18_WORDS[index];
  const first = sentences[0]?.[0]?.at ?? sec(0.3);
  const tag = sentences[1]?.[0]?.at ?? first + sec(1);
  const rise = 40 + 110 * spring01(t / FPS / 1.6, { freq: 0.6, damping: 1 });
  const mark = sp(t, first - 8, 2.2, 0.7);
  const word = sp(t, first - 4, 2.1, 0.88);
  const line = sp(t, tag - 4, 1.9, 0.9);
  return (
    <>
      <Horizon rise={rise + 10 * easeInOut(t / Math.max(1, dur))} strength={1} />
      <AbsoluteFill style={{ transform: `scale(${1 + 0.025 * easeInOut(t / Math.max(1, dur))})` }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 380, display: "flex", justifyContent: "center", alignItems: "center", gap: 34 }}>
          {BRAND.logo ? (
            <div style={{ overflow: "hidden", padding: "0 0 20px" }}>
              <div style={{ padding: "26px 52px", borderRadius: 34, background: "#f3f0e8", transform: `translateY(${(1 - word) * 130}%)` }}><BrandMark brand={BRAND} height={130} color={INK} /></div>
            </div>
          ) : (
            <>
              <div style={{ width: 96, height: 96, borderRadius: 26, background: CLAY, transform: `rotate(${-8 - (1 - mark) * 90}deg) scale(${mark})` }} />
              <div style={{ overflow: "hidden", paddingBottom: 20 }}>
                <div style={{ fontFamily: SERIF, fontSize: 176, lineHeight: 1, color: "#f3f0e8", transform: `translateY(${(1 - word) * 110}%)` }}>{S.brand}</div>
              </div>
            </>
          )}
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 612, overflow: "hidden", textAlign: "center" }}>
          <div style={{ fontFamily: SANS, fontSize: 38, fontWeight: 500, letterSpacing: "-0.02em", color: "#b8b4ab", transform: `translateY(${(1 - line) * 110}%)` }}>{S.tagline}</div>
        </div>
      </AbsoluteFill>
    </>
  );
}

/* ------------------------------ transitions ------------------------------ */

const SCENES: Record<V18SceneId, React.FC<P>> = {
  open: Open, introducing: Introducing, system: System, requests: Requests, agents: Agents,
  ask: Ask, approve: Approve, replay: Replay, memory: Memory, end: End,
};

/** How each scene arrives: a circle opens, a page rises or pushes, or (same tone) it dissolves over a fully drawn scene. */
type Enter = "cut" | "iris" | "rise" | "push" | "dissolve";
const ENTER: Record<V18SceneId, Enter> = { open: "cut", introducing: "iris", system: "rise", requests: "dissolve", agents: "push", ask: "push", approve: "dissolve", replay: "rise", memory: "push", end: "dissolve" };
const OVER = sec(0.45);
/** Scenes that move their own camera; the rest get a slow push so nothing holds still (claude-motion-design: no dead beats). */
const OWN_CAMERA = new Set<V18SceneId>(["approve", "replay", "memory", "end"]);
const overlap = (index: number) => (index <= 0 || index >= V18_SCENES.length || ENTER[V18_SCENES[index].id] === "cut" ? 0 : OVER);

const Shell: React.FC<{ index: number }> = ({ index }) => {
  const local = useCurrentFrame();
  const lead = overlap(index);
  const next = overlap(index + 1);
  const dur = V18_SCENE_FRAMES[index];
  const t = local - lead;
  const enter = ENTER[V18_SCENES[index].id];
  const exit = index + 1 < V18_SCENES.length ? ENTER[V18_SCENES[index + 1].id] : "cut";
  const kin = lead ? easeInOut(local / lead) : 1;
  const kout = next ? easeInOut((t - (dur - next)) / next) : 0;
  const style: React.CSSProperties = {};
  const transforms: string[] = [];
  if (lead && enter === "iris" && kin < 1) style.clipPath = `circle(${(kin * 75).toFixed(2)}% at 50% 50%)`;
  if (lead && enter === "rise") {
    transforms.push(`translateY(${(1 - kin) * 100}%)`);
    if (kin < 1) style.boxShadow = `0 -40px 90px rgba(0,0,0,${(0.35 * clamp01(kin * 4) * clamp01((1 - kin) * 4)).toFixed(3)})`;
  }
  if (lead && enter === "push") {
    transforms.push(`translateX(${(1 - kin) * 100}%)`);
    if (kin < 1) style.boxShadow = `-40px 0 90px rgba(0,0,0,${(0.2 * clamp01(kin * 4) * clamp01((1 - kin) * 4)).toFixed(3)})`;
  }
  if (lead && enter === "dissolve") style.opacity = kin;
  if (next && (exit === "rise" || exit === "push") && kout > 0) {
    transforms.push(exit === "rise" ? `translateY(${-kout * 22}%) scale(${1 - 0.04 * kout})` : `translateX(${-kout * 26}%)`);
    style.filter = `brightness(${1 - 0.18 * kout})`;
  }
  if (next && exit === "iris" && kout > 0) transforms.push(`scale(${1 + 0.06 * kout})`);
  if (transforms.length) style.transform = transforms.join(" ");
  const Scene = SCENES[V18_SCENES[index].id];
  const drift = OWN_CAMERA.has(V18_SCENES[index].id) ? 1 : 1 + 0.02 * easeInOut((t + lead) / (dur + lead + next));
  return (
    <AbsoluteFill style={style}>
      <AbsoluteFill style={{ transform: `scale(${drift})` }}>
        <Scene t={t} index={index} dur={dur} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const CompanyOSV18: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    {VOICEOVER ? <Audio src={VOICEOVER} /> : null}
    {MUSIC ? <Audio src={MUSIC} volume={0.5} /> : null}
    {V18_SCENES.map((scene, index) => {
      const lead = overlap(index);
      const next = overlap(index + 1);
      return (
        <Sequence key={scene.id} from={V18_SCENE_STARTS[index] - lead} durationInFrames={V18_SCENE_FRAMES[index] + lead + next}>
          <Shell index={index} />
        </Sequence>
      );
    })}
  </AbsoluteFill>
);

/** Sentence bounds, exported for the template's music cues. */
export { V18_SENTENCE_ENDS, V18_SENTENCE_STARTS };

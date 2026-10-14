import React, { createContext, useContext } from "react";
import { AbsoluteFill, Audio, Img, useCurrentFrame, useVideoConfig } from "remotion";
import { Bell, Bot, Calendar, Check, CornerDownLeft, Database, FileText, Inbox, Keyboard, LifeBuoy, Mail, MessageSquare, Mic, MoreHorizontal, Receipt, Settings2, ShieldCheck, TrendingUp, X, type LucideIcon } from "lucide-react";
import { audioSrc, filmInput } from "../../films/input";
import { BrandMark, mediaSrc } from "../../brand/BrandMark";
import { clamp01, easeInOut, easeOut, GEIST, GEIST_MONO, hash, lerp, Pointer, cursorAt, spring01, springs } from "../kit";
import { BEATS, beatSeconds, DEFAULT_INPUT, durationSeconds, MOMENTS, typeTimes, type InboxLaunchInput, type Question } from "./schedule";
import { churnColor, layoutCodeMap } from "./treemap";

/**
 * Inbox launch: a music-led product spot on a light grid. Photo plates cut on the
 * beat, the agents gather on a canvas, a two-part headline lands on the drop, and a
 * side rail carries the rest: questions answered with one key, a spoken request,
 * the roster turning green, the call only a person can make, and the quiet inbox.
 */

const given = filmInput("take-inbox-launch") as { take?: Partial<InboxLaunchInput>; motionBlur?: number };
const I: InboxLaunchInput = {
  ...DEFAULT_INPUT,
  ...(given.take ?? {}),
  brand: { ...DEFAULT_INPUT.brand, ...(given.take?.brand ?? {}) },
  headline: { ...DEFAULT_INPUT.headline, ...(given.take?.headline ?? {}) },
  keys: { ...DEFAULT_INPUT.keys, ...(given.take?.keys ?? {}) },
  talk: { ...DEFAULT_INPUT.talk, ...(given.take?.talk ?? {}) },
  roster: { ...DEFAULT_INPUT.roster, ...(given.take?.roster ?? {}) },
  map: { ...DEFAULT_INPUT.map, ...(given.take?.map ?? {}) },
  memory: { ...DEFAULT_INPUT.memory, ...(given.take?.memory ?? {}) },
  approval: { ...DEFAULT_INPUT.approval, ...(given.take?.approval ?? {}) },
  quiet: { ...DEFAULT_INPUT.quiet, ...(given.take?.quiet ?? {}) },
  end: { ...DEFAULT_INPUT.end, ...(given.take?.end ?? {}) },
};
const B = beatSeconds(I.bpm);
const at = (beat: number) => beat * B;
export const INBOX_LAUNCH_SUBFRAMES = Math.max(1, Math.round(given.motionBlur ?? 1));
export const INBOX_LAUNCH_FPS = 60 * INBOX_LAUNCH_SUBFRAMES;
export const INBOX_LAUNCH_DURATION = Math.round(durationSeconds(I.bpm) * INBOX_LAUNCH_FPS);
const SOUNDTRACK = audioSrc("soundtrack", "takes/inbox-launch/soundtrack.wav");

/**
 * Frame layout. The film is designed at 1920×1080; in a story (9:16) the right-hand
 * column of panels moves under the title at 95 % (`Col`), keys sit below it, and the
 * rail follows the panels. Everything stays inside Instagram's story safe zone
 * (about 270 px top, 380 px bottom).
 */
type Lo = { W: number; H: number; story: boolean };
const LoCtx = createContext<Lo>({ W: 1920, H: 1080, story: false });
const useLo = () => useContext(LoCtx);
const COL = { s: 0.95, tx: -740, ty: 427 };
/** Where a point of the landscape right-hand column lands in the frame. */
const colPt = (lo: Lo, x: number, y: number) => (lo.story ? { x: 800 + COL.tx + COL.s * (x - 800), y: COL.ty + COL.s * y } : { x, y });
/** The right-hand column of panels; moved under the title in a story. */
const Col: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const lo = useLo();
  return <AbsoluteFill style={lo.story ? { transformOrigin: "800px 0px", transform: `translate(${COL.tx}px, ${COL.ty}px) scale(${COL.s})` } : undefined}>{children}</AbsoluteFill>;
};
/** Keys sit under the title in landscape, at the bottom left in a story. */
const keyPos = (lo: Lo, x: number, y: number) => (lo.story ? { x: 90, y: 1330 } : { x, y });

const CANVAS = "#ecebe7";
const INK = "#111113";
const GREY = "#6e6e73";
const PANEL = "#141416";
const LINE = "rgba(255,255,255,.08)";
const GREEN = "#30d158";
const AMBER = "#ff9f0a";
const ACCENT = I.brand.accent;
const brand = { name: I.brand.name, logo: I.brand.logo, accent: I.brand.accent };

const ICONS: Record<string, LucideIcon> = { trending: TrendingUp, receipt: Receipt, support: LifeBuoy, settings: Settings2, file: FileText, calendar: Calendar, mail: Mail, chat: MessageSquare, data: Database, bell: Bell };
const iconOf = (name: string): LucideIcon => ICONS[name] ?? Bot;

const grow = (t: number, beat: number, length = 0.4) => easeOut((t - at(beat)) / length);
const pop = (t: number, beat: number) => spring01(t - at(beat), { freq: 3, damping: 0.7 });
const typed = (t: number, times: number[]) => times.filter((x) => x <= t).length;
const blink = (t: number) => (Math.floor(t * 2.2) % 2 === 0 ? 1 : 0);

/** A scene layer: settles in on its first beat and blurs out as the next begins. */
const Layer: React.FC<{ t: number; from: number; to: number; children: React.ReactNode; keep?: boolean; fade?: number }> = ({ t, from, to, children, keep, fade = 0.35 }) => {
  if (t < at(from) - 0.001 || (!keep && t > at(to) + fade)) return null;
  const inK = easeOut((t - at(from)) / fade);
  const outK = keep ? 0 : easeInOut((t - at(to)) / fade);
  return (
    <AbsoluteFill style={{ opacity: inK * (1 - outK), transform: `scale(${lerp(1.02, 1, inK) * lerp(1, 0.985, outK)})`, filter: inK < 0.99 || outK > 0.01 ? `blur(${(1 - inK) * 8 + outK * 6}px)` : undefined }}>
      {children}
    </AbsoluteFill>
  );
};

/* ------------------------------ pieces ------------------------------ */

/** A physical key: pops in at `show`, goes down at `press` (or stays down through `hold`). */
const Keycap: React.FC<{ t: number; label: React.ReactNode; show: number; press: number; hold?: number; hide?: number; x: number; y: number; wide?: boolean }> = ({ t, label, show, press, hold, hide, x: lx, y: ly, wide }) => {
  const { x, y } = keyPos(useLo(), lx, ly);
  if (t < at(show) - 0.01 || (hide !== undefined && t > at(hide) + 0.3)) return null;
  const k = pop(t, show);
  const out = hide === undefined ? 0 : easeInOut((t - at(hide)) / 0.3);
  const down = hold !== undefined ? (t >= at(press) && t <= at(hold) ? 1 : clamp01(1 - Math.abs(t - at(hold)) / 0.08) * (t > at(hold) ? 1 : 0)) : clamp01(1 - Math.abs(t - at(press)) / 0.09);
  const width = wide ? 250 : 130;
  return (
    <div style={{ position: "absolute", left: x, top: y, width, height: 130, opacity: k * (1 - out), transform: `translateY(${(1 - k) * 40 + down * 7}px) scale(${lerp(0.85, 1, k)})`, borderRadius: 30, background: "#1c1c1e", boxShadow: `inset 0 ${-8 + down * 6}px 0 #050506, inset 0 2px 0 rgba(255,255,255,.08), 0 ${18 - down * 12}px ${34 - down * 18}px rgba(0,0,0,.28)`, display: "flex", alignItems: "center", justifyContent: "center", color: "#f5f5f7", fontFamily: GEIST, fontWeight: 500, fontSize: wide ? 34 : 54 }}>
      {label}
    </div>
  );
};

/** Left-hand title and subline for the rail scenes. */
const Title: React.FC<{ t: number; from: number; title: string; sub?: string; dark?: boolean }> = ({ t, from, title, sub, dark }) => {
  const lo = useLo();
  return (
  <div style={{ position: "absolute", left: lo.story ? 70 : 140, top: lo.story ? 280 : 300, width: lo.story ? 900 : 620, fontFamily: GEIST }}>
    <div style={{ fontSize: lo.story ? 80 : 86, fontWeight: 600, letterSpacing: "-0.045em", lineHeight: 1.02, color: dark ? "#f5f5f7" : INK, opacity: grow(t, from + 0.1), transform: `translateY(${(1 - grow(t, from + 0.1, 0.5)) * 24}px)` }}>{title}</div>
    {sub ? <div style={{ marginTop: lo.story ? 16 : 22, fontSize: 32, fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1.25, color: dark ? "#a1a1a6" : GREY, opacity: grow(t, from + 0.7) }}>{sub}</div> : null}
  </div>
  );
};

/** A status dot: working (accent spinner), waiting (amber pulse) or done (green). */
const Status: React.FC<{ t: number; state: "working" | "waiting" | "done"; size?: number }> = ({ t, state, size = 16 }) => {
  if (state === "working") {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" style={{ flex: "none", transform: `rotate(${t * 420}deg)` }}>
        <circle cx={8} cy={8} r={6} fill="none" stroke={ACCENT} strokeOpacity={0.25} strokeWidth={2.4} />
        <circle cx={8} cy={8} r={6} fill="none" stroke={ACCENT} strokeWidth={2.4} strokeDasharray="12 40" strokeLinecap="round" />
      </svg>
    );
  }
  const pulse = state === "waiting" ? 0.75 + 0.25 * Math.sin(t * 7) : 1;
  return <div style={{ width: size * 0.8, height: size * 0.8, margin: size * 0.1, borderRadius: size, background: state === "done" ? GREEN : AMBER, opacity: pulse, flex: "none" }} />;
};

/** The brand on a dark tile: the "agent" face of the product in toasts and the inbox. */
const Badge: React.FC<{ size: number }> = ({ size }) => (
  <div style={{ width: size, height: size, borderRadius: size * 0.28, background: INK, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
    <BrandMark brand={brand} height={size * 0.3} color="#fff" font={GEIST} />
  </div>
);

/** The company's mark on a dark tile: the inbox picture when one is given, else the brand badge. */
const Mark: React.FC<{ size: number }> = ({ size }) => (I.quiet.image ? (
  <div style={{ width: size, height: size, borderRadius: size * 0.28, background: "#0b0b0c", border: "1px solid rgba(255,255,255,.18)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none", overflow: "hidden" }}>
    <Img src={mediaSrc(I.quiet.image)} style={{ width: size * 0.76, height: size * 0.76, objectFit: "contain" }} />
  </div>
) : <div style={{ border: "1px solid rgba(255,255,255,.18)", borderRadius: size * 0.3 }}><Badge size={size} /></div>);

/* ------------------------------ the rail ------------------------------ */

type DotState = "working" | "waiting" | "done";
const RAIL_DOTS = 5;

/** Which state each agent dot on the rail is in at time t. */
function railDot(i: number, t: number): DotState {
  if (t >= at(BEATS.approval) && t < at(MOMENTS.approvalPress) + 0.15 && i === 0) return "waiting";
  if (t >= at(MOMENTS.rosterGreen) + i * 0.4 * B) return "done";
  if (i === 1) return t < at(MOMENTS.q1Press) ? "waiting" : "working";
  return i === 3 ? "done" : "working";
}

/** The rail hugs the right edge: mid-height in landscape, beside the panels in a story. */
const railOf = (lo: Lo) => {
  const top = lo.story ? 680 : 290;
  return { x: lo.W - (lo.story ? 104 : 118), w: 84, top, h: 500, inboxY: top + 52 };
};

const Rail: React.FC<{ t: number; recording: boolean }> = ({ t, recording }) => {
  const RAIL = railOf(useLo());
  if (t < at(BEATS.toast) - 0.01) return null;
  const k = spring01(t - at(BEATS.toast), { freq: 2.2, damping: 0.82 });
  const button = (Icon: LucideIcon, active = false) => (
    <div style={{ width: 56, height: 56, borderRadius: 28, background: active ? "#ff375f" : "#2a2a2d", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Icon size={26} color="#f5f5f7" strokeWidth={2} />
    </div>
  );
  return (
    <div style={{ position: "absolute", left: RAIL.x, top: RAIL.top, width: RAIL.w, height: RAIL.h, borderRadius: 42, background: "#0b0b0c", border: "1px solid rgba(255,255,255,.1)", boxShadow: "0 20px 50px rgba(0,0,0,.25)", transform: `translateX(${(1 - k) * 200}px)`, display: "flex", flexDirection: "column", alignItems: "center", padding: "24px 0", gap: 22 }}>
      {button(Inbox)}
      <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "12px 0", borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}`, width: 52, alignItems: "center" }}>
        {Array.from({ length: RAIL_DOTS }, (_, i) => <Status key={i} t={t} state={railDot(i, t)} size={20} />)}
      </div>
      {recording ? (
        <div style={{ width: 56, height: 56, borderRadius: 28, background: "#ff375f", display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}>
          {[0, 1, 2, 3].map((b) => <div key={b} style={{ width: 5, height: 10 + 16 * Math.abs(Math.sin(t * 11 + b * 1.7)), borderRadius: 3, background: "#fff" }} />)}
        </div>
      ) : button(Mic)}
      {button(Keyboard)}
      {button(MoreHorizontal)}
    </div>
  );
};

/* ------------------------------ the question card ------------------------------ */

const Chip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ minWidth: 30, height: 30, padding: "0 8px", borderRadius: 8, background: "#2a2a2d", color: "#a1a1a6", fontSize: 17, fontWeight: 500, display: "flex", alignItems: "center", justifyContent: "center" }}>{children}</div>
);

const CardHead: React.FC<{ t: number; agent: string; status: string; state: DotState }> = ({ t, agent, status, state }) => (
  <>
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div style={{ fontSize: 28, fontWeight: 600, color: "#f5f5f7", letterSpacing: "-0.02em", flex: 1 }}>{agent}</div>
      {["J", "K", "?", "esc"].map((c) => <Chip key={c}>{c}</Chip>)}
    </div>
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, fontSize: 20, color: "#8e8e93" }}><Status t={t} state={state} size={16} />{status}</div>
  </>
);

const Bubble: React.FC<{ mine?: boolean; children: React.ReactNode }> = ({ mine, children }) => (
  <div style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: 620, padding: "12px 18px", borderRadius: 18, background: mine ? ACCENT : "#2a2a2d", color: mine ? "#fff" : "#e5e5ea", fontSize: 23, lineHeight: 1.3 }}>{children}</div>
);

const Sent: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 12, height: 62, padding: "0 18px", borderRadius: 16, background: "rgba(48,209,88,.12)", color: "#f5f5f7", fontSize: 23 }}>
    <div style={{ width: 28, height: 28, borderRadius: 14, background: GREEN, display: "flex", alignItems: "center", justifyContent: "center" }}><Check size={18} color="#000" strokeWidth={3} /></div>
    {text}
  </div>
);

const QuestionCard: React.FC<{ t: number; q: Question; answeredAt: number }> = ({ t, q, answeredAt }) => {
  const answered = t >= at(answeredAt) + 0.05;
  const flash = pop(t, answeredAt + 0.1);
  return (
    <div style={{ width: 820, borderRadius: 30, background: PANEL, border: `1px solid ${LINE}`, padding: 30, fontFamily: GEIST, display: "flex", flexDirection: "column", gap: 16, boxShadow: "0 40px 90px rgba(0,0,0,.28)" }}>
      <CardHead t={t} agent={q.agent} status={answered ? `Answer sent · ${q.team}` : `Waiting for your answer · ${q.team}`} state={answered ? "working" : "waiting"} />
      <Bubble mine>{q.request}</Bubble>
      <Bubble>{q.note}</Bubble>
      <div style={{ fontSize: 26, fontWeight: 600, color: "#f5f5f7", marginTop: 4 }}>{q.question}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {q.options.map((option, i) => {
          const chosen = answered && i + 1 === q.pick;
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, height: 56, padding: "0 14px", borderRadius: 14, background: chosen ? `rgba(48,209,88,${0.16 + 0.1 * (1 - flash)})` : "#1d1d20", border: chosen ? "1px solid rgba(48,209,88,.45)" : "1px solid transparent", color: "#e5e5ea", fontSize: 23, opacity: answered && !chosen ? 0.32 : 1 }}>
              {chosen ? <div style={{ width: 30, height: 30, borderRadius: 8, background: GREEN, display: "flex", alignItems: "center", justifyContent: "center" }}><Check size={20} color="#000" strokeWidth={3} /></div> : <Chip>{i + 1}</Chip>}
              {option}
            </div>
          );
        })}
      </div>
      {answered ? <Sent text={q.done} /> : (
        <div style={{ display: "flex", alignItems: "center", gap: 12, height: 62, padding: "0 18px", borderRadius: 16, background: "#1d1d20", color: "#6e6e73", fontSize: 22 }}>
          <span style={{ flex: 1 }}>Type your answer…</span><Chip>space</Chip><span style={{ color: "#8e8e93", fontSize: 19 }}>Discard</span><Chip>E</Chip>
        </div>
      )}
    </div>
  );
};

const ReplyCard: React.FC<{ t: number }> = ({ t }) => {
  const r = I.keys.reply;
  const focused = t >= at(MOMENTS.replySpace);
  const sent = t >= at(MOMENTS.replyEnter) + 0.05;
  const n = typed(t, typeTimes(r.text, at(MOMENTS.replyType)));
  return (
    <div style={{ width: 820, borderRadius: 30, background: PANEL, border: `1px solid ${LINE}`, padding: 30, fontFamily: GEIST, display: "flex", flexDirection: "column", gap: 16, boxShadow: "0 40px 90px rgba(0,0,0,.28)" }}>
      <CardHead t={t} agent={r.agent} status={sent ? `Message sent · ${r.team}` : `Finished just now · ${r.team}`} state={sent ? "working" : "done"} />
      <Bubble>{r.note}</Bubble>
      {sent ? <Sent text={`${r.text} · ${r.done}`} /> : (
        <div style={{ display: "flex", alignItems: "center", gap: 12, height: 62, padding: "0 18px", borderRadius: 16, background: "#1d1d20", border: focused ? `1.5px solid ${ACCENT}` : "1.5px solid transparent", color: n ? "#f5f5f7" : "#6e6e73", fontSize: 23 }}>
          <span style={{ flex: 1 }}>{n ? r.text.slice(0, n) : focused ? "" : `Reply to ${r.agent}…`}{focused ? <span style={{ opacity: blink(t), color: ACCENT }}>|</span> : null}</span>
          <div style={{ width: 40, height: 40, borderRadius: 20, background: n ? ACCENT : "#2a2a2d", display: "flex", alignItems: "center", justifyContent: "center" }}><CornerDownLeft size={20} color="#fff" /></div>
        </div>
      )}
    </div>
  );
};

/* ------------------------------ the code map ------------------------------ */

const MAP_W = 852;
const MAP_H = 350;
// Laid out once per render: areas → folders → files, squarified; colour is edits on a log scale.
const MAP = layoutCodeMap(I.map.files, { x: 0, y: 0, w: MAP_W, h: MAP_H }, { label: 22, pad: 2 });
const MAP_MAX = I.map.files.reduce((m, f) => Math.max(m, f[2]), 1);
const MAP_TILES = MAP.tiles.filter((tile) => tile.rect.w >= 1.2 && tile.rect.h >= 1.2).map((tile) => ({ ...tile, color: churnColor(tile.edits, MAP_MAX), delay: (tile.rect.x / MAP_W) * 0.9 + hash(tile.rect.y * 7.3 + tile.rect.x) * 0.25 }));
const MAP_HOT = MAP.tiles.find((tile) => tile.path === I.map.hottest[0]?.[0]);

const CodeMapPanel: React.FC<{ t: number }> = ({ t }) => {
  const enter = pop(t, BEATS.map);
  const sweep = t - at(MOMENTS.mapTiles);
  const hotMax = Math.max(1, ...I.map.hottest.map((h) => h[1]));
  const ring = MAP_HOT ? clamp01((t - at(MOMENTS.mapHot)) / 0.3) : 0;
  return (
    <div style={{ position: "absolute", left: 800, top: 130, width: 900, padding: "22px 24px 20px", borderRadius: 26, background: "#fff", border: "1px solid rgba(0,0,0,.07)", boxShadow: "0 40px 90px rgba(0,0,0,.14)", transform: `translateY(${(1 - enter) * 60}px)`, opacity: clamp01(enter * 2) }}>
      <div style={{ display: "flex", gap: 36 }}>
        {I.map.stats.map(([value, label], i) => (
          <div key={i} style={{ opacity: grow(t, BEATS.map + 0.3 + i * 0.2) }}>
            <div style={{ fontFamily: GEIST_MONO, fontSize: 34, fontWeight: 600, letterSpacing: "-0.03em", color: INK }}>{value}</div>
            <div style={{ fontSize: 17, color: GREY, marginTop: 2 }}>{label}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "baseline", margin: "16px 0 8px", fontFamily: GEIST_MONO, fontSize: 17, color: "#3a3a3c" }}>
        <span style={{ flex: 1 }}>{I.map.repo}</span>
        <span style={{ fontFamily: GEIST, color: INK, borderBottom: `2px solid ${INK}` }}>Churn</span>
      </div>
      <div style={{ position: "relative", width: MAP_W, height: MAP_H, borderRadius: 6, overflow: "hidden", background: "#f2f2f0" }}>
        {MAP.areas.map((area, i) => area.rect.h > 55 && area.rect.w > 60 ? (
          <div key={`a${i}`} style={{ position: "absolute", left: area.rect.x + 4, top: area.rect.y + 3, fontFamily: GEIST_MONO, fontSize: 13, color: "#48484a", opacity: clamp01(sweep * 3) }}>{area.name}</div>
        ) : null)}
        {MAP_TILES.map((tile, i) => {
          const k = clamp01((sweep - tile.delay) / 0.18);
          if (k <= 0) return null;
          return <div key={i} style={{ position: "absolute", left: tile.rect.x, top: tile.rect.y, width: Math.max(0, tile.rect.w - 0.6), height: Math.max(0, tile.rect.h - 0.6), background: tile.color, opacity: k }} />;
        })}
        {MAP_HOT && ring > 0 ? (
          <div style={{ position: "absolute", left: MAP_HOT.rect.x - 4, top: MAP_HOT.rect.y - 4, width: MAP_HOT.rect.w + 8, height: MAP_HOT.rect.h + 8, borderRadius: 4, border: `2.5px solid ${INK}`, opacity: ring * (0.75 + 0.25 * Math.sin(t * 6)), transform: `scale(${lerp(1.6, 1, easeOut(ring))})` }} />
        ) : null}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, fontSize: 15, color: GREY, opacity: clamp01(sweep * 2) }}>
        0<div style={{ width: 140, height: 8, borderRadius: 4, background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((k) => churnColor(Math.expm1(k * Math.log1p(MAP_MAX)), MAP_MAX)).join(", ")})` }} />{MAP_MAX} {I.map.legend}
      </div>
      <div style={{ fontSize: 19, fontWeight: 600, color: INK, margin: "14px 0 6px", opacity: grow(t, MOMENTS.mapHot - 0.3) }}>Hottest files</div>
      {I.map.hottest.map(([file, edits], i) => {
        const k = grow(t, MOMENTS.mapHot + i * 0.3, 0.45);
        return (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, height: 27, fontFamily: GEIST_MONO, fontSize: 15, color: "#48484a", opacity: clamp01(k * 2) }}>
            <span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{file}</span>
            <div style={{ width: 240, height: 9 }}><div style={{ width: `${(edits / hotMax) * 100 * k}%`, height: 9, borderRadius: 4, background: churnColor(edits, MAP_MAX) }} /></div>
            <span style={{ width: 34, textAlign: "right", color: INK }}>{edits}</span>
          </div>
        );
      })}
    </div>
  );
};

/* ------------------------------ the memory card ------------------------------ */

const MemoryCard: React.FC<{ t: number }> = ({ t }) => {
  const m = I.memory;
  const published = t >= at(MOMENTS.memoryPress) + 0.05;
  const press = clamp01(1 - Math.abs(t - at(MOMENTS.memoryPress)) / 0.1);
  const enter = pop(t, BEATS.memory + 0.3);
  return (
    <div style={{ position: "absolute", left: 800, top: 270, width: 820, borderRadius: 30, background: PANEL, border: `1px solid ${LINE}`, padding: 32, color: "#f5f5f7", boxShadow: "0 40px 90px rgba(0,0,0,.28)", transform: `translateY(${(1 - enter) * 60}px)`, opacity: clamp01(enter * 2) }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 21, color: "#a1a1a6" }}>
        <span style={{ flex: 1 }}>Memory · proposed by {m.agent}</span>
        <div style={{ display: "flex", alignItems: "center", gap: 8, height: 34, padding: "0 14px", borderRadius: 17, background: published ? "rgba(48,209,88,.14)" : "rgba(255,159,10,.14)", color: published ? GREEN : AMBER, fontSize: 18, fontWeight: 600 }}>
          <Status t={t} state={published ? "done" : "waiting"} size={14} />{published ? "Published" : "Quarantined"}
        </div>
      </div>
      <div style={{ fontSize: 40, fontWeight: 600, letterSpacing: "-0.025em", lineHeight: 1.15, margin: "20px 0 14px" }}>“{m.fact}”</div>
      <div style={{ fontSize: 22, color: "#8e8e93", paddingBottom: 22, borderBottom: `1px solid ${LINE}`, opacity: grow(t, BEATS.memory + 1) }}>{m.evidence}</div>
      <div style={{ marginTop: 22 }}>
        {published ? <Sent text={m.done} /> : (
          <div style={{ display: "flex", gap: 14 }}>
            <div style={{ flex: 1, height: 64, borderRadius: 16, background: "#f5f5f7", color: INK, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 25, fontWeight: 600, transform: `scale(${1 - press * 0.04})` }}>{m.publish}<Chip>A</Chip></div>
            <div style={{ width: 220, height: 64, borderRadius: 16, border: "1px solid rgba(255,255,255,.16)", color: "#a1a1a6", display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 25 }}>{m.reject}<Chip>R</Chip></div>
          </div>
        )}
      </div>
    </div>
  );
};

/** Where the memory's evidence came from: a connected app's logo on its own colour, with a caption. */
const SourceTile: React.FC<{ t: number }> = ({ t }) => {
  const source = I.memory.source;
  const { x, y } = keyPos(useLo(), 160, 640);
  if (!source || t < at(BEATS.memory + 0.5) - 0.01) return null;
  const k = pop(t, BEATS.memory + 0.5);
  return (
    <div style={{ position: "absolute", left: x, top: y, display: "flex", flexDirection: "column", gap: 14, opacity: clamp01(k * 2), transform: `translateY(${(1 - k) * 40}px) scale(${lerp(0.85, 1, k)})`, transformOrigin: "0 50%" }}>
      <div style={{ width: 250, height: 130, borderRadius: 30, background: source.tile, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 18px 34px rgba(0,0,0,.18)" }}>
        <Img src={mediaSrc(source.image)} style={{ height: 54, width: "auto" }} />
      </div>
      <div style={{ fontSize: 24, fontWeight: 500, color: GREY, letterSpacing: "-0.01em", opacity: grow(t, BEATS.memory + 1) }}>{source.caption}</div>
    </div>
  );
};

/* ------------------------------ the film ------------------------------ */

export const InboxLaunch: React.FC = () => {
  const { width, height } = useVideoConfig();
  const lo: Lo = { W: width, H: height, story: height > width };
  return <LoCtx.Provider value={lo}><Film lo={lo} /></LoCtx.Provider>;
};

/** Portrait positions for the canvas scene (chips, typed lines, icon tiles). */
const STORY_GRID = {
  chips: [[90, 720], [540, 660], [150, 1080], [580, 1020]],
  activity: [[60, 360], [330, 520], [60, 1260], [300, 1420]],
  icons: [[860, 380], [880, 880], [80, 900], [930, 1200], [500, 1220], [470, 860]],
};

const Film: React.FC<{ lo: Lo }> = ({ lo }) => {
  const { W, H, story } = lo;
  const RAIL = railOf(lo);
  const frame = useCurrentFrame();
  const t = frame / INBOX_LAUNCH_FPS;
  const recording = t >= at(MOMENTS.talkKey) && t < at(MOMENTS.talkRelease);

  // The four accent dots: they frame the canvas, then bracket the headline as it grows.
  // Landscape sets the headline on one line; a story stacks its two parts.
  const fs = story ? 132 : 124;
  const lineChars = `${I.headline.first} ${I.headline.second}`.length;
  const firstW = I.headline.first.length * fs * 0.52;
  const secondW = I.headline.second.length * fs * 0.52;
  const lineW = story ? Math.max(firstW, secondW) : lineChars * fs * 0.52;
  const x0 = W / 2 - lineW / 2;
  const half = fs * 0.55;
  const dotHW = springs(t, 0, [{ at: at(BEATS.grid), to: story ? 400 : 520 }, { at: at(BEATS.headline), to: firstW / 2 + (story ? 50 : 70) }, { at: at(BEATS.second), to: lineW / 2 + (story ? 50 : 70) }, { at: at(BEATS.toast), to: 0 }], { freq: 1.6, damping: 0.85 });
  const dotHH = springs(t, 0, [{ at: at(BEATS.grid), to: story ? 520 : 250 }, { at: at(BEATS.headline), to: story ? half + 30 : 100 }, ...(story ? [{ at: at(BEATS.second), to: half * 2 + 30 }] : []), { at: at(BEATS.toast), to: 0 }], { freq: 1.6, damping: 0.85 });
  const dotCX = springs(t, W / 2, story ? [] : [{ at: at(BEATS.headline), to: x0 + firstW / 2 }, { at: at(BEATS.second), to: W / 2 }], { freq: 1.6, damping: 0.85 });
  const dotCY = springs(t, H / 2, story ? [{ at: at(BEATS.headline), to: H / 2 - half }, { at: at(BEATS.second), to: H / 2 }] : [], { freq: 1.6, damping: 0.85 });
  const dotsOn = t >= at(BEATS.grid) && t < at(BEATS.toast) + 0.4 ? clamp01((t - at(BEATS.grid)) / 0.25) * (1 - easeInOut((t - at(BEATS.toast)) / 0.4)) : 0;
  const glitching = t >= at(BEATS.glitch) && t < at(BEATS.headline);

  // The dark interlude for the call only a person can make.
  const dark = t < at(BEATS.approval) ? 0 : easeInOut((t - at(BEATS.approval)) / 0.35) * (1 - easeInOut((t - at(BEATS.quiet)) / 0.35));

  // The closing push into the quiet inbox, handing off to the end plate.
  const zoomK = easeInOut((t - at(MOMENTS.zoom)) / (at(BEATS.end) - at(MOMENTS.zoom) + 0.3));
  const zoom = Math.exp(lerp(0, Math.log(2.6), zoomK));
  const focus = colPt(lo, 1210, 360);

  const cursor = cursorAt(t, [
    { t: at(BEATS.quiet), x: story ? 700 : 1320, y: story ? 1360 : 860 },
    { t: at(MOMENTS.cursorClick) - 0.05, x: RAIL.x + RAIL.w / 2 + 4, y: RAIL.inboxY + 6 },
    { t: at(MOMENTS.cursorClick), x: RAIL.x + RAIL.w / 2 + 4, y: RAIL.inboxY + 6, click: true },
    { t: at(MOMENTS.zoom), x: RAIL.x + RAIL.w / 2 + 4, y: RAIL.inboxY + 6 },
  ]);

  return (
    <AbsoluteFill style={{ background: CANVAS, fontFamily: GEIST, color: INK, overflow: "hidden" }}>
      {SOUNDTRACK ? <Audio src={SOUNDTRACK} /> : null}

      {/* The light stage: a soft centre and a grid that fades once the rail arrives. */}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 60% 55% at 50% 50%, rgba(255,255,255,.75), rgba(255,255,255,0) 70%)" }} />
      <AbsoluteFill style={{ opacity: 1 - grow(t, BEATS.headline, 0.6) * 0.55 - grow(t, BEATS.toast, 0.6) * 0.45, backgroundImage: "linear-gradient(rgba(0,0,0,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,0,.045) 1px, transparent 1px)", backgroundSize: "72px 72px", backgroundPosition: "-12px -18px" }} />

      <AbsoluteFill style={{ transformOrigin: `${focus.x}px ${focus.y}px`, transform: `scale(${zoom})`, filter: zoomK > 0.55 ? `blur(${(zoomK - 0.55) * 18}px)` : undefined }}>
        {/* 2. The agents on the canvas. */}
        <Layer t={t} from={BEATS.grid} to={BEATS.glitch + 0.4} fade={0.25}>
          <AbsoluteFill style={{ transform: `scale(${lerp(1, 1.05, clamp01((t - at(BEATS.grid)) / (at(BEATS.headline) - at(BEATS.grid))))})` }}>
            {I.agents.map((agent, i) => {
              const k = pop(t, MOMENTS.chips[i]);
              const [x, y] = (story ? STORY_GRID.chips : [[560, 330], [1150, 300], [700, 640], [1250, 600]])[i];
              const Icon = iconOf(agent.icon);
              return (
                <div key={i} style={{ position: "absolute", left: x, top: y, display: "flex", alignItems: "center", gap: 12, padding: "16px 24px", borderRadius: 14, background: "#fff", border: "1px solid rgba(0,0,0,.06)", boxShadow: "0 8px 24px rgba(0,0,0,.06)", fontSize: 24, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", opacity: clamp01(k * 2), transform: `translateY(${(1 - k) * 18}px) scale(${lerp(0.9, 1, k)})` }}>
                  <Icon size={26} strokeWidth={2.2} />{agent.label}
                </div>
              );
            })}
            {I.activity.map((line, i) => {
              const start = at(MOMENTS.activity[i]);
              if (t < start - 0.2) return null;
              const [x, y] = (story ? STORY_GRID.activity : [[200, 200], [1240, 170], [260, 840], [1230, 860]])[i];
              const n = typed(t, typeTimes(line, start, 34));
              return (
                <div key={i} style={{ position: "absolute", left: x, top: y, padding: "14px 20px", borderRadius: 12, background: "rgba(255,255,255,.85)", border: "1px solid rgba(0,0,0,.06)", fontFamily: GEIST_MONO, fontSize: 22, color: "#3a3a3c", opacity: grow(t, MOMENTS.activity[i] - 0.4, 0.2) }}>
                  <span style={{ color: GREY }}>agent@{I.roster.workspace}:~$ </span>{line.slice(0, n)}{n < line.length ? <span style={{ opacity: blink(t) }}>▍</span> : null}
                </div>
              );
            })}
            {[Mail, Calendar, FileText, Database, MessageSquare, Bell].map((Icon, i) => {
              const k = pop(t, 6 + i * 0.35);
              const [x, y] = (story ? STORY_GRID.icons : [[930, 180], [1620, 420], [430, 520], [1560, 760], [1000, 840], [150, 400]])[i];
              return (
                <div key={i} style={{ position: "absolute", left: x, top: y, width: 60, height: 60, borderRadius: 14, background: "#fff", border: "1px solid rgba(0,0,0,.06)", display: "flex", alignItems: "center", justifyContent: "center", opacity: clamp01(k * 2), transform: `scale(${lerp(0.6, 1, k)})` }}>
                  <Icon size={28} strokeWidth={2} />
                </div>
              );
            })}
          </AbsoluteFill>
        </Layer>

        {/* The glitch hand-off: accent blocks flicker in place of the canvas. */}
        {glitching ? Array.from({ length: 12 }, (_, i) => {
          const tick = Math.floor(t * 24);
          if (hash(tick * 7 + i * 13) < 0.45) return null;
          const w = 20 + hash(i * 3 + tick) * 90;
          return <div key={i} style={{ position: "absolute", left: W * 0.15 + hash(i * 17 + tick * 3) * W * 0.68, top: H * 0.15 + hash(i * 29 + tick * 5) * H * 0.7, width: w, height: w * (0.4 + hash(i + tick) * 1.6), background: ACCENT, opacity: 0.9 }} />;
        }) : null}

        {/* 3. The headline lands on the drop. */}
        <Layer t={t} from={BEATS.headline} to={BEATS.toast}>
          <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
            <div style={{ display: "flex", flexDirection: story ? "column" : "row", alignItems: "center", gap: story ? "0.02em" : "0.28em", fontSize: fs, lineHeight: story ? 1.05 : undefined, fontWeight: 600, letterSpacing: "-0.045em", whiteSpace: "nowrap" }}>
              {[I.headline.first, I.headline.second].map((part, i) => {
                const k = spring01(t - at(i ? BEATS.second : BEATS.headline + 0.2), { freq: 2.4, damping: 0.86 });
                return <span key={i} style={{ display: "inline-block", overflow: "hidden", paddingBottom: "0.1em", marginBottom: "-0.1em" }}><span style={{ display: "inline-block", transform: `translateY(${(1 - k) * 105}%)` }}>{part}</span></span>;
              })}
            </div>
          </AbsoluteFill>
        </Layer>
        {dotsOn > 0 ? [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy], i) => (
          <div key={i} style={{ position: "absolute", left: dotCX + sx * dotHW - 9, top: dotCY + sy * dotHH - 9, width: 18, height: 18, borderRadius: 9, background: ACCENT, opacity: dotsOn }} />
        )) : null}

        {/* 4. The rail asks for you. */}
        <Layer t={t} from={BEATS.toast + 0.6} to={BEATS.keys}>
          {/* One notification: the company's mark, the line, and a waiting dot — it springs out of the rail. */}
          <div style={{ position: "absolute", right: story ? 150 : 200, top: story ? 890 : 480, display: "flex", alignItems: "center", gap: 20, padding: "12px 34px 12px 12px", borderRadius: 60, background: INK, color: "#fff", fontSize: 44, fontWeight: 500, letterSpacing: "-0.02em", boxShadow: "0 24px 60px rgba(0,0,0,.22)", transform: `scale(${lerp(0.7, 1, pop(t, BEATS.toast + 0.6))})`, transformOrigin: "100% 50%" }}>
            <div style={{ transform: `scale(${lerp(0.6, 1, pop(t, BEATS.toast + 0.9))}) rotate(${(1 - pop(t, BEATS.toast + 0.9)) * -12}deg)` }}><Mark size={72} /></div>
            {I.toast}
            <Status t={t} state="waiting" size={18} />
          </div>
        </Layer>

        {/* 5. Answer in a keystroke: two questions, then a reply. */}
        <Layer t={t} from={BEATS.keys} to={BEATS.talk}>
          <Title t={t} from={BEATS.keys} title={I.keys.title} />
          <Col>{(() => {
            // The cards arrive tilted and settle flat within about a second, so the type reads crisp.
            const tilt = 1 - spring01(t - at(BEATS.keys) - 0.15, { freq: 1.1, damping: 0.95 });
            const slide = (enter: number, exit: number | null) => {
              const inK = spring01(t - at(enter), { freq: 1.8, damping: 0.86 });
              const outK = exit === null ? 0 : spring01(t - at(exit), { freq: 1.8, damping: 0.86 });
              return { transform: `translateY(${(1 - inK) * 900 - outK * 1000}px)`, opacity: clamp01(inK * 3) * (1 - clamp01(outK * 1.4)) };
            };
            return (
              <div style={{ position: "absolute", left: 800, top: 140, perspective: tilt > 0.002 ? 1800 : undefined }}>
                <div style={tilt > 0.002 ? { transformStyle: "preserve-3d", transform: `rotateY(${-12 * tilt}deg) rotateX(${5 * tilt}deg)` } : undefined}>
                  <div style={{ position: "absolute", ...slide(BEATS.keys, BEATS.q2) }}><QuestionCard t={t} q={I.keys.questions[0]} answeredAt={MOMENTS.q1Press} /></div>
                  <div style={{ position: "absolute", ...slide(BEATS.q2, BEATS.reply) }}><QuestionCard t={t} q={I.keys.questions[1]} answeredAt={MOMENTS.q2Press} /></div>
                  <div style={{ position: "absolute", top: 160, ...slide(BEATS.reply, null) }}><ReplyCard t={t} /></div>
                </div>
              </div>
            );
          })()}</Col>
          <Keycap t={t} label={String(I.keys.questions[0].pick)} show={MOMENTS.q1Key} press={MOMENTS.q1Press} hide={BEATS.q2} x={220} y={640} />
          <Keycap t={t} label={String(I.keys.questions[1].pick)} show={MOMENTS.q2Key} press={MOMENTS.q2Press} hide={BEATS.reply} x={220} y={640} />
          <Keycap t={t} label="space" wide show={BEATS.reply + 0.2} press={MOMENTS.replySpace} hide={MOMENTS.replyType + 1.2} x={160} y={640} />
          <Keycap t={t} label={<CornerDownLeft size={54} strokeWidth={2.2} />} show={MOMENTS.replyEnter - 0.8} press={MOMENTS.replyEnter} x={220} y={640} />
        </Layer>

        {/* 6. Press to talk: a spoken request becomes a routed task. */}
        <Layer t={t} from={BEATS.talk} to={BEATS.roster}>
          <Title t={t} from={BEATS.talk} title={I.talk.title} sub={I.talk.sub} />
          <Keycap t={t} label="⌥" show={BEATS.talk + 0.2} press={MOMENTS.talkKey} hold={MOMENTS.talkRelease} x={220} y={700} />
          <Col>{(() => {
            const k = pop(t, MOMENTS.talkKey);
            // Dark while listening; on release it crossfades to the light "routed" pill.
            const sentK = easeInOut((t - at(MOMENTS.talkRelease)) / 0.2);
            const n = typed(t, typeTimes(I.talk.phrase, at(MOMENTS.talkType), 13));
            const row: React.CSSProperties = { position: "absolute", inset: 0, display: "flex", alignItems: "center", gap: 18, padding: "0 34px" };
            return (
              <div style={{ position: "absolute", left: 800, top: 492, width: 820, height: 96, borderRadius: 48, overflow: "hidden", background: PANEL, border: `1px solid ${LINE}`, boxShadow: "0 30px 70px rgba(0,0,0,.2)", fontSize: 34, fontWeight: 500, letterSpacing: "-0.02em", opacity: clamp01(k * 2), transform: `scale(${lerp(0.9, 1, k) * (sentK > 0 ? lerp(0.96, 1, pop(t, MOMENTS.talkRelease)) : 1)})` }}>
                <div style={{ ...row, color: "#f5f5f7", opacity: 1 - sentK }}>
                  <div style={{ display: "flex", gap: 5, alignItems: "center", height: 40 }}>{[0, 1, 2, 3, 4].map((b) => <div key={b} style={{ width: 6, height: 10 + 26 * Math.abs(Math.sin(t * 9 + b * 1.3)) * (n < I.talk.phrase.length ? 1 : 0.3), borderRadius: 3, background: ACCENT }} />)}</div>
                  <span>{I.talk.phrase.slice(0, n)}</span>
                </div>
                {sentK > 0 ? (
                  <div style={{ ...row, background: "#fff", color: INK, opacity: sentK }}>
                    <div style={{ width: 34, height: 34, borderRadius: 17, background: GREEN, display: "flex", alignItems: "center", justifyContent: "center" }}><Check size={22} color="#000" strokeWidth={3} /></div>
                    <span style={{ flex: 1 }}>{I.talk.sent}</span>
                    <div style={{ width: 16, height: 16, borderRadius: 8, background: ACCENT }} />
                  </div>
                ) : null}
              </div>
            );
          })()}</Col>
        </Layer>

        {/* 7. See every agent: the roster turns green. */}
        <Layer t={t} from={BEATS.roster} to={BEATS.map}>
          <Title t={t} from={BEATS.roster} title={I.roster.title} sub={I.roster.sub} />
          <Col><div style={{ position: "absolute", left: 800, top: 220, width: 820, borderRadius: 30, background: PANEL, border: `1px solid ${LINE}`, padding: "26px 30px", boxShadow: "0 40px 90px rgba(0,0,0,.28)", color: "#e5e5ea", transform: `translateY(${(1 - pop(t, BEATS.roster)) * 60}px)` }}>
            <div style={{ fontSize: 20, color: "#8e8e93", marginBottom: 10 }}>{I.roster.workspace}</div>
            {(() => {
              let index = 0;
              return I.roster.groups.map((group, g) => (
                <div key={g} style={{ marginTop: g ? 18 : 0 }}>
                  <div style={{ fontSize: 19, color: "#8e8e93", textTransform: "uppercase", letterSpacing: "0.08em", margin: "6px 0 8px" }}>{group.name} · {group.rows.length}</div>
                  {group.rows.map((row) => {
                    const i = index++;
                    const k = grow(t, MOMENTS.rosterRows + i * 0.25, 0.3);
                    const state: DotState = t >= at(MOMENTS.rosterGreen) + i * 0.4 * B ? "done" : i === 1 ? "waiting" : "working";
                    const Icon = iconOf(row.icon);
                    return (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 16, height: 62, padding: "0 14px", borderRadius: 14, background: state === "done" ? `rgba(48,209,88,${0.1 * (1 - easeOut((t - at(MOMENTS.rosterGreen) - i * 0.4 * B) / 0.8))})` : "transparent", fontSize: 26, opacity: k, transform: `translateX(${(1 - k) * 30}px)` }}>
                        <Status t={t} state={state} size={20} />
                        <Icon size={24} color="#a1a1a6" />
                        <span style={{ flex: 1 }}>{row.name}</span>
                        <span style={{ fontSize: 20, color: state === "done" ? GREEN : "#8e8e93" }}>{state === "done" ? "done" : state}</span>
                      </div>
                    );
                  })}
                </div>
              ));
            })()}
          </div></Col>
        </Layer>

        {/* 8. See where the work lands: the code map, measured. */}
        <Layer t={t} from={BEATS.map} to={BEATS.memory}>
          <Title t={t} from={BEATS.map} title={I.map.title} sub={I.map.sub} />
          <Col><CodeMapPanel t={t} /></Col>
        </Layer>

        {/* 9. Nothing learned without you: a proposed memory, sourced from a connected app, waits for review. */}
        <Layer t={t} from={BEATS.memory} to={BEATS.approval}>
          <Title t={t} from={BEATS.memory} title={I.memory.title} sub={I.memory.sub} />
          <Col><MemoryCard t={t} /></Col>
          {I.memory.source ? <SourceTile t={t} /> : <Keycap t={t} label="A" show={MOMENTS.memoryKey} press={MOMENTS.memoryPress} x={220} y={700} />}
        </Layer>

        {/* 10. The dark interlude: a call only a person can make. */}
        <AbsoluteFill style={{ background: "#0a0a0b", opacity: dark }} />
        <Layer t={t} from={BEATS.approval + 0.2} to={BEATS.quiet}>
          <Title t={t} from={BEATS.approval + 0.2} title={I.approval.title} sub={I.approval.sub} dark />
          <Col>{(() => {
            const approved = t >= at(MOMENTS.approvalPress) + 0.05;
            const press = clamp01(1 - Math.abs(t - at(MOMENTS.approvalPress)) / 0.1);
            return (
              <div style={{ position: "absolute", left: 800, top: 230, width: 820, borderRadius: 30, background: "#161618", border: "1px solid rgba(255,255,255,.1)", padding: 34, color: "#f5f5f7", transform: `translateY(${(1 - pop(t, BEATS.approval + 0.6)) * 60}px)`, opacity: grow(t, BEATS.approval + 0.6) }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 21, color: "#a1a1a6" }}>
                  <ShieldCheck size={24} color={approved ? GREEN : AMBER} />{approved ? "Approved" : "Approval needed"}
                </div>
                <div style={{ fontSize: 40, fontWeight: 600, letterSpacing: "-0.02em", margin: "14px 0 22px" }}>{I.approval.action}</div>
                {I.approval.rows.map(([label, value], i) => (
                  <div key={i} style={{ display: "flex", height: 54, alignItems: "center", borderTop: `1px solid ${LINE}`, fontSize: 24, opacity: grow(t, BEATS.approval + 1.1 + i * 0.35) }}>
                    <span style={{ width: 240, color: "#8e8e93" }}>{label}</span>
                    <span style={{ fontFamily: /sha|[0-9a-f]{4}…/.test(value) ? GEIST_MONO : GEIST }}>{value}</span>
                  </div>
                ))}
                <div style={{ marginTop: 24 }}>
                  {approved ? <Sent text={I.approval.done} /> : (
                    <div style={{ display: "flex", gap: 14 }}>
                      <div style={{ flex: 1, height: 64, borderRadius: 16, background: "#f5f5f7", color: INK, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 25, fontWeight: 600, transform: `scale(${1 - press * 0.04})` }}>{I.approval.approve}<CornerDownLeft size={22} /></div>
                      <div style={{ width: 200, height: 64, borderRadius: 16, border: "1px solid rgba(255,255,255,.16)", color: "#a1a1a6", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 25 }}>{I.approval.decline}</div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}</Col>
          <Keycap t={t} label={<CornerDownLeft size={54} strokeWidth={2.2} />} show={MOMENTS.approvalKey} press={MOMENTS.approvalPress} x={220} y={700} />
        </Layer>

        {/* 9. The quiet inbox. */}
        <Layer t={t} from={MOMENTS.cursorClick + 0.1} to={BEATS.end} keep>
          <Col>{(() => {
            const k = spring01(t - at(MOMENTS.cursorClick + 0.1), { freq: 2.4, damping: 0.8 });
            return (
              <div style={{ position: "absolute", left: 800, top: 230, width: 760, borderRadius: 30, background: PANEL, border: `1px solid ${LINE}`, padding: "28px 32px 34px", color: "#f5f5f7", transformOrigin: "100% 20%", transform: `scale(${lerp(0.6, 1, k)}) translateX(${(1 - k) * 120}px)`, opacity: clamp01(k * 2), boxShadow: "0 40px 90px rgba(0,0,0,.25)" }}>
                <div style={{ display: "flex", alignItems: "center", fontSize: 30, fontWeight: 600 }}>
                  <span style={{ flex: 1 }}>Inbox</span>
                  <div style={{ width: 40, height: 40, borderRadius: 20, background: "#2a2a2d", display: "flex", alignItems: "center", justifyContent: "center" }}><X size={20} color="#a1a1a6" /></div>
                </div>
                <div style={{ display: "flex", gap: 24, marginTop: 26, alignItems: "flex-start" }}>
                  <Mark size={84} />
                  <div>
                    <div style={{ fontSize: 36, fontWeight: 600, letterSpacing: "-0.02em" }}>{I.quiet.title}</div>
                    <div style={{ fontSize: 25, color: "#a1a1a6", marginTop: 8, lineHeight: 1.3 }}>{I.quiet.sub}</div>
                  </div>
                </div>
              </div>
            );
          })()}</Col>
        </Layer>

        <Rail t={t} recording={recording} />
        {t >= at(BEATS.quiet) && t < at(BEATS.end) ? <Pointer x={cursor.x} y={cursor.y} press={cursor.press} opacity={grow(t, BEATS.quiet, 0.3)} /> : null}
      </AbsoluteFill>

      {/* 1. Photo plates, hard cuts on the beat. */}
      {I.plates.map((plate, i) => {
        if (t < at(BEATS.plates + i) || t >= at(BEATS.plates + i + 1)) return null;
        const local = (t - at(i)) / B;
        const Icon = iconOf(plate.icon);
        return <PhotoCard key={i} image={plate.image} zoom={lerp(1.1, 1.02, easeOut(local))}><div style={{ position: "relative", display: "flex", alignItems: "center", gap: 28, padding: "36px 60px", color: "#fff", fontSize: 120, fontWeight: 600, letterSpacing: "-0.045em" }}>
          <div style={{ width: 104, height: 104, borderRadius: 26, border: "8px solid #fff", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon size={58} strokeWidth={2.6} color="#fff" /></div>
          {plate.label}
          {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([sx, sy], d) => <div key={d} style={{ position: "absolute", left: sx ? undefined : -8, right: sx ? -8 : undefined, top: sy ? undefined : -8, bottom: sy ? -8 : undefined, width: 16, height: 16, borderRadius: 8, background: "#fff" }} />)}
        </div></PhotoCard>;
      })}

      {/* 10. The end card over a photo. */}
      {t >= at(BEATS.end) - 0.3 ? (
        <AbsoluteFill style={{ opacity: easeInOut((t - at(BEATS.end) + 0.3) / 0.5) }}>
          <PhotoCard image={I.end.image} zoom={lerp(1.08, 1, easeOut((t - at(BEATS.end)) / (at(BEATS.total) - at(BEATS.end))))} dim={0.42}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 30, color: "#fff" }}>
              <BrandMark brand={brand} height={140} color="#fff" font={GEIST} progress={(letter) => spring01(t - at(BEATS.end + 0.4) - letter * 0.07, { freq: 2.2, damping: 0.8 })} />
              {/* In a story the line breaks at its first comma, so neither line is left with one word. */}
              <div style={{ fontSize: 46, fontWeight: 500, letterSpacing: "-0.02em", maxWidth: story ? 860 : undefined, textAlign: "center", lineHeight: 1.2, whiteSpace: story ? "pre-line" : undefined, opacity: grow(t, BEATS.end + 1.4, 0.5), transform: `translateY(${(1 - grow(t, BEATS.end + 1.4, 0.5)) * 16}px)` }}>{story ? I.end.tagline.replace(/,\s+/, ",\n") : I.end.tagline}</div>
              {I.end.url ? <div style={{ fontSize: 26, color: "rgba(255,255,255,.75)", opacity: grow(t, BEATS.end + 2.4, 0.5) }}>{I.end.url}</div> : null}
            </div>
          </PhotoCard>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

/** A full-bleed photo, slightly dimmed, with content centred over it. */
const PhotoCard: React.FC<{ image: string; zoom: number; dim?: number; children: React.ReactNode }> = ({ image, zoom, dim = 0.28, children }) => (
  <AbsoluteFill style={{ background: "#000", alignItems: "center", justifyContent: "center", fontFamily: GEIST }}>
    <Img src={mediaSrc(image)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoom})` }} />
    <AbsoluteFill style={{ background: `rgba(0,0,0,${dim})` }} />
    <AbsoluteFill style={{ background: "radial-gradient(ellipse 70% 60% at 50% 50%, rgba(0,0,0,0), rgba(0,0,0,.35))" }} />
    {children}
  </AbsoluteFill>
);

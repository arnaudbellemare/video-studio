import React from "react";
import { BrandMark } from "../../brand/BrandMark";
import { Logo } from "../../brand/Logo";
import { Bot, Brain, Calendar, Check, Inbox, Lock, Mail, Paperclip, Receipt, ShieldCheck, Target, UserCheck, type LucideIcon } from "lucide-react";
import { useStage } from "../stage";
import { L } from "../v3/kit";
import { GMONO, INK7, SANS, SERIF, Settle, Sfx, Spoken, WARM, w, wordAt, wordsFor } from "./kit";
import type { V11SceneId } from "./story";
import { CardShot, ICONS, Night, STATUS, ShotScreen, Warm, type P } from "./scenes";
import { S } from "./slots";
import { BRAND, MONITOR, NIGHT_DOTS, TALL_COS_LOGO, Tile, accentOr } from "./brand";

/**
 * Version XI, 9:16: the same film recomposed for a phone (Instagram Stories, 1080x1920).
 * Every scene keeps its animation, cue words and timing; only the layout changes. Text and
 * UI live inside Meta's safe box (stage.ts): x in [80, 1000], y in [269, 1248]. Outside it
 * only background and decoration continue (particles, ghost chips, monitor stand).
 */

/** The safe box and helpers for this frame. */
function useBox() {
  const st = useStage();
  const x = st.safe.side;
  return { st, x, width: st.W - 2 * x, top: st.safe.top, bottom: st.H - st.safe.bottom };
}

/** Left-aligned column of content that starts at the top of the safe box. */
const Column: React.FC<{ gap?: number; children: React.ReactNode; top?: number; justify?: "flex-start" | "center" }> = ({ gap = 28, children, top, justify = "flex-start" }) => {
  const { x, width, top: safeTop, bottom } = useBox();
  const y = top ?? safeTop + 18;
  return <div style={{ position: "absolute", left: x, top: y, width, height: bottom - y, display: "flex", flexDirection: "column", justifyContent: justify, gap }}>{children}</div>;
};

/** Lines a sentence wraps to at font size `size` in `width` px (Spoken words: about 0.56 em a letter plus a 0.25 em gap). */
function linesAt(text: string, size: number, width: number): number {
  let lines = 1;
  let used = 0;
  for (const word of text.split(" ")) {
    const wordWidth = (word.length * 0.56 + 0.25) * size;
    if (used > 0 && used + wordWidth > width) { lines += 1; used = 0; }
    used += wordWidth;
  }
  return lines;
}

/** The largest font size, from `base` down, at which the sentence fits `maxLines` lines. */
function fit(text: string, base: number, maxLines: number, width: number): number {
  let size = base;
  while (size > 40 && linesAt(text, size, width) > maxLines) size -= 2;
  return size;
}

const sentenceOf = (index: number) => wordsFor(index)[0].map((word) => word.text).join(" ");

/** Two-line split of a held phrase, as even as the words allow. */
function splitLines(text: string): string[] {
  const words = text.split(" ");
  if (words.length < 2) return [text];
  let best = 1;
  let gap = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const d = Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
    if (d < gap) { gap = d; best = i; }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

const Pill: React.FC<{ color: string; children: React.ReactNode; size?: number }> = ({ color, children, size = 20 }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 9, padding: "7px 16px", borderRadius: 999, border: `1px solid ${L.border}`, background: L.paper, fontFamily: SANS, fontSize: size, fontWeight: 500, color: L.text, whiteSpace: "nowrap" }}>
    <span style={{ width: 9, height: 9, borderRadius: "50%", background: color }} />
    {children}
  </span>
);

const Avatar: React.FC<{ initials: string; size?: number }> = ({ initials, size = 44 }) => (
  <div style={{ width: size, height: size, borderRadius: "50%", display: "grid", placeItems: "center", background: L.raised, border: `1px solid ${L.borderStrong}`, fontFamily: SANS, fontSize: size * 0.36, fontWeight: 600, color: L.ink, flexShrink: 0 }}>{initials}</div>
);

const CARD: React.CSSProperties = { borderRadius: 28, background: "#fff", border: `1px solid ${L.border}`, boxShadow: "0 30px 80px rgba(20,20,30,.1)", fontFamily: SANS };

/* ============================== COLD OPEN ============================== */

/** The particle wave, laid out for a tall frame: it fills the lower half as background. */
const TallParticles: React.FC<{ t: number; intensity: number; W: number; H: number }> = ({ t, intensity, W, H }) => {
  const dots: React.ReactNode[] = [];
  const cols = 56;
  const rows = 26;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const u = c / (cols - 1);
      const depth = r / (rows - 1);
      const wave = Math.sin(u * 7 + t / 18 + depth * 3) * 60 + Math.cos(u * 3 - t / 30) * 44;
      const persp = 0.35 + depth * 0.95;
      const x = W / 2 + (u - 0.5) * 1900 * persp;
      const y = H * 0.5 + depth * H * 0.38 + wave * persp * 0.9;
      const bright = 0.15 + 0.6 * depth * (0.5 + 0.5 * Math.sin(u * 11 + t / 9 + r));
      dots.push(<circle key={`${r}-${c}`} cx={x} cy={y} r={1.1 + depth * 2.2} fill={NIGHT_DOTS} opacity={bright * intensity} />);
    }
  }
  return <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>{dots}</svg>;
};

export function SignalsTall({ t, index }: P) {
  const { st, x, width, top } = useBox();
  return (
    <>
      <Night />
      <TallParticles t={t} intensity={w(t, 0, 30)} W={st.W} H={st.H} />
      <div style={{ position: "absolute", left: x, top: top + 12, width, display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 40, rowGap: 34 }}>
        {S.signals.map(({ label, value }, i) => (
          <div key={i} style={{ opacity: w(t, 14 + i * 8, 10) }}>
            <div style={{ fontFamily: GMONO, fontSize: 20, letterSpacing: "0.16em", color: "rgba(255,255,255,.55)" }}>{label}</div>
            <div style={{ marginTop: 6, fontFamily: GMONO, fontSize: 58, color: "#fff", fontVariantNumeric: "tabular-nums" }}>{Math.round(value * (0.82 + 0.18 * w(t, 14, 110))).toLocaleString("en-US")}</div>
          </div>
        ))}
      </div>
      <div style={{ position: "absolute", left: x, top: top + 300, width }}>
        <Spoken words={wordsFor(index)[0]} t={t} dark size={92} align="left" lineHeight={1.12} />
      </div>
    </>
  );
}

const CHANNEL_CUES = ["emails", "messages", "invoices", "calls"] as const;

export function ChannelsTall({ t, index }: P) {
  const { st, x, width, top } = useBox();
  const times = CHANNEL_CUES.map((cue) => wordAt(index, cue));
  const shot = times.reduce((found, at, i) => (t >= at - 2 ? i : found), 0);
  const y0 = top + 210;
  return (
    <>
      <Night />
      {shot === 0 ? (
        <div style={{ position: "absolute", left: x, top: y0, width, fontFamily: GMONO, fontSize: 28, color: "rgba(255,255,255,.85)" }}>
          {S.inbox.map((line, i) => (
            <div key={i} style={{ height: 116, borderBottom: "1px solid rgba(255,255,255,.1)", display: "flex", alignItems: "center", gap: 22, opacity: w(t, i * 2, 6) }}>
              <Mail size={28} color="rgba(255,255,255,.5)" style={{ flexShrink: 0 }} /> <span style={{ whiteSpace: "nowrap" }}>{line}</span>
            </div>
          ))}
        </div>
      ) : null}
      {shot === 1 ? (
        <div style={{ position: "absolute", left: x, top: y0, width, boxSizing: "border-box", padding: "22px 34px", border: "1px solid rgba(255,255,255,.18)", fontFamily: GMONO, color: "#e9edf2" }}>
          {S.chat.map((line, i) => (
            <div key={i} style={{ height: 114, display: "flex", flexDirection: "column", justifyContent: "center", gap: 6, opacity: w(t - times[1], i * 2, 5), borderTop: i ? "1px solid rgba(255,255,255,.07)" : "none" }}>
              <div style={{ fontSize: 22, color: "rgba(255,255,255,.5)" }}>{line.time} · <span style={{ color: "#e9edf2" }}>{line.who}</span></div>
              <div style={{ fontSize: 28 }}>{line.text}</div>
            </div>
          ))}
        </div>
      ) : null}
      {shot === 2 ? (
        <div style={{ position: "absolute", left: x, top: y0, width, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10, fontFamily: GMONO, fontSize: 24, color: "#e9edf2" }}>
          {Array.from({ length: 40 }, (_, i) => (
            <div key={i} style={{ padding: "13px 12px", border: "1px solid rgba(255,255,255,.12)", whiteSpace: "nowrap", color: i % 7 === 3 ? "#fff" : "rgba(255,255,255,.7)", opacity: w(t - times[2], i % 12, 4) }}>
              {i % 4 === 0 ? `${S.invoices.prefix}${S.invoices.first + i}` : `${S.invoices.currency}${(((i * 379) % 9000) + 120).toLocaleString("en-US")}`}
            </div>
          ))}
        </div>
      ) : null}
      {shot === 3 ? (
        <svg width={st.W} height={st.H} style={{ position: "absolute", inset: 0 }}>
          {Array.from({ length: 92 }, (_, i) => {
            const h = 24 + Math.abs(Math.sin(i * 0.7 + t / 3)) * 380 * (0.4 + 0.6 * Math.abs(Math.sin(i / 9)));
            return <rect key={i} x={x + i * 10} y={y0 + 250 - h / 2} width={6} height={h} rx={3} fill={NIGHT_DOTS} opacity={0.78} />;
          })}
          <text x={x} y={y0 + 520} fill="rgba(255,255,255,.7)" fontFamily="monospace" fontSize="30">{S.callLabel}</text>
        </svg>
      ) : null}
      <div style={{ position: "absolute", left: x, top: top + 10, fontFamily: SANS, fontSize: 116, fontWeight: 600, letterSpacing: "-0.04em", color: "#fff" }}>{S.channelTitles[shot]}</div>
      {times.map((at, i) => <Sfx key={i} at={at - 2} src="click" volume={0.3} />)}
    </>
  );
}

/* ============================== LIGHT WORLD ============================== */

export function ToolsTall({ t, dur, index }: P) {
  const { st, x, width, top } = useBox();
  const dozens = wordAt(index, "dozens");
  const exit = dur - 14;
  const lines = splitLines(S.toolsPhrase);
  const longest = Math.max(...lines.map((line) => line.length));
  const size = Math.min(210, Math.floor(width / (longest * 0.5)));
  const lead = size * 1.06;
  const chipBlock = 190; // two rows of chips
  const gapBlock = 44;
  const blockH = 2 * chipBlock + 2 * gapBlock + lines.length * lead;
  const blockTop = (top + st.H - st.safe.bottom) / 2 - blockH / 2;
  const phraseTop = blockTop + chipBlock + gapBlock;
  const chipW = 280;
  const gap = (width - 3 * chipW) / 2;
  return (
    <>
      <Warm />
      <div style={{ position: "absolute", inset: 0, opacity: 1 - w(t, exit, 10) }}>
        {S.tools.map(({ icon, label }, i) => {
          const Icon = ICONS[icon];
          const above = i % 2 === 0;
          const slot = Math.floor(i / 2);
          const col = slot % 3;
          const row = Math.floor(slot / 3);
          const arc = col === 1 ? 16 : 0; // the two rows bow gently away from the phrase
          const yTop = above ? blockTop + row * 110 - arc : phraseTop + lines.length * lead + gapBlock + row * 110 + arc;
          const k = w(t, 1 + i * 3, 12);
          return (
            <div key={i} style={{ position: "absolute", left: x + col * (chipW + gap), top: yTop + Math.sin((t + i * 23) / 36) * 6, opacity: k, transform: `scale(${0.82 + 0.18 * k})`, filter: k < 0.98 ? `blur(${(1 - k) * 8}px)` : undefined }}>
              <div style={{ width: chipW, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 14, padding: "20px 22px", borderRadius: 22, background: "#fff", border: `1px solid ${L.border}`, boxShadow: "0 18px 44px rgba(20,20,30,.09)", fontFamily: SANS, fontSize: 28, color: INK7, whiteSpace: "nowrap" }}>
                <Icon size={32} strokeWidth={1.7} color={accentOr(INK7)} style={{ flexShrink: 0 }} /> {label}
              </div>
            </div>
          );
        })}
      </div>
      {lines.map((line, i) => <Settle key={i} text={line} t={t} enter={dozens - 6} exit={exit} size={size} y={phraseTop + i * lead} width={st.W} />)}
      <Sfx at={dozens - 4} src="click" volume={0.22} />
    </>
  );
}

export function ConversationsTall({ t, index }: P) {
  const { st, x, width, top, bottom } = useBox();
  const hundreds = wordAt(index, "hundreds");
  const conversations = wordAt(index, "conversations");
  const push = 1 + 0.035 * w(t, hundreds, 90);
  const chipW = 360;
  const size = Math.min(146, Math.floor((width - 40) / 6.6));
  const lead = size * 1.08;
  const midY = (top + bottom) / 2;
  return (
    <>
      <Warm />
      <div style={{ position: "absolute", inset: 0, transform: `scale(${push})` }}>
        {Array.from({ length: 30 }, (_, i) => {
          const col = i % 2, row = Math.floor(i / 2);
          const cx = 110 + col * 440 + (row % 2) * 30;
          const cy = 45 + row * 130;
          const k = w(t, conversations - 6 + ((i * 7) % 30) * 1.4, 12);
          // Only chips fully inside the safe box carry names; the rest continue the wall as shapes.
          const margin = 34;
          const readable = cx >= x + margin && cx + chipW <= x + width - margin && cy >= top + margin && cy + 68 <= bottom - margin;
          const name = S.counterparties[i % S.counterparties.length];
          return (
            <div key={i} style={{ position: "absolute", left: cx, top: cy + Math.sin((t + i * 17) / 40) * 5, opacity: k * 0.9, filter: k < 0.98 ? `blur(${(1 - k) * 6}px)` : undefined }}>
              <div style={{ width: chipW, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", borderRadius: 16, background: "#fff", border: `1px solid ${L.border}`, boxShadow: "0 10px 28px rgba(20,20,30,.06)", fontFamily: SANS, fontSize: 22, color: L.secondary, whiteSpace: "nowrap" }}>
                {readable ? (
                  <>
                    <Avatar initials={name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()} size={40} />
                    {name}
                    <span style={{ marginLeft: "auto", fontFamily: GMONO, fontSize: 16, color: "#8f8a80" }}>{`${3 + ((i * 11) % 27)} ${S.messagesUnit}`}</span>
                  </>
                ) : (
                  <>
                    <div style={{ width: 40, height: 40, borderRadius: "50%", background: L.raised, border: `1px solid ${L.borderStrong}`, flexShrink: 0 }} />
                    <div style={{ width: 120 + ((i * 37) % 70), height: 12, borderRadius: 6, background: "#ddd9cf" }} />
                    <div style={{ marginLeft: "auto", width: 46, height: 10, borderRadius: 5, background: "#e8e4db" }} />
                  </>
                )}
              </div>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 0, right: 0, top: midY - 340, height: 680, background: `radial-gradient(50% 50% at 50% 50%, ${WARM} 60%, rgba(244,242,238,0) 100%)` }} />
        <Settle text={S.conversationsPhrase[0]} t={t} enter={Math.max(0, hundreds - 10)} enterLength={14} size={size} y={midY - lead - 4} width={st.W} />
        <Settle text={S.conversationsPhrase[1]} t={t} enter={conversations - 8} size={size} y={midY - 4} width={st.W} />
      </div>
    </>
  );
}

/** Typed text on a fixed layout: the rest is laid out invisibly, so lines never re-wrap while typing. */
const TypedTall: React.FC<{ text: string; t: number; start: number; cps: number; size: number }> = ({ text, t, start, cps, size }) => {
  const n = Math.max(0, Math.floor((t - start) * cps));
  const cursor = Math.floor(t / 14) % 2 === 0 ? INK7 : "transparent";
  return (
    <div style={{ fontFamily: SANS, fontSize: size, fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1.08, color: INK7, textWrap: "balance" } as React.CSSProperties}>
      {/* the cursor is the right edge of the typed text, so it can never wrap onto a line of its own */}
      <span style={{ paddingRight: 22, marginRight: -22, backgroundImage: `linear-gradient(${cursor}, ${cursor})`, backgroundSize: "6px 0.84em", backgroundPosition: "right 0.1em", backgroundRepeat: "no-repeat" }}>{text.slice(0, n)}</span>
      <span style={{ opacity: 0 }}>{text.slice(n)}</span>
    </div>
  );
};

export function ChangesTall({ t, dur }: P) {
  const { x, width, top, bottom } = useBox();
  const cps = Math.max(0.6, S.togetherLine.length / Math.max(1, dur - 16));
  return (
    <>
      <Warm />
      <div style={{ position: "absolute", left: x, top, width, height: bottom - top, display: "flex", alignItems: "center" }}>
        <TypedTall text={S.togetherLine} t={t} start={6} cps={cps} size={168} />
      </div>
      <Sfx at={6} src="click" volume={0.2} />
    </>
  );
}

/** Understand the company: the sentence above, the company profile below. */
export function UnderstandTall({ t, index }: P) {
  const goals = wordAt(index, "goals");
  const people = wordAt(index, "people");
  const measure = wordAt(index, "measure");
  const section = (at: number) => ({ opacity: w(t, at - 4, 12), transform: `translateY(${(1 - w(t, at - 4, 12)) * 14}px)` });
  const label = { fontFamily: GMONO, fontSize: 18, letterSpacing: "0.14em", color: L.tertiary, marginBottom: 6 } as const;
  const row = { display: "flex", alignItems: "center", gap: 14, height: 60, borderTop: `1px solid ${L.border}`, fontSize: 26, color: INK7, whiteSpace: "nowrap" } as const;
  return (
    <>
      <Warm />
      <Column gap={26}>
        <Spoken words={wordsFor(index)[0]} t={t} size={66} align="left" lineHeight={1.16} />
        <div style={{ ...CARD, padding: "26px 34px 28px", opacity: w(t, goals - 12, 12), transform: `translateY(${(1 - w(t, goals - 12, 12)) * 20}px)` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 26, fontWeight: 600, color: INK7, marginBottom: 14 }}>
            <div style={{ width: 20, height: 20, borderRadius: 6, background: accentOr(INK7), transform: "rotate(-8deg)" }} />{S.profile.title}
          </div>
          <div style={section(goals)}>
            <div style={label}>{S.profile.goalsLabel}</div>
            {S.profile.goals.map(({ text, status }, i) => (
              <div key={i} style={row}><Target size={26} strokeWidth={1.7} style={{ flexShrink: 0 }} />{text}<span style={{ marginLeft: "auto", width: 12, height: 12, borderRadius: "50%", background: STATUS[status] }} /></div>
            ))}
          </div>
          <div style={{ ...section(people), marginTop: 18 }}>
            <div style={label}>{S.profile.peopleLabel}</div>
            {S.profile.people.map(({ initials, name, role }, i) => (
              <div key={i} style={row}><Avatar initials={initials} size={38} /><b style={{ fontWeight: 600 }}>{name}</b><span style={{ color: L.secondary, fontSize: 24 }}>{role}</span></div>
            ))}
            <div style={row}><div style={{ width: 38, height: 38, borderRadius: "50%", background: accentOr(INK7), display: "grid", placeItems: "center", flexShrink: 0 }}><Bot size={20} color="#fff" /></div><b style={{ fontWeight: 600 }}>{S.profile.agent.name}</b><span style={{ color: L.secondary, fontSize: 24 }}>{S.profile.agent.role}</span></div>
          </div>
          <div style={{ ...section(measure), marginTop: 18 }}>
            <div style={label}>{S.profile.measuresLabel}</div>
            {S.profile.measures.map(({ name, meaning }, i) => (
              <div key={i} style={row}><b style={{ fontWeight: 600 }}>{name}</b><span style={{ fontFamily: GMONO, fontSize: 20, color: L.secondary }}>= {meaning}</span></div>
            ))}
          </div>
        </div>
      </Column>
    </>
  );
}

/* ---------------- The product, in a portrait display ---------------- */

/** The task screen as a single column. The page scrolls in two steps, on the cues. */
const TallProductScreen: React.FC<{ t: number; ownerAt: number; historyAt: number; evidenceAt: number; height: number }> = ({ t, ownerAt, historyAt, evidenceAt, height }) => {
  const { screen } = S;
  const ownerPulse = w(t, ownerAt, 8) * (1 - w(t, ownerAt + 22, 16));
  const HISTORY_ICONS = [Mail, Inbox, Bot, ShieldCheck];
  const bar = 64;
  const scroll = 196 * w(t, historyAt + 4, 26) + 372 * w(t, evidenceAt - 12, 40);
  const evidenceOn = w(t, evidenceAt, 10);
  const file = (name: string, meta: string, at: number, lines: number, i: number) => {
    const k = w(t, at, 12);
    return (
      <div key={i} style={{ display: "flex", gap: 16, alignItems: "center", padding: 12, borderRadius: 16, background: "#fff", border: `1px solid ${k > 0.5 ? INK7 : L.border}`, boxShadow: k > 0.5 ? "0 10px 24px rgba(20,20,30,.1)" : "none", opacity: 0.35 + 0.65 * k, transform: `translateY(${(1 - k) * 10}px)` }}>
        <div style={{ width: 52, height: 66, borderRadius: 8, background: "#f6f4ef", border: `1px solid ${L.border}`, padding: "10px 7px", display: "flex", flexDirection: "column", gap: 5, flexShrink: 0 }}>
          {Array.from({ length: lines }, (_, j) => <div key={j} style={{ height: 3, width: `${90 - j * 14}%`, borderRadius: 2, background: "#d8d3c8" }} />)}
        </div>
        <div>
          <div style={{ fontSize: 24, fontWeight: 600, color: INK7 }}>{name}</div>
          <div style={{ marginTop: 4, fontFamily: GMONO, fontSize: 18, color: L.tertiary }}>{meta}</div>
        </div>
      </div>
    );
  };
  const chip = { display: "flex", alignItems: "center", gap: 9, padding: "9px 16px", borderRadius: 999, border: `1px solid ${L.border}`, background: "#fff", fontSize: 22, color: L.secondary, whiteSpace: "nowrap" } as const;
  return (
    <div style={{ position: "absolute", inset: 0, background: "#fbfaf7", fontFamily: SANS, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: bar, height: height - bar, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 0, padding: "22px 28px 30px", transform: `translateY(${-scroll}px)` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div>
              <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: "0.1em", color: L.tertiary }}>{screen.task.label}</div>
              <div style={{ marginTop: 6, fontSize: 42, fontWeight: 600, letterSpacing: "-0.03em", color: INK7 }}>{screen.task.title}</div>
            </div>
          </div>
          <div style={{ marginTop: 12 }}><Pill color={L.wait} size={22}>{screen.task.status}</Pill></div>
          <div style={{ marginTop: 18, display: "flex", flexWrap: "wrap", gap: 10 }}>
            <div style={{ ...chip, padding: "8px 18px 8px 8px", color: INK7, border: `1px solid ${ownerPulse > 0.3 ? INK7 : L.border}`, boxShadow: `0 0 0 ${ownerPulse * 8}px rgba(22,21,15,.08)` }}>
              <Avatar initials={screen.task.ownerInitials} size={32} />{` ${screen.task.ownerLabel} · `}<b style={{ fontWeight: 600 }}>{screen.task.owner}</b>
            </div>
            {([[Target, screen.task.goal], [Calendar, screen.task.due], [Bot, screen.task.agent]] as [LucideIcon, string][]).map(([Icon, text], i) => (
              <div key={i} style={chip}><Icon size={20} color={L.secondary} strokeWidth={1.8} />{text}</div>
            ))}
          </div>
          <div style={{ marginTop: 22, borderRadius: 20, border: `1px solid ${L.border}`, background: "#fff", padding: "18px 22px 8px" }}>
            <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary, marginBottom: 6 }}>{screen.historyLabel}</div>
            {screen.history.map((row, i) => {
              const pending = i === screen.history.length - 1;
              const k = w(t, historyAt - 8 + i * 5, 10);
              const Icon = pending ? UserCheck : HISTORY_ICONS[i];
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, height: 66, borderTop: i ? `1px solid ${L.border}` : "none", opacity: k, transform: `translateX(${(1 - k) * 16}px)` }}>
                  <span style={{ width: 62, fontFamily: GMONO, fontSize: 18, color: L.tertiary, flexShrink: 0 }}>{row.time}</span>
                  <div style={{ width: 38, height: 38, borderRadius: 10, display: "grid", placeItems: "center", background: "#f6f4ef", flexShrink: 0 }}><Icon size={20} color={INK7} strokeWidth={1.8} /></div>
                  <span style={{ fontSize: 22, color: INK7, whiteSpace: "nowrap" }}>{row.text}</span>
                  {pending ? <span style={{ marginLeft: "auto", width: 10, height: 10, borderRadius: "50%", background: L.wait }} /> : null}
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 14, padding: "16px 20px", borderRadius: 18, background: "#f6f4ef", opacity: w(t, historyAt + 22, 12) }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary }}>{screen.nextLabel}</div>
              <div style={{ marginTop: 4, fontSize: 22, color: INK7 }}>{screen.next}</div>
            </div>
            <div style={{ marginLeft: "auto", padding: "12px 22px", borderRadius: 12, background: INK7, color: "#fff", fontSize: 22, fontWeight: 600 }}>{screen.button}</div>
          </div>
          <div style={{ marginTop: 16, borderRadius: 20, border: `1px solid ${evidenceOn > 0.5 ? INK7 : L.border}`, background: "#faf9f5", padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", fontSize: 18, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary }}>{`${screen.evidenceLabel} `}<span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 }}><Paperclip size={18} />{` ${screen.files.length + 1}`}</span></div>
            {screen.files.map((f, i) => file(f.name, f.meta, evidenceAt + i * 6, 4 - i, i))}
            <div style={{ padding: "16px 18px", borderRadius: 16, background: "#fff", border: `1px solid ${w(t, evidenceAt + 12, 10) > 0.5 ? INK7 : L.border}`, opacity: 0.35 + 0.65 * w(t, evidenceAt + 12, 10), display: "flex", alignItems: "center", gap: 12, fontSize: 22, color: INK7 }}>
              <Lock size={22} /> {screen.request.label} <span style={{ marginLeft: "auto", fontFamily: GMONO, fontSize: 18, color: L.tertiary }}>{screen.request.state}</span>
            </div>
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: bar, display: "flex", alignItems: "center", gap: 12, padding: "0 28px", background: "#fbfaf7", borderBottom: `1px solid ${L.border}`, fontSize: 22, color: L.secondary }}>
        {BRAND.logo ? <BrandMark brand={BRAND} height={30} color={INK7} /> : TALL_COS_LOGO ? <Logo height={17} color={INK7} /> : <Tile size={17} radius={5} />}
        {BRAND.logo ? null : <span style={{ color: INK7, fontWeight: 600, marginRight: 8 }}>{BRAND.name}</span>}
        <span style={{ color: L.tertiary }}>/</span><span>{screen.crumbs[0]}</span><span style={{ color: L.tertiary }}>/</span><span style={{ color: INK7, fontWeight: 600 }}>{screen.crumbs[1]}</span>
        <div style={{ marginLeft: "auto", display: "flex" }}>
          {screen.people.map((n, i) => <div key={i} style={{ marginLeft: i ? -10 : 0 }}><Avatar initials={n} size={36} /></div>)}
          <div style={{ marginLeft: -10, width: 36, height: 36, borderRadius: "50%", background: accentOr("#4f7cf0"), display: "grid", placeItems: "center", border: "2px solid #fbfaf7" }}><Bot size={18} color="#fff" /></div>
        </div>
      </div>
    </div>
  );
};

export function MonitorTall({ t, index }: P) {
  const { st, x, width, bottom } = useBox();
  const ownerAt = wordAt(index, "owner");
  const historyAt = wordAt(index, "history");
  const evidenceAt = wordAt(index, "evidence");
  const intro = w(t, 0, 26);
  const bezel = 12;
  const screenH = 660;
  const outerH = screenH + 2 * bezel;
  const outerTop = bottom - outerH;
  const sweep = ((t - 20) / 90) * 160 - 30;
  const scale = 0.96 + 0.04 * intro;
  return (
    <>
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(90% 60% at 50% 20%, #fbfaf7 0%, #efece5 60%, #e6e2d9 100%)" }} />
      {/* desk and stand continue below the safe box */}
      <div style={{ position: "absolute", left: 0, right: 0, top: bottom + 84, bottom: 0, background: "linear-gradient(180deg, #e4e0d6, #ddd8cd)" }} />
      <div style={{ position: "absolute", left: st.W / 2 - 240, top: bottom + 78, width: 480, height: 70, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(40,35,25,.28), transparent)", filter: "blur(6px)" }} />
      <div style={{ position: "absolute", left: st.W / 2 - 80, top: bottom - 10, width: 160, height: 92, background: "linear-gradient(90deg, #b9b6b0, #e7e5e1 45%, #cfccc6 70%, #a9a6a0)", clipPath: "polygon(8% 0, 92% 0, 100% 100%, 0 100%)" }} />
      <div style={{ position: "absolute", left: st.W / 2 - 210, top: bottom + 76, width: 420, height: 14, borderRadius: 8, background: "linear-gradient(180deg, #e9e7e3, #b8b5ae)", boxShadow: "0 6px 14px rgba(0,0,0,.18)" }} />
      <Column gap={0}>
        <Spoken words={wordsFor(index)[0]} t={t} size={fit(sentenceOf(index), 66, 3, width)} align="left" lineHeight={1.16} />
      </Column>
      <div style={{ position: "absolute", left: x, top: outerTop, width, height: outerH, transformOrigin: "50% 50%", transform: `translateY(${14 * (1 - intro)}px) scale(${scale})` }}>
        <div style={{ position: "absolute", inset: 0, borderRadius: 30, background: "linear-gradient(180deg, #2b2b2d, #161617)", boxShadow: "0 50px 110px rgba(40,35,25,.28), 0 12px 30px rgba(40,35,25,.18), inset 0 1px 0 rgba(255,255,255,.12)" }} />
        <div style={{ position: "absolute", left: bezel, top: bezel, width: width - 2 * bezel, height: screenH, borderRadius: 18, overflow: "hidden" }}>
          {MONITOR.shot ? <ShotScreen t={t} cues={[ownerAt, historyAt, evidenceAt]} pan /> : <TallProductScreen t={t} ownerAt={ownerAt} historyAt={historyAt} evidenceAt={evidenceAt} height={screenH} />}
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(125deg, rgba(255,255,255,.10) 0%, rgba(255,255,255,0) 38%)", pointerEvents: "none" }} />
          <div style={{ position: "absolute", inset: 0, background: `linear-gradient(105deg, transparent ${sweep - 10}%, rgba(255,255,255,.18) ${sweep}%, transparent ${sweep + 10}%)`, pointerEvents: "none" }} />
        </div>
      </div>
    </>
  );
}

export function AgentsTall({ t, index }: P) {
  const [legwork, matters] = wordsFor(index);
  const limitsAt = wordAt(index, "limits");
  const approveAt = wordAt(index, "approval") + 10;
  const { approval } = S.agentPanel;
  return (
    <>
      <Warm />
      <Column gap={26}>
        <div>
          <Spoken words={legwork} t={t} size={58} align="left" lineHeight={1.14} />
          <div style={{ height: 14 }} />
          <Spoken words={matters} t={t} size={58} align="left" lineHeight={1.14} />
        </div>
        <div style={{ ...CARD, padding: "26px 32px 28px", opacity: w(t, 4, 14) }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}><Bot size={28} /><span style={{ fontSize: 26, fontWeight: 600 }}>{S.agentPanel.name}</span><span style={{ fontSize: 24, color: L.secondary }}>{S.agentPanel.task}</span></div>
          {S.agentPanel.steps.map((step, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, height: 58, borderTop: `1px solid ${L.border}`, marginTop: i ? 0 : 12, opacity: w(t, 8 + i * 8, 8) }}>
              <Check size={26} style={{ flexShrink: 0 }} /><span style={{ fontSize: 26, color: INK7, whiteSpace: "nowrap" }}>{step}</span>
            </div>
          ))}
          <div style={{ marginTop: 14, display: "flex", flexWrap: "wrap", gap: 10, opacity: w(t, limitsAt - 4, 12) }}>
            <span style={{ fontFamily: GMONO, fontSize: 18, letterSpacing: "0.14em", color: L.tertiary, width: "100%" }}>{S.agentPanel.limitsLabel}</span>
            {[...S.agentPanel.can.map((text) => [Check, text] as const), ...S.agentPanel.cannot.map((text) => [Lock, text] as const)].map(([Icon, text], i) => (
              <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 9, padding: "9px 16px", borderRadius: 999, border: `1px solid ${L.border}`, background: WARM, fontSize: 24, color: INK7, whiteSpace: "nowrap" }}>
                <Icon size={22} strokeWidth={1.8} />{text}
              </span>
            ))}
          </div>
          <div style={{ marginTop: 18, padding: "18px 22px", borderRadius: 18, background: WARM, border: `1px solid ${L.border}`, opacity: w(t, matters[0].at - 4, 12) }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 24 }}><Lock size={24} style={{ flexShrink: 0 }} /><span>{approval.title}</span></div>
            <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 14 }}>
              {t >= approveAt ? (
                <><Avatar initials={approval.approverInitials} size={44} /><span style={{ fontSize: 26, fontWeight: 600 }}>{approval.approved}</span><span style={{ marginLeft: "auto" }}><Pill color={L.ok} size={22}>{approval.status}</Pill></span></>
              ) : (
                <><span style={{ padding: "14px 30px", borderRadius: 14, background: INK7, color: "#fff", fontSize: 24, fontWeight: 600 }}>{approval.approve}</span><span style={{ padding: "13px 28px", borderRadius: 14, border: `1px solid ${L.borderStrong}`, fontSize: 24, fontWeight: 600 }}>{approval.decline}</span></>
              )}
            </div>
          </div>
        </div>
      </Column>
      <Sfx at={approveAt} src="chime" volume={0.35} />
    </>
  );
}

/** Return proof and help the company improve: a signed receipt and a reviewed memory, stacked. */
export function ProofTall({ t, index }: P) {
  const { width } = useBox();
  const proofAt = wordAt(index, "proof");
  const resultAt = wordAt(index, "result");
  const remembers = wordAt(index, "remembers");
  const card = (at: number) => ({ opacity: w(t, at - 4, 12), transform: `translateY(${(1 - w(t, at - 4, 12)) * 16}px)` });
  const meta = { fontFamily: GMONO, fontSize: 21, color: L.secondary } as const;
  return (
    <>
      <Warm />
      <Column gap={S.receipt.shot || S.memory.shot ? 24 : 32}>
        <Spoken words={wordsFor(index)[0]} t={t} size={fit(sentenceOf(index), 64, 3, width)} align="left" lineHeight={1.14} />
        <div style={{ ...card(resultAt), ...CARD, padding: "24px 32px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {S.receipt.shot ? <CardShot src={S.receipt.shot} width={128} height={56} radius={10} /> : null}
            <Receipt size={28} strokeWidth={1.7} /><span style={{ fontSize: 26, fontWeight: 600, color: INK7 }}>{S.receipt.title}</span>
            <span style={{ marginLeft: "auto" }}><Pill color={L.ok} size={22}>{S.receipt.status}</Pill></span>
          </div>
          <div style={{ marginTop: 14, fontSize: 30, fontWeight: 600, letterSpacing: "-0.02em", color: INK7 }}>{S.receipt.subtitle}</div>
          {S.receipt.rows.map(({ key, value }, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", height: 64, borderTop: `1px solid ${L.border}`, marginTop: i ? 0 : 14, opacity: w(t, proofAt + i * 4, 8) }}>
              <span style={{ width: 210, flexShrink: 0, fontSize: 24, color: L.tertiary }}>{key}</span><span style={{ ...meta, whiteSpace: "nowrap" }}>{value}</span>
            </div>
          ))}
        </div>
        <div style={{ ...card(remembers), ...CARD, padding: "24px 32px", boxShadow: "0 24px 60px rgba(20,20,30,.08)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 26, fontWeight: 600, color: INK7 }}>{S.memory.shot ? <CardShot src={S.memory.shot} width={128} height={56} radius={10} /> : null}<Brain size={28} strokeWidth={1.7} />{S.memory.label}</div>
          <div style={{ marginTop: 12, fontSize: 30, color: INK7, lineHeight: 1.3 }}>{S.memory.text}</div>
          <div style={{ marginTop: 12, ...meta }}>{S.memory.note}</div>
        </div>
      </Column>
      <Sfx at={proofAt} src="pop" volume={0.28} />
    </>
  );
}

export function ConnectorsTall({ t, index }: P) {
  const { width } = useBox();
  const email = wordAt(index, "email");
  const gap = 28;
  const tile = (width - 2 * gap) / 3;
  return (
    <>
      <Warm />
      <Column gap={44}>
        <Spoken words={wordsFor(index)[0]} t={t} size={68} align="left" lineHeight={1.14} />
        <div style={{ display: "grid", gridTemplateColumns: `repeat(3, ${tile}px)`, gap }}>
          {S.connectors.map(({ icon, label }, i) => {
            const Icon = ICONS[icon];
            const k = w(t, email - 20 + i * 5, 12);
            return (
              <div key={i} style={{ height: 206, borderRadius: 32, background: "#fff", border: `1px solid ${L.border}`, boxShadow: "0 16px 40px rgba(20,20,30,.07)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, opacity: k, transform: `scale(${0.8 + 0.2 * k})` }}>
                <Icon size={62} color={accentOr(INK7)} strokeWidth={1.5} />
                <span style={{ fontFamily: SANS, fontSize: 28, color: L.secondary }}>{label}</span>
              </div>
            );
          })}
        </div>
      </Column>
    </>
  );
}

/** The name as the film's serif wordmark, on one or two lines, sized to the safe width. */
const Wordmark: React.FC<{ width: number }> = ({ width }) => {
  const lines = BRAND.name.length > 12 ? splitLines(BRAND.name) : [BRAND.name];
  const longest = Math.max(...lines.map((line) => line.length));
  const size = Math.min(190, Math.floor(width / (longest * 0.5)));
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 26 }}>
      <Tile size={Math.round(size * 0.43)} radius={Math.round(size * 0.12)} />
      <div style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1.02, color: INK7, textAlign: "center" }}>{lines.map((line, i) => <div key={i}>{line}</div>)}</div>
    </div>
  );
};

export function EndTall({ t, index }: P) {
  const { x, width, top, bottom } = useBox();
  const [, tagline] = wordsFor(index);
  return (
    <>
      <Warm />
      <div style={{ position: "absolute", left: x, top, width, height: bottom - top, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 34, opacity: w(t, 4, 14), filter: t < 14 ? `blur(${(1 - w(t, 4, 14)) * 10}px)` : undefined }}>
          {BRAND.logo ? (
            <BrandMark brand={BRAND} height={210} color={INK7} progress={(i) => w(t, 2 + i * 4, 14)} style={{ maxWidth: width }} />
          ) : TALL_COS_LOGO ? (
            <Logo height={210} color={INK7} progress={(i) => w(t, 2 + i * 4, 14)} />
          ) : (
            <Wordmark width={width} />
          )}
        </div>
        <div style={{ marginTop: 52, maxWidth: 780 }}>
          <Spoken words={tagline} t={t} size={48} weight={400} lineHeight={1.22} />
        </div>
      </div>
      <Sfx at={4} src="chime" volume={0.35} />
    </>
  );
}

export const TALL_SCENES: Record<V11SceneId, React.FC<P>> = {
  signals: SignalsTall,
  channels: ChannelsTall,
  tools: ToolsTall,
  conversations: ConversationsTall,
  changes: ChangesTall,
  understand: UnderstandTall,
  task: MonitorTall,
  agents: AgentsTall,
  proof: ProofTall,
  connectors: ConnectorsTall,
  end: EndTall,
};

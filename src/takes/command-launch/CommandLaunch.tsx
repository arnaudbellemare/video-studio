import React from "react";
import { AbsoluteFill, Audio, useCurrentFrame } from "remotion";
import { Briefcase, Calendar, Check, FileText, Mail, MessageSquare, Phone, Radio, Star, UserRound, Users, Webhook, type LucideIcon } from "lucide-react";
import { audioSrc, filmInput } from "../../films/input";
import { clamp01, easeInOut, easeOut, GEIST, GEIST_MONO, hash, lerp, spring01 } from "../kit";
import { BEATS, beatSeconds, commandText, DEFAULT_INPUT, durationSeconds, typeTimes, type CommandLaunchInput } from "./schedule";

/**
 * Command launch: a developer-tool launch told through a command bar, on a warm
 * off-white canvas with monospace headlines. Each scene crossfades on its beat;
 * the command bar is the thread (typed, then pinned above the results it produces).
 */

const given = filmInput("take-command-launch") as { take?: Partial<CommandLaunchInput>; motionBlur?: number };
const I: CommandLaunchInput = {
  ...DEFAULT_INPUT,
  ...(given.take ?? {}),
  product: { ...DEFAULT_INPUT.product, ...(given.take?.product ?? {}) },
  hook: { ...DEFAULT_INPUT.hook, ...(given.take?.hook ?? {}) },
  intro: { ...DEFAULT_INPUT.intro, ...(given.take?.intro ?? {}) },
  command: { ...DEFAULT_INPUT.command, ...(given.take?.command ?? {}) },
  post: { ...DEFAULT_INPUT.post, ...(given.take?.post ?? {}) },
  monitors: { ...DEFAULT_INPUT.monitors, ...(given.take?.monitors ?? {}) },
  price: { ...DEFAULT_INPUT.price, ...(given.take?.price ?? {}) },
  end: { ...DEFAULT_INPUT.end, ...(given.take?.end ?? {}) },
  colors: { ...DEFAULT_INPUT.colors, ...(given.take?.colors ?? {}) },
};
const B = beatSeconds(I.bpm);
const at = (beat: number) => beat * B;
export const COMMAND_LAUNCH_SUBFRAMES = Math.max(1, Math.round(given.motionBlur ?? 1));
export const COMMAND_LAUNCH_FPS = 60 * COMMAND_LAUNCH_SUBFRAMES;
export const COMMAND_LAUNCH_DURATION = Math.round(durationSeconds(I.bpm) * COMMAND_LAUNCH_FPS);
const SOUNDTRACK = audioSrc("soundtrack", "takes/command-launch/soundtrack.wav");

const CANVAS = "#f3f2ec";
const INK = "#1d1d1f";
const GREY = "#86868b";
const BAR = "#1f1f1e";
const { accent: ACCENT, marker: MARKER, token: TOKEN } = I.colors;
/** An icon that matches a source's label (falls back to a signal). */
function sourceIcon(label: string): LucideIcon {
  const l = label.toLowerCase();
  if (/mail/.test(l)) return Mail;
  if (/chat|slack|forum|message/.test(l)) return MessageSquare;
  if (/form|doc|file/.test(l)) return FileText;
  if (/hook|api/.test(l)) return Webhook;
  if (/job|hiring|career/.test(l)) return Briefcase;
  if (/review|rating/.test(l)) return Star;
  if (/social|team|people|community/.test(l)) return Users;
  return Radio;
}

const grow = (t: number, beat: number, length = 0.45) => easeOut((t - at(beat)) / length);
const pop = (t: number, beat: number) => spring01(t - at(beat), { freq: 3, damping: 0.72 });
const typed = (t: number, times: number[]) => times.filter((x) => x <= t).length;
const blink = (t: number) => (Math.floor(t * 2.2) % 2 === 0 ? 1 : 0);

/** A scene layer: fades and settles in on its first beat, fades out as the next begins. */
const Layer: React.FC<{ t: number; from: number; to: number; children: React.ReactNode; keep?: boolean }> = ({ t, from, to, children, keep }) => {
  if (t < at(from) - 0.01 || (!keep && t > at(to) + 0.4)) return null;
  const inK = easeOut((t - at(from)) / 0.4);
  const outK = keep ? 0 : easeInOut((t - at(to)) / 0.4);
  return (
    <AbsoluteFill style={{ opacity: inK * (1 - outK), transform: `scale(${lerp(1.025, 1, inK) * lerp(1, 0.985, outK)})`, filter: inK < 0.99 || outK > 0.01 ? `blur(${(1 - inK) * 8 + outK * 6}px)` : undefined }}>
      {children}
    </AbsoluteFill>
  );
};

const Glyph: React.FC<{ size: number }> = ({ size }) => (
  <div style={{ width: size, height: size, borderRadius: size * 0.26, background: I.product.color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: GEIST, fontWeight: 700, fontSize: size * 0.56, flex: "none" }}>{I.product.glyph}</div>
);

const Avatar: React.FC<{ name: string; size?: number }> = ({ name, size = 44 }) => {
  const initials = name.split(" ").map((w) => w[0]).join("").slice(0, 2);
  const hue = Math.floor(hash(name.length * 13 + name.charCodeAt(0)) * 360);
  return <div style={{ width: size, height: size, borderRadius: size / 2, background: `hsl(${hue} 45% 88%)`, color: `hsl(${hue} 40% 30%)`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: GEIST, fontWeight: 600, fontSize: size * 0.36, flex: "none" }}>{initials}</div>;
};

/** The dark command bar: a prompt glyph, then children (the typed command or a result line). */
const CommandBar: React.FC<{ width: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ width, children, style }) => (
  <div style={{ width, height: 96, borderRadius: 18, background: BAR, display: "flex", alignItems: "center", gap: 22, padding: "0 32px", boxSizing: "border-box", fontFamily: GEIST_MONO, fontSize: 36, color: "#f5f5f0", boxShadow: "0 24px 60px rgba(0,0,0,.18)", whiteSpace: "nowrap", overflow: "hidden", ...style }}>
    <Glyph size={46} />
    <span style={{ color: "#8b8b86" }}>›</span>
    {children}
  </div>
);

/** The command, typed, with the audience and the phrase marked as tokens. */
const TypedCommand: React.FC<{ t: number; start: number }> = ({ t, start }) => {
  const c = I.command;
  const parts: [string, "plain" | "token" | "phrase"][] = [[`${c.verb} `, "plain"], [c.audience, "token"], [` ${c.middle} `, "plain"], [`'${c.phrase}'`, "phrase"]];
  const times = typeTimes(commandText(I), start);
  let shown = typed(t, times);
  const done = shown >= times.length;
  return (
    <span>
      {parts.map(([text, kind], i) => {
        const visible = text.slice(0, Math.max(0, shown));
        shown -= text.length;
        if (!visible) return null;
        const whole = visible.length === text.length;
        return (
          <span key={i} style={kind === "token" ? { background: whole ? TOKEN : "transparent", color: whole ? INK : "#f5f5f0", borderRadius: 8, padding: "2px 8px" } : kind === "phrase" ? { color: MARKER } : undefined}>{visible}</span>
        );
      })}
      <span style={{ opacity: done ? blink(t) : 1, color: "#f5f5f0" }}>▍</span>
    </span>
  );
};

/**
 * A highlighter pass over a phrase, word by word in reading order. Each word carries its
 * own marker background, so a phrase that wraps is highlighted line by line (a single
 * absolutely placed marker collapses to a sliver when its phrase wraps).
 */
const Marked: React.FC<{ text: string; progress: number }> = ({ text, progress }) => {
  const words = text.split(" ");
  return (
    <>
      {words.map((word, i) => {
        const k = clamp01(progress * words.length - i);
        return (
          <span key={i} style={{ backgroundImage: `linear-gradient(${MARKER}, ${MARKER})`, backgroundRepeat: "no-repeat", backgroundPosition: "0 60%", backgroundSize: `${k * 100}% 80%`, borderRadius: 4, WebkitBoxDecorationBreak: "clone", boxDecorationBreak: "clone" }}>
            {word}{i < words.length - 1 ? " " : ""}
          </span>
        );
      })}
    </>
  );
};

/** Faint generic post cards drifting behind the hook. */
const PostWall: React.FC<{ t: number }> = ({ t }) => (
  <>
    {[0, 1, 2, 3].map((col) => {
      const x = col < 2 ? 70 + col * 330 : 1200 + (col - 2) * 330;
      return Array.from({ length: 6 }, (_, row) => {
        const y = ((row * 210 + (col % 2 ? 90 : 0) - t * 26) % 1260 + 1260) % 1260 - 180;
        return (
          <div key={`${col}-${row}`} style={{ position: "absolute", left: x, top: y, width: 300, padding: 18, borderRadius: 14, background: "#fff", boxShadow: "0 6px 20px rgba(0,0,0,.05)", opacity: 0.55 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ width: 26, height: 26, borderRadius: 13, background: "#e6e5df" }} />
              <div style={{ width: 90 + hash(col * 7 + row) * 60, height: 10, borderRadius: 5, background: "#dcdbd5" }} />
            </div>
            <div style={{ width: "92%", height: 9, borderRadius: 5, background: "#ebeae4", marginTop: 14 }} />
            <div style={{ width: `${50 + hash(row * 3 + col) * 40}%`, height: 9, borderRadius: 5, background: "#ebeae4", marginTop: 8 }} />
          </div>
        );
      });
    })}
  </>
);

/* ------------------------------ the film ------------------------------ */

export const CommandLaunch: React.FC = () => {
  const t = useCurrentFrame() / COMMAND_LAUNCH_FPS;
  const panelTop = 250;

  return (
    <AbsoluteFill style={{ background: CANVAS, overflow: "hidden", color: INK, fontFamily: GEIST }}>
      {SOUNDTRACK ? <Audio src={SOUNDTRACK} /> : null}

      {/* 1. The hook: the problem in one line, the key word marked. */}
      <Layer t={t} from={BEATS.hook} to={BEATS.intro}>
        <PostWall t={t} />
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <div style={{ padding: "40px 64px", borderRadius: 30, background: "rgba(243,242,236,.86)", fontFamily: GEIST_MONO, fontSize: 92, letterSpacing: "-0.03em", lineHeight: 1.25, textAlign: "left" }}>
            <div style={{ opacity: grow(t, 0.4) }}>{I.hook.line1}</div>
            <div style={{ opacity: grow(t, 1.4) }}>
              {I.hook.line2}{" "}
              <span style={{ opacity: grow(t, 2.4) }}>
                <Marked text={I.hook.highlight} progress={easeInOut((t - at(BEATS.highlight)) / 0.5)} />
              </span>
            </div>
          </div>
        </AbsoluteFill>
      </Layer>

      {/* 2. Introducing. */}
      <Layer t={t} from={BEATS.intro} to={BEATS.command}>
        <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
          {[260, 420, 600].map((r, i) => <circle key={r} cx={960} cy={540} r={r * lerp(0.9, 1, grow(t, BEATS.intro + i * 0.3, 1))} fill="none" stroke="#d9d7ce" strokeWidth={2} />)}
        </svg>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", fontFamily: GEIST_MONO, gap: 26 }}>
          <div style={{ fontSize: 30, color: GREY, opacity: grow(t, BEATS.intro + 0.2) }}>{I.intro.kicker}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 26, fontSize: 96, letterSpacing: "-0.03em", opacity: grow(t, BEATS.intro + 0.8), transform: `translateY(${(1 - grow(t, BEATS.intro + 0.8)) * 20}px)` }}>
            <Glyph size={96} />{I.intro.line1}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 58, color: ACCENT, opacity: grow(t, BEATS.intro + 2), transform: `translateY(${(1 - grow(t, BEATS.intro + 2)) * 20}px)` }}>
            <Radio size={52} strokeWidth={2} />{I.intro.line2}
          </div>
        </AbsoluteFill>
      </Layer>

      {/* 3. The command, typed. */}
      <Layer t={t} from={BEATS.command} to={BEATS.radar}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <div style={{ transform: `translateY(${(1 - pop(t, BEATS.command)) * 120}px)` }}>
            <CommandBar width={1560}><TypedCommand t={t} start={at(BEATS.command) + 0.5} /></CommandBar>
          </div>
        </AbsoluteFill>
      </Layer>

      {/* 4. Sources feed the signal list. */}
      <Layer t={t} from={BEATS.radar} to={BEATS.table}>
        <div style={{ position: "absolute", left: 140, top: 110 }}>
          <CommandBar width={1640}><span>{commandText(I)}</span></CommandBar>
        </div>
        <div style={{ position: "absolute", left: 140, top: panelTop, width: 1640, height: 760, borderRadius: 26, background: "#fff", boxShadow: "0 20px 60px rgba(0,0,0,.08)", overflow: "hidden", filter: t > at(BEATS.post) ? `blur(${grow(t, BEATS.post, 0.4) * 6}px)` : undefined, opacity: t > at(BEATS.post) ? 1 - grow(t, BEATS.post) * 0.5 : 1 }}>
          {/* radar */}
          <svg width="760" height="760" style={{ position: "absolute", left: 0, top: 0 }}>
            <defs>
              <radialGradient id="sweep" cx="0" cy="0" r="1"><stop offset="0" stopColor={ACCENT} stopOpacity="0.28" /><stop offset="1" stopColor={ACCENT} stopOpacity="0" /></radialGradient>
            </defs>
            {[110, 210, 310].map((r) => <circle key={r} cx={380} cy={380} r={r} fill="none" stroke="#ecebe5" strokeWidth={2} />)}
            <g transform={`rotate(${(t * 110) % 360} 380 380)`}>
              <path d="M 380 380 L 690 380 A 310 310 0 0 0 599 161 Z" fill="url(#sweep)" />
            </g>
            <circle cx={380} cy={380} r={12} fill={INK} />
            {I.sources.map((_, i) => {
              const angle = -Math.PI / 2 + (i * Math.PI) / 2 + 0.4;
              const sx = 380 + Math.cos(angle) * 310;
              const sy = 380 + Math.sin(angle) * 310;
              return [0, 1, 2].map((p) => {
                const cycle = ((t - at(BEATS.radar + 2) + p * 0.9 + i * 0.4) % 2.2) / 2.2;
                if (t < at(BEATS.radar + 2)) return null;
                return <circle key={`${i}-${p}`} cx={lerp(sx, 380, cycle)} cy={lerp(sy, 380, cycle)} r={6} fill={ACCENT} opacity={0.8 * (1 - cycle)} />;
              });
            })}
          </svg>
          {I.sources.map((label, i) => {
            const angle = -Math.PI / 2 + (i * Math.PI) / 2 + 0.4;
            const Icon = sourceIcon(label);
            const k = pop(t, BEATS.radar + 0.8 + i * 0.4);
            return (
              <div key={i} style={{ position: "absolute", left: 380 + Math.cos(angle) * 310, top: 380 + Math.sin(angle) * 310, transform: `translate(-50%, -50%) scale(${k})`, display: "flex", alignItems: "center", gap: 10, padding: "10px 18px", borderRadius: 999, background: "#fff", boxShadow: "0 6px 20px rgba(0,0,0,.12)", fontSize: 24, fontWeight: 600 }}>
                <Icon size={24} strokeWidth={2} />{label}
              </div>
            );
          })}
          {/* signal feed */}
          <div style={{ position: "absolute", left: 800, top: 40, right: 40 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 28, fontWeight: 600 }}><Radio size={26} strokeWidth={2} />{I.feedTitle}</div>
            {I.feed.slice(0, 6).map((row, i) => {
              const k = pop(t, BEATS.radar + 4 + i * 1.2);
              if (t < at(BEATS.radar + 4 + i * 1.2)) return null;
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 18, padding: "18px 0", borderBottom: "1px solid #efeee8", opacity: k, transform: `translateX(${(1 - k) * 40}px)` }}>
                  <Avatar name={row.name} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 24, fontWeight: 600 }}>{row.name} <span style={{ color: GREY, fontWeight: 400 }}>· {row.role}</span></div>
                    <div style={{ fontSize: 23, color: "#4a4a4d", marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{row.text}</div>
                  </div>
                  <div style={{ padding: "6px 14px", borderRadius: 999, background: `${ACCENT}1f`, color: ACCENT, fontSize: 20, fontWeight: 600 }}>{row.tag}</div>
                </div>
              );
            })}
          </div>
        </div>
      </Layer>

      {/* 5. One post, read closely. */}
      <Layer t={t} from={BEATS.post} to={BEATS.table}>
        <div style={{ position: "absolute", left: 300, top: 330, width: 860, transform: `scale(${lerp(0.85, 1, pop(t, BEATS.post))})`, transformOrigin: "50% 50%", padding: "38px 44px", borderRadius: 24, background: "#fff", boxShadow: "0 30px 90px rgba(0,0,0,.18)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <Avatar name={I.post.name} size={60} />
            <div>
              <div style={{ fontSize: 30, fontWeight: 600 }}>{I.post.name}</div>
              <div style={{ fontSize: 22, color: GREY }}>{I.post.role}</div>
            </div>
          </div>
          <div style={{ fontSize: 34, lineHeight: 1.45, marginTop: 24 }}>
            {I.post.before}
            <Marked text={I.post.highlight} progress={easeInOut((t - at(BEATS.post + 1)) / 0.9)} />
            {I.post.after}
          </div>
        </div>
        {I.post.tags.map((tag, i) => {
          const beat = [BEATS.post + 2, BEATS.post + 3.5, BEATS.post + 5][i];
          const k = pop(t, beat);
          if (t < at(beat)) return null;
          const y = 380 + i * 150;
          return (
            <React.Fragment key={i}>
              <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
                <path d={`M 1160 ${520 + (i - 1) * 60} C 1240 ${520 + (i - 1) * 60}, 1260 ${y + 34}, 1330 ${y + 34}`} fill="none" stroke="#cfcdc4" strokeWidth={2} pathLength={1} strokeDasharray="1" strokeDashoffset={1 - k} />
              </svg>
              <div style={{ position: "absolute", left: 1340, top: y, display: "flex", alignItems: "center", gap: 12, padding: "16px 26px", borderRadius: 999, background: "#fff", boxShadow: "0 10px 30px rgba(0,0,0,.1)", fontSize: 28, fontWeight: 600, color: ACCENT, opacity: k, transform: `translateX(${(1 - k) * 40}px)` }}>
                <Check size={26} strokeWidth={2.6} />{tag}
              </div>
            </React.Fragment>
          );
        })}
      </Layer>

      {/* 6-7. The scored table, then the people at the best company. */}
      <Layer t={t} from={BEATS.table} to={BEATS.monitors}>
        <div style={{ position: "absolute", left: 140, top: 110 }}>
          <CommandBar width={1640}>
            {t < at(BEATS.people) ? (
              <span><span style={{ color: ACCENT }}>✓ </span>{I.summary.slice(0, typed(t, typeTimes(I.summary, at(BEATS.table) + 0.2, 60)))}</span>
            ) : (
              <span>{I.peopleCommand.slice(0, typed(t, typeTimes(I.peopleCommand, at(BEATS.people) + 0.1, 30)))}<span style={{ opacity: blink(t) }}>▍</span></span>
            )}
          </CommandBar>
        </div>
        <div style={{ position: "absolute", left: 140, top: panelTop, width: 1640, height: 760, borderRadius: 26, background: "#fff", boxShadow: "0 20px 60px rgba(0,0,0,.08)", overflow: "hidden", padding: "26px 40px", boxSizing: "border-box" }}>
          <div style={{ display: "flex", fontSize: 21, color: GREY, fontFamily: GEIST_MONO, textTransform: "uppercase", letterSpacing: "0.06em", paddingBottom: 14, borderBottom: "1px solid #efeee8" }}>
            <div style={{ width: 520 }}>{I.columns[0]}</div><div style={{ width: 260 }}>{I.columns[1]}</div><div style={{ width: 260 }}>{I.columns[2]}</div><div style={{ flex: 1 }}>{I.columns[3]}</div>
          </div>
          {I.companies.slice(0, 8).map((co, i) => {
            const k = pop(t, BEATS.table + 0.6 + i * 0.35);
            const picked = t >= at(BEATS.pick) ? 1 : 0;
            const pickK = grow(t, BEATS.pick, 0.35);
            const expand = i === 0 ? easeInOut((t - at(BEATS.people + 0.4)) / 0.5) : 0;
            const pushDown = i > 0 ? easeInOut((t - at(BEATS.people + 0.4)) / 0.5) * 250 : 0;
            const hue = Math.floor(hash(i * 31 + 7) * 360);
            return (
              <div key={i} style={{ position: "relative", opacity: k * (picked && i > 0 ? lerp(1, 0.45, pickK) : 1), transform: `translateY(${(1 - k) * 24 + pushDown}px)` }}>
                <div style={{ display: "flex", alignItems: "center", height: 76, borderRadius: 14, padding: "0 12px", margin: "0 -12px", background: i === 0 && picked ? `rgba(31,157,85,${0.08 * pickK})` : "transparent", outline: i === 0 && picked ? `${2 * pickK}px solid ${ACCENT}` : undefined }}>
                  <div style={{ width: 520, display: "flex", alignItems: "center", gap: 16, fontSize: 27, fontWeight: 600 }}>
                    <div style={{ width: 42, height: 42, borderRadius: 11, background: `hsl(${hue} 55% 55%)`, color: "#fff", fontSize: 17, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{co.initials}</div>
                    {co.name}
                  </div>
                  <div style={{ width: 260, display: "flex" }}>{Array.from({ length: Math.min(5, co.leads) }, (_, j) => <div key={j} style={{ width: 34, height: 34, borderRadius: 17, marginLeft: j ? -10 : 0, border: "3px solid #fff", background: `hsl(${(hue + j * 40) % 360} 45% 80%)` }} />)}</div>
                  <div style={{ width: 260, display: "flex", gap: 6 }}>{Array.from({ length: Math.min(6, co.signals) }, (_, j) => <div key={j} style={{ width: 16, height: 26, borderRadius: 4, background: ACCENT, opacity: 0.35 + j * 0.1 }} />)}</div>
                  <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 16 }}>
                    <div style={{ flex: 1, height: 12, borderRadius: 6, background: "#efeee8" }}><div style={{ width: `${co.score * k}%`, height: "100%", borderRadius: 6, background: ACCENT, opacity: 0.4 + co.score / 180 }} /></div>
                    <div style={{ width: 50, textAlign: "right", fontSize: 26, fontWeight: 600, fontVariantNumeric: "tabular-nums", fontFamily: GEIST_MONO }}>{Math.round(co.score * k)}</div>
                  </div>
                </div>
                {i === 0 && expand > 0.01 ? (
                  <div style={{ height: 250 * expand, overflow: "hidden", paddingLeft: 58 }}>
                    {I.people.slice(0, 3).map((p, j) => {
                      const pk = pop(t, BEATS.people + 0.8 + j * 0.5);
                      return (
                        <div key={j} style={{ display: "flex", alignItems: "center", gap: 18, height: 76, opacity: pk, transform: `translateX(${(1 - pk) * 30}px)` }}>
                          <Avatar name={p.name} size={46} />
                          <div style={{ width: 430, fontSize: 25 }}><b>{p.name}</b> <span style={{ color: GREY }}>· {p.role}</span></div>
                          {[Mail, UserRound, Phone].map((Icon, c) => {
                            const ok = t >= at(49 + c) ? 1 : 0;
                            return (
                              <div key={c} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", marginRight: 12, borderRadius: 12, background: ok ? `${ACCENT}1f` : "#f4f3ee", color: ok ? ACCENT : GREY, fontSize: 20, fontWeight: 600 }}>
                                <Icon size={20} strokeWidth={2} />{ok ? <Check size={18} strokeWidth={3} /> : null}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </Layer>

      {/* 8. What it keeps watching. */}
      <Layer t={t} from={BEATS.monitors} to={BEATS.flow}>
        {[0, 1, 2, 3].map((i) => {
          const k = grow(t, BEATS.monitors + 0.5 + i * 0.6, 0.8);
          const x = [260, 1420, 380, 1320][i];
          const y = [230, 250, 760, 770][i];
          return (
            <div key={i} style={{ position: "absolute", left: x, top: y - (t - at(BEATS.monitors)) * 10, width: 300, padding: 18, borderRadius: 14, background: "#fff", boxShadow: "0 10px 30px rgba(0,0,0,.08)", opacity: k * 0.9, transform: `rotate(${(i % 2 ? 3 : -3)}deg) scale(${lerp(0.9, 1, k)})` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}><Avatar name={I.feed[i % I.feed.length].name} size={30} /><div style={{ fontSize: 18, fontWeight: 600 }}>{I.feed[i % I.feed.length].name}</div></div>
              <div style={{ fontSize: 18, color: "#4a4a4d", marginTop: 10, lineHeight: 1.35 }}>{I.feed[(i + 2) % I.feed.length].text}</div>
            </div>
          );
        })}
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 22, fontFamily: GEIST_MONO, fontSize: 64, letterSpacing: "-0.02em" }}>
            <Radio size={54} strokeWidth={2} />
            <span>{I.monitors.lead}</span>
            {(() => {
              const idx = Math.min(2, Math.floor((t - at(BEATS.monitors)) / (2.6 * B)));
              const word = I.monitors.topics[Math.max(0, idx)];
              const start = at(BEATS.monitors) + Math.max(0, idx) * 2.6 * B + 0.3;
              const n = typed(t, typeTimes(word, start, 26));
              return <span style={{ color: ACCENT }}>{word.slice(0, n)}<span style={{ color: INK, opacity: blink(t) }}>|</span></span>;
            })()}
          </div>
        </AbsoluteFill>
      </Layer>

      {/* 9. The daily flow. */}
      <Layer t={t} from={BEATS.flow} to={BEATS.price}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 70 }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            {I.flow.map((label, i) => {
              const k = pop(t, BEATS.flow + 0.3 + i * 1);
              const Icon = [Radio, Users, Mail][i];
              return (
                <React.Fragment key={i}>
                  {i ? <div style={{ width: 150, height: 3, background: INK, opacity: 0.25, transformOrigin: "0 50%", transform: `scaleX(${grow(t, BEATS.flow + i * 1 - 0.2, 0.5)})` }} /> : null}
                  <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "26px 34px", borderRadius: 20, background: "#fff", boxShadow: "0 14px 40px rgba(0,0,0,.08)", fontSize: 34, fontWeight: 600, opacity: k, transform: `translateY(${(1 - k) * 20}px)` }}>
                    <Icon size={34} strokeWidth={2} color={ACCENT} />{label}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          <div style={{ opacity: grow(t, BEATS.flow + 2.6), transform: `translateY(${(1 - grow(t, BEATS.flow + 2.6)) * 30}px)` }}>
            <CommandBar width={1640}><span><span style={{ color: ACCENT }}>✓ </span><Calendar size={30} strokeWidth={2} style={{ verticalAlign: "-4px", marginRight: 12 }} />{I.schedule}</span></CommandBar>
          </div>
        </AbsoluteFill>
      </Layer>

      {/* 10. The price against the old way. */}
      <Layer t={t} from={BEATS.price} to={BEATS.end}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 40, fontFamily: GEIST_MONO }}>
          <div style={{ position: "relative", fontSize: 92, color: GREY, letterSpacing: "-0.03em", opacity: grow(t, BEATS.price + 0.2) }}>
            {I.price.old}
            <div style={{ position: "absolute", left: -12, right: -12, top: "54%", height: 7, borderRadius: 4, background: INK, transformOrigin: "0 50%", transform: `scaleX(${easeInOut((t - at(BEATS.strike)) / 0.35)})` }} />
          </div>
          <div style={{ fontSize: 120, letterSpacing: "-0.04em", opacity: grow(t, BEATS.strike + 0.8), transform: `scale(${lerp(0.9, 1, pop(t, BEATS.strike + 0.8))})` }}>
            <span style={{ color: ACCENT, fontWeight: 600 }}>{I.price.now}</span> <span style={{ fontSize: 80 }}>{I.price.unit}</span>
          </div>
        </AbsoluteFill>
      </Layer>

      {/* 11. The end card: name, line, install. */}
      <Layer t={t} from={BEATS.end} to={BEATS.total} keep>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 34 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 26, fontFamily: GEIST_MONO, fontSize: 110, letterSpacing: "-0.04em", opacity: grow(t, BEATS.end + 0.2), transform: `translateY(${(1 - grow(t, BEATS.end + 0.2)) * 20}px)` }}>
            <Glyph size={110} />{I.product.name}
          </div>
          <div style={{ fontSize: 46, color: "#4a4a4d", letterSpacing: "-0.02em", opacity: grow(t, BEATS.end + 1) }}>{I.end.tagline}</div>
          <div style={{ marginTop: 20, opacity: grow(t, BEATS.end + 1.8) }}>
            <div style={{ height: 88, borderRadius: 16, background: BAR, display: "flex", alignItems: "center", padding: "0 34px", fontFamily: GEIST_MONO, fontSize: 38, color: "#f5f5f0", minWidth: 640 }}>
              <span style={{ color: ACCENT, marginRight: 18 }}>$</span>
              {I.end.install.slice(0, typed(t, typeTimes(I.end.install, at(BEATS.end + 2.2), 16)))}
              <span style={{ opacity: blink(t) }}>▍</span>
            </div>
          </div>
        </AbsoluteFill>
      </Layer>
    </AbsoluteFill>
  );
};

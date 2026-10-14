import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { clamp01, easeInOut, easeOut, GEIST, GEIST_MONO, keystrokes, lerp, spring01, typedCount } from "../kit";
import { MARKS, type Mark } from "./marks";

/**
 * Tern agents: the website demo loop. One Tern window runs Claude Code, Codex and OMP
 * through Company OS. Two of them hit actions Company OS will not take alone and pause;
 * a `companyos today` pane lists what needs you with the command for each, you approve
 * one and reject the other from the keyboard, the agents carry on, and the run ends on
 * its receipt. Designed at 1600×1000 for the 16:10 demo frame; it starts and ends on
 * the empty backdrop so it loops without a seam.
 */

export const TERN_AGENTS_FPS = 30;
export const TERN_AGENTS_W = 1600;
export const TERN_AGENTS_H = 1000;
/** Portrait (4:5) variant for phones: agent panes stacked, the today pane below them. */
export const TERN_AGENTS_PORTRAIT_W = 720;
export const TERN_AGENTS_PORTRAIT_H = 900;
const DURATION_S = 26;
export const TERN_AGENTS_DURATION = DURATION_S * TERN_AGENTS_FPS;
/** Chapter starts in seconds; the website's tabs seek to these. */
export const TERN_AGENTS_CHAPTERS = [0, 7.6, 16.6];

const INK = "#0d0d10";
const PANE = "rgba(13, 13, 16, 0.94)";
const LINE = "rgba(255,255,255,.08)";
const FG = "rgba(255,255,255,.9)";
const DIM = "rgba(255,255,255,.5)";
const FAINT = "rgba(255,255,255,.32)";
const AMBER = "#f5b942";
const GREEN = "#4ade80";
const RED = "#ff6b6b";

// ---- schedule (seconds) -------------------------------------------------------
const CMD_APPROVE = "companyos approval approve apr_7f2 --confirm";
const CMD_REJECT = "companyos approval reject apr_8c1 --confirm";
const TYPE_APPROVE = keystrokes(CMD_APPROVE, 8.0, 24, 3);
const TYPE_REJECT = keystrokes(CMD_REJECT, 12.4, 24, 5);
const ENTER_APPROVE = TYPE_APPROVE[TYPE_APPROVE.length - 1] + 0.35;
const ENTER_REJECT = TYPE_REJECT[TYPE_REJECT.length - 1] + 0.35;
const ROWS_OUT = ENTER_REJECT + 0.6;
const ALL_CLEAR = ENTER_REJECT + 1.15;
const SPLIT_AT = 6.4;
const RECEIPT_IN = 16.9;
const RECEIPT_OUT = 24.2;
const FADE_OUT = 24.7;

type Kind = "cmd" | "dim" | "ask" | "note" | "ok" | "no";
type Line = { at: number; kind: Kind; text: string };
type Agent = {
  id: string;
  title: string;
  dir: string;
  mark: Mark | null;
  markTone: "claude" | "light" | "dark";
  lines: Line[];
  waitFrom?: number;
  doneAt: number;
};

const AGENTS: Agent[] = [
  {
    id: "claude",
    title: "claude-code",
    dir: "~/support",
    mark: MARKS.claude,
    markTone: "claude",
    lines: [
      { at: 0.7, kind: "cmd", text: "Answer yesterday's complaints. Ask before sending." },
      { at: 1.8, kind: "dim", text: "Reading support tickets and customer records" },
      { at: 3.0, kind: "dim", text: "Drafted 3 replies · 3 follow-up tasks linked" },
      { at: 4.3, kind: "ask", text: "Send 3 customer replies" },
      { at: 4.5, kind: "note", text: "Paused by Company OS · customer message needs approval" },
      { at: ENTER_APPROVE + 0.7, kind: "ok", text: "Approved by you · replies sent · receipt rcpt_91d" },
    ],
    waitFrom: 4.3,
    doneAt: ENTER_APPROVE + 0.7,
  },
  {
    id: "codex",
    title: "codex",
    dir: "~/finance",
    mark: MARKS.openai,
    markTone: "light",
    lines: [
      { at: 1.1, kind: "cmd", text: "Reconcile the Northwind invoice mismatch." },
      { at: 2.4, kind: "dim", text: "Matched INV-2041 against the ledger" },
      { at: 5.1, kind: "ask", text: "Mark INV-2041 as paid" },
      { at: 5.3, kind: "note", text: "Paused by Company OS · finance action needs approval" },
      { at: ENTER_REJECT + 0.7, kind: "no", text: "Not approved · invoice left open · receipt rcpt_92a" },
    ],
    waitFrom: 5.1,
    doneAt: ENTER_REJECT + 0.7,
  },
  {
    id: "omp",
    title: "omp",
    dir: "governed AgentChat",
    mark: null,
    markTone: "dark",
    lines: [
      { at: 1.5, kind: "cmd", text: "Work bead hsm-4kq: fix the flaky checkout test." },
      { at: 3.3, kind: "dim", text: "Reproduced: retry timing in checkout.spec" },
      { at: 6.1, kind: "ok", text: "Tests pass · evidence attached to hsm-4kq" },
    ],
    doneAt: 6.1,
  },
];

type Item = { n: number; title: string; who: string; id: string; why: string; command: string; decidedAt: number; verdict: "approved" | "rejected" };
const ITEMS: Item[] = [
  { n: 1, title: "Send 3 customer replies", who: "claude-code", id: "apr_7f2", why: "customer-impacting", command: CMD_APPROVE, decidedAt: ENTER_APPROVE, verdict: "approved" },
  { n: 2, title: "Mark INV-2041 as paid", who: "codex", id: "apr_8c1", why: "finance action", command: CMD_REJECT, decidedAt: ENTER_REJECT, verdict: "rejected" },
];

const RECEIPT_ROWS = [
  { key: "Data", text: "Support tickets and customer records checked", status: "cited", tone: GREEN },
  { key: "Tasks", text: "3 follow-up tasks created with owners", status: "linked", tone: "#5b9dff" },
  { key: "Approval", text: "Replies approved by you in Tern", status: "approved", tone: GREEN },
  { key: "Papercut", text: "Recurring escalation friction recorded for review", status: "observed", tone: "rgba(255,255,255,.5)" },
];

// ---- pieces --------------------------------------------------------------------
const appear = (t: number, at: number, dur = 0.35) => easeOut((t - at) / dur);

const Glyph: React.FC<{ mark: Mark; size: number; color: string }> = ({ mark, size, color }) => (
  <svg viewBox={mark.viewBox} style={{ height: size, width: "auto", display: "block" }} aria-hidden>
    <path d={mark.d} fill={color} fillRule="evenodd" />
  </svg>
);

const Tile: React.FC<{ agent: Agent; size?: number }> = ({ agent, size = 22 }) => {
  const bg = agent.markTone === "claude" ? "#f4efe6" : agent.markTone === "light" ? "#fff" : "#000";
  const fg = agent.markTone === "claude" ? "#d97757" : agent.markTone === "light" ? INK : "#fff";
  return (
    <div style={{ width: size, height: size, borderRadius: size * 0.28, background: bg, display: "grid", placeItems: "center", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.14)" }}>
      {agent.mark ? <Glyph mark={agent.mark} size={size * 0.62} color={fg} /> : <span style={{ font: `600 ${size * 0.34}px ${GEIST_MONO}`, color: fg }}>omp</span>}
    </div>
  );
};

const lineStyle = (kind: Kind): React.CSSProperties => {
  switch (kind) {
    case "cmd": return { color: FG };
    case "dim": return { color: DIM };
    case "ask": return { color: AMBER };
    case "note": return { color: "rgba(245,185,66,.72)" };
    case "ok": return { color: GREEN };
    case "no": return { color: RED };
  }
};
const lead = (kind: Kind) => ({ cmd: "›", dim: "●", ask: "?", note: " ", ok: "✓", no: "✕" })[kind];

const AgentPane: React.FC<{ agent: Agent; t: number; x: number; y: number; w: number; h: number; compact?: boolean }> = ({ agent, t, x, y, w, h, compact = false }) => {
  const waiting = agent.waitFrom !== undefined && t >= agent.waitFrom && t < agent.doneAt;
  const done = t >= agent.doneAt;
  const working = !waiting && !done && t >= (agent.lines[0]?.at ?? 0) + 0.4;
  const wait = waiting ? clamp01((t - (agent.waitFrom ?? 0)) / 0.4) : 0;
  const dot = waiting ? AMBER : done ? GREEN : "#5b9dff";
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: 14, background: PANE, overflow: "hidden", boxShadow: `inset 0 0 0 1px ${waiting ? `rgba(245,185,66,${0.15 + 0.3 * wait})` : LINE}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, height: 42, padding: "0 16px", borderBottom: `1px solid ${LINE}` }}>
        <Tile agent={agent} size={24} />
        <span style={{ font: `500 18px ${GEIST}`, color: FG }}>{agent.title}</span>
        <span style={{ font: `400 15px ${GEIST}`, color: FAINT }}>{agent.dir}</span>
        <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, padding: "4px 10px", borderRadius: 999, background: "rgba(255,255,255,.05)", boxShadow: `inset 0 0 0 1px ${LINE}` }}>
          <Glyph mark={MARKS.cos} size={10} color="rgba(255,255,255,.85)" />
          <span style={{ font: `500 12px ${GEIST}`, color: DIM }}>governed</span>
        </span>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: dot, boxShadow: `0 0 10px ${dot}` }} />
      </div>
      <div style={{ position: "absolute", left: 18, right: 18, top: 50, bottom: compact ? 12 : 16, display: "flex", flexDirection: "column", justifyContent: "flex-end", overflow: "hidden", gap: compact ? 6 : 10, font: `400 ${compact ? 15.5 : 18}px/1.45 ${GEIST_MONO}`, WebkitMaskImage: "linear-gradient(180deg, transparent 0, #000 22px)", maskImage: "linear-gradient(180deg, transparent 0, #000 22px)" }}>
        {agent.lines.filter((l) => t >= l.at).map((l) => {
          const k = appear(t, l.at);
          return (
            <div key={l.at + l.text} style={{ ...lineStyle(l.kind), flexShrink: 0, opacity: k, transform: `translateY(${(1 - k) * 6}px)`, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              <span style={{ display: "inline-block", width: 22, color: l.kind === "cmd" || l.kind === "dim" ? FAINT : undefined }}>{lead(l.kind)}</span>
              {l.text}
            </div>
          );
        })}
        {working && (
          <div style={{ color: "#e98a5c", flexShrink: 0 }}>
            <span style={{ display: "inline-block", width: 22, transform: `rotate(${t * 140}deg)` }}>✱</span>Working…
          </div>
        )}
      </div>
    </div>
  );
};

const TodayPane: React.FC<{ t: number; x: number; y: number; w: number; h: number; k: number; compact?: boolean }> = ({ t, x, y, w, h, k, compact = false }) => {
  const open = ITEMS.filter((i) => t < i.decidedAt).length;
  const typingApprove = t >= TYPE_APPROVE[0] - 0.3 && t < ENTER_APPROVE;
  const typingReject = t >= TYPE_REJECT[0] - 0.3 && t < ENTER_REJECT;
  const typed = typingApprove ? CMD_APPROVE.slice(0, typedCount(t, TYPE_APPROVE)) : typingReject ? CMD_REJECT.slice(0, typedCount(t, TYPE_REJECT)) : "";
  const focus = typingApprove || typingReject ? 1 : 0;
  const clear = appear(t, ALL_CLEAR, 0.5);
  const outputs = [
    { at: ENTER_APPROVE + 0.25, ok: true, text: "approved apr_7f2 · receipt rcpt_91d" },
    { at: ENTER_REJECT + 0.25, ok: false, text: "rejected apr_8c1 · receipt rcpt_92a" },
  ].filter((o) => t >= o.at).slice(compact ? -1 : 0);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: 14, background: PANE, overflow: "hidden", opacity: k, boxShadow: `inset 0 0 0 1px ${focus ? "rgba(255,255,255,.22)" : LINE}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, height: 42, padding: "0 16px", borderBottom: `1px solid ${LINE}` }}>
        <Glyph mark={MARKS.cos} size={12} color="#fff" />
        <span style={{ font: `500 16px ${GEIST}`, color: FG }}>companyos today</span>
      </div>
      <div style={{ padding: compact ? "16px 20px 0" : "22px 20px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ font: `500 26px ${GEIST}`, letterSpacing: "-0.02em", color: "#fff" }}>What needs you</span>
          <span style={{ minWidth: 26, height: 26, padding: "0 8px", borderRadius: 13, display: "grid", placeItems: "center", font: `600 13px ${GEIST}`, color: open ? INK : DIM, background: open ? AMBER : "rgba(255,255,255,.08)" }}>{open}</span>
        </div>
        <div style={{ marginTop: compact ? 12 : 18, display: "flex", flexDirection: compact ? "row" : "column", gap: 12, opacity: 1 - appear(t, ROWS_OUT, 0.4) }}>
          {ITEMS.map((item, i) => {
            const shown = appear(t, SPLIT_AT + 0.5 + i * 0.25);
            const decided = appear(t, item.decidedAt, 0.4);
            const ok = item.verdict === "approved";
            const active = (i === 0 && typingApprove) || (i === 1 && typingReject);
            return (
              <div key={item.id} style={{ flex: compact ? 1 : undefined, minWidth: 0, opacity: shown, transform: `translateY(${(1 - shown) * 8}px)`, padding: compact ? "11px 12px" : "14px 16px", borderRadius: 12, background: active ? "rgba(255,255,255,.07)" : "rgba(255,255,255,.035)", boxShadow: `inset 0 0 0 1px ${active ? "rgba(255,255,255,.18)" : LINE}` }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ flex: "none", width: 22, height: 22, borderRadius: 6, display: "grid", placeItems: "center", font: `600 12px ${GEIST}`, background: decided > 0.5 ? (ok ? "rgba(74,222,128,.2)" : "rgba(255,107,107,.18)") : "rgba(255,255,255,.1)", color: decided > 0.5 ? (ok ? GREEN : RED) : FG }}>{decided > 0.5 ? (ok ? "✓" : "✕") : item.n}</span>
                  <span style={{ font: `500 ${compact ? 15.5 : 18}px ${GEIST}`, color: FG, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textDecoration: decided > 0.5 ? "line-through" : "none", textDecorationColor: "rgba(255,255,255,.4)" }}>{item.title}</span>
                  {decided > 0.5 && !compact && <span style={{ marginLeft: "auto", font: `500 12px ${GEIST}`, color: ok ? GREEN : RED }}>{item.verdict}</span>}
                </div>
                <div style={{ marginTop: 6, marginLeft: 32, font: `400 ${compact ? 13 : 14.5}px ${GEIST}`, color: DIM, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{compact ? `${item.who} · ${item.id}` : `${item.who} · ${item.id} · ${item.why}`}</div>
                {!compact && <div style={{ marginTop: 8, marginLeft: 32, font: `400 13.5px ${GEIST_MONO}`, color: FAINT, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.command}</div>}
              </div>
            );
          })}
        </div>
        {clear > 0 && (
          <div style={{ position: "absolute", left: 0, right: 0, top: compact ? 100 : 150, textAlign: "center", opacity: clear, transform: `translateY(${(1 - clear) * 8}px)` }}>
            <div style={{ font: `500 22px ${GEIST}`, color: "#fff", letterSpacing: "-0.02em" }}>All clear.</div>
            <div style={{ marginTop: 6, font: `400 15px ${GEIST}`, color: DIM }}>Nothing needs you right now.</div>
          </div>
        )}
      </div>
      <div style={{ position: "absolute", left: 20, right: 20, bottom: 18, display: "flex", flexDirection: "column", gap: 8, font: `400 16px/1.45 ${GEIST_MONO}` }}>
        {outputs.map((o) => {
          const kk = appear(t, o.at);
          return <div key={o.text} style={{ opacity: kk, color: o.ok ? GREEN : RED }}><span style={{ display: "inline-block", width: 20 }}>{o.ok ? "✓" : "✕"}</span>{o.text}</div>;
        })}
        <div style={{ color: FG, whiteSpace: "nowrap", overflow: "hidden" }}>
          <span style={{ color: FAINT }}>$ </span>{typed}
          <span style={{ display: "inline-block", width: 9, height: 18, marginLeft: 1, verticalAlign: -3, background: "rgba(255,255,255,.85)", opacity: focus ? (Math.floor(t * 2.4) % 2 === 0 || typed.length < (typingApprove ? CMD_APPROVE : CMD_REJECT).length ? 1 : 0.15) : 0.35 }} />
        </div>
      </div>
    </div>
  );
};

const Receipt: React.FC<{ t: number; narrow: boolean }> = ({ t, narrow }) => {
  const kin = spring01(t - RECEIPT_IN, { freq: 2.2, damping: 0.82 });
  const kout = easeInOut((t - RECEIPT_OUT) / 0.45);
  const k = clamp01(kin) * (1 - kout);
  if (k <= 0.001) return null;
  return (
    <AbsoluteFill style={{ display: "grid", placeItems: "center", background: `rgba(6,6,9,${0.5 * k})` }}>
      <div style={{ width: narrow ? 660 : 700, padding: narrow ? 22 : 30, borderRadius: 22, opacity: k, transform: `translateY(${(1 - kin) * 24}px) scale(${lerp(0.96, 1, kin)})`, background: "rgba(20,20,26,.86)", backdropFilter: "blur(24px)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.12), 0 40px 120px rgba(0,0,0,.55)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, font: `500 14px ${GEIST}`, color: DIM }}>
          <Glyph mark={MARKS.cos} size={12} color="#fff" />
          Receipt <span style={{ font: `400 13px ${GEIST_MONO}`, color: FAINT }}>rcpt_91d</span>
          <span style={{ marginLeft: "auto" }}>claude-code · via Tern</span>
        </div>
        <div style={{ marginTop: 14, font: `500 30px ${GEIST}`, letterSpacing: "-0.03em", color: "#fff" }}>Customer complaints triaged</div>
        <div style={{ marginTop: 22, display: "flex", flexDirection: "column", gap: 10 }}>
          {RECEIPT_ROWS.map((row, i) => {
            const rk = appear(t, RECEIPT_IN + 0.35 + i * 0.16);
            return (
              <div key={row.key} style={{ display: "grid", gridTemplateColumns: narrow ? "86px 1fr auto" : "104px 1fr auto", alignItems: "center", gap: narrow ? 10 : 16, padding: narrow ? "11px 12px" : "13px 16px", borderRadius: 12, background: "rgba(255,255,255,.04)", boxShadow: `inset 0 0 0 1px ${LINE}`, opacity: rk, transform: `translateY(${(1 - rk) * 8}px)` }}>
                <span style={{ font: `500 16px ${GEIST}`, color: "#fff" }}>{row.key}</span>
                <span style={{ font: `400 ${narrow ? 14.5 : 16}px/1.35 ${GEIST}`, color: "rgba(255,255,255,.7)" }}>{row.text}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 7, padding: "5px 11px", borderRadius: 999, background: "rgba(255,255,255,.07)", font: `500 13px ${GEIST}`, color: FG }}>
                  <i style={{ width: 7, height: 7, borderRadius: 4, background: row.tone }} />{row.status}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Backdrop: React.FC<{ t: number }> = ({ t }) => (
  <AbsoluteFill
    style={{
      background: [
        "radial-gradient(55% 40% at 86% 18%, rgba(196,204,226,.55), transparent 70%)",
        `radial-gradient(60% 18% at ${30 + Math.sin(t / 5) * 3}% 66%, rgba(206,142,140,.5), transparent 72%)`,
        "radial-gradient(45% 16% at 80% 72%, rgba(232,170,150,.5), transparent 72%)",
        "radial-gradient(110% 40% at 50% 108%, rgba(10,10,14,.95), transparent 72%)",
        "linear-gradient(180deg, #33456b 0%, #4f5f86 24%, #4e5b80 40%, #6a6a88 54%, #9a7a88 64%, #4f4a5e 78%, #1b1c27 100%)",
      ].join(","),
    }}
  />
);

const MenuBar: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 32, display: "flex", alignItems: "center", gap: 20, padding: compact ? "0 30px" : "0 46px", background: "rgba(12,12,18,.5)", backdropFilter: "blur(20px)", font: `400 14px ${GEIST}`, color: "rgba(255,255,255,.85)" }}>
    <strong style={{ fontWeight: 600, color: "#fff" }}>Tern</strong>
    {!compact && <><span>Shell</span><span>Edit</span><span>View</span><span>Window</span><span>Help</span></>}
    <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
      <Glyph mark={MARKS.cos} size={10} color="#fff" /> Company OS
      <i style={{ width: 7, height: 7, borderRadius: 4, background: GREEN }} />
    </span>
    <span>12:15</span>
  </div>
);

/** The Dock: a terminal, Zeron (Company OS desktop), and the three agent runtimes, dots under running apps. */
const ZERON_ICON = staticFile("takes/tern-agents/zeron-app-icon.png"); // from the desktop fork's dist/zeron.png
const Dock: React.FC<{ size: number; y: number; width: number }> = ({ size, y, width }) => {
  const r = size * 0.24;
  const tile = (key: string, body: React.ReactNode, style: React.CSSProperties, running: boolean) => (
    <div key={key} style={{ position: "relative", width: size, height: size }}>
      <div style={{ width: size, height: size, borderRadius: r, overflow: "hidden", display: "grid", placeItems: "center", boxShadow: "0 4px 14px rgba(0,0,0,.35), inset 0 0 0 1px rgba(255,255,255,.14)", ...style }}>{body}</div>
      {running && <i style={{ position: "absolute", left: "50%", bottom: -size * 0.17, width: 4, height: 4, marginLeft: -2, borderRadius: 2, background: "rgba(255,255,255,.75)" }} />}
    </div>
  );
  const pad = size * 0.2;
  const gap = size * 0.26;
  const dockW = size * 5 + gap * 4 + pad * 2;
  return (
    <div style={{ position: "absolute", left: (width - dockW) / 2, top: y, width: dockW, height: size + pad * 2 + 4, display: "flex", alignItems: "center", gap, padding: `0 ${pad}px`, borderRadius: size * 0.42, background: "rgba(40,42,56,.42)", backdropFilter: "blur(24px) saturate(1.4)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.16), 0 20px 50px rgba(0,0,0,.35)" }}>
      {tile("terminal", <span style={{ alignSelf: "start", justifySelf: "start", margin: `${size * 0.14}px 0 0 ${size * 0.16}px`, font: `600 ${size * 0.26}px ${GEIST_MONO}`, color: "#fff" }}>&gt;_</span>, { background: "linear-gradient(180deg,#2a2a2e,#0c0c0e)", placeItems: "stretch" }, false)}
      {tile("zeron", <Img src={ZERON_ICON} style={{ width: "100%", height: "100%", objectFit: "cover" }} />, { background: "#1a0b3a" }, true)}
      {tile("codex", <Glyph mark={MARKS.openai} size={size * 0.6} color={INK} />, { background: "#fff" }, true)}
      {tile("claude", <Glyph mark={MARKS.claude} size={size * 0.62} color="#fff" />, { background: "#d97757" }, true)}
      {tile("omp", <span style={{ font: `600 ${size * 0.3}px ${GEIST_MONO}`, color: "#fff" }}>omp</span>, { background: "linear-gradient(180deg,#26262b,#09090b)" }, true)}
    </div>
  );
};

// ---- film ----------------------------------------------------------------------
export const TernAgents: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const portrait = height > width;
  const t = frame / TERN_AGENTS_FPS;
  const fadeIn = easeOut(t / 0.8);
  const fadeOut = 1 - easeInOut((t - FADE_OUT) / 1.1);
  const ui = clamp01(fadeIn) * clamp01(fadeOut);

  // Tern window geometry. Landscape: the today pane splits in from the right.
  // Portrait: it rises from the bottom under the stacked agent panes.
  const DOCK = portrait ? 46 : 58;
  const WX = portrait ? 18 : 56, WY = portrait ? 50 : 62, WW = width - 2 * WX, WH = height - WY - DOCK - (portrait ? 46 : 54), BAR = 44, GAP = 10, PAD = 12;
  const split = easeInOut((t - SPLIT_AT) / 0.8);
  const innerW = WW - PAD * 2;
  const innerH = WH - BAR - PAD * 2;
  const top = WY + BAR + PAD;
  const leftW = portrait ? innerW : lerp(innerW, innerW * 0.6, split);
  const agentsH = portrait ? lerp(innerH, innerH * 0.64, split) : innerH;
  const paneH = (agentsH - (portrait && split > 0 ? GAP / 2 : 0) - GAP * 2) / 3;
  const today = portrait
    ? { x: WX + PAD, y: top + agentsH + GAP / 2, w: innerW, h: innerH - agentsH - GAP / 2 }
    : { x: WX + PAD + leftW + GAP / 2, y: top, w: innerW - leftW - GAP / 2, h: innerH };

  return (
    <AbsoluteFill style={{ background: INK, fontFamily: GEIST }}>
      <Backdrop t={t} />
      <div style={{ position: "absolute", inset: 0, opacity: ui, transform: `translateY(${(1 - fadeIn) * 14}px)` }}>
        <MenuBar compact={portrait} />
        <div style={{ position: "absolute", left: WX, top: WY, width: WW, height: WH, borderRadius: 18, background: "rgba(10,10,13,.55)", backdropFilter: "blur(30px)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.1), 0 40px 120px rgba(0,0,0,.45)" }}>
          <div style={{ display: "flex", alignItems: "center", height: BAR, padding: "0 16px", gap: 18 }}>
            <div style={{ display: "flex", gap: 8 }}>
              {["#ff5f57", "#febc2e", "#28c840"].map((c) => <i key={c} style={{ width: 12, height: 12, borderRadius: 6, background: c }} />)}
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              <span style={{ padding: "6px 14px", borderRadius: 8, background: "rgba(255,255,255,.08)", font: `500 13px ${GEIST}`, color: FG }}>agents</span>
              <span style={{ padding: "6px 14px", borderRadius: 8, font: `500 13px ${GEIST}`, color: FAINT }}>cockpit</span>
            </div>
          </div>
        </div>
        {AGENTS.map((agent, i) => (
          <AgentPane key={agent.id} agent={agent} t={t} x={WX + PAD} y={top + i * (paneH + GAP)} w={leftW - (!portrait && split > 0 ? GAP / 2 : 0)} h={paneH} compact={portrait} />
        ))}
        {split > 0 && <TodayPane t={t} x={today.x} y={today.y} w={today.w} h={today.h} k={split} compact={portrait} />}
        <Dock size={DOCK} width={width} y={height - DOCK - DOCK * 0.4 - (portrait ? 12 : 16)} />
      </div>
      <Receipt t={t} narrow={portrait} />
    </AbsoluteFill>
  );
};

import React from "react";
import { Logo } from "../../brand/Logo";
import { AbsoluteFill, interpolate } from "remotion";
import { Bot, Brain, Check, FileText, Lock, Mail, MousePointer2, Receipt, ShieldCheck } from "lucide-react";
import type { Stage } from "../stage";
import { Person } from "../v3/kit";
import { ID, S, TURN, at, clamp01, ease, hash, keysOf, poseIn, sceneAt, type Pose } from "./cues";
import { GMONO, INK7, L, NIGHT, SANS, Spoken, WARM, w, wordsFor } from "./kit";
import { S as COPY } from "./slots";
import { V12_SCENES } from "./story";
import { V12_DURATION_FRAMES, V12_SCENE_FRAMES } from "./timeline";

/**
 * The 9:16 recomposition of film XII (Instagram Stories, 1080×1920). The same story, cues,
 * words and camera beats as the 16:9 film, laid out for a phone: one column of ~900px cards
 * that stack (task, approval, receipt, memory) instead of sitting side by side, phone-sized
 * type, captions that sit on the bottom edge of Meta's safe area, and a wall of task chips
 * that runs in horizontal lanes around the caption. Everything readable stays inside
 * y 269-1248 and x 80-1000 (stage.ts); the rest of the frame is background and dim,
 * blurred continuation of the pile and the wall.
 */

const CW = 900;
/** Where the card column sits, top edge, for each stage of the story. */
const Y_MAIN = 520;
const Y_WORK = 282;

/** The camera on the card, same beats (frames) as the 16:9 film. */
const BEATS: [number, Pose][] = [
  [0, { x: 540, y: Y_MAIN, s: 1, o: 0, b: 10 }],
  [16, { x: 540, y: Y_MAIN, s: 1, o: 1, b: 0 }],
  [S[ID.inbox] + 4, { x: 540, y: Y_MAIN, s: 1, o: 1, b: 0 }],
  [S[ID.inbox] + 44, { x: 540, y: 560, s: 0.66, o: 1, b: 0 }],
  [at("lost", "forgotten") - 2, { x: 540, y: 560, s: 0.66, o: 1, b: 0 }],
  [at("lost", "forgotten") + 24, { x: 720, y: 900, s: 0.42, o: 0.4, b: 2.5 }],
  [TURN + 14, { x: 720, y: 900, s: 0.42, o: 0.4, b: 2.5 }],
  [TURN + 48, { x: 540, y: Y_MAIN, s: 1, o: 1, b: 0 }],
  [S[ID.agent] + 8, { x: 540, y: Y_MAIN, s: 1, o: 1, b: 0 }],
  // The column rises to make room as the agent's work fills the card.
  [at("agent", "evidence") + 6, { x: 540, y: Y_WORK, s: 1, o: 1, b: 0 }],
  [S[ID.decide], { x: 540, y: Y_WORK, s: 1, o: 1, b: 0 }],
  [S[ID.decide] + 24, { x: 540, y: Y_WORK, s: 1, o: 1, b: 0 }],
  [S[ID.flow], { x: 540, y: Y_WORK, s: 1, o: 1, b: 0 }],
  [S[ID.flow] + 36, { x: 540, y: 520, s: 0.86, o: 1, b: 0 }],
  [S[ID.end], { x: 540, y: 520, s: 0.86, o: 1, b: 0 }],
  [S[ID.end] + 14, { x: 540, y: 520, s: 0.86, o: 0, b: 4 }],
];
const KEYS = keysOf(BEATS);

/* ------------------------------ backdrops ------------------------------ */

/** V5's horizon glow drawn for a portrait frame: the dark planet's rim rises up the bottom of the frame. */
const HorizonGlowTall: React.FC<{ rise: number; strength: number; W: number; H: number }> = ({ rise, strength, W, H }) => (
  <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
    <defs>
      <radialGradient id="v12t-hz" cx="50%" cy="0%" r="75%">
        <stop offset="0" stopColor="#f6c08a" stopOpacity={0.95 * strength} />
        <stop offset="0.14" stopColor="#e2683b" stopOpacity={0.75 * strength} />
        <stop offset="0.38" stopColor="#557fa3" stopOpacity={0.4 * strength} />
        <stop offset="1" stopColor="#000" stopOpacity="0" />
      </radialGradient>
      <filter id="v12t-hz-blur"><feGaussianBlur stdDeviation="20" /></filter>
    </defs>
    <rect width={W} height={H} fill="#050607" />
    <ellipse cx={W / 2} cy={2210 - rise} rx={W * 1.5} ry="560" fill="url(#v12t-hz)" filter="url(#v12t-hz-blur)" />
    <ellipse cx={W / 2} cy={2222 - rise} rx={W * 1.5} ry="560" fill="#050607" />
  </svg>
);

const Backdrop: React.FC<{ f: number; pose: Pose; W: number; H: number }> = ({ f, pose, W, H }) => {
  const rise = interpolate(f, [TURN, TURN + 30], [0, 640], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const warm = clamp01((f - (TURN + 24)) / 20);
  return (
    <>
      <AbsoluteFill style={{ background: NIGHT }} />
      {f < TURN + 4 ? (
        <AbsoluteFill style={{ background: `radial-gradient(70% 22% at ${(pose.x / W) * 100}% ${((pose.y + 190 * pose.s) / H) * 100}%, rgba(255,255,255,.07), rgba(0,0,0,0) 70%)` }} />
      ) : null}
      {f >= TURN && warm < 1 ? <HorizonGlowTall rise={rise} strength={clamp01((f - TURN) / 18)} W={W} H={H} /> : null}
      <AbsoluteFill style={{ background: `radial-gradient(90% 55% at 50% 40%, #faf9f6 0%, ${WARM} 70%)`, opacity: warm }} />
    </>
  );
};

/* ------------------------------ the pile of three hundred ------------------------------ */

/** The pile scrolls like a feed: chips drift up and down the tall frame instead of sideways. */
const Pile: React.FC<{ f: number; W: number; H: number; top: number }> = ({ f, W, H, top }) => {
  const appear = clamp01((f - (S[ID.inbox] + 6)) / 34);
  const gone = clamp01((f - (TURN + 6)) / 22);
  const shuffle = clamp01((f - at("lost", "forwarded")) / 40);
  if (appear <= 0 || gone >= 1) return null;
  const wrap = H + 260;
  return (
    <AbsoluteFill style={{ opacity: appear * (1 - gone) }}>
      {Array.from({ length: 150 }, (_, i) => {
        const depth = hash(i * 3.1);
        const bx = hash(i * 7.3) * (W + 40) - 200;
        const by = hash(i * 1.7) * (H + 100) - 40;
        const drift = (f - S[ID.inbox]) * (0.25 + depth * 0.5) * (1 + shuffle * 3);
        const y = (((by + drift * (i % 2 ? 1 : -1)) % wrap) + wrap) % wrap - 130;
        const x = bx + Math.sin((f + i * 40) / 60) * 10 * (1 + shuffle * 2);
        const scale = 0.45 + depth * 0.55;
        return (
          <div key={i} style={{ position: "absolute", left: x, top: y, width: 340, transform: `scale(${scale})`, transformOrigin: "0 0", opacity: 0.16 + depth * 0.42, filter: depth < 0.45 ? `blur(${(0.45 - depth) * 6}px)` : undefined }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", borderRadius: 12, background: "#111317", border: "1px solid rgba(255,255,255,.08)", fontFamily: SANS, fontSize: 19, color: "rgba(240,240,236,.8)", whiteSpace: "nowrap", overflow: "hidden" }}>
              <Mail size={17} color="rgba(255,255,255,.45)" />{COPY.inbox.subjects[i % COPY.inbox.subjects.length]}
            </div>
          </div>
        );
      })}
      <div style={{ position: "absolute", left: 88, top: top + 4, display: "flex", alignItems: "center", gap: 12, fontFamily: GMONO, fontSize: 24, letterSpacing: "0.08em", color: "rgba(255,255,255,.78)", opacity: clamp01((f - at("inbox", "inbox")) / 10) }}>
        <Mail size={22} color="rgba(255,255,255,.65)" />{` ${COPY.inbox.label} · `}{Math.round(1 + COPY.inbox.count * clamp01((f - at("inbox", "inbox")) / 40))}
      </div>
    </AbsoluteFill>
  );
};

/* ------------------------------ building blocks ------------------------------ */

/**
 * A section that opens (k 0 to 1) or folds away (1 to 0) to exactly its own height, so
 * the column reflows smoothly as things arrive and file themselves away.
 */
const Fold: React.FC<{ k: number; children: React.ReactNode; style?: React.CSSProperties; innerStyle?: React.CSSProperties }> = ({ k, children, style, innerStyle }) => {
  if (k <= 0.001) return null;
  return (
    <div style={{ display: "grid", gridTemplateRows: `${k}fr`, opacity: k, transform: `translateY(${(1 - k) * 10}px)`, ...style }}>
      <div style={{ minHeight: 0, overflow: "hidden", ...innerStyle }}>{children}</div>
    </div>
  );
};

const Pill: React.FC<{ color: string; children: React.ReactNode }> = ({ color, children }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "7px 16px", borderRadius: 999, border: `1px solid ${L.border}`, background: L.paper, fontFamily: SANS, fontSize: 22, fontWeight: 500, color: L.text, whiteSpace: "nowrap" }}>
    <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: color, flexShrink: 0 }} />
    {children}
  </span>
);

const chip = (on: number, children: React.ReactNode, key?: string) => (
  <div key={key} style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "9px 18px", borderRadius: 999, border: `1px solid ${L.border}`, background: "#fff", fontSize: 25, color: INK7, whiteSpace: "nowrap", opacity: on, transform: `translateY(${(1 - on) * 8}px)` }}>{children}</div>
);

const Label: React.FC<{ children: React.ReactNode; size?: number }> = ({ children, size = 21 }) => (
  <div style={{ fontFamily: GMONO, fontSize: size, letterSpacing: "0.12em", color: L.tertiary }}>{children}</div>
);

/* ------------------------------ the one request ------------------------------ */

const Card: React.FC<{ f: number }> = ({ f }) => {
  const dark = f < TURN + 30;
  const taskK = clamp01((f - (S[ID.task] - 2)) / 14);
  const fwd = f >= at("lost", "forwarded") && f < TURN + 30;
  const ghosts = clamp01((f - at("lost", "copied")) / 8) * (1 - clamp01((f - (TURN + 20)) / 14));
  const paid = clamp01((f - at("supplier", "paid")) / 10);
  const fromK = clamp01((f - at("supplier", "supplier")) / 8);
  const ownerK = clamp01((f - at("task", "owner")) / 10);
  const dueK = clamp01((f - at("task", "deadline")) / 10);
  const agentK = clamp01((f - at("agent", "agent")) / 10);
  const evidenceK = clamp01((f - at("agent", "evidence")) / 14);
  const limitsK = clamp01((f - at("agent", "limits")) / 12);
  const approvalK = clamp01((f - (S[ID.decide] + 4)) / 14);
  const approved = f >= at("decide", "decide") + 10;
  const done = f >= at("receipt", "receipt");
  // The evidence files itself away once the decision arrives; the card folds down to a strip for the receipt.
  const filed = ease(clamp01((f - S[ID.decide]) / 18));
  const strip = ease(clamp01((f - (at("receipt", "receipt") - 8)) / 14));
  const surface = dark ? "#15171b" : "#fff";
  const ink = dark ? "#f3f2ee" : INK7;
  const sub = dark ? "rgba(243,242,238,.6)" : L.secondary;
  const border = dark ? "rgba(255,255,255,.14)" : L.border;
  return (
    <div style={{ position: "relative", width: CW }}>
      {[2, 1].map((n) => (
        <div key={n} style={{ position: "absolute", left: n * 30, top: n * 26, width: CW, height: 330, borderRadius: 28, background: "#15171b", border: "1px solid rgba(255,255,255,.12)", opacity: ghosts * (0.55 - n * 0.15) }} />
      ))}
      <div style={{ position: "relative", borderRadius: 28, background: surface, border: `1px solid ${border}`, boxShadow: dark ? "0 30px 80px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.06), 0 0 60px rgba(255,255,255,.06)" : "0 30px 80px rgba(20,20,30,.12)", padding: "34px 38px", fontFamily: SANS, color: ink }}>
        {/* header: email, then task */}
        <Fold k={taskK}>
          <Label>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {COPY.task.label}
              <span style={{ marginLeft: "auto" }}>{done ? <Pill color={L.ok}>{COPY.task.statuses.done}</Pill> : approved ? <Pill color={L.ok}>{COPY.task.statuses.approved}</Pill> : <Pill color={L.wait}>{COPY.task.statuses.open}</Pill>}</span>
            </div>
          </Label>
          <div style={{ marginTop: 10, fontSize: 46, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.15 }}>{COPY.task.title}</div>
        </Fold>
        <Fold k={taskK * (1 - strip)}>
          <div style={{ paddingTop: 22, display: "flex", flexWrap: "wrap", gap: 10 }}>
            {chip(ownerK, <><Person initials={COPY.task.ownerInitials} size={36} />{` ${COPY.task.ownerLabel} · `}<b style={{ fontWeight: 600 }}>{COPY.task.owner}</b></>)}
            {chip(dueK, <><span style={{ width: 10, height: 10, borderRadius: "50%", background: L.wait }} />{` ${COPY.task.due}`}</>)}
            {chip(agentK, <><div style={{ width: 32, height: 32, borderRadius: "50%", background: INK7, display: "grid", placeItems: "center" }}><Bot size={18} color="#fff" /></div>{` ${COPY.task.agent}`}</>)}
          </div>
        </Fold>
        <Fold k={taskK * (1 - filed)}>
          <div style={{ paddingTop: 20, display: "flex", alignItems: "center", gap: 10, fontSize: 24, color: L.secondary }}><Mail size={24} />{` ${COPY.task.source}`}</div>
        </Fold>
        <Fold k={1 - taskK}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <div style={{ width: 66, height: 66, borderRadius: "50%", display: "grid", placeItems: "center", background: dark ? "#23262c" : L.raised, border: `1px solid ${fromK > 0.5 ? ink : border}`, fontSize: 24, fontWeight: 600, flexShrink: 0 }}>{COPY.email.initials}</div>
            <div>
              <div style={{ fontSize: 32, fontWeight: 600 }}>{COPY.email.from}</div>
              <div style={{ fontSize: 24, color: sub }}>{COPY.email.meta}</div>
            </div>
            <div style={{ marginLeft: "auto", padding: "8px 18px", borderRadius: 999, border: `1px solid ${border}`, fontFamily: GMONO, fontSize: 26, opacity: paid }}>{COPY.email.amount}</div>
          </div>
          <div style={{ marginTop: 26, fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.2 }}>{fwd ? "Fwd: " : ""}{COPY.email.subject}</div>
          <div style={{ marginTop: 14, fontSize: 27, lineHeight: 1.42, color: sub }}>{COPY.email.body}</div>
          <div style={{ marginTop: 22, display: "inline-flex", alignItems: "center", gap: 12, padding: "14px 20px", borderRadius: 16, border: `1px solid ${border}`, fontSize: 25, color: sub }}><FileText size={26} />{` ${COPY.email.attachment}`}</div>
        </Fold>
        {/* the agent's work */}
        <Fold k={evidenceK * (1 - filed)}>
          <div style={{ paddingTop: 26 }}>
            <Label size={20}>{COPY.evidenceLabel}</Label>
            <div style={{ marginTop: 10 }}>
              {COPY.evidence.map(({ name, note }, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, height: 64, borderTop: `1px solid ${L.border}`, opacity: clamp01((f - at("agent", "evidence") - i * 6) / 8) }}>
                  {i === 2 ? <Check size={26} /> : <FileText size={26} />}<span style={{ fontSize: 26, fontWeight: 500, whiteSpace: "nowrap" }}>{name}</span><span style={{ marginLeft: "auto", fontSize: 21, color: L.tertiary, whiteSpace: "nowrap" }}>{note}</span>
                </div>
              ))}
            </div>
          </div>
        </Fold>
        <Fold k={limitsK * (1 - filed)}>
          <div style={{ paddingTop: 20 }}>
            <Label size={20}>{COPY.limitsLabel}</Label>
            <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", gap: 10 }}>
              {[...COPY.can.map((text) => [Check, text] as const), ...COPY.cannot.map((text) => [Lock, text] as const)].map(([Icon, text], i) => chip(clamp01((f - at("agent", "limits") - i * 4) / 8), <><Icon size={22} strokeWidth={1.8} />{text}</>, String(i)))}
            </div>
          </div>
        </Fold>
        {/* the decision */}
        <Fold k={approvalK * (1 - strip)}>
          <div style={{ paddingTop: 24 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "18px 22px", borderRadius: 18, background: WARM, border: `1px solid ${L.border}` }}>
              {approved ? <Person initials={COPY.approver.initials} size={44} /> : <ShieldCheck size={30} />}
              <span style={{ fontSize: 26, fontWeight: approved ? 600 : 500, whiteSpace: "nowrap" }}>{approved ? COPY.decision.approved : COPY.decision.waiting}</span>
              <span style={{ marginLeft: "auto" }}>{approved ? <Pill color={L.ok}>{COPY.decision.approvedStatus}</Pill> : <Pill color={L.wait}>{COPY.decision.waitingStatus}</Pill>}</span>
            </div>
          </div>
        </Fold>
      </div>
    </div>
  );
};

/* ------------------------------ under the card ------------------------------ */

const panelStyle: React.CSSProperties = { borderRadius: 28, background: "#fff", border: `1px solid ${L.border}`, boxShadow: "0 30px 80px rgba(20,20,30,.1)", fontFamily: SANS, color: INK7 };

/** The approval, the receipt and the memory arrive under the card in one column. */
const Under: React.FC<{ f: number }> = ({ f }) => {
  const out = 1 - clamp01((f - S[ID.flow]) / 14);
  const lena = clamp01((f - (S[ID.decide] + 16)) / 14) * (1 - ease(clamp01((f - S[ID.receipt]) / 12)));
  const click = at("decide", "decide") + 8;
  const approved = f >= click + 2;
  const cursor = clamp01((f - (click - 26)) / 22);
  const receiptK = clamp01((f - (at("receipt", "receipt") - 4)) / 12);
  const memoryK = clamp01((f - (at("receipt", "remembers") - 4)) / 12);
  if (out <= 0) return null;
  return (
    <div style={{ opacity: out, display: "flex", flexDirection: "column" }}>
      <Fold k={lena} style={panelStyle} innerStyle={{ padding: "0 38px" }}>
        <div style={{ paddingTop: 34, display: "flex", alignItems: "center", gap: 18 }}>
          <Person initials={COPY.approver.initials} size={64} />
          <div><div style={{ fontSize: 32, fontWeight: 600 }}>{COPY.approver.name}</div><div style={{ fontSize: 24, color: L.secondary }}>{COPY.approver.role}</div></div>
        </div>
        <div style={{ marginTop: 22, fontSize: 30, lineHeight: 1.35 }}>{`${COPY.approver.ask.before} `}<b style={{ fontWeight: 600 }}>{COPY.approver.ask.amount}</b>{` ${COPY.approver.ask.after}`}</div>
        <div style={{ marginTop: 10, fontSize: 24, color: L.secondary }}>{COPY.approver.evidence}</div>
        <div style={{ position: "relative", marginTop: 24, paddingBottom: 34, display: "flex", gap: 16 }}>
          <span style={{ padding: "16px 36px", borderRadius: 16, background: INK7, color: "#fff", fontSize: 28, fontWeight: 600, transform: `scale(${f >= click - 2 && f < click + 4 ? 0.94 : 1})` }}>{approved ? COPY.approver.approved : COPY.approver.approve}</span>
          {approved ? null : <span style={{ padding: "16px 32px", borderRadius: 16, border: `1px solid ${L.borderStrong}`, fontSize: 28, fontWeight: 600 }}>{COPY.approver.decline}</span>}
          <MousePointer2 size={44} fill="#fff" color={INK7} style={{ position: "absolute", left: 70 + (1 - ease(cursor)) * 440, top: 26 + (1 - ease(cursor)) * 40, opacity: cursor > 0 && f < click + 24 ? 1 : 0 }} />
        </div>
      </Fold>
      <Fold k={receiptK} style={{ ...panelStyle, marginTop: receiptK > 0 ? 16 : 0 }} innerStyle={{ padding: "0 38px" }}>
        <div style={{ paddingTop: 26, display: "flex", alignItems: "center", gap: 12 }}><Receipt size={30} strokeWidth={1.7} /><span style={{ fontSize: 30, fontWeight: 600 }}>{COPY.receipt.title}</span><span style={{ marginLeft: "auto" }}><Pill color={L.ok}>{COPY.receipt.status}</Pill></span></div>
        <div style={{ marginTop: 12, paddingBottom: 14 }}>
          {COPY.receipt.rows.map(({ time, text }, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 16, height: 50, borderTop: `1px solid ${L.border}`, opacity: clamp01((f - at("receipt", "receipt") - i * 4) / 8) }}>
              <span style={{ width: 84, fontFamily: GMONO, fontSize: 22, color: L.tertiary }}>{time}</span><span style={{ fontSize: 26, whiteSpace: "nowrap" }}>{text}</span>
            </div>
          ))}
        </div>
      </Fold>
      <Fold k={memoryK} style={{ ...panelStyle, marginTop: memoryK > 0 ? 16 : 0 }} innerStyle={{ padding: "0 38px" }}>
        <div style={{ paddingTop: 24, display: "flex", alignItems: "center", gap: 12, fontSize: 28, fontWeight: 600 }}><Brain size={30} strokeWidth={1.7} />{` ${COPY.memory.label}`}</div>
        <div style={{ marginTop: 12, fontSize: 28, lineHeight: 1.35 }}>{COPY.memory.text}</div>
        <div style={{ marginTop: 12, paddingBottom: 24, fontFamily: GMONO, fontSize: 21, color: L.secondary }}>{COPY.memory.note}</div>
      </Fold>
    </div>
  );
};

/* ------------------------------ every request, moving ------------------------------ */

/** Lanes of the wall (top edge, px). Lanes inside the safe area read; the rest are a dim, blurred continuation. */
const FLOW_LANES: { y: number; safe: boolean }[] = [
  { y: 70, safe: false }, { y: 170, safe: false },
  { y: 290, safe: true }, { y: 382, safe: true },
  { y: 1000, safe: true }, { y: 1092, safe: true }, { y: 1184, safe: true },
  { y: 1300, safe: false }, { y: 1400, safe: false }, { y: 1500, safe: false }, { y: 1600, safe: false }, { y: 1700, safe: false }, { y: 1800, safe: false },
];
const FLOW_CAPTION_TOP = 716;

const Flow: React.FC<{ f: number; W: number }> = ({ f, W }) => {
  const k = clamp01((f - (S[ID.flow] + 10)) / 30) * (1 - clamp01((f - (S[ID.end] + 2)) / 14));
  if (k <= 0) return null;
  const wrap = 6 * 480;
  const edge = 80;
  const mask = `linear-gradient(90deg, transparent 0, transparent ${edge - 50}px, #000 ${edge + 10}px, #000 ${W - edge - 10}px, transparent ${W - edge + 50}px, transparent ${W}px)`;
  return (
    <AbsoluteFill style={{ opacity: k, WebkitMaskImage: mask, maskImage: mask }}>
      {FLOW_LANES.flatMap(({ y, safe }, lane) => Array.from({ length: 6 }, (_, i) => {
        const speed = 1.1 + (lane % 4) * 0.25;
        const x = ((i * 480 + (f - S[ID.flow]) * speed + lane * 170) % wrap) - 520;
        const n = lane * 6 + i;
        const state = n % 3;
        return (
          <div key={`${lane}-${i}`} style={{ position: "absolute", left: x, top: y, width: 440, display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", borderRadius: 18, background: "#fff", border: `1px solid ${L.border}`, boxShadow: "0 12px 30px rgba(20,20,30,.06)", fontFamily: SANS, fontSize: 24, color: INK7, whiteSpace: "nowrap", overflow: "hidden", opacity: safe ? 1 : 0.34, filter: safe ? undefined : "blur(1.5px)" }}>
            <span style={{ width: 11, height: 11, borderRadius: "50%", flexShrink: 0, background: state === 0 ? L.ok : state === 1 ? L.wait : L.borderStrong }} />
            {COPY.flowTasks[n % COPY.flowTasks.length]}
            <span style={{ marginLeft: "auto" }}><Person initials={COPY.flowPeople[n % COPY.flowPeople.length]} size={34} /></span>
          </div>
        );
      }))}
    </AbsoluteFill>
  );
};

/* ------------------------------ words ------------------------------ */

const Caption: React.FC<{ f: number; stage: Stage }> = ({ f, stage }) => {
  const index = sceneAt(f);
  if (index === ID.end) return null;
  const t = f - S[index];
  const dark = V12_SCENES[index].dark;
  const fadeOut = 1 - clamp01((t - (V12_SCENE_FRAMES[index] - 6)) / 6);
  const big = index === ID.flow;
  const place: React.CSSProperties = big ? { top: FLOW_CAPTION_TOP } : { bottom: stage.safe.bottom };
  return (
    <div style={{ position: "absolute", left: stage.safe.side, right: stage.safe.side, opacity: fadeOut, ...place }}>
      <Spoken words={wordsFor(index).flat()} t={t} dark={dark} size={big ? 78 : 52} weight={big ? 600 : 500} lineHeight={1.16} style={big ? undefined : { textWrap: "balance" }} />
    </div>
  );
};

const End: React.FC<{ f: number; stage: Stage }> = ({ f, stage }) => {
  const t = f - S[ID.end];
  if (t < 0) return null;
  const [, tagline] = wordsFor(ID.end);
  const k = w(t, 8, 16);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: `radial-gradient(90% 50% at 50% 42%, #faf9f6 0%, ${WARM} 70%)`, opacity: w(t, 0, 14) }} />
      <div style={{ position: "absolute", left: stage.safe.side, right: stage.safe.side, top: stage.cy - 140, textAlign: "center" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 20, opacity: k, filter: k < 0.98 ? `blur(${(1 - k) * 10}px)` : undefined }}>
          <Logo height={180} color={INK7} progress={(i) => w(t, 6 + i * 4, 14)} />
        </div>
        <div style={{ marginTop: 34 }}>
          <Spoken words={tagline} t={t} size={50} weight={400} style={{ textWrap: "balance" }} />
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ------------------------------ the film ------------------------------ */

export const TallScene: React.FC<{ f: number; stage: Stage }> = ({ f, stage }) => {
  const { W, H, safe } = stage;
  const pose = poseIn(KEYS, f);
  return (
    <>
      <Backdrop f={f} pose={pose} W={W} H={H} />
      <Pile f={f} W={W} H={H} top={safe.top} />
      {f >= S[ID.inbox] && f < TURN + 30 ? (
        <div style={{ position: "absolute", left: W / 2 - 700, top: 190, width: 1400, height: 1380, background: "radial-gradient(closest-side, rgba(7,8,10,.94) 45%, rgba(7,8,10,0) 100%)", opacity: clamp01((f - S[ID.inbox]) / 30) * (1 - clamp01((f - TURN) / 24)) }} />
      ) : null}
      <Flow f={f} W={W} />
      <div style={{ position: "absolute", left: pose.x - CW / 2, top: pose.y, width: CW, transformOrigin: "50% 0", transform: `scale(${pose.s})`, opacity: pose.o, filter: pose.b > 0.05 ? `blur(${pose.b}px)` : undefined }}>
        <Card f={f} />
        <div style={{ marginTop: 16 }} />
        <Under f={f} />
      </div>
      <Caption f={f} stage={stage} />
      <End f={f} stage={stage} />
      <AbsoluteFill style={{ background: WARM, opacity: clamp01((f - (V12_DURATION_FRAMES - 12)) / 12), pointerEvents: "none" }} />
    </>
  );
};

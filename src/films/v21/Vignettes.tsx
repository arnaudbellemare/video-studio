import React from "react";
import { AbsoluteFill } from "remotion";
import { Calendar, Check, Clock, FileText, Hourglass, ListChecks, Lock, Play, ShieldCheck } from "lucide-react";
import { V21_COPY as C } from "./story";
import { Avatar, Card, GREY, HAIR, INK, Pill, Pointer, SANS, Sfx, Switch, WELL, clamp01, cue, end, inn, lerp, ramp, smooth, start, useGeo } from "./kit";

/**
 * The capabilities, each as a crafted interface on white. Wide (16:9) coordinates are on
 * the 1920x1080 stage, with the vignette centred at y = 620. Tall (9:16) layouts stay in
 * Instagram's safe zone: 920 px wide, centred at (540, 830), below the caption.
 */

const Label: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ fontSize: 24, color: GREY, fontWeight: 500, letterSpacing: "-0.01em", ...style }}>{children}</div>
);
/** Fade and rise; uses the independent `translate` property so it stacks with any centring transform. */
const rise = (k: number, px = 28): React.CSSProperties => ({ opacity: k, translate: `0px ${(1 - k) * px}px` });
/** A block centred on (x, y). */
const at = (x: number, y: number): React.CSSProperties => ({ position: "absolute", left: x, top: y, transform: "translate(-50%, -50%)" });

/* ------------------------------ request, then task ------------------------------ */

export const RequestTask: React.FC<{ t: number }> = ({ t }) => {
  const g = useGeo();
  const appear = inn(t, cue("request", "request") - 16, 26);
  const m = smooth(ramp(t, cue("task", "task") - 6, 20));
  const owner = inn(t, cue("task", "owner") - 3, 16);
  const due = inn(t, cue("task", "deadline") - 3, 16);
  const r = C.request;
  const k = C.task;
  const pad = g.tall ? "44px 44px" : "48px 56px";
  return (
    <AbsoluteFill style={{ fontFamily: SANS, color: INK }}>
      <div style={at(g.CX, g.tall ? g.CY : 635)}>
        <Card style={{ width: g.tall ? g.cardW : 1040, height: g.tall ? 560 : 460, position: "relative", overflow: "hidden", ...rise(appear, 60), transform: `scale(${1 + 0.012 * Math.sin(Math.PI * clamp01(m))})` }}>
          {/* the email */}
          <div style={{ position: "absolute", inset: 0, padding: pad, opacity: 1 - m, transform: `translateY(${-m * 24}px)` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <div style={{ width: 64, height: 64, borderRadius: 32, background: WELL, outline: `1px solid ${HAIR}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 600 }}>{r.initials}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 32, fontWeight: 600, letterSpacing: "-0.02em" }}>{r.sender}</div>
                <Label>to accounts</Label>
              </div>
              <Label>{r.time}</Label>
            </div>
            <div style={{ fontSize: 44, fontWeight: 600, letterSpacing: "-0.03em", marginTop: 40 }}>{r.subject}</div>
            <div style={{ fontSize: 28, color: GREY, lineHeight: 1.4, marginTop: 14, maxWidth: 900 }}>{r.body}</div>
            <div style={{ display: "flex", gap: 16, marginTop: 34 }}>
              <Pill><FileText size={24} strokeWidth={1.8} />{r.attachment}</Pill>
              <Pill>{r.amount}</Pill>
            </div>
          </div>
          {/* the task it becomes */}
          <div style={{ position: "absolute", inset: 0, padding: pad, opacity: m, transform: `translateY(${(1 - m) * 24}px)` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Label style={{ display: "flex", alignItems: "center", gap: 10 }}><Check size={24} strokeWidth={2} />Task</Label>
              <Pill strong={owner > 0.5}>{owner > 0.5 ? "Assigned" : "New"}</Pill>
            </div>
            <div style={{ fontSize: 52, fontWeight: 600, letterSpacing: "-0.035em", marginTop: 22, lineHeight: 1.1 }}>{k.title}</div>
            <div style={{ height: 1, background: HAIR, margin: "38px 0 30px" }} />
            <div style={{ display: "flex", gap: g.tall ? 60 : 90 }}>
              <div style={rise(owner, 18)}>
                <Label>Owner</Label>
                <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 14 }}>
                  <Avatar initials={k.ownerInitials} size={58} />
                  <div>
                    <div style={{ fontSize: 32, fontWeight: 600, letterSpacing: "-0.02em" }}>{k.owner}</div>
                    <Label>{k.ownerRole}</Label>
                  </div>
                </div>
              </div>
              <div style={rise(due, 18)}>
                <Label>Deadline</Label>
                <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 24, fontSize: 32, fontWeight: 600 }}>
                  <Calendar size={32} strokeWidth={1.8} />{k.due}
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>
      <Sfx at={cue("request", "request") - 14} name="pop" volume={0.2} />
      <Sfx at={cue("task", "owner") - 2} name="click" volume={0.25} />
    </AbsoluteFill>
  );
};

/* ------------------------------ the team ------------------------------ */

export const Team: React.FC<{ t: number }> = ({ t }) => {
  const g = useGeo();
  const lead = inn(t, start("team") + 4, 22);
  const agentsAt = cue("team", "Agents");
  const reports = cue("team", "person");
  const highlight = smooth(ramp(t, reports + 10, 14));
  // Wide: the person above, three agents in a row, elbow lines up to her.
  // Tall: the person at the top, the agents stacked, lines running up a trunk on the left.
  const person = g.tall ? { x: g.CX, y: 520 } : { x: 960, y: 380 };
  const agents = g.tall ? [0, 1, 2].map((i) => ({ x: 600, y: 760 + i * 150 })) : [520, 960, 1400].map((x) => ({ x, y: 750 }));
  const agentW = g.tall ? 640 : 380;
  const trunkX = 170;
  const bus = 575;
  const lines = agents.map((a) => (g.tall
    ? `M ${a.x - agentW / 2} ${a.y} L ${trunkX} ${a.y} L ${trunkX} ${person.y} L ${person.x - 190} ${person.y}`
    : `M ${a.x} ${a.y - 70} L ${a.x} ${bus} L 960 ${bus} L 960 ${person.y + 72}`));
  const pill = g.tall ? { x: trunkX, y: 640 } : { x: 960, y: bus };
  return (
    <AbsoluteFill style={{ fontFamily: SANS, color: INK }}>
      <svg width={g.W} height={g.H} style={{ position: "absolute", inset: 0 }}>
        {lines.map((path, i) => {
          const k = smooth(ramp(t, reports - 4 + i * 4, 18));
          return <path key={i} d={path} fill="none" stroke={INK} strokeOpacity={0.35} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - k} />;
        })}
      </svg>
      <div style={{ ...at(person.x, person.y), transform: `translate(-50%, -50%) scale(${1 + highlight * 0.04})`, ...rise(lead) }}>
        <Card style={{ width: g.tall ? 380 : undefined, boxSizing: "border-box", padding: "26px 36px", display: "flex", alignItems: "center", gap: 22, outline: `${1 + highlight * 1.5}px solid ${highlight > 0.02 ? `rgba(29,29,31,${0.1 + highlight * 0.5})` : HAIR}` }}>
          <Avatar initials={C.task.ownerInitials} size={72} />
          <div>
            <div style={{ fontSize: 36, fontWeight: 600, letterSpacing: "-0.02em" }}>{C.task.owner}</div>
            <Label>{C.task.ownerRole}</Label>
          </div>
        </Card>
      </div>
      {C.agents.slice(0, 3).map((agent, i) => {
        const k = inn(t, agentsAt - 6 + i * 6, 20);
        return (
          <div key={i} style={{ ...at(agents[i].x, agents[i].y), transform: `translate(-50%, -50%) translateY(${(1 - k) * 40}px)`, opacity: k }}>
            <Card style={{ padding: "22px 30px", display: "flex", alignItems: "center", gap: 18, width: agentW, boxSizing: "border-box" }}>
              <Avatar agent size={60} />
              <div>
                <div style={{ fontSize: 30, fontWeight: 600, letterSpacing: "-0.02em" }}>{agent.name}</div>
                <Label style={{ fontSize: 22 }}>{agent.role}</Label>
              </div>
            </Card>
          </div>
        );
      })}
      <div style={{ ...at(pill.x, pill.y), opacity: smooth(ramp(t, reports + 6, 14)) }}>
        <Pill style={{ background: "#fff", outline: `1px solid ${HAIR}` }}>reports to</Pill>
      </div>
    </AbsoluteFill>
  );
};

/* ------------------------------ limits ------------------------------ */

export const Limits: React.FC<{ t: number }> = ({ t }) => {
  const g = useGeo();
  const s = start("limits");
  const focus = cue("limits", "limits");
  const set = cue("limits", "set");
  const perms = C.permissions.slice(0, 4);
  const locked = Math.max(0, perms.findIndex((p) => !p.allowed));
  const flip = smooth(ramp(t, set, 10));
  const width = g.tall ? g.cardW : 1000;
  const cy = g.tall ? g.CY : 640;
  // The card is ~597 tall: rows start 151 below its top, 104 each; switches centre 94 in from its right edge.
  const top = cy - 298;
  const target = { x: g.CX + width / 2 - 94 - 10, y: top + 151 + 52 + locked * 104 };
  const travel = smooth(ramp(t, focus - 4, Math.max(8, set - focus)));
  const from = g.tall ? { x: 990, y: 1250 } : { x: 1580, y: 1010 };
  return (
    <AbsoluteFill style={{ fontFamily: SANS, color: INK }}>
      <div style={{ ...at(g.CX, cy), ...rise(inn(t, s + 4, 22)) }}>
        <Card style={{ width, boxSizing: "border-box", padding: "40px 52px 30px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
            <Avatar agent size={72} />
            <div>
              <div style={{ fontSize: 44, fontWeight: 600, letterSpacing: "-0.03em" }}>{C.agents[0]?.name}</div>
              <Label>Can do</Label>
            </div>
          </div>
          <div style={{ height: 1, background: HAIR, margin: "30px 0 8px" }} />
          {perms.map((p, i) => {
            const k = inn(t, s + 10 + i * 5, 16);
            const isLocked = !p.allowed;
            const lit = isLocked ? smooth(ramp(t, focus - 2, 12)) : 0;
            const on = isLocked ? 1 - flip : 1;
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 104, padding: "0 20px", margin: "0 -20px", borderRadius: 20, background: `rgba(0,0,0,${0.035 * lit})`, ...rise(k, 16) }}>
                <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 32, fontWeight: 500, letterSpacing: "-0.02em", color: isLocked && flip > 0.5 ? GREY : INK }}>
                  {isLocked && flip > 0.02 ? <Lock size={28} strokeWidth={2} style={{ opacity: flip }} /> : null}
                  {p.label}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
                  {isLocked ? <div style={{ fontSize: 24, color: GREY, opacity: smooth(ramp(t, set + 4, 12)) }}>{C.lockedNote}</div> : null}
                  <Switch on={on} />
                </div>
              </div>
            );
          })}
        </Card>
      </div>
      <Pointer x={lerp(from.x, target.x, travel)} y={lerp(from.y, target.y, travel)} press={smooth(ramp(t, set - 3, 3)) * (1 - smooth(ramp(t, set + 2, 6)))} opacity={smooth(ramp(t, focus - 6, 10)) * (1 - smooth(ramp(t, end("limits") - 14, 10)))} />
      <Sfx at={set} name="click" volume={0.3} />
    </AbsoluteFill>
  );
};

/* ------------------------------ evidence ------------------------------ */

export const Evidence: React.FC<{ t: number }> = ({ t }) => {
  const g = useGeo();
  const s = start("evidence");
  const work = cue("evidence", "work");
  const shown = cue("evidence", "evidence");
  const e = C.evidence;
  const fields = e.fields.slice(0, 3);
  // Wide: two documents side by side with label and value on one line. Tall: narrower
  // documents with each label above its value.
  const docW = g.tall ? 430 : 560;
  const docH = g.tall ? 410 : 470;
  const gap = g.tall ? 60 : 120;
  const docsY = g.tall ? 800 : 600;
  const rowTop = (i: number) => (g.tall ? 110 : 150) + i * 92;
  const rowH = g.tall ? 80 : 74;
  const doc = (title: string, side: number) => (
    <Card style={{ width: docW, height: docH, boxSizing: "border-box", padding: g.tall ? "32px 30px" : "36px 40px", position: "relative" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: g.tall ? 30 : 32, fontWeight: 600, letterSpacing: "-0.02em" }}>
        <FileText size={30} strokeWidth={1.8} />{title}
      </div>
      {fields.map(([label, value], i) => {
        const lit = smooth(ramp(t, work + 4 + i * 9, 10));
        return (
          <div key={i} style={{ position: "absolute", left: g.tall ? 22 : 40, right: g.tall ? 22 : 40, top: rowTop(i), height: rowH, borderRadius: 16, padding: g.tall ? "0 16px" : "0 20px", display: "flex", flexDirection: g.tall ? "column" : "row", alignItems: g.tall ? "flex-start" : "center", justifyContent: g.tall ? "center" : "space-between", gap: g.tall ? 2 : 0, background: `rgba(0,0,0,${0.04 * lit})` }}>
            <Label style={{ fontSize: g.tall ? 22 : 24 }}>{label}</Label>
            <div style={{ fontSize: 28, fontWeight: 500, textAlign: side && !g.tall ? "right" : "left" }}>{value}</div>
          </div>
        );
      })}
    </Card>
  );
  const agentState = smooth(ramp(t, shown, 10));
  const docsTop = docsY - docH / 2;
  return (
    <AbsoluteFill style={{ fontFamily: SANS, color: INK }}>
      <div style={{ ...at(g.CX, g.tall ? 520 : 262), display: "flex", alignItems: "center", gap: 16, ...rise(inn(t, s + 2, 18)) }}>
        <Avatar agent size={48} />
        <div style={{ fontSize: 28, fontWeight: 600, whiteSpace: "nowrap" }}>{C.agents[0]?.name}</div>
        <Pill strong={agentState > 0.5}>{agentState > 0.5 ? <><Check size={22} strokeWidth={2.4} />Done</> : "Working"}</Pill>
      </div>
      <div style={{ ...at(g.CX, docsY), display: "flex", gap, ...rise(inn(t, s + 6, 22), 40) }}>
        {doc(e.left, 0)}
        {doc(e.right, 1)}
      </div>
      {/* matches between the two documents */}
      <svg width={g.W} height={g.H} style={{ position: "absolute", inset: 0 }}>
        {fields.map((_, i) => {
          const k = smooth(ramp(t, work + 6 + i * 9, 12));
          const y = docsTop + rowTop(i) + rowH / 2;
          const half = gap / 2 + 16;
          return (
            <g key={i} opacity={k}>
              <line x1={g.CX - half + 30 * (1 - k)} y1={y} x2={g.CX + half - 30 * (1 - k)} y2={y} stroke={INK} strokeOpacity={0.3} strokeWidth={2.5} strokeLinecap="round" />
              <circle cx={g.CX} cy={y} r={22 * k} fill={INK} />
              <path d={`M ${g.CX - 10} ${y} l 7 7 l 13 -14`} fill="none" stroke="#fff" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" opacity={k > 0.8 ? 1 : 0} />
            </g>
          );
        })}
      </svg>
      <div style={{ ...at(g.CX, g.tall ? 1110 : 930), ...rise(inn(t, shown - 2, 18), 30) }}>
        <Card style={{ padding: "20px 34px", display: "flex", alignItems: "center", gap: 16, fontSize: 30, fontWeight: 600, whiteSpace: "nowrap" }}>
          <ShieldCheck size={32} strokeWidth={1.8} />Evidence<span style={{ color: GREY, fontWeight: 500 }}>{e.summary}</span>
        </Card>
      </div>
      {fields.map((_, i) => <Sfx key={i} at={work + 10 + i * 9} name="pop" volume={0.12} />)}
    </AbsoluteFill>
  );
};

/* ------------------------------ approval: waits for a person; the asker can't approve ------------------------------ */

/** Where the approval card and its Approve button sit (the card is pinned at its top so the refusal line grows it downwards). */
function approvalLayout(g: ReturnType<typeof useGeo>) {
  const width = g.tall ? g.cardW : 1000;
  const cardTop = g.tall ? 470 : 330;
  // Approve's centre: 468 below the card top, about 152 in from its right edge.
  return { width, cardTop, buttonX: g.CX + width / 2 - 152, buttonY: cardTop + 468 };
}

/** The approval request, as the owner sees it. */
const ApprovalCard: React.FC<{ enter: number; pill: number; approved: number; refused: number; shake: number; decides: number; dim?: number }> = ({ enter, pill, approved, refused, shake, decides, dim = 0 }) => {
  const g = useGeo();
  const { width, cardTop } = approvalLayout(g);
  const a = C.approval;
  return (
    <div style={{ position: "absolute", left: g.CX, top: cardTop, ...rise(enter, 50), transform: "translateX(-50%)" }}>
      <Card style={{ width, boxSizing: "border-box", padding: "40px 52px 44px", filter: dim > 0.01 ? `saturate(${1 - dim}) opacity(${1 - 0.45 * dim})` : undefined }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Label style={{ display: "flex", alignItems: "center", gap: 10, whiteSpace: "nowrap" }}><Clock size={24} strokeWidth={2} />Approval needed</Label>
          <Pill style={{ opacity: pill, background: `rgb(${Math.round(lerp(245, 29, approved))},${Math.round(lerp(245, 29, approved))},${Math.round(lerp(247, 31, approved))})`, color: approved > 0.5 ? "#fff" : INK }}>
            {approved > 0.5 ? <><Check size={22} strokeWidth={2.4} />Approved by {C.task.owner} · {a.approvedAt}</> : `Waiting for ${C.task.owner}`}
          </Pill>
        </div>
        <div style={{ fontSize: 50, fontWeight: 600, letterSpacing: "-0.035em", marginTop: 24, whiteSpace: "nowrap" }}>{a.action}</div>
        <div style={{ height: 1, background: HAIR, margin: "34px 0 10px" }} />
        {[
          { label: "Requested by", who: C.agents[0]?.name ?? "", agent: true, lit: 0 },
          { label: "Decides", who: C.task.owner, agent: false, lit: decides },
        ].map((row, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 96, padding: "0 20px", margin: "0 -20px", borderRadius: 20, background: `rgba(0,0,0,${0.04 * row.lit})` }}>
            <Label style={{ fontSize: 28 }}>{row.label}</Label>
            <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 32, fontWeight: 600, letterSpacing: "-0.02em" }}>
              {row.agent ? <Avatar agent size={48} /> : <Avatar initials={C.task.ownerInitials} size={48} />}
              {row.who}
            </div>
          </div>
        ))}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 18, marginTop: 30, transform: `translateX(${shake}px)` }}>
          <div style={{ padding: "18px 40px", borderRadius: 999, outline: `1.5px solid ${HAIR}`, fontSize: 30, fontWeight: 600, color: INK }}>Decline</div>
          <div style={{ padding: "18px 44px", borderRadius: 999, background: `rgb(${Math.round(lerp(0, 29, approved))},${Math.round(lerp(113, 29, approved))},${Math.round(lerp(227, 31, approved))})`, color: "#fff", fontSize: 30, fontWeight: 600, display: "flex", alignItems: "center", gap: 10 }}>
            {approved > 0.5 ? <><Check size={28} strokeWidth={2.6} />Approved</> : "Approve"}
          </div>
        </div>
        <div style={{ height: refused * 64 * (1 - approved), overflow: "hidden", opacity: refused * (1 - approved) }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, justifyContent: "flex-start", marginTop: 22, fontSize: g.tall ? 24 : 26, color: INK, fontWeight: 500, whiteSpace: "nowrap" }}>
            <Lock size={26} strokeWidth={2} />{a.refused}
          </div>
        </div>
      </Card>
    </div>
  );
};

const shakeAt = (t: number, press: number) => (t > press && t < press + 16 ? Math.sin((t - press) * 1.9) * 14 * (1 - (t - press) / 16) : 0);

/**
 * The hook (the film's first three seconds): frame 0 is already the approval, with the
 * agent's pointer on its way to Approve. It clicks on "tried" (under two seconds in),
 * "Blocked" lands on the click, and pulses again when the voice says "no".
 */
export const Hook: React.FC<{ t: number }> = ({ t }) => {
  const g = useGeo();
  const { buttonX, buttonY } = approvalLayout(g);
  const press = cue("hook", "tried");
  const no = cue("no", "no");
  const from = g.tall ? { x: 760, y: 1170 } : { x: 1500, y: 960 };
  const k = smooth(ramp(t, -6, press - 2 + 6));
  const refused = smooth(ramp(t, press + 2, 10));
  const land = press + 5;
  const blocked = inn(t, land, 12);
  // A beat: rises over 3 frames, then decays, so the punch reads as motion, not a cut.
  const kick = (at: number, size: number) => size * smooth(ramp(t, at, 3)) * Math.exp(-Math.max(0, t - at - 3) / 6);
  const pop = 1 + kick(land, 0.18) + kick(no - 3, 0.08);
  return (
    <AbsoluteFill style={{ fontFamily: SANS, color: INK }}>
      <div style={{ position: "absolute", inset: 0, transform: `scale(${lerp(1.04, 1, smooth(ramp(t, 0, 14)))})`, transformOrigin: `${g.CX}px ${g.tall ? 800 : 600}px` }}>
        <ApprovalCard enter={1} pill={1} approved={0} refused={refused} shake={shakeAt(t, press)} decides={refused} dim={blocked} />
      </div>
      <Pointer x={lerp(from.x, buttonX + 10, k)} y={lerp(from.y, buttonY, k)} agent press={smooth(ramp(t, press - 2, 3)) * (1 - smooth(ramp(t, press + 3, 6)))} opacity={1 - smooth(ramp(t, press + 8, 10))} />
      <div style={{ ...at(g.CX, g.tall ? 800 : 600), opacity: blocked, transform: `translate(-50%, -50%) scale(${lerp(0.7, 1, blocked) * pop})` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22, padding: "30px 56px 30px 40px", borderRadius: 40, background: INK, color: "#fff", fontSize: g.tall ? 88 : 84, fontWeight: 700, letterSpacing: "-0.04em", boxShadow: "0 30px 80px rgba(0,0,0,.35)" }}>
          <Lock size={g.tall ? 78 : 76} strokeWidth={2.4} />{C.approval.blocked}
        </div>
      </div>
      <Sfx at={1} name="pop" volume={0.18} />
      <Sfx at={press} name="click" volume={0.35} />
      <Sfx at={land} name="pop" volume={0.32} />
      <Sfx at={no - 3} name="pop" volume={0.14} />
    </AbsoluteFill>
  );
};

export const Approval: React.FC<{ t: number }> = ({ t }) => {
  const g = useGeo();
  const { buttonX, buttonY } = approvalLayout(g);
  const s = start("person");
  const person = cue("person", "person");
  const never = cue("never", "never");
  // The agent reaches for Approve and is refused; then the owner approves.
  const agentPress = never - 2;
  const refused = smooth(ramp(t, agentPress + 2, 10));
  const ownerPress = never + 50;
  const approved = smooth(ramp(t, ownerPress, 8));
  const agentFrom = g.tall ? { x: 1000, y: 1240 } : { x: 1580, y: 1000 };
  const ownerFrom = g.tall ? { x: 1020, y: 1280 } : { x: 1620, y: 1040 };
  const agentK = smooth(ramp(t, never - 26, 22));
  const ownerK = smooth(ramp(t, ownerPress - 26, 22));
  const agentOut = smooth(ramp(t, agentPress + 6, 10));
  return (
    <AbsoluteFill style={{ fontFamily: SANS, color: INK }}>
      <ApprovalCard enter={inn(t, s + 4, 22)} pill={smooth(ramp(t, person, 12))} approved={approved} refused={refused} shake={shakeAt(t, agentPress)} decides={smooth(ramp(t, person - 2, 12))} />
      <Pointer x={lerp(agentFrom.x, buttonX + 10, agentK)} y={lerp(agentFrom.y, buttonY, agentK)} agent press={smooth(ramp(t, agentPress - 2, 3)) * (1 - smooth(ramp(t, agentPress + 3, 6)))} opacity={smooth(ramp(t, never - 28, 8)) * (1 - agentOut)} />
      <Pointer x={lerp(ownerFrom.x, buttonX - 16, ownerK)} y={lerp(ownerFrom.y, buttonY + 4, ownerK)} press={smooth(ramp(t, ownerPress - 3, 3)) * (1 - smooth(ramp(t, ownerPress + 2, 6)))} opacity={smooth(ramp(t, ownerPress - 28, 8)) * (1 - smooth(ramp(t, end("never") - 12, 8)))} />
      <Sfx at={agentPress} name="click" volume={0.3} />
      <Sfx at={ownerPress} name="click" volume={0.3} />
      <Sfx at={ownerPress + 3} name="chime" volume={0.22} />
    </AbsoluteFill>
  );
};

/* ------------------------------ the record ------------------------------ */

export const Record: React.FC<{ t: number }> = ({ t }) => {
  const g = useGeo();
  const s = start("record");
  const sealed = cue("record", "record");
  const replay = cue("record", "replay");
  const steps = C.receipt.steps.slice(0, 5);
  const rowH = 86;
  const play = ramp(t, replay + 4, 58);
  // Rows ease to dim as playback starts and back when it ends; the playhead lights one row at a time.
  const focus = smooth(ramp(t, replay + 2, 8)) * (1 - smooth(ramp(t, replay + 62, 10)));
  const current = Math.min(steps.length - 1, Math.floor(play * steps.length));
  return (
    <AbsoluteFill style={{ fontFamily: SANS, color: INK }}>
      <div style={{ ...at(g.CX, g.tall ? g.CY : 630), ...rise(inn(t, s + 4, 22), 50) }}>
        <Card style={{ width: g.tall ? g.cardW : 1000, boxSizing: "border-box", padding: "40px 52px 34px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
            <div>
              <Label>Receipt</Label>
              <div style={{ fontSize: 46, fontWeight: 600, letterSpacing: "-0.03em", marginTop: 6, whiteSpace: "nowrap" }}>{C.receipt.title}</div>
            </div>
            <Pill style={{ ...rise(inn(t, sealed - 2, 14), 10) }}><Lock size={22} strokeWidth={2} />{C.receipt.sealed}</Pill>
          </div>
          <div style={{ position: "relative", marginTop: 26 }}>
            <div style={{ position: "absolute", left: 13, top: rowH / 2, width: 3, height: rowH * (steps.length - 1), background: "#e5e5ea", borderRadius: 2 }} />
            <div style={{ position: "absolute", left: 13, top: rowH / 2, width: 3, height: rowH * (steps.length - 1) * smooth(ramp(t, s + 10, steps.length * 6)), background: INK, borderRadius: 2 }} />
            {steps.map(([label, time], i) => {
              const k = inn(t, s + 10 + i * 6, 14);
              const dim = lerp(1, i === current ? 1 : 0.32, focus);
              const lit = i === current ? focus : 0;
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", height: rowH, gap: 30, opacity: k * dim, transform: `translateX(${(1 - k) * 20}px)` }}>
                  <div style={{ width: 29, height: 29, borderRadius: 15, background: INK, boxShadow: lit > 0.01 ? `0 0 0 ${8 * lit}px rgba(29,29,31,.1)` : undefined, flex: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Check size={17} color="#fff" strokeWidth={3} />
                  </div>
                  <div style={{ flex: 1, fontSize: 32, fontWeight: 500, letterSpacing: "-0.02em" }}>{label}</div>
                  <div style={{ fontSize: 26, color: GREY, fontVariantNumeric: "tabular-nums" }}>{time}</div>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 22, marginTop: 20, ...rise(inn(t, replay - 6, 12), 10) }}>
            <div style={{ width: 54, height: 54, borderRadius: 27, background: INK, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
              <Play size={24} color="#fff" fill="#fff" style={{ marginLeft: 3 }} />
            </div>
            <div style={{ flex: 1, height: 6, borderRadius: 3, background: "#e5e5ea", position: "relative" }}>
              <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${play * 100}%`, background: INK, borderRadius: 3 }} />
              <div style={{ position: "absolute", left: `${play * 100}%`, top: -9, width: 24, height: 24, marginLeft: -12, borderRadius: 12, background: "#fff", boxShadow: "0 2px 8px rgba(0,0,0,.25)" }} />
            </div>
            <Label>Replay</Label>
          </div>
        </Card>
      </div>
      <Sfx at={replay - 4} name="click" volume={0.25} />
    </AbsoluteFill>
  );
};

/* ------------------------------ memory: nothing counts until someone checks ------------------------------ */

export const Memory: React.FC<{ t: number }> = ({ t }) => {
  const g = useGeo();
  const s = start("memory");
  const learns = cue("memory", "learns");
  const nothing = cue("memory", "nothing");
  const checks = cue("memory", "checks");
  const trayW = g.tall ? 440 : 600;
  const trayH = g.tall ? 330 : 360;
  const trayY = g.tall ? 950 : 700;
  const xs = g.tall ? [g.CX - 240, g.CX + 240] : [620, 1300];
  const trays = [
    { x: xs[0], title: g.tall ? "To review" : "Waiting for review", icon: <Hourglass size={26} strokeWidth={1.8} />, dashed: true },
    { x: xs[1], title: "Remembered", icon: <Check size={26} strokeWidth={2.2} />, dashed: false },
  ];
  const cardW = g.tall ? 400 : 520;
  const startY = g.tall ? 560 : 345;
  const toReview = smooth(ramp(t, nothing - 2, 22));
  const toMemory = smooth(ramp(t, checks + 4, 24));
  const cx = lerp(lerp(g.CX, trays[0].x, toReview), trays[1].x, toMemory);
  const cy = lerp(lerp(startY, trayY + 24, toReview), trayY + 24, toMemory);
  const cardIn = inn(t, learns - 6, 18);
  const reviewer = inn(t, checks - 4, 14);
  const tag = toMemory > 0.5 ? `Reviewed by ${C.task.owner}` : toReview > 0.5 ? "Not used yet" : "New lesson";
  return (
    <AbsoluteFill style={{ fontFamily: SANS, color: INK }}>
      {trays.map((tray, i) => (
        <div key={i} style={{ ...at(tray.x, trayY), ...rise(inn(t, s + 4 + i * 5, 20), 30) }}>
          <div style={{ width: trayW, height: trayH, borderRadius: 32, background: tray.dashed ? "transparent" : "#fff", border: tray.dashed ? `2.5px dashed rgba(0,0,0,.16)` : `1px solid ${HAIR}`, boxShadow: tray.dashed ? undefined : "0 18px 50px rgba(0,0,0,.07)", padding: "28px 30px", boxSizing: "border-box" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 28, fontWeight: 600, color: tray.dashed ? GREY : INK, whiteSpace: "nowrap" }}>{tray.icon}{tray.title}</div>
          </div>
        </div>
      ))}
      <div style={{ ...at(cx, cy), transform: `translate(-50%, -50%) scale(${lerp(1.1, 0.92, toReview)})`, opacity: cardIn }}>
        <Card style={{ width: cardW, boxSizing: "border-box", padding: "26px 30px", opacity: 1 - 0.35 * toReview * (1 - toMemory) }}>
          <div style={{ fontSize: 30, fontWeight: 500, lineHeight: 1.3, letterSpacing: "-0.02em" }}>{C.lesson}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 18 }}>
            {toMemory > 0.5 ? <Avatar initials={C.task.ownerInitials} size={36} /> : null}
            <Pill strong={toMemory > 0.5} style={{ fontSize: 22 }}>{toMemory > 0.5 ? <Check size={20} strokeWidth={2.6} /> : null}{tag}</Pill>
          </div>
        </Card>
      </div>
      <div style={{ ...at(g.CX, g.tall ? trayY - trayH / 2 - 56 : trayY + 24), transform: `translate(-50%, -50%) scale(${0.6 + 0.4 * reviewer})`, opacity: reviewer * (1 - smooth(ramp(t, checks + 30, 12))) }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 18px 10px 10px", borderRadius: 999, background: "#fff", boxShadow: "0 8px 30px rgba(0,0,0,.14)", fontSize: 24, fontWeight: 600 }}>
          <Avatar initials={C.task.ownerInitials} size={44} />Checked
          <Check size={24} strokeWidth={2.6} />
        </div>
      </div>
      <Sfx at={checks} name="pop" volume={0.2} />
    </AbsoluteFill>
  );
};

/* ------------------------------ models: the job goes to the model that passes your tests ------------------------------ */

export const Models: React.FC<{ t: number }> = ({ t }) => {
  const g = useGeo();
  const s = start("models");
  const fresh = cue("models", "new");
  const own = cue("models", "own");
  const m = C.models;
  const dots = 20;
  const filled = (from: number, length: number) => Math.floor(clamp01((t - from) / length) * dots + 0.0001);
  const candidate = filled(fresh + 4, Math.max(20, own + 10 - fresh));
  const adopted = smooth(ramp(t, own + 14, 12));
  const Dots: React.FC<{ count: number }> = ({ count }) => (
    <div style={{ display: "flex", gap: g.tall ? 12 : 10 }}>
      {Array.from({ length: dots }, (_, i) => (
        <div key={i} style={{ width: 20, height: 20, borderRadius: 10, background: i < count ? INK : "transparent", outline: `2px solid ${i < count ? INK : "#d2d2d7"}`, outlineOffset: -2, flex: "none" }} />
      ))}
    </div>
  );
  const Name: React.FC<{ label: string }> = ({ label }) => (
    <div style={{ width: g.tall ? undefined : 280, display: "flex", alignItems: "center", gap: 14 }}>
      <Avatar agent size={44} />
      <div style={{ fontSize: 30, fontWeight: 600, letterSpacing: "-0.02em", whiteSpace: "nowrap" }}>{label}</div>
    </div>
  );
  // Wide: name, dots and badge on one line. Tall: name and badge, then the dots below.
  const Row: React.FC<{ label: string; count: number; faded?: number; badge?: React.ReactNode }> = ({ label, count, faded = 0, badge }) => (g.tall ? (
    <div style={{ height: 150, display: "flex", flexDirection: "column", justifyContent: "center", gap: 22, opacity: 1 - faded * 0.55 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}><Name label={label} />{badge}</div>
      <Dots count={count} />
    </div>
  ) : (
    <div style={{ display: "flex", alignItems: "center", gap: 28, height: 108, opacity: 1 - faded * 0.55 }}>
      <Name label={label} />
      <div style={{ flex: 1 }}><Dots count={count} /></div>
      <div style={{ width: 150, display: "flex", justifyContent: "flex-end" }}>{badge}</div>
    </div>
  ));
  return (
    <AbsoluteFill style={{ fontFamily: SANS, color: INK }}>
      <div style={{ ...at(g.CX, g.tall ? g.CY : 620), ...rise(inn(t, s + 4, 22), 50) }}>
        <Card style={{ width: g.tall ? g.cardW : 1180, boxSizing: "border-box", padding: "40px 52px 40px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ fontSize: 44, fontWeight: 600, letterSpacing: "-0.03em", whiteSpace: "nowrap" }}>Model change</div>
            <Label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 28, whiteSpace: "nowrap" }}><ListChecks size={28} strokeWidth={1.8} />{m.tests}</Label>
          </div>
          <div style={{ height: 1, background: HAIR, margin: "28px 0 12px" }} />
          <Row label={m.current} count={dots} faded={adopted} badge={<Pill style={{ fontSize: 22 }}>{adopted > 0.5 ? "Previous" : "Active"}</Pill>} />
          <div style={{ ...rise(inn(t, fresh - 6, 14), 16) }}>
            <Row label={m.candidate} count={candidate} badge={adopted > 0.5 ? <Pill strong style={{ fontSize: 22 }}>Active</Pill> : <Pill style={{ fontSize: 22 }}>Testing</Pill>} />
          </div>
          <div style={{ height: adopted * 76, overflow: "hidden", opacity: adopted }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 26, fontSize: 28, fontWeight: 600, whiteSpace: "nowrap" }}>
              <Check size={30} strokeWidth={2.6} />{m.adopted}
            </div>
          </div>
        </Card>
      </div>
      <Sfx at={own + 14} name="chime" volume={0.18} />
    </AbsoluteFill>
  );
};

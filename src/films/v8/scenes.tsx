import React from "react";
import { Bot, Check, FileSpreadsheet, FileText, Inbox, Mail, MessageCircle, Receipt, Sparkles, Users } from "lucide-react";
import { Person } from "../v3/kit";
import { MATERIALS, Vignette } from "../v5/kit";
import { GMONO, INK7, L, SANS, Sfx, Spoken, w, type Word } from "../v7/kit";
import { spring01 } from "../../takes/kit";
import { useStage } from "../stage";
import { Bend8, EdgeWord8, Grain8, HorizonGlow8, Lockup, Relief8, rimTall } from "./frame";
import { EndCard, MACRO_KINDS, MacroCut } from "./macros";
import { S } from "./slots";
import { V8_SCENES, v8Anchor } from "./story";
import { V8_SENTENCE_ENDS, V8_SENTENCE_STARTS } from "./timeline";
import { V8_WORDS } from "./words";

export type P = { t: number; dur: number; index: number; g: number };

const SAGE = "#e7eadf";
const BEIGE = "#eeebe4";

/** Word starts (scene-relative): as measured for this render, else estimated between measured sentence bounds. */
export function words8(sceneIndex: number): Word[][] {
  const measured = V8_WORDS?.[sceneIndex];
  if (measured) return measured;
  return V8_SCENES[sceneIndex].sentences.map((sentence, s) => {
    const start = V8_SENTENCE_STARTS[sceneIndex][s];
    const end = V8_SENTENCE_ENDS[sceneIndex][s];
    const parts = sentence.split(" ");
    const weights = parts.map((word) => word.replace(/[^\w']/g, "").length + 2.2 + (/[,.;?]$/.test(word) ? 3.2 : 0));
    const total = weights.reduce((a, b) => a + b, 0);
    let used = 0;
    return parts.map((text, i) => {
      const at = Math.round(start + ((end - start) * used) / total);
      used += weights[i];
      return { text, at };
    });
  });
}

/**
 * When the scene's cue word is spoken. `match` is the cue as written in the original film;
 * the render may remap it (scene `anchors`). A cue the narration never says falls at its
 * share of the scene's spoken words, so animations still arrive in order.
 */
function at8(sceneIndex: number, match: string): number {
  const cue = v8Anchor(sceneIndex, match).toLowerCase();
  for (const sentence of words8(sceneIndex)) {
    const hit = sentence.find((word) => word.text.toLowerCase().startsWith(cue));
    if (hit) return hit.at;
  }
  const all = words8(sceneIndex).flat();
  const cues = V8_SCENES[sceneIndex].anchors as readonly string[];
  const position = cues.indexOf(v8Anchor(sceneIndex, match));
  if (!all.length || position < 0) return 0;
  return all[Math.round(((position + 0.5) / cues.length) * (all.length - 1))].at;
}

/* ---------------- Claude-style horizon montage: one word per cut ---------------- */

/** Group a sentence's words into phrases; each phrase gets its own cut. */
export function phrases8(index: number, groups: readonly number[]): Word[] {
  const words = words8(index)[0];
  const out: Word[] = [];
  let i = 0;
  for (const size of groups) {
    const chunk = words.slice(i, i + size);
    out.push({ text: chunk.map((word) => word.text).join(" "), at: chunk[0].at });
    i += size;
  }
  return out;
}

export function Montage({ t, index, g, offset, groups }: P & { offset: number; groups: readonly number[] }) {
  const cuts = phrases8(index, groups);
  let k = 0;
  for (let i = 0; i < cuts.length; i += 1) if (t >= cuts[i].at - 3) k = i;
  const m = MATERIALS[(k * 5 + offset) % MATERIALS.length];
  const cutAt = k === 0 ? 0 : cuts[k].at - 3;
  return (
    <>
      <Relief8 m={m} id={`v8-${index}-${k}`} push={1 + g * 0.0011} />
      <EdgeWord8 text={cuts[k].text} t={t - cutAt} color={m.ink} />
      <Grain8 frame={g} />
      <Vignette strength={0.35} />
      {cuts.slice(1).map((cut) => <Sfx key={cut.at} at={cut.at - 3} src="click" volume={0.12} />)}
    </>
  );
}

/* ---------------- The middleman (sage world) ---------------- */

/** A spring from 0 to 1 starting at `at` (frames): a tiny overshoot, then still. */
const sp = (t: number, at: number, freq = 2.1, damping = 0.82) => spring01((t - at) / 30, { freq, damping });

const Keycap: React.FC<{ label: string; t: number; at: number; x: number; y: number; size?: number }> = ({ label, t, at, x, y, size = 54 }) => {
  const k = sp(t, at - 10, 2.6, 0.62);
  const press = Math.max(0, 1 - Math.abs(t - at - 1) / 3);
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity: Math.min(1, k * 1.5), transform: `translate(-50%, 0) scale(${0.6 + 0.4 * k}) translateY(${press * 6}px)`, zIndex: 20 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: size === 54 ? "16px 28px" : "12px 24px", borderRadius: 18, background: "#fff", border: "1px solid #d9d6cc", boxShadow: `0 ${8 - press * 6}px 0 #c8c4b8, 0 22px 36px rgba(0,0,0,.09)`, fontFamily: SANS, fontSize: size, fontWeight: 600, color: INK7 }}>{label}</div>
    </div>
  );
};

const AppWindow: React.FC<{ x: number; y: number; k: number; icon: typeof Mail; title: string; children: React.ReactNode; tall?: boolean }> = ({ x, y, k, icon: Icon, title, children, tall }) => (
  <div style={{ position: "absolute", left: x, top: y, width: tall ? 920 : 640, height: tall ? 268 : 420, borderRadius: 22, background: "#fff", border: "1px solid #dcd9d0", boxShadow: "0 40px 90px rgba(30,30,20,.10), 0 6px 18px rgba(30,30,20,.05)", overflow: "hidden", fontFamily: SANS, opacity: Math.min(1, k * 1.4), transform: `translateY(${(1 - k) * 70}px)` }}>
    <div style={{ height: 58, display: "flex", alignItems: "center", gap: 12, padding: "0 22px", borderBottom: "1px solid #ebe8e0" }}>
      <Icon size={tall ? 28 : 22} color={INK7} strokeWidth={1.8} />
      <span style={{ fontSize: tall ? 28 : 20, fontWeight: 600, color: INK7 }}>{title}</span>
    </div>
    <div style={{ padding: "12px 24px" }}>{children}</div>
  </div>
);

export function Middleman({ t, index }: P) {
  const st = useStage();
  const tall = st.tall;
  const [s1, s2] = words8(index);
  const copyAt = at8(index, "copying");
  const pasteAt = at8(index, "pasting");
  const middle = at8(index, "middleman");
  const fly = Math.max(0, Math.min(1, (t - copyAt - 6) / Math.max(10, pasteAt - copyAt - 2)));
  const arc = fly < 0.5 ? 4 * fly ** 3 : 1 - (-2 * fly + 2) ** 3 / 2;
  const landed = sp(t, pasteAt + 2, 2.4, 0.7);
  const sweep = sp(t, copyAt - 2, 2.2, 0.9);
  // Landscape: the two windows side by side. Portrait: stacked, email above the sheet.
  const A = tall ? { x: st.safe.side, y: 618 } : { x: 200, y: 440 };
  const B = tall ? { x: st.safe.side, y: 950 } : { x: 1080, y: 440 };
  const ROW = tall ? 60 : 58;
  const from = { x: A.x + 40, y: A.y + 58 + 12 + ROW + 14 };
  const to = { x: B.x + 40, y: B.y + 58 + 12 + ROW * S.middleman.sheetRows.length + 14 };
  const bubble = sp(t, middle - 4, 2.2, 0.8) * (1 - sp(t, s2[0].at - 2, 2.5, 1));
  const chipX = from.x + (to.x - from.x) * arc + (tall ? Math.sin(Math.PI * arc) * 300 : 0);
  const chipY = from.y + (to.y - from.y) * arc - (tall ? 0 : Math.sin(Math.PI * arc) * 170);
  return (
    <>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(70% 60% at 50% 30%, #f2f4ec, ${SAGE} 75%)` }} />
      <div style={tall ? { position: "absolute", left: st.safe.side, right: st.safe.side, top: st.safe.top + 4 } : { position: "absolute", left: 120, top: 92, width: 1500 }}>
        <Spoken words={s1} t={t} size={tall ? 88 : 84} align="left" weight={600} />
        <div style={{ height: tall ? 14 : 16 }} />
        <Spoken words={s2} t={t} size={tall ? 42 : 44} align="left" style={tall ? { textWrap: "balance" } : undefined} />
      </div>
      <AppWindow x={A.x} y={A.y} k={sp(t, -8)} icon={Mail} title={S.middleman.emailTitle} tall={tall}>
        {S.middleman.emailLines.map((line, i) => (
          <div key={line} style={{ position: "relative", height: ROW, display: "flex", alignItems: "center", borderBottom: "1px solid #f0ede6", fontSize: tall ? 30 : 22, color: INK7 }}>
            {i === 1 ? <div style={{ position: "absolute", left: -10, top: 6, bottom: 6, width: `calc(${sweep * 100}% + 20px)`, borderRadius: 8, background: "rgba(79,124,240,.13)" }} /> : null}
            <span style={{ position: "relative" }}>{line}</span>
          </div>
        ))}
      </AppWindow>
      <AppWindow x={B.x} y={B.y} k={sp(t, -2)} icon={FileSpreadsheet} title={S.middleman.sheetTitle} tall={tall}>
        {S.middleman.sheetRows.map((line, i) => (
          <div key={i} style={{ height: ROW, display: "flex", alignItems: "center", borderBottom: "1px solid #f0ede6", fontFamily: GMONO, fontSize: tall ? 30 : 20, color: INK7 }}>{line}</div>
        ))}
        <div style={{ height: ROW, display: "flex", alignItems: "center", fontFamily: GMONO, fontSize: tall ? 30 : 20, color: INK7, opacity: landed, transform: `translateY(${(1 - landed) * 8}px)`, background: `rgba(79,124,240,${0.13 * (1 - sp(t, pasteAt + 20, 1.5, 1))})`, borderRadius: 8, margin: "0 -10px", padding: "0 10px" }}>{S.middleman.sheetNewRow}</div>
      </AppWindow>
      {fly > 0 && landed < 0.5 ? (
        <div style={{ position: "absolute", left: chipX, top: chipY, padding: tall ? "12px 20px" : "12px 18px", borderRadius: 14, background: "#fff", border: "1px solid #cfd8f5", boxShadow: "0 22px 40px rgba(0,0,0,.14)", fontFamily: GMONO, fontSize: tall ? 30 : 21, color: INK7, transform: `rotate(${Math.sin(Math.PI * arc) * -4}deg) scale(${1 + Math.sin(Math.PI * arc) * 0.06})`, zIndex: 30 }}>{S.middleman.moved}</div>
      ) : null}
      {tall ? (
        <>
          <Keycap label="⌘ C" t={t} at={copyAt} x={A.x + 780} y={A.y - 44} size={42} />
          <Keycap label="⌘ V" t={t} at={pasteAt} x={B.x + 780} y={B.y - 44} size={42} />
        </>
      ) : (
        <>
          <Keycap label="⌘ C" t={t} at={copyAt} x={A.x + 320} y={330} />
          <Keycap label="⌘ V" t={t} at={pasteAt} x={B.x + 320} y={330} />
        </>
      )}
      {bubble > 0.01 ? (
        <div style={{ position: "absolute", ...(tall ? { left: st.safe.side, right: st.safe.side, top: 490 } : { right: 130, top: 300 }), opacity: bubble, transform: `translateY(${(1 - bubble) * 16}px)`, fontFamily: SANS, zIndex: 25 }}>
          <div style={{ fontSize: tall ? 26 : 15, color: L.tertiary, marginBottom: 8 }}>{S.middleman.assistantLabel}</div>
          <div style={{ padding: tall ? "20px 26px" : "16px 20px", borderRadius: 16, background: "#fff", border: "1px solid #dcd9d0", boxShadow: "0 18px 40px rgba(0,0,0,.08)", fontSize: tall ? 30 : 22, color: INK7, maxWidth: tall ? undefined : 440 }}>{S.middleman.assistantMessage}</div>
        </div>
      ) : null}
      <Sfx at={copyAt} src="click" volume={0.45} />
      <Sfx at={pasteAt} src="click" volume={0.45} />
    </>
  );
}

export function More({ t, index, dur }: P) {
  const st = useStage();
  const tall = st.tall;
  const words = words8(index)[0];
  const add = at8(index, "add");
  const todo = at8(index, "do.");
  const tools = [Mail, MessageCircle, FileSpreadsheet, Users, FileText, Inbox, Sparkles, Bot];
  const names = S.more.tools;
  const count = sp(t, todo - 18, 0.9, 1);
  const bump = Math.max(0, 1 - Math.abs(t - (todo + 10)) / 8) * 0.06;
  const push = 1 + 0.035 * Math.min(1, Math.max(0, t / Math.max(1, dur)));
  // Portrait: headline, then the tools in two columns, then the counter; the slow push is
  // centred on the safe area and the content sits far enough inside it to stay there.
  const side = st.safe.side + 16;
  return (
    <>
      <div style={{ position: "absolute", inset: 0, background: BEIGE }} />
      <div style={{ position: "absolute", inset: 0, transform: `scale(${push})`, transformOrigin: tall ? `50% ${st.cy}px` : "40% 50%" }}>
        <div style={tall ? { position: "absolute", left: side, right: side, top: 292 } : { position: "absolute", left: 120, top: 300, width: 860 }}>
          <Spoken words={words} t={t} size={tall ? 92 : 96} align="left" weight={600} lineHeight={tall ? 1.06 : 1.04} />
        </div>
        <div style={tall ? { position: "absolute", left: side, right: side, top: 630, display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "16px 16px" } : { position: "absolute", left: 1080, top: 150, display: "grid", gridTemplateColumns: "repeat(2, auto)", gap: "18px 18px" }}>
          {tools.map((Icon, i) => {
            const k = sp(t, add - 12 + i * 3.2, 2.4, 0.72);
            return (
              <div key={names[i]} style={{ display: "flex", alignItems: "center", gap: tall ? 14 : 12, padding: tall ? "16px 26px" : "16px 24px", borderRadius: 16, background: "#fff", border: "1px solid #dcd9d0", boxShadow: "0 14px 30px rgba(0,0,0,.06)", fontFamily: SANS, fontSize: tall ? 32 : 26, color: INK7, opacity: Math.min(1, k * 1.5), transform: `translate(${(1 - k) * 80}px, ${Math.sin((t + i * 13) / 26) * 3}px) scale(${0.85 + 0.15 * k})` }}>
                <Icon size={tall ? 30 : 24} color={INK7} strokeWidth={1.8} /> {names[i]}
              </div>
            );
          })}
        </div>
        <div style={tall ? { position: "absolute", left: side, top: 990, textAlign: "left", opacity: Math.min(1, count * 2), transform: `scale(${1 + bump})`, transformOrigin: "0% 50%" } : { position: "absolute", right: 150, top: 700, textAlign: "right", opacity: Math.min(1, count * 2), transform: `scale(${1 + bump})`, transformOrigin: "100% 50%" }}>
          <div style={{ fontFamily: GMONO, fontSize: tall ? 30 : 18, letterSpacing: "0.16em", color: L.tertiary }}>{S.more.todoLabel}</div>
          <div style={{ fontFamily: GMONO, fontSize: tall ? 152 : 140, lineHeight: 1, color: INK7, fontVariantNumeric: "tabular-nums" }}>{Math.round(S.more.todoStart + (S.more.todoEnd - S.more.todoStart) * Math.min(1, count))}</div>
        </div>
      </div>
    </>
  );
}

/* ---------------- The turn and the reveal ---------------- */

export function Turn({ t, index }: P) {
  const st = useStage();
  return (
    <>
      <Bend8 t={t} />
      {st.tall ? (
        <div style={{ position: "absolute", left: st.safe.side, right: st.safe.side, top: 470 }}>
          <Spoken words={words8(index)[0]} t={t} dark size={132} serif lineHeight={1.08} />
        </div>
      ) : (
        <div style={{ position: "absolute", left: 0, right: 0, top: 330 }}>
          <Spoken words={words8(index)[0]} t={t} dark size={84} serif />
        </div>
      )}
    </>
  );
}

export function Reveal({ t, index }: P) {
  const st = useStage();
  const at = words8(index)[0][0].at;
  const k = w(t, at - 4, 14);
  return (
    <>
      <HorizonGlow8 rise={140 + t * 0.6} strength={1} />
      <Grain8 frame={t} opacity={0.05} />
      <div style={{ position: "absolute", left: 0, right: 0, top: st.tall ? 560 : 420, textAlign: "center", opacity: k, filter: k < 0.97 ? `blur(${(1 - k) * 14}px)` : undefined, transform: `scale(${0.96 + 0.04 * k})` }}>
        <Lockup tall={st.tall} markSize={st.tall ? 104 : 76} radius={st.tall ? 28 : 20} nameSize={st.tall ? 168 : 180} />
      </div>
      <Sfx at={at - 2} src="chime" volume={0.45} />
    </>
  );
}

/* ---------------- The company as an isometric diorama ---------------- */

type Pt = { x: number; y: number };

const DESK_RADIUS = 430;
let humans = 0;
const DESKS = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
  const agent = i % 3 === 1;
  return {
    u: Math.cos(a) * DESK_RADIUS,
    v: Math.sin(a) * DESK_RADIUS,
    agent,
    name: agent ? "" : S.people[humans++],
  };
});
const PACKET_ICONS = [Mail, FileText, Check, Receipt, FileSpreadsheet, Sparkles, MessageCircle, Users];
const CHIPS = PACKET_ICONS.map((icon, i) => ({ icon, label: S.packets[i] }));

/** Portrait diorama: the ring is scaled to the width and the camera looks down more steeply. */
export const DIORAMA_TALL = { scale: 0.74, pitch: 0.64, cy: 905 };

export function Diorama({ t: spoken, index }: P) {
  const st = useStage();
  const tall = st.tall;
  // The company builds while the circle opens (from the hub, 16 frames before the line);
  // the spoken line keeps the voice's timing.
  const t = spoken + 16;
  const S = (0.8 + 0.1 * w(t, 0, 160)) * (tall ? DIORAMA_TALL.scale : 1);
  const CX = st.W / 2;
  const CY = (tall ? DIORAMA_TALL.cy : 600) + 20 * (1 - w(t, 0, 40));
  const pitch = tall ? DIORAMA_TALL.pitch : 0.5;
  const iso = (u: number, v: number, z = 0): Pt => ({ x: CX + (u - v) * 0.866 * S, y: CY + (u + v) * pitch * S - z * S });
  const poly = (pts: Pt[]) => pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const F = 640;
  const floor = [iso(-F, -F), iso(F, -F), iso(F, F), iso(-F, F)];
  const order = DESKS.map((desk, i) => ({ desk, i })).sort((a, b) => a.desk.u + a.desk.v - (b.desk.u + b.desk.v));
  const box = (u: number, v: number, a: number, b: number, h: number, top: string, right: string, left: string, key: string) => (
    <g key={key}>
      <polygon points={poly([iso(u + a, v - b, 0), iso(u + a, v + b, 0), iso(u + a, v + b, h), iso(u + a, v - b, h)])} fill={right} />
      <polygon points={poly([iso(u - a, v + b, 0), iso(u + a, v + b, 0), iso(u + a, v + b, h), iso(u - a, v + b, h)])} fill={left} />
      <polygon points={poly([iso(u - a, v - b, h), iso(u + a, v - b, h), iso(u + a, v + b, h), iso(u - a, v + b, h)])} fill={top} />
    </g>
  );
  const hub = { a: 130, h: 46 };
  const markS = 46;
  const av = tall ? 68 : 52;
  const blobs = [
    { c: "rgba(152,221,193,.45)", x: 18 + Math.sin(t / 40) * 6, y: tall ? 30 : 35 },
    { c: "rgba(183,170,235,.4)", x: 82 + Math.cos(t / 50) * 5, y: tall ? 52 : 30 },
    { c: "rgba(240,176,196,.35)", x: 62, y: (tall ? 74 : 86) + Math.sin(t / 45) * 5 },
  ];
  return (
    <>
      <div style={{ position: "absolute", inset: 0, background: tall ? "radial-gradient(90% 60% at 50% 46%, #fbfbf8, #eef0ea 80%)" : "radial-gradient(90% 80% at 50% 40%, #fbfbf8, #eef0ea 80%)" }} />
      {blobs.map((blob, i) => (
        <div key={i} style={{ position: "absolute", left: `${blob.x}%`, top: `${blob.y}%`, width: tall ? 900 : 760, height: tall ? 760 : 520, marginLeft: tall ? -450 : -380, marginTop: tall ? -380 : -260, borderRadius: "50%", background: `radial-gradient(closest-side, ${blob.c}, transparent)`, filter: "blur(30px)" }} />
      ))}
      <svg width={st.W} height={st.H} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <radialGradient id="hub-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="rgba(152,221,193,.55)" />
            <stop offset="1" stopColor="rgba(152,221,193,0)" />
          </radialGradient>
        </defs>
        <polygon points={poly(floor)} fill="#ffffff" stroke="#e3e1d9" strokeWidth={1.5} opacity={w(t, 0, 16)} />
        {Array.from({ length: 17 }, (_, i) => {
          const g = -F + i * 80;
          return (
            <g key={i} opacity={0.5 * w(t, 0, 16)}>
              <line x1={iso(g, -F).x} y1={iso(g, -F).y} x2={iso(g, F).x} y2={iso(g, F).y} stroke="#ecebe5" strokeWidth={1} />
              <line x1={iso(-F, g).x} y1={iso(-F, g).y} x2={iso(F, g).x} y2={iso(F, g).y} stroke="#ecebe5" strokeWidth={1} />
            </g>
          );
        })}
        <ellipse cx={iso(0, 0).x} cy={iso(0, 0).y} rx={360 * S} ry={(pitch / 0.5) * 200 * S} fill="url(#hub-glow)" opacity={w(t, 10, 20)} />
        {DESKS.map((desk, i) => {
          const a = iso(desk.u * 0.34, desk.v * 0.34);
          const b = iso(desk.u * 0.82, desk.v * 0.82);
          return <line key={`path${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={INK7} strokeOpacity={0.28 * w(t, 18 + i * 3, 12)} strokeWidth={2} strokeDasharray="6 8" />;
        })}
        {order.filter(({ desk }) => desk.u + desk.v < 0).map(({ desk, i }) => (
          <g key={`d${i}`} opacity={w(t, 6 + i * 3, 12)}>
            {box(desk.u, desk.v, 92, 60, 34, "#ffffff", "#e4e2da", "#efede7", `desk${i}`)}
            {box(desk.u, desk.v - 30, 16, 8, 34 + 16, "#cfccc4", "#bdbab2", "#c9c6be", `foot${i}`)}
            <polygon points={poly([iso(desk.u - 44, desk.v - 36, 50), iso(desk.u + 44, desk.v - 36, 50), iso(desk.u + 44, desk.v - 36, 104), iso(desk.u - 44, desk.v - 36, 104)])} fill="#1b1b1c" />
            <polygon points={poly([iso(desk.u - 39, desk.v - 35, 55), iso(desk.u + 39, desk.v - 35, 55), iso(desk.u + 39, desk.v - 35, 99), iso(desk.u - 39, desk.v - 35, 99)])} fill={desk.agent ? "#dfe7ff" : "#f3f1ea"} />
            <polygon points={poly([iso(desk.u - 20, desk.v + 18, 34), iso(desk.u + 20, desk.v + 18, 34), iso(desk.u + 20, desk.v + 34, 34), iso(desk.u - 20, desk.v + 34, 34)])} fill="#e9e7e1" />
          </g>
        ))}
        <g opacity={w(t, 4, 14)}>
          {box(0, 0, hub.a, hub.a, hub.h, INK7, "#0c0c0a", "#242320", "hub")}
          <polygon points={poly([iso(-markS, -markS, hub.h), iso(markS, -markS, hub.h), iso(markS, markS, hub.h), iso(-markS, markS, hub.h)])} fill="#f3f0e8" />
        </g>
        {order.filter(({ desk }) => desk.u + desk.v >= 0).map(({ desk, i }) => (
          <g key={`d${i}`} opacity={w(t, 6 + i * 3, 12)}>
            {box(desk.u, desk.v, 92, 60, 34, "#ffffff", "#e4e2da", "#efede7", `desk${i}`)}
            {box(desk.u, desk.v - 30, 16, 8, 34 + 16, "#cfccc4", "#bdbab2", "#c9c6be", `foot${i}`)}
            <polygon points={poly([iso(desk.u - 44, desk.v - 36, 50), iso(desk.u + 44, desk.v - 36, 50), iso(desk.u + 44, desk.v - 36, 104), iso(desk.u - 44, desk.v - 36, 104)])} fill="#1b1b1c" />
            <polygon points={poly([iso(desk.u - 39, desk.v - 35, 55), iso(desk.u + 39, desk.v - 35, 55), iso(desk.u + 39, desk.v - 35, 99), iso(desk.u - 39, desk.v - 35, 99)])} fill={desk.agent ? "#dfe7ff" : "#f3f1ea"} />
            <polygon points={poly([iso(desk.u - 20, desk.v + 18, 34), iso(desk.u + 20, desk.v + 18, 34), iso(desk.u + 20, desk.v + 34, 34), iso(desk.u - 20, desk.v + 34, 34)])} fill="#e9e7e1" />
          </g>
        ))}
      </svg>
      {order.map(({ desk, i }) => {
        const p = iso(desk.u, desk.v + 96, 0);
        const k = w(t, 12 + i * 3, 12);
        return (
          <div key={`a${i}`} style={{ position: "absolute", left: p.x - av / 2, top: p.y - (tall ? 78 : 58), opacity: k, transform: `translateY(${(1 - k) * 12}px)` }}>
            <div style={{ position: "absolute", left: 6, top: av - 2, width: 40 * (av / 52), height: 10, borderRadius: "50%", background: "rgba(0,0,0,.12)", filter: "blur(2px)" }} />
            {desk.agent ? (
              <div style={{ width: av, height: av, borderRadius: "50%", background: "#4f7cf0", display: "grid", placeItems: "center", boxShadow: "0 8px 18px rgba(79,124,240,.35)", border: "2px solid #fff" }}><Bot size={tall ? 32 : 24} color="#fff" /></div>
            ) : (
              <div style={{ borderRadius: "50%", border: "2px solid #fff", boxShadow: "0 8px 18px rgba(0,0,0,.12)" }}><Person initials={desk.name} size={tall ? 64 : 48} /></div>
            )}
          </div>
        );
      })}
      {DESKS.map((desk, i) => {
        const inbound = i % 2 === 0;
        const u = ((t * 0.011 + i * 0.29) % 1);
        const f = inbound ? 0.82 - 0.48 * u : 0.34 + 0.48 * u;
        const p = iso(desk.u * f, desk.v * f, 0);
        const chip = CHIPS[i];
        const Icon = chip.icon;
        const fade = Math.min(1, u * 6, (1 - u) * 6) * w(t, 36 + i * 4, 12);
        return (
          <div key={`c${i}`} style={{ position: "absolute", left: p.x, top: p.y - 30, transform: "translate(-50%, -50%)", opacity: fade, display: "flex", alignItems: "center", gap: tall ? 10 : 7, padding: tall ? "10px 18px" : "7px 12px", borderRadius: 999, background: "#fff", border: "1px solid #dcd9d0", boxShadow: "0 8px 20px rgba(0,0,0,.08)", fontFamily: GMONO, fontSize: tall ? 26 : 13, color: INK7, whiteSpace: "nowrap" }}>
            <Icon size={tall ? 26 : 13} color={desk.agent ? "#4f7cf0" : INK7} strokeWidth={2} />
            {chip.label}
          </div>
        );
      })}
      <div style={tall ? { position: "absolute", left: st.safe.side, right: st.safe.side, top: st.safe.top + 4 } : { position: "absolute", left: 240, right: 240, top: 64 }}>
        <Spoken words={words8(index)[0]} t={spoken} size={tall ? 54 : 44} />
      </div>
    </>
  );
}

/* ---------------- Closing shot: the work moving along the horizon ---------------- */

const RIM_ICONS = [Mail, FileText, Check, FileSpreadsheet, MessageCircle, Receipt, Users];
const RIM_CHIPS = RIM_ICONS.map((icon, i) => ({ icon, label: S.rim[i] }));

function horizonRim(x: number, rise: number): { y: number; angle: number } {
  const u = (x - 960) / 1560;
  const root = Math.sqrt(Math.max(0.0001, 1 - u * u));
  const y = 1552 - rise - 640 * root;
  const slope = (640 * u) / (1560 * root);
  return { y, angle: (Math.atan(slope) * 180) / Math.PI };
}

export function CloseShot({ t, index, dur }: P) {
  const st = useStage();
  const tall = st.tall;
  const words = words8(index)[0];
  const moving = at8(index, "moving");
  const rise = 40 + 80 * w(t, 0, 80);
  const speed = 5 + 22 * w(t, moving - 8, 18);
  const travelled = t * 5 + Math.max(0, t - (moving - 8)) * (speed - 5) * 0.6;
  // Tall: chips are wider than the gap between them on a phone, so fewer ride the rim at once.
  const span = tall ? 2900 : 2400;
  const rim = (x: number) => (tall ? rimTall(st.W, x, rise) : horizonRim(x, rise));
  const rimLine: string[] = [];
  for (let x = -60; x <= (tall ? st.W + 60 : 1980); x += 30) rimLine.push(`${x},${rim(x).y.toFixed(1)}`);
  return (
    <>
      <HorizonGlow8 rise={rise} strength={0.6 + 0.4 * w(t, 0, 40)} />
      <svg width={st.W} height={st.H} style={{ position: "absolute", inset: 0 }}>
        <polyline points={rimLine.join(" ")} stroke="rgba(255,255,255,.45)" strokeWidth={1.4} fill="none" />
      </svg>
      {RIM_CHIPS.map((chip, i) => {
        const x = ((i * (span / RIM_CHIPS.length) + travelled) % span) - (tall ? 460 : 240);
        const r = rim(x);
        // Tall: a chip fades in and out well inside the side margins, so its text never leaves the safe area.
        const edge = tall ? Math.min(1, (x - 250) / 120, (830 - x) / 120) : Math.min(1, (x + 240) / 260, (2160 - x) / 260);
        const appear = w(t, 4 + i * 3, 12);
        const blur = Math.min(4, (speed - 5) / 6);
        const Icon = chip.icon;
        return (
          <div
            key={chip.label}
            style={{
              position: "absolute",
              left: x,
              top: r.y - (tall ? 68 : 50),
              transform: `translate(-50%, 0) rotate(${r.angle}deg)`,
              transformOrigin: "50% 100%",
              opacity: Math.max(0, edge) * appear,
              filter: blur > 0.3 ? `blur(${blur}px)` : undefined,
              display: "flex",
              alignItems: "center",
              gap: tall ? 12 : 10,
              padding: tall ? "12px 22px" : "10px 18px",
              borderRadius: 999,
              background: "rgba(255,255,255,.08)",
              border: "1px solid rgba(255,255,255,.28)",
              boxShadow: "0 0 24px rgba(242,180,122,.18)",
              fontFamily: GMONO,
              fontSize: tall ? 28 : 19,
              color: "#f3f0e8",
              whiteSpace: "nowrap",
            }}
          >
            <Icon size={tall ? 28 : 19} color="#f3f0e8" strokeWidth={1.8} />
            {chip.label}
          </div>
        );
      })}
      <Grain8 frame={t} opacity={0.05} />
      {/* The line lifts out before the end card dissolves in, so two lines never blend. */}
      <div style={{ position: "absolute", left: tall ? st.safe.side : 0, right: tall ? st.safe.side : 0, top: tall ? 430 : 330, opacity: 1 - w(t, dur - 30, 14), transform: `translateY(${-w(t, dur - 30, 14) * 36}px)` }}>
        <Spoken words={words} t={t} dark size={tall ? 140 : 104} serif lineHeight={tall ? 1.08 : undefined} />
      </div>
      <Sfx at={moving - 6} src="whoosh" volume={0.35} />
    </>
  );
}

/* ---------------- Features (V5 macros, one per sentence) ---------------- */

const KINDS = MACRO_KINDS;

export function Features({ t, index }: P) {
  const starts = V8_SENTENCE_STARTS[index];
  let k = 0;
  for (let i = 0; i < starts.length; i += 1) if (t >= starts[i] - 8) k = i;
  const cutAt = (i: number) => (i === 0 ? 0 : starts[i] - 8);
  const local = (i: number) => Math.min(40, Math.max(0, (t - cutAt(i)) * 0.8));
  // Each feature pushes the last one aside (14 frames); both stay fully drawn.
  const p = k === 0 ? 1 : Math.max(0, Math.min(1, (t - cutAt(k)) / 14));
  const e = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
  return (
    <>
      {k > 0 && e < 1 ? (
        <div style={{ position: "absolute", inset: 0, transform: `translateX(${-e * 28}%)`, filter: `brightness(${1 - 0.1 * e})` }}>
          <MacroCut t={local(k - 1)} kind={KINDS[k - 1]} />
        </div>
      ) : null}
      <div style={{ position: "absolute", inset: 0, transform: `translateX(${(1 - e) * 100}%)`, boxShadow: e < 1 ? "-30px 0 80px rgba(0,0,0,.18)" : undefined }}>
        <MacroCut t={local(k)} kind={KINDS[k]} />
      </div>
      {starts.slice(1).map((s) => <Sfx key={s} at={s - 8} src="whoosh" volume={0.22} />)}
    </>
  );
}

export function End({ t }: P) {
  return (
    <>
      {/* The end card dissolves in over the closing shot already formed, so there is no dark dip. */}
      <EndCard t={t + 22} />
      <Sfx at={2} src="chime" volume={0.35} />
    </>
  );
}

import React from "react";
import { AbsoluteFill, Audio, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { Bot, Check, FileText, Lock, Mail, ShieldCheck } from "lucide-react";
import { Person, Status } from "../v3/kit";
import { HorizonGlow } from "../v5/acts";
import { audioSrc } from "../input";
import { V13_DEFAULT_SHOTS, V13_SCREEN, type V13ShotName, type V13View } from "./defaults";
import { V13_SCENES } from "./story";
import { S as COPY, V13_SHOTS } from "./slots";
import { V13_DURATION_FRAMES, V13_SCENE_FRAMES, V13_SCENE_STARTS } from "./timeline";
import { GMONO, INK7, L, NIGHT, SANS, SERIF, Sfx, Spoken, WARM, w, wordAt, wordsFor } from "./kit";

/**
 * Version XIII: one request, one continuous story. The opening never cuts away
 * from a single supplier email. It is lost in a dark pile of three hundred,
 * lifted out on the horizon glow, and in the warm world it becomes owned,
 * evidenced, awaiting human approval and recorded work, before the camera
 * pulls back to show every request moving the same way. The ZERON tour is live
 * footage captured from the isolated Harlow & Co. demo.
 *
 * Rules carried from V3-V11: ink and grey type only (colour on status dots and
 * the horizon light), no grids, no cartoon props, no empty frames, phrases held
 * long enough to read, and no phrase ever changes background mid-sentence.
 */

const VOICEOVER = audioSrc("voiceover", "company-os-v13/voiceover.wav");
const MUSIC = audioSrc("music", "company-os-v13/music.wav");

const S = V13_SCENE_STARTS;
const ID = Object.fromEntries(V13_SCENES.map((scene, index) => [scene.id, index])) as Record<(typeof V13_SCENES)[number]["id"], number>;
/** Absolute frame at which a word is spoken, aligned to on-device ASR timestamps. */
const at = (scene: keyof typeof ID, word: string) => S[ID[scene]] + wordAt(ID[scene], word);
const sceneAt = (frame: number) => {
  let index = 0;
  for (let i = 0; i < S.length; i += 1) if (frame >= S[i]) index = i;
  return index;
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (k: number) => (k < 0.5 ? 8 * k ** 4 : 1 - (-2 * k + 2) ** 4 / 2);
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/* ------------------------------ the camera on the card ------------------------------ */

type Pose = { x: number; y: number; s: number; o: number; b: number };
const TURN = S[ID.turn];
const KEYS: [number, Pose][] = [
  [0, { x: 960, y: 290, s: 1.12, o: 0, b: 10 }],
  [16, { x: 960, y: 290, s: 1.12, o: 1, b: 0 }],
  [S[ID.inbox] + 4, { x: 960, y: 290, s: 1.12, o: 1, b: 0 }],
  [S[ID.inbox] + 44, { x: 960, y: 380, s: 0.56, o: 1, b: 0 }],
  [at("lost", "forgotten") - 2, { x: 960, y: 380, s: 0.56, o: 1, b: 0 }],
  [at("lost", "forgotten") + 24, { x: 1240, y: 540, s: 0.4, o: 0.4, b: 2.5 }],
  [TURN + 14, { x: 1240, y: 540, s: 0.4, o: 0.4, b: 2.5 }],
  [TURN + 48, { x: 960, y: 200, s: 1.2, o: 1, b: 0 }],
  // The card is large while it is short, and scales down as the agent's work fills it.
  [S[ID.agent] + 8, { x: 960, y: 200, s: 1.2, o: 1, b: 0 }],
  [at("agent", "evidence") + 6, { x: 960, y: 150, s: 1.04, o: 1, b: 0 }],
  [S[ID.decide], { x: 960, y: 150, s: 1.04, o: 1, b: 0 }],
  [S[ID.decide] + 24, { x: 640, y: 140, s: 0.94, o: 1, b: 0 }],
  [S[ID.flow], { x: 640, y: 140, s: 0.94, o: 1, b: 0 }],
  [S[ID.flow] + 36, { x: 960, y: 290, s: 0.42, o: 1, b: 0 }],
  [S[ID.end], { x: 960, y: 290, s: 0.42, o: 1, b: 0 }],
  [S[ID.end] + 14, { x: 960, y: 290, s: 0.42, o: 0, b: 4 }],
];
// A render's own narration timing can reorder the word-keyed poses; keep the path moving forward.
KEYS.forEach((key, i) => { if (i > 0) key[0] = Math.max(key[0], KEYS[i - 1][0] + 1); });
function poseAt(frame: number): Pose {
  let i = 0;
  while (i < KEYS.length - 2 && frame >= KEYS[i + 1][0]) i += 1;
  const [f0, a] = KEYS[i];
  const [f1, b] = KEYS[i + 1];
  const k = ease(clamp01((frame - f0) / Math.max(1, f1 - f0)));
  const mix = (p: number, q: number) => p + (q - p) * k;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), s: mix(a.s, b.s), o: mix(a.o, b.o), b: mix(a.b, b.b) };
}

/* ------------------------------ backdrops ------------------------------ */

const Backdrop: React.FC<{ f: number }> = ({ f }) => {
  const rise = interpolate(f, [TURN, TURN + 30], [0, 280], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const warm = clamp01((f - (TURN + 24)) / 20);
  const pose = poseAt(f);
  return (
    <>
      <AbsoluteFill style={{ background: NIGHT }} />
      {f < TURN + 4 ? (
        <AbsoluteFill style={{ background: `radial-gradient(40% 36% at ${pose.x / 19.2}% ${(pose.y + 170 * pose.s) / 10.8}%, rgba(255,255,255,.07), rgba(0,0,0,0) 70%)` }} />
      ) : null}
      {f >= TURN && warm < 1 ? <HorizonGlow rise={rise} strength={clamp01((f - TURN) / 18)} /> : null}
      <AbsoluteFill style={{ background: `radial-gradient(70% 60% at 50% 40%, #faf9f6 0%, ${WARM} 70%)`, opacity: warm }} />
    </>
  );
};

/* ------------------------------ the pile of three hundred ------------------------------ */

const SUBJECTS = COPY.inbox.subjects;

const Pile: React.FC<{ f: number }> = ({ f }) => {
  const appear = clamp01((f - (S[ID.inbox] + 6)) / 34);
  const gone = clamp01((f - (TURN + 6)) / 22);
  const shuffle = clamp01((f - at("lost", "forwarded")) / 40);
  if (appear <= 0 || gone >= 1) return null;
  return (
    <AbsoluteFill style={{ opacity: appear * (1 - gone) }}>
      {Array.from({ length: 150 }, (_, i) => {
        const depth = hash(i * 3.1);
        const bx = hash(i * 7.3) * 2100 - 90;
        const by = hash(i * 1.7) * 1000 - 20;
        const drift = (f - S[ID.inbox]) * (0.25 + depth * 0.5) * (1 + shuffle * 3);
        const x = ((bx + drift * (i % 2 ? 1 : -1)) % 2200 + 2200) % 2200 - 150;
        const y = by + Math.sin((f + i * 40) / 60) * 10 * (1 + shuffle * 2);
        const scale = 0.45 + depth * 0.55;
        return (
          <div key={i} style={{ position: "absolute", left: x, top: y, width: 300, transform: `scale(${scale})`, transformOrigin: "0 0", opacity: 0.16 + depth * 0.42, filter: depth < 0.45 ? `blur(${(0.45 - depth) * 6}px)` : undefined }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 10, background: "#111317", border: "1px solid rgba(255,255,255,.08)", fontFamily: SANS, fontSize: 16, color: "rgba(240,240,236,.8)", whiteSpace: "nowrap", overflow: "hidden" }}>
              <Mail size={15} color="rgba(255,255,255,.45)" />{SUBJECTS[i % SUBJECTS.length]}
            </div>
          </div>
        );
      })}
      <div style={{ position: "absolute", left: 140, top: 96, display: "flex", alignItems: "center", gap: 10, fontFamily: GMONO, fontSize: 18, letterSpacing: "0.08em", color: "rgba(255,255,255,.7)", opacity: clamp01((f - at("inbox", "inbox")) / 10) }}>
        <Mail size={17} color="rgba(255,255,255,.6)" /> {COPY.inbox.label} · {Math.round(1 + COPY.inbox.count * clamp01((f - at("inbox", "inbox")) / 40))}
      </div>
    </AbsoluteFill>
  );
};

/* ------------------------------ the one request ------------------------------ */

const chip = (on: number, children: React.ReactNode, key?: string) => (
  <div key={key} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "7px 13px", borderRadius: 999, border: `1px solid ${L.border}`, background: "#fff", fontSize: 16, color: INK7, opacity: on, transform: `translateY(${(1 - on) * 8}px)` }}>{children}</div>
);
const reveal = (k: number): React.CSSProperties => ({ opacity: k, maxHeight: k * 400, overflow: "hidden", transform: `translateY(${(1 - k) * 10}px)` });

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
  const surface = dark ? "#15171b" : "#fff";
  const ink = dark ? "#f3f2ee" : INK7;
  const sub = dark ? "rgba(243,242,238,.6)" : L.secondary;
  const border = dark ? "rgba(255,255,255,.14)" : L.border;
  return (
    <div style={{ position: "relative", width: 680 }}>
      {[2, 1].map((n) => (
        <div key={n} style={{ position: "absolute", left: n * 26, top: n * 22, width: 680, height: 250, borderRadius: 20, background: "#15171b", border: "1px solid rgba(255,255,255,.12)", opacity: ghosts * (0.55 - n * 0.15) }} />
      ))}
      <div style={{ position: "relative", borderRadius: 20, background: surface, border: `1px solid ${border}`, boxShadow: dark ? "0 30px 80px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.06), 0 0 60px rgba(255,255,255,.06)" : "0 30px 80px rgba(20,20,30,.12)", padding: "24px 28px", fontFamily: SANS, color: ink }}>
        {/* header: email, then task */}
        <div style={reveal(taskK)}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: GMONO, fontSize: 13, letterSpacing: "0.12em", color: L.tertiary }}>
            TASK #482 · FINANCE
            <span style={{ marginLeft: "auto" }}><Status color={L.wait}>Awaiting decision</Status></span>
          </div>
          <div style={{ marginTop: 8, fontSize: 32, fontWeight: 600, letterSpacing: "-0.03em" }}>Pay Northwind invoice 2291</div>
          <div style={{ marginTop: 14, display: "flex", flexWrap: "wrap", gap: 8 }}>
            {chip(ownerK, <><Person initials="LK" size={24} /> Owner · <b style={{ fontWeight: 600 }}>Lena K.</b></>)}
            {chip(dueK, <><span style={{ width: 7, height: 7, borderRadius: "50%", background: L.wait }} /> Due Oct 30</>)}
            {chip(agentK, <><div style={{ width: 22, height: 22, borderRadius: "50%", background: INK7, display: "grid", placeItems: "center" }}><Bot size={12} color="#fff" /></div> Finance agent</>)}
          </div>
          <div style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 8, fontSize: 15, color: L.secondary }}><Mail size={15} /> From an email by Northwind Supply · $4,200</div>
        </div>
        <div style={reveal(1 - taskK)}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ width: 44, height: 44, borderRadius: "50%", display: "grid", placeItems: "center", background: dark ? "#23262c" : L.raised, border: `1px solid ${fromK > 0.5 ? ink : border}`, fontSize: 16, fontWeight: 600 }}>{COPY.email.senderInitials}</div>
            <div>
              <div style={{ fontSize: 20, fontWeight: 600 }}>{COPY.email.sender}</div>
              <div style={{ fontSize: 15, color: sub }}>{COPY.email.meta}</div>
            </div>
            <div style={{ marginLeft: "auto", padding: "6px 12px", borderRadius: 999, border: `1px solid ${border}`, fontFamily: GMONO, fontSize: 16, opacity: paid }}>{COPY.email.amount}</div>
          </div>
          <div style={{ marginTop: 18, fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em" }}>{fwd ? "Fwd: " : ""}{COPY.email.subject}</div>
          <div style={{ marginTop: 10, fontSize: 18, lineHeight: 1.45, color: sub }}>{COPY.email.body}</div>
          <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 12, border: `1px solid ${border}`, fontSize: 15, color: sub, width: 260 }}><FileText size={16} /> {COPY.email.attachment}</div>
        </div>
        {/* the agent's work */}
        <div style={{ ...reveal(evidenceK), marginTop: 18 }}>
          <div style={{ fontFamily: GMONO, fontSize: 12, letterSpacing: "0.14em", color: L.tertiary, marginBottom: 8 }}>EVIDENCE</div>
          {[["invoice-2291.pdf", "from the email"], ["PO-2291.pdf", "purchase order, found by the agent"], ["Invoice matches the order", "checked by the agent"]].map(([name, note], i) => (
            <div key={name} style={{ display: "flex", alignItems: "center", gap: 12, height: 44, borderTop: `1px solid ${L.border}`, opacity: clamp01((f - at("agent", "evidence") - i * 6) / 8) }}>
              {i === 2 ? <Check size={17} /> : <FileText size={17} />}<span style={{ fontSize: 17, fontWeight: 500 }}>{name}</span><span style={{ marginLeft: "auto", fontSize: 14, color: L.tertiary }}>{note}</span>
            </div>
          ))}
        </div>
        <div style={{ ...reveal(limitsK), marginTop: 14 }}>
          <div style={{ fontFamily: GMONO, fontSize: 12, letterSpacing: "0.14em", color: L.tertiary, marginBottom: 8 }}>LIMITS YOU SET</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {[[Check, "Can read email"], [Check, "Can match invoices"], [Lock, "Cannot send payments"]].map(([Icon, text], i) => chip(clamp01((f - at("agent", "limits") - i * 4) / 8), <>{React.createElement(Icon as typeof Check, { size: 14, strokeWidth: 1.8 })}{text as string}</>, text as string))}
          </div>
        </div>
        {/* the decision */}
        <div style={{ ...reveal(approvalK), marginTop: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px", borderRadius: 14, background: WARM, border: `1px solid ${L.border}` }}>
            <ShieldCheck size={20} />
            <span style={{ fontSize: 17, fontWeight: 500 }}>Pay $4,200 · waiting for Lena K.</span>
            <span style={{ marginLeft: "auto" }}><Status color={L.wait}>Needs a person</Status></span>
          </div>
        </div>
      </div>
    </div>
  );
};


/* ------------------------------ words ------------------------------ */

const Caption: React.FC<{ f: number }> = ({ f }) => {
  const index = sceneAt(f);
  if (index === ID.end) return null;
  const t = f - S[index];
  const dark = V13_SCENES[index].dark;
  const fadeOut = 1 - clamp01((t - (V13_SCENE_FRAMES[index] - 6)) / 6);
  const big = index === ID.flow;
  return (
    <div style={{ position: "absolute", left: 160, right: 160, top: big ? 640 : 900, opacity: fadeOut }}>
      <Spoken words={wordsFor(index).flat()} t={t} dark={dark} size={big ? 64 : 44} weight={big ? 600 : 500} />
    </div>
  );
};

const End: React.FC<{ f: number }> = ({ f }) => {
  const t = f - S[ID.end];
  if (t < 0) return null;
  const [, tagline] = wordsFor(ID.end);
  const k = w(t, 8, 16);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: `radial-gradient(70% 60% at 50% 45%, #faf9f6 0%, ${WARM} 70%)`, opacity: w(t, 0, 14) }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 400, textAlign: "center" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 24, opacity: k, filter: k < 0.98 ? `blur(${(1 - k) * 10}px)` : undefined }}>
          <div style={{ width: 64, height: 64, borderRadius: 18, background: INK7, transform: "rotate(-8deg)" }} />
          <span style={{ fontFamily: SERIF, fontSize: 150, lineHeight: 1, color: INK7 }}>{COPY.brand}</span>
        </div>
        <div style={{ marginTop: 30 }}>
          <Spoken words={tagline} t={t} size={36} weight={400} />
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ------------------------------ the film ------------------------------ */

/* ------------------------------ the real product: ZERON ------------------------------ */

// Stills captured from the ZERON desktop app (light appearance) running against the
// isolated Harlow & Co. demo backend (scripts/zeron-demo-stack.sh + seed-zeron-demo.mjs).
// 1320x881 window captures; the camera zooms inside the window frame to the region
// each spoken word names. Nothing on these screens is drawn for the film.
const IMG_W = V13_SCREEN.width, IMG_H = V13_SCREEN.height;
const FRAME = { x: 352, y: 34, w: 1216, h: 812 };
type Shot = { image: string; from: number; keys: [number, V13View][] };
/** A frame: the scene's start, plus the frame a cue word is spoken in it (if any), plus an offset. */
type Moment = readonly [scene: keyof typeof ID, cue: string | null, offset: number];
const frameOf = ([scene, cue, offset]: Moment) => S[ID[scene]] + (cue ? wordAt(ID[scene], cue) : 0) + offset;
// When each shot starts and where its camera views land. Views (focus, zoom) are the render's; timing follows the narration.
const SHOT_TIMES: Record<V13ShotName, { from: Moment; keys: Moment[] }> = {
  today: { from: ["turn", null, 26], keys: [["turn", null, 26], ["task", null, 0]] },
  task: { from: ["task", null, 0], keys: [["task", null, 0], ["task", "owner", -6], ["task", "owner", 10], ["agent", null, 0]] },
  workflow: { from: ["agent", "agent", -4], keys: [["agent", "agent", -4], ["agent", "evidence", 4], ["agent", "limits", -12]] },
  agent: { from: ["agent", "limits", -10], keys: [["agent", "limits", -10], ["agent", "limits", 8], ["decide", null, 0]] },
  approval: { from: ["decide", null, 0], keys: [["decide", null, 0], ["decide", "person", -4], ["receipt", null, 0]] },
  record: { from: ["receipt", null, 0], keys: [["receipt", null, 0], ["receipt", "receipt", 4], ["receipt", "remembers", -6], ["receipt", "remembers", 14], ["flow", null, 0]] },
  overview: { from: ["flow", null, 0], keys: [["flow", null, 0], ["flow", null, 60], ["end", null, 0]] },
};
const SHOT_ORDER = Object.keys(V13_DEFAULT_SHOTS) as V13ShotName[];
const SHOTS: Shot[] = SHOT_ORDER.map((name) => {
  const times = SHOT_TIMES[name];
  const views = V13_SHOTS[name].views;
  return { image: V13_SHOTS[name].image, from: frameOf(times.from), keys: times.keys.map((moment, i): [number, V13View] => [frameOf(moment), views[i] ?? V13_DEFAULT_SHOTS[name].views[i]]) };
});
// A render's own narration timing can reorder the word-keyed moments; keep every path moving forward.
SHOTS.forEach((shot, i) => {
  if (i > 0) shot.from = Math.max(shot.from, SHOTS[i - 1].from + 1);
  shot.keys.forEach((key, j) => { if (j > 0) key[0] = Math.max(key[0], shot.keys[j - 1][0] + 1); });
});
const TOUR_END = S[ID.end] + 12;
/** A bundled path is served with the film; a URL is loaded as given. */
const imageSrc = (image: string) => (/^https?:\/\//.test(image) ? image : staticFile(image));

function viewAt(shot: Shot, f: number): V13View {
  const keys = shot.keys;
  let i = 0;
  while (i < keys.length - 2 && f >= keys[i + 1][0]) i += 1;
  const [f0, a] = keys[i];
  const [f1, b] = keys[Math.min(i + 1, keys.length - 1)];
  const k = ease(clamp01((f - f0) / Math.max(1, f1 - f0)));
  return { cx: a.cx + (b.cx - a.cx) * k, cy: a.cy + (b.cy - a.cy) * k, z: a.z + (b.z - a.z) * k };
}

const ShotImage: React.FC<{ shot: Shot; f: number; opacity: number }> = ({ shot, f, opacity }) => {
  const v = viewAt(shot, f);
  const base = FRAME.w / IMG_W;
  const scale = base * v.z;
  // Keep the zoomed image covering the frame: clamp the focus so no edge shows.
  const halfW = FRAME.w / (2 * scale), halfH = FRAME.h / (2 * scale);
  const cx = Math.min(IMG_W - halfW, Math.max(halfW, v.cx));
  const cy = Math.min(IMG_H - halfH, Math.max(halfH, v.cy));
  return (
    <Img src={imageSrc(shot.image)} style={{ position: "absolute", left: 0, top: 0, width: IMG_W, height: IMG_H, objectFit: "cover", transformOrigin: "0 0",
      transform: `translate(${FRAME.w / 2 - cx * scale}px, ${FRAME.h / 2 - cy * scale}px) scale(${scale})`, opacity }} />
  );
};

const ZeronTour: React.FC<{ f: number }> = ({ f }) => {
  if (f < SHOTS[0].from || f > TOUR_END + 16) return null;
  const rise = ease(clamp01((f - SHOTS[0].from) / 22));
  const leave = clamp01((f - TOUR_END) / 14);
  let index = 0;
  for (let i = 0; i < SHOTS.length; i += 1) if (f >= SHOTS[i].from) index = i;
  const current = SHOTS[index], previous = index > 0 ? SHOTS[index - 1] : null;
  const fade = clamp01((f - current.from) / 8);
  // On the closing line the whole window settles back and up so the words sit beneath it.
  const settle = ease(clamp01((f - S[ID.flow]) / 40));
  const s = (0.94 + 0.06 * rise) * (1 - 0.34 * settle);
  const y = FRAME.y + (1 - rise) * 60 - settle * 10;
  return (
    <div style={{ position: "absolute", left: FRAME.x, top: y, width: FRAME.w, height: FRAME.h, transformOrigin: "50% 0", transform: `scale(${s})`, opacity: rise * (1 - leave),
      borderRadius: 16, overflow: "hidden", background: "#fff", boxShadow: "0 40px 100px rgba(40,35,25,.22), 0 10px 30px rgba(40,35,25,.14), 0 0 0 1px rgba(40,35,25,.12)" }}>
      {previous && fade < 1 ? <ShotImage shot={previous} f={f} opacity={1} /> : null}
      <ShotImage shot={current} f={f} opacity={previous ? fade : 1} />
    </div>
  );
};

export const CompanyOSV13: React.FC = () => {
  const f = useCurrentFrame();
  const pose = poseAt(f);
  return (
    <AbsoluteFill style={{ background: NIGHT, overflow: "hidden" }}>
      {VOICEOVER ? <Audio src={VOICEOVER} /> : null}
      {MUSIC ? <Audio src={MUSIC} volume={0.6} /> : null}
      <Backdrop f={f} />
      <Pile f={f} />
      {f >= S[ID.inbox] && f < TURN + 30 ? (
        <div style={{ position: "absolute", left: pose.x - 700, top: pose.y - 260, width: 1400, height: 1000 * pose.s + 520, background: "radial-gradient(closest-side, rgba(7,8,10,.94) 45%, rgba(7,8,10,0) 100%)", opacity: clamp01((f - S[ID.inbox]) / 30) * (1 - clamp01((f - TURN) / 24)) }} />
      ) : null}
      {f < TURN + 44 ? (
        <div style={{ position: "absolute", left: pose.x - 340, top: pose.y, width: 680, transformOrigin: "50% 0", transform: `scale(${pose.s})`, opacity: pose.o * (1 - clamp01((f - (TURN + 18)) / 22)), filter: pose.b > 0.05 ? `blur(${pose.b}px)` : undefined }}>
          <Card f={f} />
        </div>
      ) : null}
      <ZeronTour f={f} />
      <Caption f={f} />
      <End f={f} />
      <AbsoluteFill style={{ background: WARM, opacity: clamp01((f - (V13_DURATION_FRAMES - 12)) / 12), pointerEvents: "none" }} />
      <Sfx at={16} src="pop" volume={0.3} />
      <Sfx at={at("lost", "forwarded") - 2} src="click" volume={0.25} />
      <Sfx at={at("lost", "copied") - 2} src="click" volume={0.25} />
      <Sfx at={TURN} src="whoosh" volume={0.35} />
      <Sfx at={at("task", "owner")} src="pop" volume={0.25} />
      <Sfx at={at("decide", "decide") + 8} src="chime" volume={0.35} />
      <Sfx at={at("receipt", "receipt")} src="pop" volume={0.25} />
      <Sfx at={S[ID.end] + 8} src="chime" volume={0.35} />
    </AbsoluteFill>
  );
};

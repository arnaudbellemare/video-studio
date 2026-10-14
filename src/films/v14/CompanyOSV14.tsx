import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, useCurrentFrame } from "remotion";
import { Brain, Check, Lock, MousePointer2, Sparkles } from "lucide-react";
import { Person, Status } from "../v3/kit";
import { HorizonGlow } from "../v5/acts";
import { audioSrc } from "../input";
import { V14_SCENES, type V14SceneId } from "./story";
import { S as COPY } from "./slots";
import { V14_DURATION_FRAMES, V14_SCENE_FRAMES, V14_SCENE_STARTS } from "./timeline";
import { GMONO, INK7, L, NIGHT, SANS, SERIF, Sfx, Spoken, WARM, w, wordAt, wordsFor } from "./kit";

/**
 * Version XIV: "The glue." A human story in four movements: night (Maya is the
 * glue between her company's tools, and her AI knows nothing about her company),
 * the question, morning (the agents did the legwork overnight inside her limits;
 * one decision waits for her yes), and the pull of what comes next.
 * Word timing is measured (on-device ASR aligned to the script, src/v14/words.ts).
 */

const VOICEOVER = audioSrc("voiceover", "company-os-v14/voiceover.wav");
const MUSIC = audioSrc("music", "company-os-v14/music.wav");

type P = { t: number; dur: number; index: number };
const PAPER = "#f3f0e8";
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (k: number) => (k < 0.5 ? 8 * k ** 4 : 1 - (-2 * k + 2) ** 4 / 2);
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const lines = (index: number) => wordsFor(index);
/** Words the render sets in italic serif in a scene's sentence. */
const em = (index: number, sentence: number): string[] => [...((V14_SCENES[index].emphasis as readonly (readonly string[])[])[sentence] ?? [])];

/* ------------------------------ night ------------------------------ */

const Night: React.FC = () => <AbsoluteFill style={{ background: NIGHT }} />;
/** A desk lamp low on the left and a laptop's cold glow: the only light at 11:48 PM. */
const Room: React.FC<{ k?: number; screen?: number }> = ({ k = 1, screen = 1 }) => (
  <>
    <Night />
    <AbsoluteFill style={{ background: `radial-gradient(38% 55% at 14% 92%, rgba(255,170,90,${0.2 * k}), rgba(0,0,0,0) 70%)` }} />
    <AbsoluteFill style={{ background: `radial-gradient(40% 34% at 52% 58%, rgba(170,190,255,${0.07 * screen}), rgba(0,0,0,0) 72%)` }} />
    <AbsoluteFill style={{ background: "radial-gradient(90% 90% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,.55) 100%)" }} />
  </>
);
const glass = { background: "rgba(34,36,42,.86)", border: "1px solid rgba(255,255,255,.1)", boxShadow: "0 24px 60px rgba(0,0,0,.5)", color: "#f2f1ec", fontFamily: SANS } as const;

function NightClock({ t, index }: P) {
  const k = w(t, 6, 24);
  return (
    <>
      <Room k={w(t, 0, 40)} screen={0.4} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 290, textAlign: "center", opacity: k, filter: k < 0.98 ? `blur(${(1 - k) * 10}px)` : undefined }}>
        <span style={{ fontFamily: GMONO, fontSize: 230, letterSpacing: "-0.04em", color: "#f4f2ec" }}>{COPY.clock.hours}<span style={{ opacity: Math.floor(t / 20) % 2 ? 0.25 : 1 }}>:</span>{COPY.clock.minutes}</span>
        <span style={{ fontFamily: GMONO, fontSize: 64, color: "rgba(244,242,236,.55)", marginLeft: 24 }}>{COPY.clock.meridiem}</span>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 700 }}>
        <Spoken words={lines(index)[0]} t={t} dark size={46} emphasis={em(index, 0)} />
      </div>
      {[10, 40, 70].map((at) => <Sfx key={at} at={at} src="click" volume={0.12} />)}
    </>
  );
}

function Maya({ t, index }: P) {
  const [runs, hasAI] = lines(index);
  const aiAt = wordAt(index, "ai");
  return (
    <>
      <Room />
      <div style={{ position: "absolute", left: 140, top: 330, width: 820 }}>
        <Spoken words={runs} t={t} dark size={60} align="left" emphasis={em(index, 0)} />
        <div style={{ height: 26 }} />
        <Spoken words={hasAI} t={t} dark size={60} align="left" emphasis={em(index, 1)} />
      </div>
      <div style={{ position: "absolute", left: 1150, top: 150, width: 640, display: "flex", flexDirection: "column", gap: 14 }}>
        {COPY.messages.map(({ initials, name, text }, i) => {
          const k = w(t, 10 + i * 20, 12);
          return (
            <div key={name} style={{ ...glass, display: "flex", gap: 14, padding: "16px 18px", borderRadius: 18, opacity: k, transform: `translateX(${(1 - k) * 40}px)` }}>
              <div style={{ width: 40, height: 40, borderRadius: "50%", background: "#4a4c55", display: "grid", placeItems: "center", fontSize: 15, fontWeight: 600, flexShrink: 0 }}>{initials}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", fontSize: 17, fontWeight: 600 }}>{name}<span style={{ marginLeft: "auto", paddingLeft: 12, fontSize: 14, fontWeight: 400, color: "rgba(242,241,236,.45)" }}>{COPY.messageTime}</span></div>
                <div style={{ marginTop: 4, fontSize: 17, color: "rgba(242,241,236,.78)" }}>{text}</div>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ ...glass, position: "absolute", left: 1150, top: 720, width: 640, display: "flex", alignItems: "center", gap: 12, padding: "18px 20px", borderRadius: 16, opacity: w(t, aiAt - 4, 12), fontSize: 18, color: "rgba(242,241,236,.6)" }}>
        <Sparkles size={20} color="rgba(242,241,236,.8)" /> {COPY.aiPrompt}
      </div>
      {COPY.messages.map((_, i) => <Sfx key={i} at={10 + i * 20} src="pop" volume={0.18} />)}
    </>
  );
}

const Gap: React.FC<{ on: number }> = ({ on }) => (
  <span style={{ display: "inline-grid", placeItems: "center", width: 118, height: "1.25em", verticalAlign: "-0.28em", margin: "0 6px", borderRadius: 8, border: `2px solid rgba(255,255,255,${0.3 + 0.6 * on})`, boxShadow: on > 0.5 ? `0 0 ${24 * on}px rgba(255,255,255,.18)` : undefined, color: `rgba(255,255,255,${0.4 + 0.6 * on})`, fontWeight: 600 }}>?</span>
);

function Blind({ t, index }: P) {
  const [can, doesnt] = lines(index);
  const approved = wordAt(index, "approved");
  const promised = wordAt(index, "promised");
  const reply = [
    <>{COPY.blind.greeting}</>,
    <>{COPY.blind.thanks}</>,
    <>{COPY.blind.approvedLead} <Gap on={w(t, approved - 2, 10)} /> {COPY.blind.paidLead} <Gap on={w(t, approved + 10, 10)} />.</>,
    <>{COPY.blind.promisedLead} <Gap on={w(t, promised - 2, 10)} />.</>,
  ];
  return (
    <>
      <Room />
      <div style={{ ...glass, position: "absolute", left: 140, top: 150, width: 960, height: 700, borderRadius: 24, padding: "30px 36px" }}>
        <div style={{ display: "flex", justifyContent: "flex-end", opacity: w(t, 2, 10) }}>
          <div style={{ maxWidth: 560, padding: "14px 18px", borderRadius: 18, background: "rgba(255,255,255,.12)", fontSize: 22 }}>{COPY.blind.request}</div>
        </div>
        <div style={{ marginTop: 34, display: "flex", gap: 16 }}>
          <Sparkles size={26} color="rgba(242,241,236,.85)" style={{ flexShrink: 0, marginTop: 4, opacity: w(t, 10, 8) }} />
          <div style={{ fontSize: 28, lineHeight: 1.7, color: "rgba(242,241,236,.92)" }}>
            {reply.map((line, i) => <div key={i} style={{ opacity: w(t, 14 + i * 9, 8) }}>{line}</div>)}
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 1180, top: 300, width: 620 }}>
        <Spoken words={can} t={t} dark size={46} align="left" emphasis={em(index, 0)} />
        <div style={{ height: 22 }} />
        <Spoken words={doesnt} t={t} dark size={46} align="left" emphasis={em(index, 1)} />
      </div>
    </>
  );
}

const FRAGMENTS = COPY.fragments;

function Glue({ t, dur, index }: P) {
  const pull = ease(clamp01(t / dur));
  return (
    <>
      <Room k={0.7} screen={0.6} />
      {FRAGMENTS.map((text, i) => {
        const angle = (i / FRAGMENTS.length) * Math.PI * 2 + t / 90;
        const radius = 620 - 330 * pull + Math.sin(i * 2.1) * 40;
        const x = 960 + Math.cos(angle) * radius * 1.25, y = 450 + Math.sin(angle) * radius * 0.62;
        const k = w(t, 2 + i * 2, 10);
        return (
          <div key={text} style={{ ...glass, position: "absolute", left: x, top: y, transform: "translate(-50%, -50%)", padding: "10px 16px", borderRadius: 12, fontSize: 18, opacity: k * (0.55 + 0.45 * pull), whiteSpace: "nowrap" }}>{text}</div>
        );
      })}
      <div style={{ position: "absolute", left: 0, right: 0, top: 370, textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 170, color: "#f4f2ec", opacity: w(t, 4, 14) }}>{COPY.person}</div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 850 }}>
        <Spoken words={lines(index)[0]} t={t} dark size={58} emphasis={em(index, 0)} />
      </div>
    </>
  );
}

const TODO = COPY.chores.todo;

function Chores({ t, index }: P) {
  const words = lines(index)[0];
  // The four chores each get a picture; a narration with more words keeps the last one.
  const shot = Math.min(3, words.reduce((found, word, i) => (t >= word.at - 3 ? i : found), 0));
  const spoken = words.reduce((found, word, i) => (t >= word.at - 3 ? i : found), 0);
  const local = t - words[spoken].at;
  return (
    <>
      <Room k={0.5} />
      <div style={{ position: "absolute", left: 140, top: 110, fontFamily: SANS, fontSize: 150, fontWeight: 600, letterSpacing: "-0.05em", color: "#f4f2ec" }}>{words[spoken].text.replace(/[.,]/g, "")}</div>
      <div style={{ position: "absolute", left: 140, right: 140, top: 430, height: 520, fontFamily: GMONO, color: "rgba(244,242,236,.8)" }}>
        {shot === 0 ? (
          <div style={{ position: "relative", display: "inline-block", fontSize: 58 }}>
            {COPY.chores.invoice}
            <div style={{ position: "absolute", left: -6, top: -4, bottom: -4, width: `${clamp01(local / 14) * 102}%`, background: "rgba(255,255,255,.2)", borderRadius: 6 }} />
          </div>
        ) : null}
        {shot === 1 ? (
          <div style={{ display: "flex", gap: 0, fontSize: 34 }}>
            {COPY.chores.tableHeads.map((head, i) => (
              <div key={head} style={{ width: 330, borderTop: "1px solid rgba(255,255,255,.25)", borderBottom: "1px solid rgba(255,255,255,.25)", padding: "18px 20px" }}>
                <div style={{ fontSize: 18, color: "rgba(244,242,236,.45)" }}>{head}</div>
                <div style={{ marginTop: 10, opacity: i === 2 ? clamp01(local / 6) : 1, transform: i === 2 ? `translateY(${(1 - clamp01(local / 6)) * -40}px)` : undefined }}>{COPY.chores.tableValues[i]}</div>
              </div>
            ))}
          </div>
        ) : null}
        {shot === 2 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16, alignItems: "flex-start", fontFamily: SANS }}>
            {COPY.chores.nudgeTimes.map((time, i) => (
              <div key={time} style={{ ...glass, padding: "16px 22px", borderRadius: 20, fontSize: 30, opacity: clamp01((local - i * 4) / 4) }}>{COPY.chores.nudge} <span style={{ marginLeft: 16, fontSize: 18, color: "rgba(242,241,236,.45)" }}>{time}</span></div>
            ))}
          </div>
        ) : null}
        {shot === 3 ? (
          <div style={{ columns: 2, fontSize: 30, lineHeight: 1.7 }}>
            {TODO.map((item, i) => <div key={item} style={{ opacity: clamp01((local - i * 1.6) / 3) }}>☐ {item}</div>)}
          </div>
        ) : null}
      </div>
      {words.map((word) => <Sfx key={word.at} at={word.at - 2} src="click" volume={0.28} />)}
    </>
  );
}

function Turn({ t, index }: P) {
  return (
    <>
      <Night />
      <div style={{ position: "absolute", left: 200, right: 200, top: 440 }}>
        <Spoken words={lines(index)[0]} t={t} dark size={80} weight={500} lineHeight={1.12} emphasis={em(index, 0)} />
      </div>
    </>
  );
}

/* ------------------------------ morning ------------------------------ */

const Warm: React.FC = () => <AbsoluteFill style={{ background: `radial-gradient(75% 65% at 30% 30%, #fbf9f4 0%, ${WARM} 75%)` }} />;
const card = { background: "#fff", border: `1px solid ${L.border}`, borderRadius: 22, boxShadow: "0 34px 90px rgba(40,35,25,.12), 0 8px 24px rgba(40,35,25,.06)", fontFamily: SANS, color: INK7 } as const;
const label = { fontFamily: GMONO, fontSize: 13, letterSpacing: "0.14em", color: L.tertiary } as const;

const BRIEF = COPY.brief;

/** The morning brief. `stage` 0 = arrives, 1 = overnight work shown, 2 = decision made. */
const Brief: React.FC<{ t: number; stage: 0 | 1 | 2; rowsAt?: number; limitsAt?: number; yesAt?: number; handledAt?: number; rememberedAt?: number; arriveAt?: number }> = ({ t, stage, rowsAt = -999, limitsAt = -999, yesAt = 999, handledAt = 999, rememberedAt = 999, arriveAt = -999 }) => {
  const arrive = stage === 0 ? w(t, arriveAt, 16) : 1;
  const approved = stage === 2 && t >= yesAt;
  const collapsed = stage === 2 ? w(t, handledAt, 14) : 0;
  const cursor = stage === 2 ? clamp01((t - (yesAt - 26)) / 22) : 0;
  return (
    <div style={{ ...card, position: "absolute", left: 1010, top: 130, width: 770, padding: "26px 30px", opacity: arrive, transform: `translateY(${(1 - arrive) * 30}px)` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ width: 16, height: 16, borderRadius: 5, background: INK7, transform: "rotate(-8deg)" }} />
        <span style={{ fontSize: 18, fontWeight: 600 }}>{BRIEF.title}</span>
        <span style={{ marginLeft: "auto", fontSize: 15, color: L.secondary, display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 8, height: 8, borderRadius: "50%", background: L.ok }} /> {BRIEF.active}</span>
      </div>
      <div style={{ ...label, marginTop: 24 }}>{BRIEF.needsLabel}</div>
      <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 14, padding: "16px 18px", borderRadius: 16, background: WARM, border: `1px solid ${stage === 2 && !approved ? INK7 : L.border}` }}>
        {approved ? <Person initials={BRIEF.approved.initials} size={34} /> : <Lock size={20} />}
        <div>
          <div style={{ fontSize: 20, fontWeight: 600 }}>{approved ? BRIEF.approved.title : BRIEF.pending.title}</div>
          <div style={{ marginTop: 3, fontSize: 15, color: L.secondary }}>{approved ? BRIEF.approved.note : BRIEF.pending.note}</div>
        </div>
        <div style={{ marginLeft: "auto" }}>
          {approved ? <Status color={L.ok}>{BRIEF.approved.status}</Status> : <span style={{ padding: "11px 22px", borderRadius: 12, background: INK7, color: "#fff", fontSize: 17, fontWeight: 600, transform: `scale(${stage === 2 && t >= yesAt - 3 && t < yesAt + 3 ? 0.93 : 1})`, display: "inline-block" }}>{BRIEF.pending.button}</span>}
        </div>
      </div>
      <div style={{ ...label, marginTop: 26 }}>{collapsed > 0.5 ? BRIEF.restLabel : BRIEF.doneLabel}</div>
      <div style={{ marginTop: 6, maxHeight: 60 + (1 - collapsed) * 200, overflow: "hidden" }}>
        {collapsed > 0.5 ? (
          <div style={{ display: "flex", alignItems: "center", gap: 12, height: 56, fontSize: 20, opacity: collapsed }}><Check size={20} /> {BRIEF.caughtUp}</div>
        ) : BRIEF.overnight.map(({ time, agent, text }, i) => (
          <div key={time} style={{ display: "flex", alignItems: "center", gap: 14, height: 50, borderTop: i ? `1px solid ${L.border}` : "none", opacity: stage === 0 ? 0.35 : w(t, rowsAt + i * 8, 10) }}>
            <span style={{ width: 70, fontFamily: GMONO, fontSize: 14, color: L.tertiary }}>{time}</span>
            <span style={{ width: 130, fontSize: 15, color: L.secondary }}>{agent}</span>
            <span style={{ fontSize: 17 }}>{text}</span>
            <Check size={17} style={{ marginLeft: "auto" }} />
          </div>
        ))}
      </div>
      <div style={{ marginTop: 18, display: "flex", flexWrap: "wrap", gap: 8, opacity: stage === 0 ? 0 : w(t, limitsAt - 4, 12) }}>
        {[...BRIEF.limits.can.map((text) => [Check, text] as const), [Lock, BRIEF.limits.cannot] as const].map(([Icon, text]) => (
          <span key={text} style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "7px 12px", borderRadius: 999, border: `1px solid ${L.border}`, background: WARM, fontSize: 15 }}>{React.createElement(Icon as typeof Check, { size: 14, strokeWidth: 1.8 })}{text}</span>
        ))}
      </div>
      {stage === 2 ? (
        <div style={{ marginTop: 18, display: "flex", gap: 12, padding: "14px 16px", borderRadius: 14, background: WARM, opacity: w(t, rememberedAt - 4, 12), fontSize: 17 }}>
          <Brain size={19} strokeWidth={1.7} style={{ flexShrink: 0, marginTop: 1 }} />
          <div><b style={{ fontWeight: 600 }}>{BRIEF.remembered.label}</b> · {BRIEF.remembered.text} <span style={{ color: L.tertiary }}>{BRIEF.remembered.note}</span></div>
        </div>
      ) : null}
      {stage === 2 && cursor > 0 && t < yesAt + 20 ? (
        <MousePointer2 size={30} fill="#fff" color={INK7} style={{ position: "absolute", left: 660 + (1 - ease(cursor)) * 60, top: 142 + (1 - ease(cursor)) * 160 }} />
      ) : null}
    </div>
  );
};

function Morning({ t, index }: P) {
  const [greeting, one] = lines(index);
  const glow = clamp01(t / 24);
  const warm = clamp01((t - 20) / 18);
  return (
    <>
      <Night />
      {warm < 1 ? <HorizonGlow rise={interpolate(t, [0, 28], [0, 300], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} strength={glow} /> : null}
      <AbsoluteFill style={{ opacity: warm }}><Warm /></AbsoluteFill>
      <div style={{ position: "absolute", left: 140, top: 150, fontFamily: GMONO, fontSize: 22, letterSpacing: "0.08em", color: L.secondary, opacity: w(t, 30, 12) }}>{COPY.morningTime}</div>
      <div style={{ position: "absolute", left: 140, top: 300, width: 820 }}>
        <Spoken words={greeting} t={t} serif size={104} lineHeight={1.02} align="left" emphasis={em(index, 0)} />
        <div style={{ height: 30 }} />
        <Spoken words={one} t={t} size={48} align="left" emphasis={em(index, 1)} />
      </div>
      <Brief t={t} stage={0} arriveAt={wordAt(index, "one") - 8} />
      <Sfx at={2} src="whoosh" volume={0.3} />
    </>
  );
}

function Overnight({ t, index }: P) {
  return (
    <>
      <Warm />
      <div style={{ position: "absolute", left: 140, top: 360, width: 780 }}>
        <Spoken words={lines(index)[0]} t={t} size={60} align="left" emphasis={em(index, 0)} />
      </div>
      <Brief t={t} stage={1} rowsAt={wordAt(index, "agents") - 4} limitsAt={wordAt(index, "limits")} />
    </>
  );
}

function Yes({ t, index }: P) {
  const [waits, handled] = lines(index);
  const yesAt = wordAt(index, "yes") + 6;
  return (
    <>
      <Warm />
      <div style={{ position: "absolute", left: 140, top: 340, width: 780 }}>
        <Spoken words={waits} t={t} size={60} align="left" emphasis={em(index, 0)} />
        <div style={{ height: 26 }} />
        <Spoken words={handled} t={t} size={60} align="left" emphasis={em(index, 1)} />
      </div>
      <Brief t={t} stage={2} limitsAt={-99} yesAt={yesAt} handledAt={wordAt(index, "handled")} rememberedAt={wordAt(index, "remembered")} />
      <Sfx at={yesAt} src="chime" volume={0.35} />
      <Sfx at={wordAt(index, "remembered")} src="pop" volume={0.22} />
    </>
  );
}

const COMPANIES = COPY.companies;

function Next({ t, index }: P) {
  const [great, glue] = lines(index);
  return (
    <>
      <Warm />
      {COMPANIES.map((name, i) => {
        const depth = 0.55 + hash(i * 3.3) * 0.45;
        const x = 80 + ((i * 331) % 1640);
        const y = 1100 - ((t * (0.9 + depth)) + hash(i) * 1300) % 1400;
        const calm = i % 4 !== 1;
        return (
          <div key={name} style={{ ...card, position: "absolute", left: x, top: y, width: 340, padding: "16px 18px", borderRadius: 16, transform: `scale(${depth})`, opacity: 0.35 + depth * 0.5, filter: depth < 0.75 ? `blur(${(0.75 - depth) * 5}px)` : undefined }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>{name}</div>
            <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: L.secondary }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: calm ? L.ok : L.wait }} />{calm ? COPY.companyCalm : COPY.companyBusy}
            </div>
          </div>
        );
      })}
      <AbsoluteFill style={{ background: `radial-gradient(46% 34% at 50% 52%, ${WARM} 50%, rgba(244,242,238,0) 100%)` }} />
      <div style={{ position: "absolute", left: 180, right: 180, top: 380 }}>
        <Spoken words={great} t={t} size={70} weight={600} emphasis={em(index, 0)} />
        <div style={{ height: 18 }} />
        <Spoken words={glue} t={t} size={52} emphasis={em(index, 1)} />
      </div>
    </>
  );
}

function Question({ t, index }: P) {
  return (
    <>
      <Night />
      <div style={{ position: "absolute", left: 220, right: 220, top: 450 }}>
        <Spoken words={lines(index)[0]} t={t} dark size={76} lineHeight={1.12} emphasis={em(index, 0)} />
      </div>
    </>
  );
}

function End({ t, index }: P) {
  const [, tagline] = lines(index);
  const k = w(t, 4, 16);
  return (
    <>
      <HorizonGlow rise={140 + t * 0.35} strength={clamp01(t / 20)} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 380, textAlign: "center", color: PAPER }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 26, opacity: k, filter: k < 0.98 ? `blur(${(1 - k) * 10}px)` : undefined }}>
          <div style={{ width: 70, height: 70, borderRadius: 19, background: PAPER, transform: "rotate(-8deg)" }} />
          <span style={{ fontFamily: SERIF, fontSize: 156, lineHeight: 1 }}>{COPY.brand}</span>
        </div>
        <div style={{ marginTop: 34 }}>
          <Spoken words={tagline} t={t} dark size={40} weight={400} emphasis={em(index, 1)} />
        </div>
      </div>
      <Sfx at={4} src="chime" volume={0.35} />
    </>
  );
}

/* ------------------------------ the film ------------------------------ */

const SCENES: Record<V14SceneId, React.FC<P>> = {
  night: NightClock, maya: Maya, blind: Blind, glue: Glue, chores: Chores, turn: Turn,
  morning: Morning, overnight: Overnight, yes: Yes, next: Next, question: Question, end: End,
};
// Hard cuts through the night and on every change of light; soft dissolves inside the morning.
const overlap = (index: number) => (index > 0 && !V14_SCENES[index].dark && !V14_SCENES[index - 1].dark ? 10 : 0);

const Shell: React.FC<{ index: number }> = ({ index }) => {
  const local = useCurrentFrame();
  const lead = overlap(index);
  const next = index + 1 < V14_SCENES.length ? overlap(index + 1) : 0;
  const dur = V14_SCENE_FRAMES[index];
  const t = local - lead;
  const fadeIn = lead ? w(local, 0, lead * 2) : 1;
  const fadeOut = next ? 1 - w(t, dur - next, next * 2) : 1;
  const vis = Math.min(fadeIn, fadeOut);
  const Scene = SCENES[V14_SCENES[index].id];
  return (
    <AbsoluteFill style={{ opacity: vis, filter: vis < 0.97 ? `blur(${(1 - vis) * 8}px)` : undefined }}>
      <Scene t={t} dur={dur} index={index} />
    </AbsoluteFill>
  );
};

export const CompanyOSV14: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: NIGHT }}>
      {VOICEOVER ? <Audio src={VOICEOVER} /> : null}
      {MUSIC ? <Audio src={MUSIC} volume={0.62} /> : null}
      {V14_SCENES.map((scene, index) => {
        const lead = overlap(index);
        const next = index + 1 < V14_SCENES.length ? overlap(index + 1) : 0;
        return (
          <Sequence key={scene.id} from={V14_SCENE_STARTS[index] - lead} durationInFrames={V14_SCENE_FRAMES[index] + lead + next}>
            <Shell index={index} />
          </Sequence>
        );
      })}
      <AbsoluteFill style={{ background: NIGHT, opacity: clamp01((frame - (V14_DURATION_FRAMES - 14)) / 14), pointerEvents: "none" }} />
    </AbsoluteFill>
  );
};

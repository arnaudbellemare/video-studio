import React from "react";
import { AbsoluteFill, Audio, useCurrentFrame } from "remotion";
import { Logo } from "../../brand/Logo";
import { audioSrc } from "../input";
import { V21_SCENES } from "./story";
import { V21_DURATION_FRAMES } from "./timeline";
import { INK, PAPER, S, SANS, Sfx, Spoken, end, inn, quint, ramp, smooth, useGeo, wordsOf } from "./kit";
import { Approval, Evidence, Hook, Limits, Memory, Models, Record, RequestTask, Team } from "./Vignettes";
import { V21_COPY } from "./story";

/**
 * Version XXI, "Trust". Company OS told the way the earlier films were made (every
 * screen is a crafted, animated interface) in Apple's grammar: one idea per shot, few
 * words, monochrome type, generous white, colour only where the interface itself uses
 * it. One supplier invoice threads the film: request, task and owner, agents and their
 * limits, evidence, a person's approval the agent cannot give itself, the record,
 * reviewed memory, and a model that must pass the company's own tests.
 */

const VOICEOVER = audioSrc("voiceover", "company-os-v21/voiceover.wav");
const MUSIC = audioSrc("music", "company-os-v21/music.wav");
const BLACK = "#000000";

const sceneAt = (frame: number) => {
  let index = 0;
  for (let i = 0; i < S.length; i += 1) if (frame >= S[i]) index = i;
  return index;
};
const tone = (scene: number) => (V21_SCENES[scene].dark ? BLACK : PAPER);
const mix = (a: string, b: string, k: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * k)).join(",")})`;
};

/** Scenes that continue the previous scene's picture without a cut. */
const CONTINUES: Record<string, string> = { no: "hook", task: "request", never: "person" };
const VIGNETTES: Record<string, React.FC<{ t: number }>> = {
  hook: Hook, no: Hook, request: RequestTask, task: RequestTask, team: Team, limits: Limits, evidence: Evidence,
  person: Approval, never: Approval, record: Record, memory: Memory, models: Models,
};

/** Apple's zoom-through: the next picture settles in from slightly large; the last one recedes. */
const Through: React.FC<{ t: number; from: number; to: number; enter: boolean; exit: boolean; children: React.ReactNode }> = ({ t, from, to, enter, exit, children }) => {
  const i = enter ? quint(ramp(t, from, 18)) : 1;
  const o = exit ? smooth(ramp(t, to - 12, 12)) : 0;
  const scale = (1 + (1 - i) * 0.04) * (1 - o * 0.035);
  const blur = (1 - i) * 10 + o * 8;
  return (
    <AbsoluteFill style={{ opacity: i * (1 - o), transform: `scale(${scale})`, filter: blur > 0.05 ? `blur(${blur}px)` : undefined }}>
      {children}
    </AbsoluteFill>
  );
};

const Caption: React.FC<{ scene: number; t: number; continued: boolean }> = ({ scene, t, continued }) => {
  const g = useGeo();
  // The hook's headline is on screen from frame 0, whole and bold: most people start with the sound off.
  if (V21_SCENES[scene].id === "hook") {
    return (
      <div style={{ position: "absolute", left: g.side || 120, right: g.side || 120, top: g.captionTop - (g.tall ? 0 : 10), fontFamily: SANS, textAlign: "center" }}>
        <div style={{ fontSize: g.tall ? 64 : 72, fontWeight: 700, letterSpacing: "-0.045em", lineHeight: 1.05, color: INK }}>{V21_COPY.approval.hook}</div>
      </div>
    );
  }
  return (
    <div style={{ position: "absolute", left: g.side, right: g.side, top: g.captionTop, opacity: continued ? 1 : quint(ramp(t, S[scene], 8)) }}>
      <Spoken line={wordsOf(scene).flat()} t={t} size={g.tall ? 50 : 54} />
    </div>
  );
};

const Statement: React.FC<{ scene: number; t: number }> = ({ scene, t }) => {
  const g = useGeo();
  const s = V21_SCENES[scene];
  const letters = s.sentences.join(" ").length;
  const size = g.tall ? (letters > 24 ? 96 : 108) : letters > 40 ? 100 : letters > 24 ? 110 : 132;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingBottom: g.tall ? g.H - 1248 - 269 : 0 }}>
      <div style={{ width: g.tall ? g.cardW : 1760, display: "flex", flexDirection: "column", gap: 30 }}>
        {wordsOf(scene).map((line, i) => <Spoken key={i} line={line} t={t} size={size} dark={s.dark} />)}
      </div>
    </AbsoluteFill>
  );
};

const LogoCard: React.FC<{ scene: number; t: number; height: number; tagline?: boolean }> = ({ scene, t, height, tagline }) => {
  const g = useGeo();
  const lines = wordsOf(scene);
  const first = lines[0]?.[0]?.at ?? S[scene];
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingBottom: g.tall ? g.H - 1248 - 269 : 0 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 70, transform: tagline ? "translateY(-10px)" : undefined }}>
        <Logo height={height} color={INK} progress={(i) => inn(t, first - 8 + i * 5, 22)} />
        {tagline ? <Spoken line={lines[1] ?? []} t={t} size={72} /> : null}
      </div>
    </AbsoluteFill>
  );
};

const Values: React.FC<{ scene: number; t: number }> = ({ scene, t }) => {
  const g = useGeo();
  const lines: { text: string; at: number }[][] = [];
  for (const word of wordsOf(scene).flat()) {
    if (!lines.length || /[.]$/.test(lines[lines.length - 1].at(-1)?.text ?? "")) lines.push([]);
    lines[lines.length - 1].push(word);
  }
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingBottom: g.tall ? g.H - 1248 - 269 : 0 }}>
      <div style={{ width: g.tall ? g.cardW : 960, display: "flex", flexDirection: "column", gap: 16 }}>
        {lines.map((line, i) => <Spoken key={i} line={line} t={t} size={g.tall ? 120 : 150} dark align="left" />)}
      </div>
    </AbsoluteFill>
  );
};

export const CompanyOSV21: React.FC = () => {
  const t = useCurrentFrame();
  const g = useGeo();
  const scene = sceneAt(t);
  const s = V21_SCENES[scene];
  const bg = mix(tone(Math.max(0, scene - 1)), tone(scene), smooth(ramp(t, S[scene], 18)));
  const next = V21_SCENES[scene + 1];
  const continued = CONTINUES[s.id] === V21_SCENES[scene - 1]?.id;
  const continuesNext = next ? CONTINUES[next.id] === s.id : false;
  const Vignette = VIGNETTES[s.id];
  const from = S[scene];
  const to = end(s.id);
  return (
    <AbsoluteFill style={{ background: bg, overflow: "hidden" }}>
      {VOICEOVER ? <Audio src={VOICEOVER} /> : null}
      {MUSIC ? <Audio src={MUSIC} /> : null}
      <Through t={t} from={from + 2} to={to} enter={!continued && scene > 0} exit={!continuesNext && s.kind !== "end"}>
        {(s.kind as string) === "statement" ? <Statement scene={scene} t={t} /> : null}
        {s.kind === "logo" ? <LogoCard scene={scene} t={t} height={210} /> : null}
        {s.kind === "values" ? <Values scene={scene} t={t} /> : null}
        {s.kind === "end" ? <LogoCard scene={scene} t={t} height={170} tagline /> : null}
        {Vignette ? <AbsoluteFill style={g.tall ? undefined : { transform: "scale(1.1)", transformOrigin: "960px 620px" }}><Vignette t={t} /></AbsoluteFill> : null}
      </Through>
      {s.kind === "vignette" ? (
        <Through t={t} from={from} to={to} enter={false} exit>
          <Caption scene={scene} t={t} continued={continued} />
        </Through>
      ) : null}
      <Sfx at={S[V21_SCENES.findIndex((x) => x.id === "meet")] + 20} name="whoosh" volume={0.12} />
    </AbsoluteFill>
  );
};

export const V21_DURATION = V21_DURATION_FRAMES;

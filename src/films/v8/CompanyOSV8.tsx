import React from "react";
import { AbsoluteFill, Audio, Sequence, useCurrentFrame } from "remotion";
import { audioSrc } from "../input";
import { v8IntroGroups } from "./defaults";
import { V8_SCENES, type V8SceneId } from "./story";
import { V8_DURATION_FRAMES, V8_SCENE_FRAMES, V8_SCENE_STARTS } from "./timeline";
import { useStage } from "../stage";
import { lineY } from "./frame";
import { CloseShot, DIORAMA_TALL, Diorama, End, Features, Middleman, Montage, More, Reveal, Turn, type P } from "./scenes";

/**
 * Version VIII: the Claude-film spine (one sentence handed across textured
 * horizon cuts, the name on a horizon glow) carrying the story learned from
 * every earlier reference: the middleman problem, the turn, the company as a
 * diorama, product close-ups, and a closing montage.
 */

const VOICEOVER = audioSrc("voiceover", "company-os-v8/voiceover.wav");
const MUSIC = audioSrc("music", "company-os-v8/music.wav");

export const INTRO_GROUPS = v8IntroGroups(V8_SCENES[0].sentences[0].split(/\s+/).filter(Boolean).length);

const SCENES: Record<V8SceneId, React.FC<P>> = {
  intro: (p) => <Montage {...p} offset={2} groups={INTRO_GROUPS} />,
  middleman: Middleman,
  more: More,
  turn: Turn,
  reveal: Reveal,
  diorama: Diorama,
  features: Features,
  close: CloseShot,
  end: End,
};

/**
 * How each scene arrives. Nothing fades through black: a page pushes the last one
 * aside, the company opens as a circle from its hub, the beige page collapses into
 * the horizon line, or (dark into dark) the new scene dissolves over the old one.
 */
type Enter = "cut" | "push" | "wipe" | "collapse" | "dissolve";
const ENTER: Record<V8SceneId, Enter> = { intro: "cut", middleman: "push", more: "push", turn: "collapse", reveal: "cut", diorama: "wipe", features: "push", close: "cut", end: "dissolve" };
const OVER = 16;
const overlap = (index: number) => (index === 0 || index >= V8_SCENES.length || ENTER[V8_SCENES[index].id] === "cut" ? 0 : OVER);
const ease = (x: number) => { const k = Math.max(0, Math.min(1, x)); return k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; };
const HUB = { x: 50, y: 55.5 };
/** The tall frame opens the company from where its hub sits in the diorama. */
const hubOf = (st: ReturnType<typeof useStage>) => (st.tall ? { x: 50, y: (DIORAMA_TALL.cy / st.H) * 100 } : HUB);

const Shell: React.FC<{ index: number }> = ({ index }) => {
  const local = useCurrentFrame();
  const st = useStage();
  const hub = hubOf(st);
  const lead = overlap(index);
  const next = overlap(index + 1);
  const dur = V8_SCENE_FRAMES[index];
  const t = local - lead;
  const enter = ENTER[V8_SCENES[index].id];
  const exit = index + 1 < V8_SCENES.length ? ENTER[V8_SCENES[index + 1].id] : "cut";
  const kin = lead ? ease(local / lead) : 1;
  // The outgoing scene leaves in the same window the next one arrives in (its last `next` frames).
  const kout = next ? ease((t - (dur - next)) / next) : 0;
  const style: React.CSSProperties = {};
  const transforms: string[] = [];
  if (lead && enter === "push") {
    transforms.push(`translateX(${(1 - kin) * 100}%)`);
    if (kin < 1) style.boxShadow = "-30px 0 80px rgba(0,0,0,.22)";
  }
  if (lead && enter === "wipe" && kin < 1) style.clipPath = `circle(${(kin * 130).toFixed(2)}% at ${hub.x}% ${hub.y}%)`;
  if (lead && enter === "dissolve") style.opacity = kin;
  if (next && exit === "push") {
    transforms.push(`translateX(${-kout * 28}%)`);
    if (kout > 0) style.filter = `brightness(${1 - 0.12 * kout})`;
  }
  if (next && exit === "collapse") {
    // The page folds into the horizon line the next scene bends; it stays on top throughout.
    style.zIndex = 5;
    if (kout > 0) {
      transforms.push(`scaleY(${Math.max(0.002, 1 - kout)})`);
      style.transformOrigin = `50% ${lineY(st)}px`;
    }
  }
  if (transforms.length) style.transform = transforms.join(" ");
  const Scene = SCENES[V8_SCENES[index].id];
  return (
    <AbsoluteFill style={style}>
      <Scene t={t} dur={dur} index={index} g={V8_SCENE_STARTS[index] + t} />
    </AbsoluteFill>
  );
};

const Fade: React.FC = () => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{ background: "#000", opacity: Math.max(0, Math.min(1, (frame - (V8_DURATION_FRAMES - 16)) / 16)), pointerEvents: "none" }} />;
};

export const CompanyOSV8: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    {VOICEOVER ? <Audio src={VOICEOVER} /> : null}
    {MUSIC ? <Audio src={MUSIC} volume={0.6} /> : null}
    {V8_SCENES.map((scene, index) => {
      const lead = overlap(index);
      const next = index + 1 < V8_SCENES.length ? overlap(index + 1) : 0;
      return (
        <Sequence key={scene.id} from={V8_SCENE_STARTS[index] - lead} durationInFrames={V8_SCENE_FRAMES[index] + lead + next}>
          <Shell index={index} />
        </Sequence>
      );
    })}
    <Fade />
  </AbsoluteFill>
);

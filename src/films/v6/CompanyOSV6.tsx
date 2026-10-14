import React from "react";
import { AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { audioSrc, filmInput } from "../input";
import { V6_SCENES, type V6SceneId } from "./story";
import { V6_DURATION_FRAMES, V6_SCENE_FRAMES, V6_SCENE_STARTS, V6_SENTENCE_STARTS } from "./timeline";
import { v } from "./kit";
import { Agents, Ask, Close, Control, Hook, Problem, Record, Reveal, type SceneProps } from "./scenes";

/**
 * Version VI: agency-style SaaS launch video. Local Kokoro voiceover timed
 * per sentence, sound effects pinned to UI events, a soft bed underneath.
 */

const TRANSITION = 10;

const VOICEOVER = audioSrc("voiceover", "company-os-v6/voiceover.wav");
// The bed is the film's own unless the render supplies one. Music can be turned off per render.
const BED = (filmInput("v6") as { music?: boolean }).music === false ? null : audioSrc("bed", "company-os-v6/bed.wav");
const CUSTOM_LENGTH = filmInput("v6").timeline !== undefined;
const BED_LEVEL = 0.55;
const BED_FADE_OUT = 60;

/** The bundled bed is timed to the original film: under another length it loops and fades out with the picture. */
const bedVolume = (frame: number) => BED_LEVEL * (CUSTOM_LENGTH ? Math.min(1, Math.max(0, (V6_DURATION_FRAMES - frame) / BED_FADE_OUT)) : 1);

const SCENES: Record<V6SceneId, React.FC<SceneProps>> = {
  hook: Hook,
  problem: Problem,
  reveal: Reveal,
  agents: Agents,
  control: Control,
  record: Record,
  ask: Ask,
  close: Close,
};

const Shell: React.FC<{ index: number }> = ({ index }) => {
  const local = useCurrentFrame();
  const { fps } = useVideoConfig();
  const first = index === 0;
  const last = index === V6_SCENES.length - 1;
  const lead = first ? 0 : TRANSITION;
  const dur = V6_SCENE_FRAMES[index];
  const t = local - lead;
  const fadeIn = first ? 1 : v(local, 0, TRANSITION * 2);
  const fadeOut = last ? 1 : 1 - v(t, dur - TRANSITION, TRANSITION * 2);
  const vis = Math.min(fadeIn, fadeOut);
  const Scene = SCENES[V6_SCENES[index].id];
  return (
    <AbsoluteFill style={{ opacity: vis, filter: vis < 0.97 ? `blur(${(1 - vis) * 14}px)` : undefined, transform: `scale(${1 + (1 - fadeIn) * 0.05 - (1 - fadeOut) * 0.03})` }}>
      <Scene t={t} fps={fps} dur={dur} beats={V6_SENTENCE_STARTS[index]} />
    </AbsoluteFill>
  );
};

const Fade: React.FC = () => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{ background: "#f5f5f7", opacity: Math.max(0, Math.min(1, (frame - (V6_DURATION_FRAMES - 14)) / 14)), pointerEvents: "none" }} />;
};

export const CompanyOSV6: React.FC = () => (
  <AbsoluteFill style={{ background: "#f5f5f7" }}>
    {VOICEOVER ? <Audio src={VOICEOVER} /> : null}
    {BED ? <Audio src={BED} volume={CUSTOM_LENGTH ? bedVolume : BED_LEVEL} loop={CUSTOM_LENGTH} /> : null}
    {V6_SCENES.map((scene, index) => {
      const first = index === 0;
      const last = index === V6_SCENES.length - 1;
      const from = first ? 0 : V6_SCENE_STARTS[index] - TRANSITION;
      const duration = first || last ? V6_SCENE_FRAMES[index] + TRANSITION : V6_SCENE_FRAMES[index] + TRANSITION * 2;
      return (
        <Sequence key={scene.id} from={from} durationInFrames={duration}>
          <Shell index={index} />
        </Sequence>
      );
    })}
    <Fade />
  </AbsoluteFill>
);

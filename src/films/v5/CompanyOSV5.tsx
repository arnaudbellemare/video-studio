import React from "react";
import { AbsoluteFill, Audio, Sequence, useCurrentFrame } from "remotion";
import { audioSrc } from "../input";
import { useStage } from "../stage";
import { Bend, Flash, Flatten, MACROS } from "./acts";
import { BEAT } from "./kit";
import { BRAND } from "./slots";
import { ACT2, EndCard, Hero, LineCut, MacroCut, MaterialCut, OPENING_CUTS, Stream } from "./slottedActs";
import { StoryBend, StoryEndCard, StoryFlash, StoryFlatten, StoryHero, StoryLineCut, StoryMacroCut, StoryMaterialCut, StoryStream } from "./storyActs";

/**
 * Version V: fast, designed launch cut at 150 BPM (12 frames per beat).
 * Act I   — tactile materials, one serif sentence handed across cuts.
 * Act II  — the edge flattens into the work's line; nodes snap on, black/white.
 * Act III — product macros with shallow depth of field, one word each, a hero.
 * Finale  — the line bends into a horizon; wordmark.
 */

type Cut = { dur: number; render: (t: number, g: number) => React.ReactNode };

/** The 16:9 cut, or its native 9:16 recomposition (storyActs.tsx) when the frame is a story. */
const Pick: React.FC<{ wide: React.ReactNode; story: React.ReactNode }> = ({ wide, story }) => (useStage().tall ? <>{story}</> : <>{wide}</>);

const RAW: Cut[] = [
  ...OPENING_CUTS.map((_, index) => ({ dur: BEAT, render: (t: number, g: number) => <Pick wide={<MaterialCut t={t} g={g} index={index} />} story={<StoryMaterialCut t={t} g={g} index={index} />} /> })),
  { dur: BEAT * 2, render: (t, g) => <Pick wide={<Flatten t={t} g={g} />} story={<StoryFlatten t={t} g={g} />} /> },
  ...ACT2.map((frame) => ({ dur: BEAT, render: (t: number, g: number) => <Pick wide={<LineCut t={t} g={g} frame={frame} />} story={<StoryLineCut t={t} g={g} frame={frame} />} /> })),
  { dur: BEAT, render: (t, g) => <Pick wide={<Stream t={t} g={g} dark speed={40} index={0} />} story={<StoryStream t={t} g={g} dark speed={40} index={0} />} /> },
  { dur: BEAT, render: (t, g) => <Pick wide={<Stream t={t} g={g} dark={false} speed={70} index={1} />} story={<StoryStream t={t} g={g} dark={false} speed={70} index={1} />} /> },
  { dur: BEAT, render: (t, g) => <Pick wide={<Stream t={t} g={g} dark speed={110} index={2} />} story={<StoryStream t={t} g={g} dark speed={110} index={2} />} /> },
  { dur: BEAT, render: (t) => <Pick wide={<Flash t={t} />} story={<StoryFlash t={t} />} /> },
  ...MACROS.map((kind) => ({ dur: BEAT * 2, render: (t: number) => <Pick wide={<MacroCut t={t} kind={kind} />} story={<StoryMacroCut t={t} kind={kind} />} /> })),
  { dur: BEAT * 6, render: (t) => <Pick wide={<Hero t={t} />} story={<StoryHero t={t} />} /> },
  { dur: BEAT * 4, render: (t) => <Pick wide={<Bend t={t} accent={BRAND.accent} />} story={<StoryBend t={t} />} /> },
  { dur: BEAT * 10, render: (t) => <Pick wide={<EndCard t={t} />} story={<StoryEndCard t={t} />} /> },
];

const CUTS = RAW.reduce<(Cut & { from: number })[]>((list, cut) => {
  const from = list.length ? list[list.length - 1].from + list[list.length - 1].dur : 0;
  return [...list, { ...cut, from }];
}, []);

export const V5_TOTAL_FRAMES = CUTS[CUTS.length - 1].from + CUTS[CUTS.length - 1].dur;
export const V5_CUT_STARTS = CUTS.map((cut) => cut.from);

const CutFrame: React.FC<{ cut: Cut & { from: number } }> = ({ cut }) => {
  const t = useCurrentFrame();
  return <AbsoluteFill style={{ overflow: "hidden" }}>{cut.render(t, cut.from + t)}</AbsoluteFill>;
};

const FadeOut: React.FC = () => {
  const frame = useCurrentFrame();
  const out = Math.max(0, Math.min(1, (frame - (V5_TOTAL_FRAMES - 16)) / 16));
  return <AbsoluteFill style={{ background: "#000", opacity: out }} />;
};

const MUSIC = audioSrc("music", "company-os-v5/music.wav");

export const CompanyOSV5: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    {MUSIC ? <Audio src={MUSIC} /> : null}
    {CUTS.map((cut) => (
      <Sequence key={cut.from} from={cut.from} durationInFrames={cut.dur}>
        <CutFrame cut={cut} />
      </Sequence>
    ))}
    <FadeOut />
  </AbsoluteFill>
);

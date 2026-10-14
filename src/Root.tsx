import React from "react";
import { Composition } from "remotion";
import { withWatermark } from "./Watermark";
import { CompanyOSV5, V5_TOTAL_FRAMES } from "./films/v5/CompanyOSV5";
import { CompanyOSV6 } from "./films/v6/CompanyOSV6";
import { V6_DURATION_FRAMES } from "./films/v6/timeline";
import { CompanyOSV7 } from "./films/v7/CompanyOSV7";
import { V7_DURATION_FRAMES } from "./films/v7/timeline";
import { CompanyOSV8 } from "./films/v8/CompanyOSV8";
import { V8_DURATION_FRAMES } from "./films/v8/timeline";
import { CompanyOSV9 } from "./films/v9/CompanyOSV9";
import { CompanyOSV10 } from "./films/v10/CompanyOSV10";
import { V10_DURATION_FRAMES } from "./films/v10/timeline";
import { CompanyOSV11 } from "./films/v11/CompanyOSV11";
import { V11_DURATION_FRAMES } from "./films/v11/timeline";
import { CompanyOSV12 } from "./films/v12/CompanyOSV12";
import { V12_DURATION_FRAMES } from "./films/v12/timeline";
import { CompanyOSV13 } from "./films/v13/CompanyOSV13";
import { CompanyOSV20, V20_DURATION } from "./films/v20/CompanyOSV20";
import { CompanyOSV21, V21_DURATION } from "./films/v21/CompanyOSV21";
import { V13_DURATION_FRAMES } from "./films/v13/timeline";
import { CompanyOSV14 } from "./films/v14/CompanyOSV14";
import { V14_DURATION_FRAMES } from "./films/v14/timeline";
import { CompanyOSV15, V15_DURATION_FRAMES } from "./films/v15/CompanyOSV15";
import { CompanyOSV16 } from "./films/v16/CompanyOSV16";
import { V16_DURATION_FRAMES, V16_FPS } from "./films/v16/timeline";
import { CompanyOSV17, V17_DURATION_FRAMES, V17_FPS } from "./films/v17/CompanyOSV17";
import { UIMorph, UI_MORPH_DURATION, UI_MORPH_FPS, UI_MORPH_SIZE } from "./takes/ui-morph/UIMorph";
import { ChatLaunch, CHAT_LAUNCH_DURATION, CHAT_LAUNCH_FPS } from "./takes/chat-launch/ChatLaunch";
import { MomentCut, MOMENT_CUT_DURATION, MOMENT_CUT_FPS } from "./takes/moment-cut/MomentCut";
import { CommandLaunch, COMMAND_LAUNCH_DURATION, COMMAND_LAUNCH_FPS } from "./takes/command-launch/CommandLaunch";
import { InboxLaunch, INBOX_LAUNCH_DURATION, INBOX_LAUNCH_FPS } from "./takes/inbox-launch/InboxLaunch";
import { TernAgents, TERN_AGENTS_DURATION, TERN_AGENTS_FPS, TERN_AGENTS_H, TERN_AGENTS_PORTRAIT_H, TERN_AGENTS_PORTRAIT_W, TERN_AGENTS_W } from "./takes/tern-agents/TernAgents";
import { CompanyOSV18, V18_DURATION_FRAMES, V18_FPS } from "./films/v18/CompanyOSV18";
import { CompanyOSV19, V19_DURATION_FRAMES, V19_FPS } from "./films/v19/CompanyOSV19";

/**
 * One composition per template (id = template id). Durations come from the
 * render's input timeline (films/input.ts); with no input each film plays as
 * originally made.
 */
const HD = { width: 1920, height: 1080 } as const;
export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="rhythm-cut" component={withWatermark(CompanyOSV5)} durationInFrames={V5_TOTAL_FRAMES} fps={30} {...HD} />
    <Composition id="rhythm-cut-story" component={withWatermark(CompanyOSV5)} durationInFrames={V5_TOTAL_FRAMES} fps={30} width={1080} height={1920} />
    <Composition id="agency-launch" component={withWatermark(CompanyOSV6)} durationInFrames={V6_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="voice-launch" component={withWatermark(CompanyOSV7)} durationInFrames={V7_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="horizon-launch" component={withWatermark(CompanyOSV8)} durationInFrames={V8_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="horizon-launch-story" component={withWatermark(CompanyOSV8)} durationInFrames={V8_DURATION_FRAMES} fps={30} width={1080} height={1920} />
    <Composition id="studio-launch" component={withWatermark(CompanyOSV9)} durationInFrames={V7_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="voice-launch-long" component={withWatermark(CompanyOSV10)} durationInFrames={V10_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="feature-tour" component={withWatermark(CompanyOSV11)} durationInFrames={V11_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="feature-tour-story" component={withWatermark(CompanyOSV11)} durationInFrames={V11_DURATION_FRAMES} fps={30} width={1080} height={1920} />
    <Composition id="one-shot" component={withWatermark(CompanyOSV12)} durationInFrames={V12_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="one-shot-story" component={withWatermark(CompanyOSV12)} durationInFrames={V12_DURATION_FRAMES} fps={30} width={1080} height={1920} />
    <Composition id="product-tour" component={withWatermark(CompanyOSV13)} durationInFrames={V13_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="proof-film" component={withWatermark(CompanyOSV20)} durationInFrames={V20_DURATION} fps={30} {...HD} />
    <Composition id="trust-film" component={withWatermark(CompanyOSV21)} durationInFrames={V21_DURATION} fps={30} {...HD} />
    <Composition id="trust-film-ig" component={withWatermark(CompanyOSV21)} durationInFrames={V21_DURATION} fps={30} width={1080} height={1920} />
    <Composition id="human-story" component={withWatermark(CompanyOSV14)} durationInFrames={V14_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="minimal-horizon" component={withWatermark(CompanyOSV15)} durationInFrames={V15_DURATION_FRAMES} fps={30} {...HD} />
    <Composition id="voiced-explainer" component={withWatermark(CompanyOSV16)} durationInFrames={V16_DURATION_FRAMES} fps={V16_FPS} {...HD} />
    <Composition id="canvas-launch" component={withWatermark(CompanyOSV19)} durationInFrames={V19_DURATION_FRAMES} fps={V19_FPS} {...HD} />
    <Composition id="canvas-launch-x" component={withWatermark(CompanyOSV19)} durationInFrames={V19_DURATION_FRAMES} fps={V19_FPS} width={1080} height={1350} />
    <Composition id="canvas-launch-ig" component={withWatermark(CompanyOSV19)} durationInFrames={V19_DURATION_FRAMES} fps={V19_FPS} width={1080} height={1920} />
    <Composition id="keynote-launch" component={withWatermark(CompanyOSV18)} durationInFrames={V18_DURATION_FRAMES} fps={V18_FPS} {...HD} />
    <Composition id="struck-objects" component={withWatermark(CompanyOSV17)} durationInFrames={V17_DURATION_FRAMES} fps={V17_FPS} {...HD} />
    <Composition id="struck-objects-story" component={withWatermark(CompanyOSV17)} durationInFrames={V17_DURATION_FRAMES} fps={V17_FPS} width={1080} height={1920} />
    <Composition id="ui-morph-loop" component={withWatermark(UIMorph)} durationInFrames={UI_MORPH_DURATION} fps={UI_MORPH_FPS} width={UI_MORPH_SIZE} height={UI_MORPH_SIZE} />
    <Composition id="chat-launch" component={withWatermark(ChatLaunch)} durationInFrames={CHAT_LAUNCH_DURATION} fps={CHAT_LAUNCH_FPS} {...HD} />
    <Composition id="moment-cut" component={withWatermark(MomentCut)} durationInFrames={MOMENT_CUT_DURATION} fps={MOMENT_CUT_FPS} width={1080} height={1920} />
    <Composition id="command-launch" component={withWatermark(CommandLaunch)} durationInFrames={COMMAND_LAUNCH_DURATION} fps={COMMAND_LAUNCH_FPS} {...HD} />
    <Composition id="inbox-launch" component={withWatermark(InboxLaunch)} durationInFrames={INBOX_LAUNCH_DURATION} fps={INBOX_LAUNCH_FPS} {...HD} />
    <Composition id="tern-agents" component={withWatermark(TernAgents)} durationInFrames={TERN_AGENTS_DURATION} fps={TERN_AGENTS_FPS} width={TERN_AGENTS_W} height={TERN_AGENTS_H} />
    <Composition id="tern-agents-portrait" component={withWatermark(TernAgents)} durationInFrames={TERN_AGENTS_DURATION} fps={TERN_AGENTS_FPS} width={TERN_AGENTS_PORTRAIT_W} height={TERN_AGENTS_PORTRAIT_H} />
    <Composition id="inbox-launch-story" component={withWatermark(InboxLaunch)} durationInFrames={INBOX_LAUNCH_DURATION} fps={INBOX_LAUNCH_FPS} width={1080} height={1920} />
  </>
);

// The contract every template implements. Specs are plain Node modules (no
// Remotion imports): they validate customer input, say what to voice and which
// sound to synthesize, and name the composition that renders it.
import type { z } from "zod";
import type { BeatInfo, MusicPlan } from "../pipeline/music.ts";
import type { SoundJob } from "../pipeline/sound.ts";
import type { Timeline, VoiceOptions, VoiceScene } from "../pipeline/voice.ts";
import type { Words } from "../pipeline/words.ts";

export type TemplatePlan = {
  /** Narration to synthesize; null for films without a voice (fixed timeline). */
  voice: { scenes: VoiceScene[]; options: VoiceOptions } | null;
  /** Beat-driven films: where the music comes from; resolved before sound and props (see pipeline/music.ts). */
  music?: MusicPlan;
  /** Sound to synthesize once the timeline (voiced films) or beat grid (beat-driven films) is known. */
  sound: (timeline: Timeline | null, beat?: BeatInfo, words?: Words) => SoundJob[];
  /** Props for the film besides timeline, words and audio (scenes, slots); a function when they follow the beat grid. */
  props: Record<string, unknown> | ((beat?: BeatInfo) => Record<string, unknown>);
  /** Render N subframes per output frame and blend them (motion blur); the film must run at fps x N. */
  subframes?: number;
  /** Frame for the poster still (at the template's fps). */
  posterFrame: (timeline: Timeline | null, durationInFrames: number) => number;
};

export type TemplateSpec<Input = unknown> = {
  id: string;
  name: string;
  summary: string;
  /** What the film shows, scene by scene, for people and agents choosing a template. */
  /** `fields`: the input paths a scene is built from, when its notes do not name them (for the scene map and edits). */
  scenes: { id: string; shows: string; cues?: readonly string[]; fields?: readonly string[] }[];
  compositionId: string;
  /**
   * What draws the frames. "remotion" (default): the React composition `compositionId` in
   * Chrome. "fframes": native/studio-fframes (SVG frames with GPU shader layers); the plan's
   * props are that binary's props file (see pipeline/fframes.ts).
   */
  engine?: "remotion" | "fframes";
  /** The film whose data modules read this input (films/<film>/); see films/input.ts. */
  film: string;
  width: number;
  height: number;
  fps: number;
  /** Approximate length with the example input, in seconds. */
  approxSeconds: number;
  input: z.ZodType<Input>;
  /** A complete input reproducing the original film. */
  example: Input;
  plan: (input: Input) => TemplatePlan;
};

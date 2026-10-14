// Shader launch (fframes engine): a short brand spot drawn as SVG over a GPU shader
// background, on the beat of a generated or uploaded track. The logo's ring draws itself
// on, one card per point slides in, an end card holds the call to action. Rendered by
// native/studio-fframes (Rust, Skia), not Remotion: the customer picks a shader from the
// library and its colours, never shader code. The example is a fictional product.
import path from "node:path";
import { z } from "zod";
import { settings } from "../pipeline/env.ts";
import type { BeatInfo } from "../pipeline/music.ts";
import type { TemplateSpec } from "./types.ts";
import { brandInput, hex, text } from "./common.ts";

const SHADERS = ["aurora", "mesh", "rays"] as const;
const INTRO_BEATS = 8;
const OUTRO_BEATS = 10;
const FPS = 60;

const DEFAULT_CARDS = [
  { title: "Every design review, in one thread.", body: "Comments, versions and sign-off sit beside the file they are about." },
  { title: "Decisions you can find again.", body: "Each approval keeps who agreed, when, and what they saw." },
  { title: "Hand-off without the meeting.", body: "Developers get the specs, the assets and the reasons." },
];
const DEFAULT_CTA = { line: "Try Lumenfold free.", url: "lumenfold.example" };
const DEFAULT_LOOK = { shader: "aurora" as const, colors: ["#3fd6b4", "#5b6cff"] as [string, string], base: "#05060b", ink: "#ffffff", speed: 0.6, grain: 0.35 };

const Input = z.object({
  format: z.enum(["landscape", "portrait", "square"]).default("landscape").describe("landscape 1920×1080, portrait 1080×1920 (Stories, Reels, TikTok) or square 1080×1080."),
  brand: brandInput({ name: "Lumenfold", logo: "examples/shader-launch/lumenfold.svg", accent: "#8ef0d0" })
    .describe("The name under the mark on the intro; the logo inside the ring (an SVG or a transparent PNG; without one, the name's initial); the accent colours the ring, the card bars and the URL (null: the first shader colour)."),
  tagline: text(80).nullable().default("Design review that remembers.").describe("A line under the name on the intro; null for none."),
  cards: z.array(z.object({
    title: text(60).describe("The point, as a headline."),
    body: text(140).optional().describe("One supporting sentence."),
  })).min(1).max(5).default(DEFAULT_CARDS).describe("One card per point, in order."),
  cta: z.object({ line: text(60), url: text(48).nullable() }).default(DEFAULT_CTA).describe("The end card: the call to action, and a URL (null for none)."),
  look: z.object({
    shader: z.enum(SHADERS).describe("The background shader. aurora: domain-warped light bands; mesh: soft colour blobs drifting on slow orbits; rays: shafts of light fanning down from above."),
    colors: z.tuple([hex, hex]).describe("The shader's two light colours."),
    base: hex.describe("The dark the light sits on."),
    ink: hex.describe("Text colour."),
    speed: z.number().min(0).max(2).describe("How fast the shader moves; 0 freezes it."),
    grain: z.number().min(0).max(1).describe("Film grain over the shader."),
  }).default(DEFAULT_LOOK),
  cardBeats: z.number().int().min(4).max(16).default(8).describe(`Beats each card holds (the intro takes ${INTRO_BEATS}, the end card ${OUTRO_BEATS}).`),
  bpm: z.number().min(70).max(160).default(112).describe("Tempo of the generated track and of the cuts (an uploaded track's own tempo is used instead)."),
  music: z.union([
    z.object({ source: z.literal("generated") }),
    z.object({ source: z.literal("upload"), url: z.string().url().startsWith("https://").describe("A track you have the rights to; its beat grid is detected.") }),
    z.object({ source: z.literal("none") }),
  ]).default({ source: "generated" }),
  sound: z.boolean().default(true).describe("A whoosh on every cut and a chime on the end card."),
});
type ShaderLaunchInput = z.infer<typeof Input>;

type Scene = { kind: "intro" | "card" | "outro"; start: number; seconds: number; title: string; body: string | null; kicker: string | null };

/** Scene times on the beat grid: the intro, one scene per card, the end card. */
export function scenesAt(input: ShaderLaunchInput, bpm: number): Scene[] {
  const beat = 60 / bpm;
  const n = input.cards.length;
  const pad = (k: number) => String(k).padStart(2, "0");
  const scenes: Omit<Scene, "start">[] = [
    { kind: "intro", seconds: INTRO_BEATS * beat, title: input.brand.name, body: input.tagline, kicker: null },
    ...input.cards.map((card, i) => ({ kind: "card" as const, seconds: input.cardBeats * beat, title: card.title, body: card.body ?? null, kicker: `${pad(i + 1)} / ${pad(n)}` })),
    { kind: "outro", seconds: OUTRO_BEATS * beat, title: input.cta.line, body: input.cta.url, kicker: null },
  ];
  let start = 0;
  return scenes.map((scene) => {
    const placed = { ...scene, start: +start.toFixed(4), seconds: +scene.seconds.toFixed(4) };
    start = placed.start + placed.seconds;
    return placed;
  });
}

const totalBeats = (input: ShaderLaunchInput) => INTRO_BEATS + input.cards.length * input.cardBeats + OUTRO_BEATS;

export const template: TemplateSpec<ShaderLaunchInput> = {
  id: "shader-launch",
  name: "Shader launch",
  summary: "A 15–40 s brand spot drawn as SVG over a live GPU shader (aurora, mesh or rays) by the fframes engine: the logo's ring draws itself on, one card per point slides in on the beat, an end card holds the call to action. 16:9, 9:16 or 1:1 at 60 fps, music and cut sounds.",
  scenes: [
    { id: "intro", shows: "The shader fills the frame; a ring in the accent colour draws itself around the logo (brand.logo, or the name's initial) as tick marks grow around it; the name (brand.name) and tagline rise in below.", fields: ["brand", "tagline", "look"] },
    { id: "cards", shows: "One card per point (cards): a numbered kicker and an accent bar, the headline sliding up, its sentence fading in under it; each holds cardBeats beats.", fields: ["cards", "cardBeats"] },
    { id: "end", shows: "The mark and its ring above the call to action (cta.line) and the URL (cta.url) in the accent colour.", fields: ["cta", "brand"] },
  ],
  compositionId: "shader-launch",
  engine: "fframes",
  film: "fframes-shader-launch",
  width: 1920,
  height: 1080,
  fps: FPS,
  approxSeconds: Math.round(((INTRO_BEATS + DEFAULT_CARDS.length * 8 + OUTRO_BEATS) * 60) / 112),
  input: Input as unknown as z.ZodType<ShaderLaunchInput>,
  example: {
    format: "landscape",
    brand: { name: "Lumenfold", logo: "examples/shader-launch/lumenfold.svg", accent: "#8ef0d0" },
    tagline: "Design review that remembers.",
    cards: DEFAULT_CARDS,
    cta: DEFAULT_CTA,
    look: DEFAULT_LOOK,
    cardBeats: 8,
    bpm: 112,
    music: { source: "generated" },
    sound: true,
  },
  plan(input) {
    const beats = totalBeats(input);
    const bpmOf = (beat?: BeatInfo) => beat?.bpm ?? input.bpm;
    return {
      voice: null,
      music: input.music.source === "upload"
        ? { source: "upload", url: input.music.url, beats, dropBeat: INTRO_BEATS }
        : input.music.source === "none"
          ? { source: "none", bpm: input.bpm }
          : { source: "generated", bpm: input.bpm, beats, dropBeat: INTRO_BEATS, tail: 1.0 },
      sound: (_timeline, beat) => {
        const scenes = scenesAt(input, bpmOf(beat));
        const end = scenes.at(-1) as Scene;
        const events = input.sound
          ? [...scenes.slice(1).map((s) => ({ at: s.start, sound: "house-whoosh", gain: 0.35 })), { at: end.start + 0.25, sound: "house-chime", gain: 0.5 }]
          : [];
        if (!events.length && !beat?.trackPath) return [];
        const config = { duration: end.start + end.seconds, sfxDir: path.join(settings().root, "assets/sfx"), music: beat?.trackPath ? { path: beat.trackPath, offset: beat.offset, gain: 0.6 } : null, events };
        return [{ name: "soundtrack", script: "mix_take.py", args: [JSON.stringify(config)], loudnorm: { I: -14, TP: -1, LRA: 11 } }];
      },
      // The engine's props file (native/studio-fframes/src/film.rs); the watermark is added by the pipeline.
      props: (beat) => ({
        format: input.format,
        shader: { id: input.look.shader, speed: input.look.speed, grain: input.look.grain },
        palette: { base: input.look.base, a: input.look.colors[0], b: input.look.colors[1], ink: input.look.ink, accent: input.brand.accent ?? input.look.colors[0] },
        brand: input.brand.name,
        logo: input.brand.logo,
        scenes: scenesAt(input, bpmOf(beat)),
      }),
      // The intro once the ring has closed and the name is in.
      posterFrame: () => Math.round(FPS * INTRO_BEATS * (60 / input.bpm) * 0.8),
    };
  },
};

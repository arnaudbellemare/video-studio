// The plan a reel is made from, and the prompt compiler that turns one of its cast scenes into the text the
// video model gets (slop.cc's section structure). Pure: no Node-only imports, so the Node studio and the
// Cloudflare Worker share it.
import type { Aspect, RecastResolution } from "../pipeline/types.ts";

export const MAX_SCENES = 12;

/** `lipSync`: the person in the picture performs this scene's slice of the song (the prompt does not steer it). */
/**
 * `image`: the scene's own picture (its start frame, or with a cast its setting and framing).
 * `with`: cast names in this scene, kept consistent with their reference pictures. `singer`: who
 * performs the scene's slice of the song when `lipSync` (default: the first name in `with`).
 * `cut`: how long the scene plays in the reel (≤ `seconds`, the clip generated), from plan_reel.
 * `line`: the words sung while the scene plays (from the song's transcript), for prompts that act them out.
 */
export type SlopScene = { image?: string; with?: string[]; singer?: string; prompt: string; seconds: number; lipSync?: boolean; cut?: number; line?: string };
export type CastKind = "character" | "place" | "wardrobe" | "prop" | "style";
/** A named reference: the same person, place, object or look across every scene it is in. */
export type CastMember = { name: string; image: string; kind?: CastKind };
/**
 * Recasting one of the customer's videos: the same motion, camera and timing with new people (`people`, one
 * photo each, in the order they appear from left to right). `start`: where the recast part starts in the video;
 * its length is the plan's one scene's `seconds` (5–30). `sound`: the reel plays the video's own sound, or a new
 * song (mouths follow the original sound unless `lipFix` re-syncs them). `consent`: the consent version the
 * person ticked for this video on the studio page. `cuts`: where the source's shots cut inside the recast part
 * (seconds from `start`), so engines that edit it in pieces split where the video already cuts.
 */
export type RecastSpec = { video: string; start: number; people: { name: string; image: string }[]; resolution: RecastResolution; lipFix: boolean; sound: "source" | "song" | "none"; prompt: string | null; consent: string; cuts?: number[] };
export const RECAST_SECONDS = { min: 5, max: 30 } as const;
export const MAX_RECAST_PEOPLE = 4;
/**
 * `songStart`: where the reel starts in the song (plan_reel's best window); with it, every scene has a `cut`.
 * `style`: a style id from styles/ whose look block goes into every scene's prompt.
 */
export type SlopPlan = { title: string; aspect: Aspect; song: string | null; scenes: SlopScene[]; cast?: CastMember[]; songStart?: number; bpm?: number; recast?: RecastSpec; style?: string; /** Set by the studio when `style` is "taste": the owner's confirmed look, frozen at the quote. */ tasteLook?: string };

/** References a scene may send: the first five are free on the reference model, so a scene never pays for more. */
export const MAX_SCENE_REFERENCES = 5;
/** slop.cc's route limit for one compiled prompt; optional cues are dropped before anything else would be cut. */
export const PROMPT_LIMIT = 7000;

/**
 * Where a scene sits and what it hears. `audio`: "sung" (its slice of the song, performed by the singer), "spoken"
 * (a slice of a voice, said to camera by the speaker: talking avatars), "bed" (the slice with the voice filtered out,
 * so motion follows the beat with nobody singing) or null (no audio sent).
 */
export type SceneContext = { index: number; count: number; songFrom: number | null; plays: number; audio: "sung" | "spoken" | "bed" | null; cues: string | null; look?: string | null };

const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${(t % 60).toFixed(3).padStart(6, "0")}`;

/**
 * The prompt for a scene with a cast, compiled the way slop.cc compiles theirs for Hailuo 3 (client bundle,
 * claudedocs/slopcannon-bundle-notes.md §1): labelled blocks for the scene's place in the song and the locked
 * frame; who each reference image is, with an identity-retention rule; the scene's own direction (and a one-off
 * change for this take); then the text, mouth and music rules, and per-word cues when someone sings. Optional cues
 * are dropped to stay under PROMPT_LIMIT; the direction itself is never cut.
 */
export function castPrompt(plan: SlopPlan, scene: SlopScene, change: string | null, ctx: SceneContext): string {
  const cast = new Map((plan.cast ?? []).map((c) => [c.name.toLowerCase(), c]));
  const names = scene.with ?? [];
  const singer = scene.singer ?? names[0];
  const orientation = plan.aspect === "9:16" ? "vertical" : plan.aspect === "16:9" ? "horizontal" : "square";
  const scope = [
    `Scene ${ctx.index + 1} of ${ctx.count}${ctx.songFrom === null ? "" : `, song ${clock(ctx.songFrom)}-${clock(ctx.songFrom + ctx.plays)}`}.`,
    `Output frame ${plan.aspect} (${orientation}); this outranks any orientation words below.`,
  ].join(" ");
  const who = names.map((name, k) => {
    const member = cast.get(name.toLowerCase());
    const kind = member?.kind ?? "character";
    if (kind === "style") return `Image ${k + 1} is a style reference only: match its palette, lighting and texture, never its people.`;
    if (kind === "place") return `Image ${k + 1} is the place ${name}; keep it recognisably the same.`;
    if (kind === "wardrobe") return `Image ${k + 1} is ${name}, clothing; dress whoever wears it in exactly this, same cut, colours and details.`;
    if (kind === "prop") return `Image ${k + 1} is ${name}, an object; keep it identical wherever it appears.`;
    return `Image ${k + 1} is ${name}, the character shown in reference image ${k + 1}; preserve that exact identity whenever ${name} appears.`;
  });
  if (scene.image) who.push(`Image ${names.length + 1} sets the setting and framing of this shot.`);
  const characters = names.filter((n) => (cast.get(n.toLowerCase())?.kind ?? "character") === "character");
  if (characters.length) who.push("Copy each named identity exactly from its image: same face, colours, proportions and outfit; no face drift, no duplicate characters, no extra limbs. Create only the characters named here.");
  const direction = [scene.prompt, change ? `Change for this take: ${change}` : null].filter(Boolean).join("\n");
  const rules = ["Never render captions, lyrics, signs, logos or any on-screen text."];
  if (ctx.audio === "sung") rules.push(`${singer} is the only performer: ${singer} visibly sings Audio 1, lips and jaw articulating every word in time with it. Every other mouth stays closed or resting unless it is explicitly given a line.`);
  else if (ctx.audio === "spoken") rules.push(`${singer} is the only speaker: ${singer} says Audio 1 naturally, talking to the camera, lips and jaw articulating every word in time with it, with natural head movement and expressions. Not singing. Every other mouth stays closed or resting.`);
  else rules.push("Nobody sings, speaks or lip-syncs in this shot: keep every visible mouth naturally closed or resting. Bodies and the camera may still move with the music.");
  if (ctx.audio === "spoken") rules.push("Audio 1 is the speaker's voice and the timing reference for this shot; add no music.");
  else if (ctx.audio) rules.push(`Audio 1 is the only music and timing reference for this shot: follow its beat, energy${ctx.audio === "sung" ? " and vocal entrances" : ""}; never add or change music.`);
  const blocks = [scope, `Who is who:\n${who.join("\n")}`, ...(ctx.look ? [`Look (the reel's style, for every shot):\n${ctx.look}`] : []), `Scene:\n${direction}`, `Rules:\n${rules.join("\n")}`];
  const withCues = ctx.audio === "sung" && ctx.cues ? [...blocks, `Vocal cues:\n${ctx.cues}`].join("\n\n") : null;
  return withCues && withCues.length <= PROMPT_LIMIT ? withCues : blocks.join("\n\n");
}

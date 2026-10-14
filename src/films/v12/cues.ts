import { V12_SCENES } from "./story";
import { V12_SCENE_STARTS } from "./timeline";
import { wordAt } from "./kit";

/** Cue timing shared by the 16:9 film (CompanyOSV12.tsx) and its 9:16 recomposition (tall.tsx). */

export const S = V12_SCENE_STARTS;
export const ID = Object.fromEntries(V12_SCENES.map((scene, index) => [scene.id, index])) as Record<(typeof V12_SCENES)[number]["id"], number>;
/** Absolute frame at which a word in a scene is spoken (estimated inside the measured sentence). */
export const at = (scene: keyof typeof ID, word: string) => S[ID[scene]] + wordAt(ID[scene], word);
export const sceneAt = (frame: number) => {
  let index = 0;
  for (let i = 0; i < S.length; i += 1) if (frame >= S[i]) index = i;
  return index;
};
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const ease = (k: number) => (k < 0.5 ? 8 * k ** 4 : 1 - (-2 * k + 2) ** 4 / 2);
export const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export const TURN = S[ID.turn];

export type Pose = { x: number; y: number; s: number; o: number; b: number };

/** Every beat follows the narration's timeline; one that would land at or before the previous beat lands a frame after it. */
export function keysOf(beats: [number, Pose][]): [number, Pose][] {
  const keys: [number, Pose][] = [];
  for (const [frame, pose] of beats) keys.push([Math.max(frame, (keys.length ? keys[keys.length - 1][0] : -1) + 1), pose]);
  return keys;
}
export function poseIn(keys: [number, Pose][], frame: number): Pose {
  let i = 0;
  while (i < keys.length - 2 && frame >= keys[i + 1][0]) i += 1;
  const [f0, a] = keys[i];
  const [f1, b] = keys[i + 1];
  const k = ease(clamp01((frame - f0) / Math.max(1, f1 - f0)));
  const mix = (p: number, q: number) => p + (q - p) * k;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), s: mix(a.s, b.s), o: mix(a.o, b.o), b: mix(a.b, b.b) };
}

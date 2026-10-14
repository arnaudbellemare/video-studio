import { filmInput } from "../input";
import { V6_DEFAULT_SCENES } from "./defaults";

type Scene = (typeof V6_DEFAULT_SCENES)[number];
type SceneInput = { sentences?: string[]; statement?: string };

/**
 * V6 launch script, structured like an agency SaaS launch video:
 * hook, problem, reveal, features, close. Each sentence is voiced separately
 * so the picture keys off exact speech timings. The render's narration and
 * statements replace the originals scene by scene.
 */
export const V6_SCENES = V6_DEFAULT_SCENES.map((scene, i) => {
  const given = (filmInput("v6").scenes?.[i] ?? {}) as SceneInput;
  return {
    ...scene,
    sentences: given.sentences ?? scene.sentences,
    ...("statement" in scene ? { statement: given.statement ?? scene.statement } : {}),
  };
}) as unknown as readonly Scene[];

export type V6SceneId = Scene["id"];

/** The on-screen statement of a scene that shows one. */
export function statementOf(id: V6SceneId): string {
  const scene = V6_SCENES.find((candidate) => candidate.id === id) as { statement?: string } | undefined;
  return scene?.statement ?? "";
}

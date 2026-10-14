// The scene map of a finished render, the edits that change it, and the review that says
// what should change. Shared by the AI tools (get_scenes, update_render, review_render)
// and the visual scene board.
import type { TemplateSpec } from "../templates/types.ts";

export type Manifest = {
  template: string;
  input: unknown;
  inputProps?: {
    timeline?: { fps: number; sceneStarts: number[]; sceneFrames: number[]; durationInFrames: number };
    take?: { bpm?: number };
    scenes?: { sentences?: string[] }[];
  };
  fps: number;
  seconds: number;
};

export type MediaField = { path: string; value: string; example: boolean };
export type Scene = {
  index: number;
  id: string;
  start: number;
  end: number;
  shows: string;
  /** What the voice says in this scene (voiced films). */
  narration: string[];
  /** Input paths this scene is built from (edit these to change it). */
  fields: string[];
  /** Pictures and clips in this scene's fields. */
  media: MediaField[];
  /** The text in this scene's fields, by path (narration included). */
  texts: { path: string; value: string }[];
};

const MEDIA_VALUE = /^(https:\/\/\S+|media:med_[0-9a-f]{16}|[\w\-./]+\.(png|jpe?g|webp|gif|svg|mp4|webm|mov|mp3|wav|m4a))$/i;

/** Reads `a.b[2].c` (or `a.b.2.c`) from an object; undefined when any step is missing. */
export function readPath(value: unknown, path: string): unknown {
  let current = value;
  for (const part of splitPath(path)) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function splitPath(path: string): string[] {
  return path.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
}

export type Change = { path: string; value: unknown };

/**
 * A copy of `input` with each change applied (objects and arrays are created as needed).
 * Only plain data paths are allowed: no prototype keys, and at most 12 levels deep.
 */
export function applyChanges(input: unknown, changes: Change[]): unknown {
  const root = structuredClone(input ?? {}) as Record<string, unknown>;
  for (const { path, value } of changes) {
    const parts = splitPath(path);
    if (!parts.length || parts.length > 12 || parts.some((p) => p === "__proto__" || p === "prototype" || p === "constructor")) throw new Error(`invalid path "${path}"`);
    let node: Record<string, unknown> = root;
    parts.forEach((part, i) => {
      if (i === parts.length - 1) {
        node[part] = value;
        return;
      }
      const next = node[part];
      if (next === null || typeof next !== "object") node[part] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      node = node[part] as Record<string, unknown>;
    });
  }
  return root;
}

/** Every picture, clip or track in the input, with its path. */
export function mediaFields(input: unknown, example: unknown): MediaField[] {
  const found: MediaField[] = [];
  const walk = (value: unknown, path: string) => {
    if (typeof value === "string") {
      if (MEDIA_VALUE.test(value)) found.push({ path, value, example: readPath(example, path) === value });
      return;
    }
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k);
  };
  walk(input, "");
  return found;
}

/**
 * When each scene plays. Voiced films carry their measured timeline; beat films say it in
 * their scene notes ("Beats 12-16", "Beat 16") at the render's tempo; otherwise the film
 * is split evenly across its scenes.
 */
export function sceneWindows(spec: TemplateSpec<any>, manifest: Manifest): { id: string; start: number; end: number }[] {
  const scenes = spec.scenes;
  const timeline = manifest.inputProps?.timeline;
  if (timeline && timeline.sceneStarts.length === scenes.length) {
    return scenes.map((scene, i) => ({ id: scene.id, start: timeline.sceneStarts[i] / timeline.fps, end: (timeline.sceneStarts[i] + timeline.sceneFrames[i]) / timeline.fps }));
  }
  const bpm = manifest.inputProps?.take?.bpm;
  const beatStart = (shows: string) => {
    const m = /Beats?\s+([\d.]+)/i.exec(shows);
    return m ? Number(m[1]) : null;
  };
  if (bpm && scenes.every((s) => beatStart(s.shows) !== null)) {
    const starts = scenes.map((s) => (beatStart(s.shows) as number) * (60 / bpm));
    return scenes.map((scene, i) => ({ id: scene.id, start: starts[i], end: i + 1 < scenes.length ? starts[i + 1] : manifest.seconds }));
  }
  const step = manifest.seconds / Math.max(1, scenes.length);
  return scenes.map((scene, i) => ({ id: scene.id, start: i * step, end: (i + 1) * step }));
}

/**
 * The input paths behind a scene: the ones its notes name (slots.request, shots.home...),
 * its own narration (scenes.<id>), and any declared on the template scene.
 */
export function sceneFields(spec: TemplateSpec<any>, sceneId: string, input: unknown): string[] {
  const scene = spec.scenes.find((s) => s.id === sceneId);
  if (!scene) return [];
  const fields = new Set<string>(scene.fields ?? []);
  for (const m of scene.shows.matchAll(/\b((?:slots|scenes|shots|brand|input)\.[A-Za-z0-9_.[\]]+[A-Za-z0-9_\]])/g)) fields.add(m[1].replace(/^input\./, ""));
  if (readPath(input, `scenes.${sceneId}`) !== undefined || readPath(spec.example, `scenes.${sceneId}`) !== undefined) fields.add(`scenes.${sceneId}`);
  return [...fields];
}

/** The scene map of a render. */
export function sceneMap(spec: TemplateSpec<any>, manifest: Manifest): Scene[] {
  const input = manifest.input;
  const media = mediaFields(input, spec.example);
  return sceneWindows(spec, manifest).map((window, index) => {
    const scene = spec.scenes[index];
    const fields = sceneFields(spec, scene.id, input);
    const narration = (readPath(input, `scenes.${scene.id}.sentences`) as string[] | undefined) ?? manifest.inputProps?.scenes?.[index]?.sentences ?? [];
    return {
      index,
      id: scene.id,
      start: +window.start.toFixed(2),
      end: +window.end.toFixed(2),
      shows: scene.shows,
      narration,
      fields,
      media: media.filter((m) => fields.some((f) => m.path === f || m.path.startsWith(`${f}.`) || m.path.startsWith(`${f}[`))),
      texts: sceneTexts(input, fields),
    };
  });
}

/** The text a scene is built from (every string under its fields that is not a picture), for editors. */
export function sceneTexts(input: unknown, fields: string[], limit = 40): { path: string; value: string }[] {
  const out: { path: string; value: string }[] = [];
  const walk = (value: unknown, path: string) => {
    if (out.length >= limit) return;
    if (typeof value === "string") {
      if (!MEDIA_VALUE.test(value) && !/^#[0-9a-f]{6}$/i.test(value)) out.push({ path, value });
      return;
    }
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`);
  };
  for (const field of fields) walk(readPath(input, field), field);
  return out;
}

export type Suggestion = {
  kind: "example-media" | "example-copy" | "loudness" | "glitch" | "music";
  severity: "fix" | "check" | "idea";
  message: string;
  /** Scene the suggestion is about, when it has one. */
  scene?: string;
  /** The input path to change. */
  path?: string;
};

/** Where a moment falls: the scene playing at `seconds`. */
export const sceneAt = (scenes: Scene[], seconds: number) => scenes.find((s) => seconds >= s.start && seconds < s.end)?.id;

/**
 * What should change, from the render's input alone: pictures and names still from the
 * template's example (the film is about the example product until they change), and the
 * music source. Measurements (loudness, glitches) are added by the caller.
 */
export function reviewInput(spec: TemplateSpec<any>, manifest: Manifest, scenes: Scene[]): Suggestion[] {
  const input = manifest.input;
  const out: Suggestion[] = [];
  for (const m of mediaFields(input, spec.example).filter((f) => f.example && !/\.(mp3|wav|m4a)$/i.test(f.value))) {
    const scene = scenes.find((s) => s.media.some((x) => x.path === m.path))?.id;
    out.push({ kind: "example-media", severity: "fix", path: m.path, scene, message: `${m.path} still shows the template's example picture (${m.value}). Replace it with your own: import_media, then update_render with this path.` });
  }
  const named = (value: unknown, path: string) => {
    if (typeof value === "string") {
      if (/(^|\.)(name|brand|product|title|wordmark)$/i.test(path) && value.length > 1 && readPath(spec.example, path) === value) out.push({ kind: "example-copy", severity: "fix", path, message: `${path} is still the example's "${value}".` });
      return;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) for (const [k, v] of Object.entries(value)) named(v, path ? `${path}.${k}` : k);
  };
  named(input, "");
  const music = readPath(input, "music") as { source?: string } | boolean | undefined;
  if (music === undefined || music === true || (typeof music === "object" && music?.source === "generated")) {
    out.push({ kind: "music", severity: "idea", message: "The music is generated to fit the cut. To use your own song, import_media the MP3 and fit_music (or open_in_takeframe with music) — its drop will be placed on the payoff." });
  }
  return out;
}

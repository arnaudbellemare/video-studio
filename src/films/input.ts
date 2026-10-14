import { getInputProps, staticFile } from "remotion";

/**
 * Render input shared by every film. Remotion exposes a render's input props
 * before the bundle's modules run, so a film's story, timeline and words modules
 * read their values here at module level (filmInput) and fall back to the original film
 * (Remotion Studio, or a render with no input, shows the original).
 */
export type FilmTimeline = {
  fps: number;
  sceneFrames: number[];
  sceneStarts: number[];
  sentenceStarts: number[][];
  sentenceEnds: number[][];
  durationInFrames: number;
};
export type FilmWord = { text: string; at: number };
export type FilmInput = {
  /** Which film's data this render carries (films import each other's modules). */
  film?: string;
  scenes?: unknown[];
  timeline?: FilmTimeline;
  words?: FilmWord[][][];
  slots?: Record<string, unknown>;
  /** Audio URLs by name; null means none (e.g. music turned off). */
  audio?: Record<string, string | null>;
};

const RAW: FilmInput = (getInputProps() ?? {}) as FilmInput;

/** This render's input when it is for `film`, otherwise empty (the film's originals). */
export function filmInput(film: string): FilmInput {
  return RAW.film === film ? RAW : {};
}

/** The input's value for `key` when present, otherwise the film's original. */
export function fromInput<T>(value: unknown, fallback: T): T {
  return value === undefined || value === null ? fallback : (value as T);
}

/** An audio file supplied with the render (a URL), none, or the film's bundled original. */
export function audioSrc(name: string, bundled: string): string | null {
  if (RAW.audio && name in RAW.audio) return RAW.audio[name] ?? null;
  return staticFile(bundled);
}

/** Film copy (names, amounts, labels) merged over the film's originals, key by key. */
export function slots<T extends Record<string, unknown>>(film: string, defaults: T): T {
  const given = filmInput(film).slots ?? {};
  const merged = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    if (given[key as string] !== undefined) merged[key] = given[key as string] as T[keyof T];
  }
  return merged;
}

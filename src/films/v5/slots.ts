import { filmInput, slots } from "../input";
import { V5_DEFAULT_BRAND, V5_DEFAULT_SLOTS, type V5Slots } from "./defaults";

type Fields = Record<string, unknown>;
const merge = <T extends Fields>(defaults: T, given: unknown): T => ({ ...defaults, ...((given ?? {}) as Partial<T>) });
const given = filmInput("v5").slots ?? {};
const macros = (given.macros ?? {}) as Record<string, unknown>;

/** This render's brand: name, logo file (null: the name as a wordmark) and accent colour (null: the film's own palette). */
export const BRAND = { ...V5_DEFAULT_BRAND, ...(((filmInput("v5") as { brand?: Partial<typeof V5_DEFAULT_BRAND> }).brand) ?? {}) };

/** On-screen copy for this render. A macro or the hero given by name replaces its fields one by one. */
export const S = {
  ...slots("v5", V5_DEFAULT_SLOTS),
  brand: BRAND.name,
  macros: Object.fromEntries(Object.entries(V5_DEFAULT_SLOTS.macros).map(([kind, copy]) => [kind, merge(copy, macros[kind])])) as unknown as V5Slots["macros"],
  hero: merge(V5_DEFAULT_SLOTS.hero, given.hero) as V5Slots["hero"],
};

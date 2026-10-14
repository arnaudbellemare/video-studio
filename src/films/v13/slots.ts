import { filmInput, slots } from "../input";
import { V13_DEFAULT_SHOTS, V13_DEFAULT_SLOTS, type V13ShotName, type V13Shots, type V13View } from "./defaults";

/** On-screen copy for this render. */
export const S = slots("v13", V13_DEFAULT_SLOTS);

type ShotInput = { image?: string; views?: V13View[] };
const given = (filmInput("v13").slots?.shots ?? {}) as Partial<Record<V13ShotName, ShotInput>>;

/** The product screens for this render: each shot's image (a bundled path or a URL) and camera views. */
export const V13_SHOTS = Object.fromEntries(
  (Object.keys(V13_DEFAULT_SHOTS) as V13ShotName[]).map((name) => [name, { image: given[name]?.image ?? V13_DEFAULT_SHOTS[name].image, views: given[name]?.views ?? V13_DEFAULT_SHOTS[name].views }]),
) as V13Shots;

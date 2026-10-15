// Types and constants shared by the Node studio, the browser and the Cloudflare Worker. No imports.

export type Aspect = "9:16" | "16:9" | "1:1";
export const ASPECTS: readonly Aspect[] = ["9:16", "16:9", "1:1"];

export type RecastResolution = "768P" | "1080P";
export const RECAST_RESOLUTIONS: readonly RecastResolution[] = ["768P", "1080P"];

/**
 * What the provider charges, in US dollars per second of video at its configured resolution (`referenceImage`:
 * per reference picture; `recast`: per second of recast video at each resolution; `lipFix`: per second re-synced).
 */
export type VideoPrices = { clip: number; lipSync?: number; reference?: number; referenceImage?: number; recast?: Record<RecastResolution, number>; lipFix?: number };

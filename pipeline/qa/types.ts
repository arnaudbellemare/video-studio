// QA gates: each check a finished reel must pass, as data. A gate either passes or fails with a reason; a gate
// that cannot run (missing tool, missing input, empty review) fails too, never "skips" (after Claudia's review
// rules, MIT, see THIRD_PARTY_NOTICES.md). Shared by the Node studio and the Worker, so no Node APIs here.

export type GateId = "cuts_on_beat" | "words_on_screen" | "lipsync" | "flash" | "master_tags" | "colour_tags"
  | "safety_scan" | "review_present" | "spend_truth";

export type Offender = { t?: number; scene?: number; take?: number; note: string };

export type GateResult = {
  id: GateId;
  status: "pass" | "fail";
  /** Why it failed; null only on a pass. */
  reason: string | null;
  metrics: Record<string, number | string | boolean>;
  offenders: Offender[];
  ranAt: string;
  version: string;
};

export type QaReport = { jobId: string; revision: number; gates: GateResult[]; pass: boolean; createdAt: string };

export type ColourTarget = { primaries: string; transfer: string; matrix: string; range: string };

/** Thresholds. Flash numbers follow Claudia's photosensitivity check; the colour target is configurable. */
export const QA = {
  cutToleranceS: 0.03,
  maxFlashesPerS: 3,
  /** A transition: at least this share of the picture changes ... */
  flashArea: 0.25,
  /** ... by at least this much luminance (0-1) ... */
  flashDelta: 0.1,
  /** ... and the darker side of the change is below this luminance. */
  flashDarkSide: 0.8,
  fpsTolerance: 0,
  colour: { primaries: "bt709", transfer: "bt709", matrix: "bt709", range: "tv" } satisfies ColourTarget,
} as const;

export const QA_VERSION = "qa-1";

export function pass(id: GateId, metrics: GateResult["metrics"] = {}, offenders: Offender[] = []): GateResult {
  return { id, status: "pass", reason: null, metrics, offenders, ranAt: new Date().toISOString(), version: QA_VERSION };
}

/** A failing gate; the reason is required (an empty one is replaced, so a fail always says why). */
export function fail(id: GateId, reason: string, metrics: GateResult["metrics"] = {}, offenders: Offender[] = []): GateResult {
  return { id, status: "fail", reason: reason.trim() || "the gate failed without a reason", metrics, offenders, ranAt: new Date().toISOString(), version: QA_VERSION };
}

/** A report passes only when it has gates and every one of them passed. */
export function report(jobId: string, revision: number, gates: GateResult[]): QaReport {
  return { jobId, revision, gates, pass: gates.length > 0 && gates.every((g) => g.status === "pass"), createdAt: new Date().toISOString() };
}

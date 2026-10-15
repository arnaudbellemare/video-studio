// What to do when a video model refuses a take. Shared by the Node studio and the Worker; pure.
//
// The rules, after Claudia's moderation policy (MIT, see THIRD_PARTY_NOTICES.md):
//   1. Never alter an image to get it past a filter (no grading, blurring, cropping, noise or resizing to slip it
//      through), and no automatic "retry ladder" that does so. This module has no image step, and a recorded attempt
//      whose image differs from the original is refused unless the person chose a new image themselves.
//   2. The same unaltered image may go to another provider, if one is configured and allowed.
//   3. A different original image is the person's choice: the ladder stops and asks.
//   4. The prompt may be reworded keeping the beat (same line, same action), never to smuggle the refused content.
//   5. A declined take is never a lasting charge.
//   6. Never work around a safety control. Each step runs at most once and every attempt is logged.

export type DeclineKind = "image_face" | "text" | "audio_copyright" | "audio_sensitive" | "moderated" | "silent" | "unknown";
export type LadderStep = "reword" | "alt_provider_same_image" | "ask_for_other_image" | "cutaway";
export const LADDER_STEPS: readonly LadderStep[] = ["reword", "alt_provider_same_image", "ask_for_other_image", "cutaway"];

export type LadderAttempt = {
  step: LadderStep;
  take: number;
  declineKind: DeclineKind;
  prompt: string | null;
  provider: string;
  imageSha256: string | null;
  outcome: "declined" | "failed" | "succeeded" | "needs_user";
  at: string;
};

/**
 * Reads a provider's refusal text. Known strings first (OpenRouter/Seedance codes from Claudia's provider table,
 * and the refusals seen from Hailuo and FLUX through OpenRouter on this project); anything else is "unknown" and is
 * handled as an ordinary failure. Hailuo's own strings must keep being collected before this is fully trusted.
 */
export function classifyDecline(error: string | null | undefined): DeclineKind {
  const e = (error ?? "").trim();
  if (!e) return "unknown";
  if (/InputImageSensitiveContentDetected|PrivacyInformation|real (?:person|people)|public figure|likeness|\bfaces?\b.*(?:detected|not allowed)/i.test(e)) return "image_face";
  if (/InputTextSensitiveContentDetected|prompt (?:was )?(?:flagged|rejected)|text (?:moderation|was flagged)/i.test(e)) return "text";
  if (/copyright(?:ed)? (?:audio|music|song)|audio (?:copyright|rights)|(?:music|audio).{0,40}copyright/i.test(e)) return "audio_copyright";
  if (/InputAudioSensitiveContentDetected|audio (?:was )?(?:flagged|sensitive)/i.test(e)) return "audio_sensitive";
  if (/Request Moderated|moderat(?:ed|ion)|content[ _-]?policy|safety (?:system|filter)|nsfw|Hateful Content|sexual content/i.test(e)) return "moderated";
  if (/no audio|silent (?:clip|output)|audio (?:is )?missing/i.test(e)) return "silent";
  return "unknown";
}

/** A decline is a refusal by a filter (refunded, offered recovery); "unknown" is an ordinary failure. */
export const isDecline = (kind: DeclineKind) => kind !== "unknown";

export type LadderState = {
  kind: DeclineKind;
  /** The scene sings (a cutaway keeps the beat with the mouth out of shot). */
  sung: boolean;
  /** Steps already tried on this scene, in order. */
  tried: readonly LadderStep[];
  /** A second provider is configured and allowed for the account. */
  altProvider: boolean;
};

/** The steps that fit a kind of refusal, in the order they are offered. */
function stepsFor(kind: DeclineKind, sung: boolean): LadderStep[] {
  switch (kind) {
    case "text": return ["reword", "alt_provider_same_image", ...(sung ? ["cutaway" as const] : [])];
    case "image_face": return ["alt_provider_same_image", "ask_for_other_image", ...(sung ? ["cutaway" as const] : [])];
    case "audio_copyright":
    case "audio_sensitive": return ["reword", "alt_provider_same_image", ...(sung ? ["cutaway" as const] : [])];
    case "moderated": return ["reword", "alt_provider_same_image", "ask_for_other_image", ...(sung ? ["cutaway" as const] : [])];
    case "silent": return sung ? ["reword", "cutaway"] : ["reword"];
    case "unknown": return [];
  }
}

/** The next allowed step, or null when the ladder is spent (then the scene stays refunded and the person decides). */
export function nextStep(state: LadderState): LadderStep | null {
  for (const step of stepsFor(state.kind, state.sung)) {
    if (state.tried.includes(step)) continue;
    if (step === "alt_provider_same_image" && !state.altProvider) continue;
    return step;
  }
  return null;
}

/** Whether a step may run without asking: only a reword, and only when the account allows it (STUDIO_LADDER_AUTO). */
export function runsAutomatically(step: LadderStep, auto: "reword" | "none"): boolean {
  return step === "reword" && auto === "reword";
}

/**
 * Appends an attempt to a scene's ladder, enforcing the rules: a step runs at most once, and the image may only
 * change when the person chose another image themselves (`ask_for_other_image`).
 */
export function recordAttempt(ladder: readonly LadderAttempt[], attempt: LadderAttempt, originalImageSha256: string | null): LadderAttempt[] {
  if (ladder.some((a) => a.step === attempt.step)) throw new Error(`the ${attempt.step} step already ran for this scene`);
  if (!LADDER_STEPS.includes(attempt.step)) throw new Error(`${attempt.step} is not an allowed recovery step`);
  if (attempt.step !== "ask_for_other_image" && attempt.imageSha256 !== originalImageSha256) {
    throw new Error("a recovery step may not change the image: never alter an image to get it past a filter");
  }
  return [...ladder, attempt];
}

/** The change a cutaway take asks for: the same moment and beat with the singer's mouth out of shot. */
export const CUTAWAY_CHANGE = "Keep the singer's mouth out of shot: show their hands, a wide shot of the place, or them from behind. Same action, same moment, same beat; nobody's mouth is visible.";

/**
 * The instruction for rewording a refused prompt. It keeps the scene's meaning and beat and may only clear up
 * wording a filter could misread; it must refuse rather than disguise content that is actually not allowed.
 */
export const REWORD_SYSTEM = [
  "A video model's safety filter refused a scene prompt for a music video. Rewrite the prompt so it describes the same scene, the same action and the same moment in the song, in plain, neutral words.",
  "Only remove wording that a filter could misread (ambiguous slang, violent-sounding idioms, body words that are not needed). Do not add euphemisms, misspellings, foreign words, coded language or any trick to get past a filter.",
  "If the scene itself is something a safety filter should refuse (sexual content, real people without consent, minors, hate, graphic violence), answer exactly REFUSE.",
  "Answer with the rewritten prompt only, at most 600 characters.",
].join("\n");

/** The reworded prompt from a model's answer, or null when it refused or said nothing usable. */
export function parseReword(answer: string | null | undefined, original: string): string | null {
  const text = (answer ?? "").trim().replace(/^["'`]+|["'`]+$/g, "").trim();
  if (!text || /^REFUSE\b/i.test(text) || text.length > 600) return null;
  return text.toLowerCase() === original.trim().toLowerCase() ? null : text;
}

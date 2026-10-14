// Input pieces shared by templates.
import { z } from "zod";

/** English voices: Paradee (af_heart) and Kokoro (a = American, b = British). */
export const VOICES = [
  "paradee",
  "af_heart", "af_bella", "af_nicole", "af_sarah", "af_nova", "af_sky", "af_river", "af_jessica", "af_kore", "af_alloy", "af_aoede",
  "am_michael", "am_adam", "am_eric", "am_liam", "am_onyx", "am_echo", "am_puck", "am_fenrir",
  "bf_emma", "bf_isabella", "bf_alice", "bf_lily", "bm_george", "bm_lewis", "bm_daniel", "bm_fable",
] as const;

/** A customer recording: an https URL (or, when STUDIO_ALLOW_FILE_URLS=1 for local tools, a file:// URL). */
export const recordingUrl = z.string().url().refine((v) => v.startsWith("https://") || (process.env.STUDIO_ALLOW_FILE_URLS === "1" && v.startsWith("file://")), "an https URL of the recording");

export const voiceInput = (voice: (typeof VOICES)[number], speed: number) =>
  z.object({
    voice: z.enum(VOICES).default(voice).describe("Select paradee for lightweight local English af_heart narration, or a Kokoro voice id; a* American, b* British, *f female, *m male. Clearest for launch films: af_heart, af_bella, am_michael, am_fenrir, bf_emma. Avoid af_nicole for narration: it is a soft whispering (headphone/ASMR) voice."),
    speed: z.number().min(0.75).max(1.25).default(speed).describe("Speaking rate; 1 is natural."),
    recording: recordingUrl.optional().describe("Your own voiceover instead of the synthetic voice: one recording of the whole script (get_script), read in order. Scenes and every word are timed to it."),
  }).default({ voice, speed });

/** A short on-screen string; the limit keeps the film's layout intact. */
export const text = (max: number) => z.string().min(1).max(max);

/** One voiced scene: its sentences, caption highlight words, and animation cue words. */
export const sceneInput = (maxSentences: number, cues: number) =>
  z.object({
    sentences: z.array(z.string().min(2).max(220)).min(1).max(maxSentences).describe("Narration, one string per sentence."),
    keys: z.array(z.string().min(1).max(24)).max(8).optional().describe("Words highlighted in the caption (lowercase, as spoken)."),
    anchors: z.array(z.string().min(1).max(24)).max(cues).optional().describe("Cue words, in the scene's cue order: each animation starts when its word is spoken."),
  });

/** A colour like #2f6bff. */
export const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a colour like #2f6bff");

/**
 * An image or video the customer supplies: an https URL (downloaded safely by the
 * server before rendering; keep it under a media key such as logo, image, screenshot,
 * shot, clip or video) or a path to a file bundled with the studio's examples.
 */
export const mediaUrl = z.string().refine(
  (v) => /^https:\/\/\S+$/.test(v) || /^media:med_[0-9a-f]{16}$/.test(v) || /^(brand|examples|takes)\/[a-z0-9_\-/.]+\.(png|jpe?g|webp|gif|svg|mp4|webm|mov)$/i.test(v),
  "an https URL of an image or video (PNG, JPEG, WebP, GIF, SVG, MP4, WebM, MOV), or media:<id> from the media library (capture_app, import_media)",
);

/** The customer's brand, shared by every generic template. */
export const brandInput = (defaults: { name: string; logo: string | null; accent: string | null }) =>
  z.object({
    name: text(28).default(defaults.name).describe("Product or company name (the wordmark when there is no logo)."),
    logo: mediaUrl.nullable().default(defaults.logo).describe("Logo image (transparent PNG or SVG works best); null shows the name as a wordmark."),
    accent: hex.nullable().default(defaults.accent).describe("One accent colour for highlights; null keeps the template's own palette."),
  }).default(defaults);

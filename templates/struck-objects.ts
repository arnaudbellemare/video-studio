// Struck objects (film V17): every product feature is a physical object drawn in
// stacked contour lines on near-black. A dot strikes it, it flushes warm, and one
// synthesized struck sound plays; a caption names the action, as a code-style call
// (prefix.fn(arg)) or as plain text. Ends on the brand: a struck wordmark, or the
// customer's logo with the dot hopping over it, one marimba note per letter of the
// name. No voice. Company OS is the example (and the default with no input).
import { z } from "zod";
import { V17_DEFAULT_BEATS, V17_DEFAULT_COPY, V17_HITS, V17_OBJECTS, v17Config, type StrikeBeat, type StrikeKind } from "../src/films/v17/defaults.ts";
import type { TemplateSpec } from "./types.ts";
import { brandInput, text } from "./common.ts";

/** Object names a customer can use: the library, plus the original film's ids "request" and "limit" (aliases of message and lock). */
const KINDS = ["message", "task", "lock", "approve", "receipt", "replay", "memory", "phone", "chart", "box", "request", "limit"] as const;
type Kind = (typeof KINDS)[number];
const ALIAS: Record<string, string> = { request: "message", limit: "lock" };
/** The internal id (the film's and the strike sound's) of an object name. */
const idOf = (kind: Kind): StrikeKind => (V17_OBJECTS.find((o) => o.name === (ALIAS[kind] ?? kind)) as { id: StrikeKind }).id;
const nameOf = (id: StrikeKind): Kind => (V17_OBJECTS.find((o) => o.id === id) as { name: Kind }).name;

const LIBRARY = V17_OBJECTS.map((o) => `${o.name}: ${o.shows} Stands for ${o.standsFor}.`).join(" ");
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

const objectInput = z.object({
  kind: z.enum(KINDS).describe(`Which object stands for this feature (each kind at most once). Library: ${LIBRARY} ("request" and "limit" are the original names of message and lock.)`),
  fn: z.string().regex(IDENT, "a function-style name like create_task").max(28).optional().describe("Call captions: the function-like label, e.g. send_invoice."),
  arg: text(18).optional().describe("Call captions: the argument as shown, e.g. \"INV-221\" (with quotes) or true."),
  text: text(34).optional().describe("Text captions: the plain sentence shown instead of a call, e.g. Send the invoice."),
});

/** The input schema; the 16:9 film's brand has no logo by default (a struck wordmark), the story's is the bundled COS logo. */
export const structInput = (defaultLogo: string | null) => z.object({
  objects: z.array(objectInput).min(3).max(7).optional().describe("Your features as objects, in order; each takes one beat (3.3 s). Omit only for the Company OS original."),
  captions: z.enum(["call", "text"]).default("call").describe("call: each caption is a call, prefix.fn(arg), for technical products. text: a plain sentence per object (its text), for everyone else."),
  prefix: z.string().regex(/^([A-Za-z_][A-Za-z0-9_]*\.)?$/, "a namespace ending with a dot, like acme. (or empty)").max(16).optional().describe("Call captions: the namespace before the function, e.g. acme. Empty for none. Defaults to your brand name in snake_case."),
  brand: brandInput({ name: V17_DEFAULT_COPY.brand, logo: defaultLogo, accent: null })
    .describe("Your brand. The name is the wordmark struck letter by letter at the end (one note per letter, a logo is hopped over the same way); the logo, if any, replaces the wordmark (use a light or bright logo, the film is near-black); the accent colours the dot, the heat and the caption highlight."),
  tagline: text(40).optional().describe("The line typed under the brand at the end. Omitted: none (the Company OS original has its own)."),
  sound: z.boolean().default(true),
}).superRefine((input, ctx) => {
  const isOriginal = input.brand.name === V17_DEFAULT_COPY.brand;
  if (!input.objects) {
    if (!isOriginal) ctx.addIssue({ code: "custom", path: ["objects"], message: "objects: list 3 to 7 of your product's features (the default objects are Company OS's)" });
    return;
  }
  const seen = new Set<string>();
  input.objects.forEach((o, i) => {
    const id = idOf(o.kind);
    if (seen.has(id)) ctx.addIssue({ code: "custom", path: ["objects", i, "kind"], message: "each object kind at most once" });
    seen.add(id);
    if (input.captions === "text" && !o.text) ctx.addIssue({ code: "custom", path: ["objects", i, "text"], message: "captions is \"text\": give this object a text caption" });
    if (input.captions === "call" && !(o.fn && o.arg)) ctx.addIssue({ code: "custom", path: ["objects", i, o.fn ? "arg" : "fn"], message: "captions is \"call\": give this object fn and arg (or set captions to \"text\")" });
  });
});
export type StruckInput = z.infer<ReturnType<typeof structInput>>;

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 15);

const beatsOf = (input: StruckInput): StrikeBeat[] => (input.objects
  ? input.objects.map((o) => {
    const id = idOf(o.kind);
    return input.captions === "text" ? { id, fn: "", arg: "", hits: V17_HITS[id], text: o.text as string } : { id, fn: o.fn as string, arg: o.arg as string, hits: V17_HITS[id] };
  })
  : V17_DEFAULT_BEATS);
const copyOf = (input: StruckInput) => {
  const isOriginal = input.brand.name === V17_DEFAULT_COPY.brand;
  return {
    brand: input.brand.name,
    tagline: input.tagline ?? (isOriginal ? V17_DEFAULT_COPY.tagline : ""),
    prefix: input.prefix ?? (isOriginal ? V17_DEFAULT_COPY.prefix : slug(input.brand.name) ? `${slug(input.brand.name)}.` : ""),
    captions: input.captions,
  };
};

/** The brand as rendered: the story's default Company OS logo belongs to the original only, so a brand of another name without a logo ends on its wordmark. */
const brandOf = (input: StruckInput) => (input.brand.logo === "brand/cos-logo.png" && input.brand.name !== V17_DEFAULT_COPY.brand ? { ...input.brand, logo: null } : input.brand);

/** The Company OS original as an input (the example for both compositions; only the story's logo differs). */
export const originalExample = (logo: string | null): StruckInput => ({
  objects: V17_DEFAULT_BEATS.map((b) => ({ kind: nameOf(b.id), fn: b.fn, arg: b.arg })),
  captions: "call",
  prefix: V17_DEFAULT_COPY.prefix,
  brand: { name: V17_DEFAULT_COPY.brand, logo, accent: null },
  tagline: V17_DEFAULT_COPY.tagline,
  sound: true,
});

export const template: TemplateSpec<StruckInput> = {
  id: "struck-objects",
  name: "Struck objects",
  summary: "A ~30 s sound-design film with no voice, for any product: each feature is a contour-line object (a message, task, lock, approval, receipt, replay loop, memory sphere, phone, chart or box) that a dot strikes, with a real-sounding synthesized strike and a caption (a code-style call or plain text), ending on your brand struck letter by letter (your logo, if you have one, is hopped over the same way), one marimba note per letter. Dark, 60 fps. The example is Company OS; your own accent colour replaces the clay.",
  scenes: V17_OBJECTS.map((o) => ({ id: o.name, shows: `${o.shows} Stands for ${o.standsFor}. Sound: ${o.sound}.` })),
  compositionId: "struck-objects",
  film: "v17",
  width: 1920,
  height: 1080,
  fps: 60,
  approxSeconds: v17Config(V17_DEFAULT_BEATS, V17_DEFAULT_COPY.brand).end.total / 60,
  input: structInput(null) as unknown as z.ZodType<StruckInput>,
  example: originalExample(null),
  plan(input) {
    const beats = beatsOf(input);
    const copy = copyOf(input);
    const config = v17Config(beats, copy.brand);
    return {
      voice: null,
      sound: () => (input.sound
        ? [{ name: "strikes", script: "generate-company-os-v17-strikes.py", args: [JSON.stringify(config)], outputFirst: false, loudnorm: { I: -20, TP: -2, LRA: 11 } }]
        : []),
      props: { beats, copy, brand: brandOf(input) },
      // The brand with the dot settled at its end and the tagline typed.
      posterFrame: () => config.end.start + config.end.subline + 60,
    };
  },
};

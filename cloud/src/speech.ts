// A script read aloud for a talking avatar, through a chat model that speaks (OpenRouter's audio output, by
// default openai/gpt-audio-mini): streamed raw 16-bit PCM at 24 kHz, wrapped here into a WAV and stored as the
// person's audio, so they can hear it before paying for the video. OpenRouter's audio guide documents streaming
// output with `modalities` and `audio: { voice, format }` and base64 chunks in `delta.audio.data`; the exact
// behaviour for this model is confirmed by the first real call (docs/failures.md E8). These are the paid tiers
// (TIERS: our cost x the multiplier, capped); the free voices are Kokoro, made in the person's browser.
import { z } from "zod";
import { type Key, requireRights } from "./auth.ts";
import { type Env, HttpError } from "./env.ts";
import { balance, creditsForUsd, spendStatement } from "./credits.ts";
import { deleteMedia, fileLink, storeMedia } from "./media.ts";

/** The voices OpenRouter's audio guide names; others are added after a live call shows them. */
export const VOICES = [
  { id: "nova", name: "Nova", note: "Bright, upbeat" },
  { id: "shimmer", name: "Shimmer", note: "Soft, warm" },
  { id: "alloy", name: "Alloy", note: "Neutral, clear" },
  { id: "echo", name: "Echo", note: "Calm, smooth" },
  { id: "fable", name: "Fable", note: "Storyteller" },
  { id: "onyx", name: "Onyx", note: "Deep, confident" },
] as const;

/**
 * Paid voice tiers (the free tier is Kokoro, made in the person's browser, never here). Each charges our cost x
 * PRICE_MULTIPLIER (the studio's rule for extras like chat and lyrics), at least 1 credit and at most its cap, and
 * only once the voice exists: a failed voice costs nothing. The caps are estimates for a minute of speech.
 */
export const TIERS = {
  standard: { name: "Standard", model: (env: Env) => env.SPEECH_MODEL?.trim() || "openai/gpt-audio-mini", cap: 3 },
  studio: { name: "Studio", model: (env: Env) => env.SPEECH_STUDIO_MODEL?.trim() || "openai/gpt-audio", cap: 30 },
} as const;

/** About a minute of speech, the longest talking video. */
export const SCRIPT_MAX_CHARS = 900;
const VOICES_PER_DAY = 40;
const RATE = 24_000;
const SYSTEM = "You are a voice actor. Read the user's message aloud exactly as written, in a natural, lively social-video tone. Do not add, drop, translate or reword anything, and say nothing else.";

const input = z.object({
  text: z.string().trim().min(2).max(SCRIPT_MAX_CHARS),
  voice: z.enum(VOICES.map((v) => v.id) as [string, ...string[]]),
  quality: z.enum(["standard", "studio"]).optional(),
}).strict();

/** 16-bit mono PCM wrapped in a WAV header. */
export function pcmToWav(pcm: Uint8Array, rate = RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i += 1) out[at + i] = s.charCodeAt(i); };
  tag(0, "RIFF"); v.setUint32(4, 36 + pcm.length, true); tag(8, "WAVE");
  tag(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, "data"); v.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

/** The reported cost (USD) in an OpenRouter streamed reply's usage chunk, or null when it is not there. */
export function costFromStream(sse: string): number | null {
  let cost: number | null = null;
  for (const line of sse.split("\n")) {
    if (!line.startsWith("data:")) continue;
    try {
      const usage = (JSON.parse(line.slice(5).trim()) as { usage?: { cost?: number } }).usage;
      if (typeof usage?.cost === "number" && usage.cost >= 0) cost = usage.cost;
    } catch { /* not JSON */ }
  }
  return cost;
}

/** The base64 audio chunks of an OpenRouter streamed chat reply, joined and decoded. */
export function audioFromStream(sse: string): Uint8Array {
  const chunks: string[] = [];
  for (const line of sse.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const piece = (JSON.parse(data) as { choices?: { delta?: { audio?: { data?: string } } }[] }).choices?.[0]?.delta?.audio?.data;
      if (piece) chunks.push(piece);
    } catch { /* keep-alive comments and partial lines carry no audio */ }
  }
  const bytes = chunks.map((b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  const out = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of bytes) { out.set(b, at); at += b.length; }
  return out;
}

/** The script spoken in the chosen voice, stored as the person's WAV: its ref, link and length. */
export async function speak(env: Env, key: Key, body: unknown) {
  await requireRights(env, key);
  if (!env.OPENROUTER_API_KEY) throw new HttpError(503, "speech_unavailable", "voices are not configured on this server");
  const parsed = input.safeParse(body);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".") || "voice"}: ${i.message}`).join("; "));
  if (!key.accountId) throw new HttpError(403, "no_account", "this key has no credit account");
  const tier = TIERS[parsed.data.quality ?? "standard"];
  const have = await balance(env, key.accountId);
  if (have < tier.cap) throw new HttpError(402, "insufficient_credits", `a ${tier.name.toLowerCase()} voice can cost up to ${tier.cap} credits and the balance is ${have}; the free voice costs nothing`, { balance: have, needed: tier.cap });
  const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM media WHERE key_id = ? AND name LIKE 'voice-%' AND created_at > ?")
    .bind(key.id, new Date(Date.now() - 86_400_000).toISOString()).first<{ n: number }>();
  if ((today?.n ?? 0) >= VOICES_PER_DAY) throw new HttpError(429, "too_many_voices", `at most ${VOICES_PER_DAY} voices a day`);
  const response = await fetch(new URL(`${env.OPENROUTER_BASE}/api/v1/chat/completions`), {
    method: "POST",
    redirect: "manual",
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json", "X-Title": "slopacc" },
    body: JSON.stringify({
      model: tier.model(env), stream: true, usage: { include: true },
      modalities: ["text", "audio"], audio: { voice: parsed.data.voice, format: "pcm16" },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: parsed.data.text }],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new HttpError(502, "provider_error", `the voice could not be made (${response.status})`);
  const sse = await response.text();
  const pcm = audioFromStream(sse);
  if (pcm.length < RATE) throw new HttpError(502, "provider_error", "the voice came back empty; try again (nothing was charged)");
  const wav = pcmToWav(pcm);
  const id = await storeMedia(env, key.id, wav.buffer as ArrayBuffer, "wav", "audio", `voice-${parsed.data.voice}.wav`, "take", wav.length);
  // Charged once the voice exists: the reported cost x the multiplier, at least 1, at most the cap (the cap when
  // the cost is not reported). If the balance dropped meanwhile, the voice is dropped and nothing is charged.
  const cost = costFromStream(sse);
  const credits = cost === null ? tier.cap : Math.min(tier.cap, Math.max(1, creditsForUsd(env, cost)));
  const paid = await spendStatement(env, key.accountId, credits, `voice:${id}`).run();
  if (paid.meta.changes !== 1) {
    await deleteMedia(env, id);
    throw new HttpError(402, "insufficient_credits", `this voice costs ${credits} credits; the free voice costs nothing`, { needed: credits });
  }
  return { voice: `media:${id}`, url: await fileLink(env, "", { id, ext: "wav" }), seconds: Math.round((pcm.length / (RATE * 2)) * 100) / 100, name: parsed.data.voice, quality: parsed.data.quality ?? "standard", credits, costReported: cost !== null };
}

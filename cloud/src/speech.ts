// A script read aloud for a talking avatar, through a chat model that speaks (OpenRouter's audio output, by
// default openai/gpt-audio-mini): streamed raw 16-bit PCM at 24 kHz, wrapped here into a WAV and stored as the
// person's audio, so they can hear it before paying for the video. OpenRouter's audio guide documents streaming
// output with `modalities` and `audio: { voice, format }` and base64 chunks in `delta.audio.data`; the exact
// behaviour for this model is confirmed by the first real call (docs/failures.md E8). Free to the person (a fraction
// of a cent), and bounded per day.
import { z } from "zod";
import { type Key, requireRights } from "./auth.ts";
import { type Env, HttpError } from "./env.ts";
import { fileLink, storeMedia } from "./media.ts";

/** The voices OpenRouter's audio guide names; others are added after a live call shows them. */
export const VOICES = [
  { id: "nova", name: "Nova", note: "Bright, upbeat" },
  { id: "shimmer", name: "Shimmer", note: "Soft, warm" },
  { id: "alloy", name: "Alloy", note: "Neutral, clear" },
  { id: "echo", name: "Echo", note: "Calm, smooth" },
  { id: "fable", name: "Fable", note: "Storyteller" },
  { id: "onyx", name: "Onyx", note: "Deep, confident" },
] as const;

/** About a minute of speech, the longest talking video. */
export const SCRIPT_MAX_CHARS = 900;
const VOICES_PER_DAY = 40;
const RATE = 24_000;
const SYSTEM = "You are a voice actor. Read the user's message aloud exactly as written, in a natural, lively social-video tone. Do not add, drop, translate or reword anything, and say nothing else.";

const input = z.object({
  text: z.string().trim().min(2).max(SCRIPT_MAX_CHARS),
  voice: z.enum(VOICES.map((v) => v.id) as [string, ...string[]]),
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
  const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM media WHERE key_id = ? AND name LIKE 'voice-%' AND created_at > ?")
    .bind(key.id, new Date(Date.now() - 86_400_000).toISOString()).first<{ n: number }>();
  if ((today?.n ?? 0) >= VOICES_PER_DAY) throw new HttpError(429, "too_many_voices", `at most ${VOICES_PER_DAY} voices a day`);
  const response = await fetch(new URL(`${env.OPENROUTER_BASE}/api/v1/chat/completions`), {
    method: "POST",
    redirect: "manual",
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json", "X-Title": "slopacc" },
    body: JSON.stringify({
      model: env.SPEECH_MODEL?.trim() || "openai/gpt-audio-mini", stream: true,
      modalities: ["text", "audio"], audio: { voice: parsed.data.voice, format: "pcm16" },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: parsed.data.text }],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new HttpError(502, "provider_error", `the voice could not be made (${response.status})`);
  const pcm = audioFromStream(await response.text());
  if (pcm.length < RATE) throw new HttpError(502, "provider_error", "the voice came back empty; try again");
  const wav = pcmToWav(pcm);
  const id = await storeMedia(env, key.id, wav.buffer as ArrayBuffer, "wav", "audio", `voice-${parsed.data.voice}.wav`, "take", wav.length);
  return { voice: `media:${id}`, url: await fileLink(env, "", { id, ext: "wav" }), seconds: Math.round((pcm.length / (RATE * 2)) * 100) / 100, name: parsed.data.voice };
}

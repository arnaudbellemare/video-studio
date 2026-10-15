// The GPU worker protocol, shared by the studio and a worker (after Claudia's GPU job server, MIT, see
// THIRD_PARTY_NOTICES.md, hardened: no tunnel, no piped installer, outbound HTTPS from the worker only). A job is one
// of a closed list of tasks with parameters the studio chose; it carries signed, expiring links to its inputs and
// never a key, a secret, a shell string or a model URL.

export const GPU_TASKS = ["stems", "align_lyrics", "depth", "whisper_words"] as const;
export type GpuTask = (typeof GPU_TASKS)[number];
export type GpuJobState = "queued" | "claimed" | "running" | "done" | "failed" | "expired";

/** The files a task must hand back, and nothing else. */
export const GPU_OUTPUTS: Record<GpuTask, readonly string[]> = {
  stems: ["vocals.wav", "accompaniment.wav"],
  align_lyrics: ["words.json"],
  depth: ["depth.png"],
  whisper_words: ["words.json"],
};

export type GpuInput = { name: string; url: string; sha256: string };
export type GpuJob = { id: string; task: GpuTask; inputs: GpuInput[]; params: Record<string, number | string>; outputs: readonly string[]; leaseUntil: string };

/** Limits (Claudia's): JSON bodies 256 KiB, an uploaded output 33 MiB; 30 bad pairing codes a minute, then 429. */
export const GPU_LIMITS = { outputBytes: 33 * 1024 * 1024, badCodesPerMinute: 30, pairCodeMinutes: 10, leaseSeconds: 120, longPollSeconds: 20 } as const;

/** Whether an output's bytes are what its name says (a words list, a WAV, a PNG). */
export function validOutput(name: string, bytes: Uint8Array): string | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (name.endsWith(".wav")) return text(0, 4) === "RIFF" && text(8, 12) === "WAVE" ? null : "not a WAV file";
  if (name.endsWith(".png")) return bytes[0] === 0x89 && text(1, 4) === "PNG" ? null : "not a PNG file";
  if (name.endsWith(".json")) {
    let data: unknown;
    try {
      data = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return "not JSON";
    }
    const ok = Array.isArray(data) && data.length <= 20_000 && data.every((w) => w && typeof w === "object" && typeof (w as { word?: unknown }).word === "string" && Number.isFinite((w as { start?: unknown }).start) && Number.isFinite((w as { end?: unknown }).end) && (w as { end: number }).end >= (w as { start: number }).start);
    return ok ? null : "not a list of { word, start, end }";
  }
  return "not an allowed output";
}

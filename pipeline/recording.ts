// Bring your own voice: one customer recording of the whole script, read in
// order, becomes the film's narration. On-device ASR (native/studio-asr) times
// every word; each sentence is then snapped to its real speech onset and offset
// (ASR timestamps run early), the recording is cut into scenes, and the film's
// timeline and word timings come from the human voice.
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run, settings } from "./env.ts";
import { fetchToFile } from "./fetch.ts";
import { InputError } from "./run.ts";
import { assembleNarration, type Narration, type SceneAudio, type VoiceOptions, type VoiceScene } from "./voice.ts";

const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9']/g, "");
const splitWords = (sentence: string) => sentence.split(/\s+/).filter(Boolean);

export type RecordingNarration = Narration & { matched: number; total: number };
type Heard = { text: string; start: number; end: number };

/** Match script words to heard words in order (look-ahead 4); unmatched words sit between matched neighbours. */
export function matchScript(script: string[], heard: Heard[]): { times: { start: number; end: number }[]; matched: number } {
  const keys = heard.map((w) => norm(w.text));
  const times: ({ start: number; end: number } | null)[] = script.map(() => null);
  let h = 0;
  let matched = 0;
  script.forEach((word, i) => {
    const key = norm(word);
    for (let look = 0; look < 4 && h + look < heard.length; look += 1) {
      if (keys[h + look] === key) {
        times[i] = { start: heard[h + look].start, end: heard[h + look].end };
        h += look + 1;
        matched += 1;
        return;
      }
    }
  });
  const filled = times.map((t, i) => {
    if (t) return t;
    let a = i - 1;
    while (a >= 0 && !times[a]) a -= 1;
    let b = i + 1;
    while (b < times.length && !times[b]) b += 1;
    const left = a >= 0 ? (times[a] as { end: number }).end : 0;
    const right = b < times.length ? (times[b] as { start: number }).start : left + 0.4;
    const k = (i - a) / (b - a);
    const at = left + (right - left) * k;
    return { start: at, end: at + 0.12 };
  });
  return { times: filled, matched };
}

/** 10 ms RMS envelope in dBFS of a mono 16 kHz decode of the recording. */
async function envelope(file: string): Promise<number[]> {
  const { ffmpeg } = settings();
  const raw = await new Promise<Buffer>((resolve, reject) => {
    import("node:child_process").then(({ execFile }) => execFile(ffmpeg, ["-v", "error", "-i", file, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 1 << 30 }, (err, out) => (err ? reject(err) : resolve(out))));
  });
  const samples = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
  const hop = 160;
  const out: number[] = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let sum = 0;
    for (let j = i; j < i + hop; j += 1) sum += samples[j] * samples[j];
    out.push(10 * Math.log10(sum / hop + 1e-12));
  }
  return out;
}

export async function narrateFromRecording(scenes: VoiceScene[], options: VoiceOptions, url: string, workDir: string): Promise<RecordingNarration> {
  const env = settings();
  if (!env.asrBin) throw new InputError("recorded voiceovers need the on-device speech recogniser (build it with scripts/build-asr.sh, or set STUDIO_ASR_BIN)", [{ path: ["voice", "recording"], message: "no speech recogniser on this server" }]);
  const dir = path.join(workDir, "recording");
  await mkdir(path.join(dir, "scenes"), { recursive: true });

  // 1. Fetch and decode.
  const original = path.join(dir, "original");
  if (url.startsWith("file://")) {
    if (process.env.STUDIO_ALLOW_FILE_URLS !== "1") throw new InputError("file:// recordings are only allowed for local tools", [{ path: ["voice", "recording"], message: "use an https URL" }]);
    await copyFile(fileURLToPath(url), original);
  } else await fetchToFile(url, original, { maxBytes: 200 * 1024 * 1024 });
  const wav = path.join(dir, "recording.wav");
  await run(env.ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", original, "-vn", "-ac", "1", "-ar", "48000", wav]);

  // 2. Transcribe and align to the script.
  const heard = (JSON.parse(await run(env.asrBin, [wav])) as { words: Heard[] }).words ?? [];
  const script = scenes.flatMap((scene, s) => scene.sentences.flatMap((sentence, n) => splitWords(sentence).map((text) => ({ s, n, text }))));
  const { times, matched } = matchScript(script.map((w) => w.text), heard);
  if (matched < script.length * 0.6) {
    throw new InputError(`the recording does not follow the script: ${matched} of ${script.length} words were heard in order`, [{ path: ["voice", "recording"], message: "read the script from get_script, in order" }]);
  }

  // 3. Snap each sentence to its real onset and offset (energy above the noise floor).
  const env10 = await envelope(wav);
  const sorted = [...env10].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)] ?? -80;
  const peak = sorted[sorted.length - 1] ?? 0;
  const threshold = Math.max(floor + 12, peak - 40);
  const frameAt = (t: number) => Math.max(0, Math.min(env10.length - 1, Math.round(t * 100)));
  const loud = (f: number) => env10[f] > threshold;
  type Sentence = { s: number; n: number; start: number; end: number; words: number[] };
  const sentences: Sentence[] = [];
  const spans = scenes.flatMap((scene, s) => scene.sentences.map((_, n) => script.map((w, i) => ({ w, i })).filter(({ w }) => w.s === s && w.n === n).map(({ i }) => i)));
  let k = 0;
  scenes.forEach((scene, s) => scene.sentences.forEach((_, n) => {
    const idx = spans[k];
    const first = times[idx[0]], last = times[idx[idx.length - 1]];
    // Search windows never reach into a neighbouring sentence (pauses can be short).
    const prevEnd = k > 0 ? times[spans[k - 1][spans[k - 1].length - 1]].end : -Infinity;
    const nextStart = k + 1 < spans.length ? times[spans[k + 1][0]].start : Infinity;
    k += 1;
    let onset = first.start;
    for (let f = frameAt(Math.max(first.start - 0.15, prevEnd + 0.05)); f <= frameAt(Math.min(first.start + 0.6, last.end)); f += 1) if (loud(f)) { onset = f / 100; break; }
    let offset = last.end;
    for (let f = frameAt(Math.min(last.end + 0.5, nextStart - 0.05)); f >= frameAt(Math.max(last.end - 0.3, onset)); f -= 1) if (loud(f)) { offset = (f + 1) / 100; break; }
    const shift = Math.max(-0.15, Math.min(0.6, onset - first.start));
    sentences.push({ s, n, start: onset, end: Math.max(offset, onset + 0.2), words: idx.map((i) => times[i].start + shift) });
  }));

  // 4. Cut the recording into scenes: from just before a scene's first sentence to just after its last.
  const result: SceneAudio = { voice: "recording", speed: 1, scenes: [] };
  for (const [s, scene] of scenes.entries()) {
    const own = sentences.filter((x) => x.s === s);
    const nextStart = sentences.find((x) => x.s === s + 1)?.start ?? Infinity;
    const from = Math.max(0, own[0].start - 0.08);
    const to = Math.min(nextStart - 0.04, own[own.length - 1].end + 0.14);
    const file = path.join(dir, "scenes", `scene-${String(s).padStart(2, "0")}.wav`);
    await run(env.ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", wav, "-af", `atrim=start=${from.toFixed(3)}:end=${to.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st=${Math.max(0, to - from - 0.04).toFixed(3)}:d=0.04`, file]);
    result.scenes.push({
      id: scene.id,
      audioPath: file,
      narrationSeconds: to - from,
      sentenceTimings: own.map((x) => ({ start: x.start - from, end: x.end - from, words: x.words.map((w) => Math.max(0, w - from)) })),
    });
  }
  // A human take keeps its dynamics: plain gain to the narration level, no compression
  // (dynamic loudnorm would pump room noise up in every pause).
  const narration = await assembleNarration(scenes, options, result, workDir, "linear");
  return { ...narration, matched, total: script.length };
}

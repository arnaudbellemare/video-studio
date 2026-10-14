// Word timing stage: when each script word is spoken, in frames relative to its
// scene start (the shape films read as <PREFIX>_WORDS[scene][sentence]).
//
// Providers, best first:
//   model     the voice model's own durations (Kokoro timestamped export), exact per word
//   asr       on-device ASR word timestamps aligned to the script (STUDIO_ASR_BIN)
//   estimate  words spread across each measured sentence by length and punctuation
// Every provider anchors each sentence to its measured start from the voice stage.
import { run, settings } from "./env.ts";
import type { Timeline, VoiceScene } from "./voice.ts";

export type Word = { text: string; at: number };
export type Words = Word[][][];
export type WordTiming = { words: Words; source: "model" | "asr" | "estimate"; matched?: number; total: number };

const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9']/g, "");
const splitWords = (sentence: string) => sentence.split(/\s+/).filter(Boolean);

/** Spread a sentence's words over its measured span, weighting by length and pauses. */
export function estimateWords(scenes: VoiceScene[], timeline: Timeline): Words {
  return scenes.map((scene, s) => scene.sentences.map((sentence, n) => {
    const words = splitWords(sentence);
    const start = timeline.sentenceStarts[s][n];
    const end = timeline.sentenceEnds[s][n];
    const weight = (word: string) => Math.max(2, word.replace(/[^\p{L}\p{N}]/gu, "").length) + (/[,;:]$/.test(word) ? 3 : 0) + (/[.!?]$/.test(word) ? 4 : 0);
    const total = words.reduce((a, w) => a + weight(w), 0);
    let before = 0;
    return words.map((text) => {
      const at = Math.round(start + ((end - start) * before) / total);
      before += weight(text);
      return { text, at };
    });
  }));
}

type Heard = { key: string; start: number };

/** Align ASR word timestamps (seconds, whole voiceover) to the script. */
export function alignWords(scenes: VoiceScene[], timeline: Timeline, asrWords: { text: string; start: number; end: number }[]): { words: Words; matched: number; total: number } {
  const { fps, sceneStarts, sentenceStarts } = timeline;
  const heard: Heard[] = asrWords.map((w) => ({ key: norm(w.text), start: w.start }));
  const script: { s: number; n: number; text: string; key: string; at: number | null }[] = [];
  scenes.forEach((scene, s) => scene.sentences.forEach((sentence, n) => splitWords(sentence).forEach((text) => script.push({ s, n, text, key: norm(text), at: null }))));

  let h = 0;
  let matched = 0;
  for (const word of script) {
    for (let look = 0; look < 4 && h + look < heard.length; look += 1) {
      if (heard[h + look].key === word.key) {
        word.at = heard[h + look].start;
        h += look + 1;
        matched += 1;
        break;
      }
    }
  }
  // A word the ASR did not confirm is placed between its measured neighbours.
  for (let i = 0; i < script.length; i += 1) {
    if (script[i].at !== null) continue;
    let a = i - 1;
    while (a >= 0 && script[a].at === null) a -= 1;
    let b = i + 1;
    while (b < script.length && script[b].at === null) b += 1;
    const left = a >= 0 ? (script[a].at as number) : 0;
    const right = b < script.length ? (script[b].at as number) : left + 0.4;
    script[i].at = left + ((right - left) * (i - a)) / (b - a);
  }
  // ASR timestamps run early by a roughly constant amount, so the ASR supplies the
  // spacing inside a sentence and the voice stage's measured start anchors it.
  const words = scenes.map((scene, s) => scene.sentences.map((_, n) => {
    const inSentence = script.filter((w) => w.s === s && w.n === n);
    if (!inSentence.length) return [];
    const first = Math.round((inSentence[0].at as number) * fps) - sceneStarts[s];
    const shift = sentenceStarts[s][n] - first;
    return inSentence.map((w) => ({ text: w.text, at: Math.round((w.at as number) * fps) - sceneStarts[s] + shift }));
  }));
  return { words, matched, total: script.length };
}

/** Words timed by the voice model: seconds within each scene WAV -> frames from the scene start. */
export function modelWords(scenes: VoiceScene[], timeline: Timeline, sentenceSeconds: { start: number; words?: number[] }[][], leads: number[]): Words | null {
  if (!sentenceSeconds.every((scene) => scene.every((sentence) => sentence.words))) return null;
  return scenes.map((scene, s) => scene.sentences.map((sentence, n) => {
    const texts = splitWords(sentence);
    const starts = sentenceSeconds[s][n].words as number[];
    if (starts.length !== texts.length) return [];
    return texts.map((text, i) => ({ text, at: leads[s] + Math.round(starts[i] * timeline.fps) }));
  }));
}

export async function timeWords(scenes: VoiceScene[], timeline: Timeline, voiceoverPath: string, timed?: Words | null): Promise<WordTiming> {
  const { asrBin } = settings();
  const total = scenes.reduce((a, scene) => a + scene.sentences.reduce((b, s) => b + splitWords(s).length, 0), 0);
  if (timed && timed.every((scene) => scene.every((sentence) => sentence.length))) return { words: timed, source: "model", total };
  if (asrBin) {
    const out = JSON.parse(await run(asrBin, [voiceoverPath])) as { words?: { text: string; start: number; end: number }[] };
    if (out.words?.length) {
      const aligned = alignWords(scenes, timeline, out.words);
      return { words: aligned.words, source: "asr", matched: aligned.matched, total: aligned.total };
    }
  }
  return { words: estimateWords(scenes, timeline), source: "estimate", total };
}

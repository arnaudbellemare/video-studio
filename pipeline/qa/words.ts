// The words-on-screen gate: every timed sung word is covered by a caption showing it while it is sung. A caption
// counts for a word when it is on screen at the word's middle and its text contains the word. Pure.
import { fail, type GateResult, pass } from "./types.ts";

export type TimedWord = { text: string; start: number; end: number };
export type Caption = { start: number; end: number; text: string };

const normal = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}']+/gu, " ").trim();

export function wordsOnScreen(words: readonly TimedWord[], captions: readonly Caption[]): GateResult {
  if (!words.length) return fail("words_on_screen", "there are no timed words to check");
  const offenders = [];
  for (const [i, w] of words.entries()) {
    const word = normal(w.text);
    if (!word) continue;
    const at = (w.start + w.end) / 2;
    const shown = captions.some((c) => c.start <= at && at < c.end && ` ${normal(c.text)} `.includes(` ${word} `));
    if (!shown) offenders.push({ t: w.start, note: `word ${i + 1} "${w.text}" at ${w.start.toFixed(2)} s is not on screen` });
  }
  const metrics = { words: words.length, missing: offenders.length };
  return offenders.length ? fail("words_on_screen", `${offenders.length} of ${words.length} sung words are not on screen when sung`, metrics, offenders) : pass("words_on_screen", metrics);
}

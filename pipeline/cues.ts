// Lyric helpers on transcribed words: whether a time falls inside a word, the line sung over a scene, and
// per-word vocal cues for a prompt. Pure, so the browser and the Worker share them.
export type LyricWord = { text: string; start: number; end: number };

/** Whether `t` falls inside a word (with a little margin, so a cut on a word's edge is fine). */
export function insideWord(words: readonly LyricWord[], t: number, margin = 0.05): boolean {
  return words.some((w) => t > w.start + margin && t < w.end - margin);
}

/**
 * The words sung while a scene plays, as one line (a word belongs to the scene it starts in), or
 * null when nobody sings there. Planners put it on each scene so prompts can act out what is sung.
 */
export function sungLine(words: readonly LyricWord[], from: number, seconds: number, maxChars = 300): string | null {
  const line = words.filter((w) => w.start >= from - 0.05 && w.start < from + seconds - 0.05).map((w) => w.text).join(" ").trim();
  return line ? line.slice(0, maxChars) : null;
}

/**
 * The words sung inside a clip as per-word cues for the one on-screen performer, in the shape slop.cc's compiler
 * sends to Hailuo 3: a header naming (S1), then "+1.240-+1.680s (S1) <d>word</d>" per word, times from the clip's
 * start. A word already under way when the clip starts is marked as a carry-in syllable, one running past its end
 * as cut off. Null when nothing is sung in the clip; stops before `maxChars`.
 */
export function wordCues(words: readonly LyricWord[], from: number, seconds: number, singer: string, maxChars = 2400): string | null {
  const inClip = words.filter((w) => w.end > from && w.start < from + seconds);
  if (!inClip.length) return null;
  const t = (x: number) => `+${Math.min(seconds, Math.max(0, x - from)).toFixed(3)}`;
  const lines = [`(S1) = ${singer}, the only on-screen performer; follow Audio 1. Times are seconds from the start of Audio 1:`];
  for (const w of inClip) {
    const carry = w.start < from ? " (carry-in syllable, already in progress; not a new onset)" : "";
    const cutoff = w.end > from + seconds ? " <cutoff> (continues beyond this scene)" : "";
    const line = `${t(w.start)}-${t(w.end)}s (S1) <d>${w.text.replace(/[<>\n]/g, "")}</d>${carry}${cutoff}`;
    if (lines.join("\n").length + line.length + 200 > maxChars) break;
    lines.push(line);
  }
  if (lines.length === 1) return null;
  lines.push("Keep boundary syllables continuous with Audio 1; do not repeat them or stretch these timings.");
  return lines.join("\n");
}

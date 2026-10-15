// A song's words in the browser: the pieces sent to be transcribed (16 kHz mono 16-bit WAV, at most 120 s each, as
// the server expects). The studio page groups and re-times the words a person corrects.
export const PIECE_SECONDS = 120;
export const MAX_SECONDS = 600;
const RATE = 16_000;

/** The length the server prices and expects: the song's, capped, to the millisecond. */
export const pricedSeconds = (duration: number) => Math.round(Math.min(duration, MAX_SECONDS) * 1000) / 1000;

function wav(samples: Float32Array): Blob {
  const bytes = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); bytes.setUint32(4, 36 + samples.length * 2, true); text(8, "WAVE"); text(12, "fmt ");
  bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 1, true); bytes.setUint32(24, RATE, true);
  bytes.setUint32(28, RATE * 2, true); bytes.setUint16(32, 2, true); bytes.setUint16(34, 16, true); text(36, "data"); bytes.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([bytes.buffer], { type: "audio/wav" });
}

/** The song as the pieces the server takes: mixed to mono at 16 kHz, cut every PIECE_SECONDS. */
export async function pieces(song: AudioBuffer): Promise<Blob[]> {
  const seconds = pricedSeconds(song.duration);
  const context = new OfflineAudioContext(1, Math.max(1, Math.round(seconds * RATE)), RATE);
  const source = context.createBufferSource();
  source.buffer = song;
  source.connect(context.destination);
  source.start(0, 0, seconds);
  const mono = (await context.startRendering()).getChannelData(0);
  const out: Blob[] = [];
  for (let at = 0; at < mono.length; at += PIECE_SECONDS * RATE) out.push(wav(mono.subarray(at, Math.min(mono.length, at + PIECE_SECONDS * RATE))));
  return out;
}

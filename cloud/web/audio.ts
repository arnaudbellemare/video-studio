// Song work in the browser: decode a song once, cut a scene's slice of it as a WAV (the video model hears it
// and sings along), and render the reel's song track (offset, volume, fades) for the export.
import { type Song, songGain } from "./project.ts";

export async function decodeSong(data: ArrayBuffer): Promise<AudioBuffer> {
  const context = new AudioContext();
  try {
    return await context.decodeAudioData(data);
  } finally {
    void context.close();
  }
}

/** 16-bit PCM WAV of `seconds` of `buffer` from `from` (silence past the end). */
export function wavSlice(buffer: AudioBuffer, from: number, seconds: number): Blob {
  const rate = buffer.sampleRate;
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = Math.round(seconds * rate);
  const start = Math.round(from * rate);
  const bytes = 44 + frames * channels * 2;
  const view = new DataView(new ArrayBuffer(bytes));
  const text = (at: number, value: string) => [...value].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, bytes - 8, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, frames * channels * 2, true);
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  let at = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < channels; c += 1) {
      const sample = data[c][start + i] ?? 0;
      view.setInt16(at, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
      at += 2;
    }
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}

/** The reel's song track: `total` seconds of the song from its offset, with its volume and fades. */
export async function renderSongTrack(song: Song, decoded: AudioBuffer, total: number): Promise<AudioBuffer> {
  const rate = 48_000;
  const context = new OfflineAudioContext(2, Math.max(1, Math.ceil(total * rate)), rate);
  const source = context.createBufferSource();
  source.buffer = decoded;
  const gain = context.createGain();
  // Gain follows songGain at 20 points a second, enough for smooth fades.
  const steps = Math.max(2, Math.ceil(total * 20));
  const curve = new Float32Array(steps);
  for (let i = 0; i < steps; i += 1) curve[i] = songGain(song, (i / (steps - 1)) * total, total);
  gain.gain.setValueCurveAtTime(curve, 0, total);
  source.connect(gain).connect(context.destination);
  source.start(0, Math.min(song.offset, decoded.duration), total);
  return context.startRendering();
}

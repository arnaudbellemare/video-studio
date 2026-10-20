// What a file's length is billed at: the longest any of its headers gives a player (movie header, each track's
// media header, sample timing and edit list), never a fragmented file's; a WAV's from its sample format, not its
// byte-rate field.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mp4Seconds, wavSeconds } from "../src/mp4.ts";

const enc = new TextEncoder();
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const box = (name: string, ...kids: (number[] | Uint8Array)[]) => {
  const body = kids.flatMap((k) => [...k]);
  return new Uint8Array([...be32(8 + body.length), ...enc.encode(name), ...body]);
};
/** A version-0 mvhd/mdhd body: flags, two dates, the timescale and the duration, then padding. */
const header = (scale: number, duration: number, pad: number) => [0, 0, 0, 0, ...be32(0), ...be32(0), ...be32(scale), ...be32(duration), ...new Array(pad).fill(0)];
const stts = (entries: [number, number][]) => box("stts", [0, 0, 0, 0, ...be32(entries.length), ...entries.flatMap(([c, d]) => [...be32(c), ...be32(d)])]);
const elst = (durations: number[]) => box("elst", [0, 0, 0, 0, ...be32(durations.length), ...durations.flatMap((d) => [...be32(d), ...be32(0), 0, 1, 0, 0])]);
/** A sample size table: one size for all `count` samples. */
const stsz = (count: number) => box("stsz", [0, 0, 0, 0, ...be32(1000), ...be32(count)]);
function movie(o: { mvhd: number; mdhd?: number; frames?: [number, number][]; edit?: number[]; fragment?: boolean; samples?: number }) {
  const trak = box("trak",
    ...(o.edit ? [box("edts", elst(o.edit))] : []),
    box("mdia", box("mdhd", header(1000, (o.mdhd ?? o.mvhd) * 1000, 4)), box("minf", box("stbl", stts(o.frames ?? [[o.mvhd * 25, 40]]), ...(o.samples !== undefined ? [stsz(o.samples)] : [])))));
  const parts = [box("ftyp", enc.encode("isom\0\0\x02\0isommp41")), box("mdat", new Uint8Array(4000).fill(9)), box("moov", box("mvhd", header(1000, o.mvhd * 1000, 80)), trak), ...(o.fragment ? [box("moof", new Uint8Array(16)), box("mdat", new Uint8Array(64))] : [])];
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { bytes.set(p, at); at += p.length; }
  return bytes;
}
const reader = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.slice(offset, offset + length);
const seconds = async (bytes: Uint8Array) => mp4Seconds(reader(bytes), bytes.length);

test("an honest file is its length", async () => {
  assert.equal(await seconds(movie({ mvhd: 8 })), 8);
});

test("a timing table that stops short of the track's samples is not trusted", async () => {
  assert.equal(await seconds(movie({ mvhd: 8, samples: 200 })), 8, "200 frames, all timed");
  assert.equal(await seconds(movie({ mvhd: 1, mdhd: 1, frames: [[25, 40]], samples: 375 })), null, "25 timed frames of 375: it plays 15 s");
  assert.equal(await seconds(movie({ mvhd: 1, mdhd: 1, frames: [[25, 40]], edit: Array(1025).fill(1) })), null, "an edit list too long to read whole");
});

test("a movie header that says 1 s cannot hide a longer track", async () => {
  assert.equal(await seconds(movie({ mvhd: 1, mdhd: 15, frames: [[25, 40]] })), 15, "the track's media header");
  assert.equal(await seconds(movie({ mvhd: 1, mdhd: 1, frames: [[375, 40]] })), 15, "15 s of frames at 25 a second");
  assert.equal(await seconds(movie({ mvhd: 1, mdhd: 1, frames: [[25, 40]], edit: [15000] })), 15, "an edit list that plays 15 s");
});

test("a fragmented file's length is not trusted", async () => {
  assert.equal(await seconds(movie({ mvhd: 1, fragment: true })), null);
});

test("a WAV's length comes from its sample format, not its byte-rate field", async () => {
  const wav = (declaredByteRate: number, seconds: number, format = 1) => {
    const rate = 16000, data = rate * 2 * seconds;
    const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    const le16 = (n: number) => [n & 255, (n >>> 8) & 255];
    return new Uint8Array([...enc.encode("RIFF"), ...le32(36 + data), ...enc.encode("WAVEfmt "), ...le32(16), ...le16(format), ...le16(1), ...le32(rate), ...le32(declaredByteRate), ...le16(2), ...le16(16), ...enc.encode("data"), ...le32(data), ...new Uint8Array(data)]);
  };
  const length = async (bytes: Uint8Array) => wavSeconds(reader(bytes), bytes.length);
  assert.equal(await length(wav(32000, 3)), 3, "an honest header");
  assert.equal(await length(wav(32000 * 20, 3)), 3, "a byte rate 20x too big does not make it shorter");
  assert.equal(await length(wav(32000, 3, 85)), null, "not PCM");
});

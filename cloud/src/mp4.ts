// An MP4's (or MOV's) length, read a few bytes at a time (the file stays in R2): top-level boxes are walked by
// their sizes, skipping the media data, to `moov`. Every header in the file is the uploader's to write, so the
// length is the longest that any of them gives a player: the movie header (mvhd), and for each track its media
// header (mdhd), its sample timing (stts, what a decoder actually plays) and its edit list (elst). A fragmented
// file (moof) keeps more footage outside moov, so its length is not read here at all. Pure apart from `read`.

/** Reads `length` bytes at `offset`; fewer (or none) at the end of the file. */
export type ReadRange = (offset: number, length: number) => Promise<Uint8Array | null>;

const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
const u64 = (b: Uint8Array, at: number) => u32(b, at) * 2 ** 32 + u32(b, at + 4);
const type = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

type Box = { type: string; body: number; end: number };
/** Sample-timing entries read at most (8 bytes each): longer tables are refused rather than half-read. */
const MAX_STTS_ENTRIES = 131_072;

/** The boxes between `from` and `to`, or null when they do not tile it cleanly or there are more than `max`. */
async function boxes(read: ReadRange, from: number, to: number, max: number): Promise<Box[] | null> {
  const out: Box[] = [];
  for (let offset = from; offset + 8 <= to;) {
    if (out.length >= max) return null;
    const head = await read(offset, 16);
    if (!head || head.length < 8) return null;
    let size = u32(head, 0);
    let header = 8;
    if (size === 1) { if (head.length < 16) return null; size = u64(head, 8); header = 16; }
    else if (size === 0) size = to - offset;
    if (size < header || offset + size > to) return null;
    out.push({ type: type(head, 4), body: offset + header, end: offset + size });
    offset += size;
  }
  return out;
}
const child = async (read: ReadRange, box: Box, name: string) => (await boxes(read, box.body, box.end, 64))?.find((b) => b.type === name) ?? null;

/** A full box's (mvhd, mdhd) timescale and duration, by its version. */
async function timing(read: ReadRange, box: Box): Promise<{ timescale: number; duration: number } | null> {
  const b = await read(box.body, 32);
  if (!b || b.length < 20) return null;
  if (b[0] === 1) return b.length >= 32 ? { timescale: u32(b, 20), duration: u64(b, 24) } : null;
  return { timescale: u32(b, 12), duration: u32(b, 16) };
}

/** One track's longest length in seconds (media header, sample timing, edit list), or null when unreadable. */
async function trackSeconds(read: ReadRange, trak: Box, movieScale: number): Promise<number | null> {
  const mdia = await child(read, trak, "mdia");
  const mdhd = mdia && (await child(read, mdia, "mdhd"));
  const media = mdhd && (await timing(read, mdhd));
  if (!media || !(media.timescale > 0)) return null;
  let longest = media.duration / media.timescale;
  const minf = await child(read, mdia as Box, "minf");
  const stbl = minf && (await child(read, minf, "stbl"));
  const stts = stbl && (await child(read, stbl, "stts"));
  if (stts) {
    const head = await read(stts.body, 8);
    if (!head || head.length < 8) return null;
    const entries = u32(head, 4);
    if (entries > MAX_STTS_ENTRIES) return null;
    const table = entries ? await read(stts.body + 8, entries * 8) : new Uint8Array(0);
    if (!table || table.length < entries * 8) return null;
    let ticks = 0, samples = 0;
    for (let i = 0; i < entries; i += 1) { samples += u32(table, i * 8); ticks += u32(table, i * 8) * u32(table, i * 8 + 4); }
    longest = Math.max(longest, ticks / media.timescale);
    // The timing must cover every sample the track holds: a decoder plays samples past a short timing table on the
    // last duration, so a table that stops early would make the file read shorter than it plays.
    const sizes = (await child(read, stbl as Box, "stsz")) ?? (await child(read, stbl as Box, "stz2"));
    if (sizes) {
      const count = await read(sizes.body, 12);
      if (!count || count.length < 12 || u32(count, 8) !== samples) return null;
    }
  }
  const edts = await child(read, trak, "edts");
  const elst = edts && (await child(read, edts, "elst"));
  if (elst && movieScale > 0) {
    const head = await read(elst.body, 8);
    if (!head || head.length < 8) return null;
    const v1 = head[0] === 1;
    const entries = u32(head, 4);
    if (entries > 1024) return null;
    const table = entries ? await read(elst.body + 8, entries * (v1 ? 20 : 12)) : new Uint8Array(0);
    if (!table || table.length < entries * (v1 ? 20 : 12)) return null;
    let ticks = 0;
    for (let i = 0; i < entries; i += 1) ticks += v1 ? u64(table, i * 20) : u32(table, i * 12);
    longest = Math.max(longest, ticks / movieScale);
  }
  return longest;
}

/** Seconds, or null when the length cannot be trusted. At most `maxBoxes` top-level boxes are visited. */
export async function mp4Seconds(read: ReadRange, size: number, maxBoxes = 64): Promise<number | null> {
  const top = await boxes(read, 0, size, maxBoxes);
  if (!top || top.some((b) => b.type === "moof")) return null;
  const moov = top.find((b) => b.type === "moov");
  const kids = moov && (await boxes(read, moov.body, moov.end, 64));
  const mvhd = kids?.find((b) => b.type === "mvhd");
  const movie = mvhd && (await timing(read, mvhd));
  if (!kids || !movie || !(movie.timescale > 0 && movie.duration > 0)) return null;
  let longest = movie.duration / movie.timescale;
  for (const trak of kids.filter((b) => b.type === "trak")) {
    const seconds = await trackSeconds(read, trak, movie.timescale);
    if (seconds === null) return null;
    longest = Math.max(longest, seconds);
  }
  return longest;
}

/**
 * A WAV file's length from its RIFF header, read a few bytes at a time; null if unreadable. Only PCM is read, and
 * its rate is worked out from the sample rate, channels and bit depth, never the header's own byte-rate field (a
 * larger one would make a long voice look short).
 */
export async function wavSeconds(read: ReadRange, size: number, maxChunks = 32): Promise<number | null> {
  const head = await read(0, 12);
  if (!head || head.length < 12 || type(head, 0) !== "RIFF" || type(head, 8) !== "WAVE") return null;
  const le = (b: Uint8Array, at: number) => b[at] + (b[at + 1] << 8) + (b[at + 2] << 16) + ((b[at + 3] << 24) >>> 0);
  const le16 = (b: Uint8Array, at: number) => b[at] + (b[at + 1] << 8);
  let byteRate = 0;
  let offset = 12;
  for (let n = 0; n < maxChunks && offset + 8 <= size; n += 1) {
    const chunk = await read(offset, 24);
    if (!chunk || chunk.length < 8) return null;
    const id = type(chunk, 0);
    const length = le(chunk, 4);
    // fmt: format (2), channels (2), sample rate (4), byte rate (4), block align (2), bits per sample (2).
    if (id === "fmt ") {
      if (chunk.length < 24) return null;
      const format = le16(chunk, 8), channels = le16(chunk, 10), rate = le(chunk, 12), bits = le16(chunk, 22);
      if (format !== 1 && format !== 0xfffe) return null;
      byteRate = channels * rate * Math.ceil(bits / 8);
    }
    // The data chunk's declared size; streams that leave it 0 or oversized are measured to the end of the file.
    if (id === "data") return byteRate > 0 ? Math.min(length || size, size - offset - 8) / byteRate : null;
    offset += 8 + length + (length % 2);
  }
  return null;
}

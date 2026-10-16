// An MP4's (or MOV's) length from its movie header, read a few bytes at a time (the file stays in R2): top-level
// boxes are walked by their sizes, skipping the media data, to `moov`, then `mvhd` inside it gives the timescale and
// the duration. Pure apart from `read`, so it is tested directly.

/** Reads `length` bytes at `offset`; fewer (or none) at the end of the file. */
export type ReadRange = (offset: number, length: number) => Promise<Uint8Array | null>;

const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
const u64 = (b: Uint8Array, at: number) => u32(b, at) * 2 ** 32 + u32(b, at + 4);
const type = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** Seconds, or null when the file has no readable movie header. At most `maxBoxes` top-level boxes are visited. */
export async function mp4Seconds(read: ReadRange, size: number, maxBoxes = 64): Promise<number | null> {
  let offset = 0;
  for (let n = 0; n < maxBoxes && offset + 8 <= size; n += 1) {
    const head = await read(offset, 16);
    if (!head || head.length < 8) return null;
    let boxSize = u32(head, 0);
    let headerSize = 8;
    if (boxSize === 1) { if (head.length < 16) return null; boxSize = u64(head, 8); headerSize = 16; }
    else if (boxSize === 0) boxSize = size - offset;
    if (boxSize < headerSize) return null;
    if (type(head, 4) === "moov") {
      // mvhd is the movie's first child in practice; its fields sit in the first 40 bytes after the header.
      const body = await read(offset + headerSize, Math.min(boxSize - headerSize, 4096));
      if (!body) return null;
      for (let at = 0; at + 8 <= body.length;) {
        const childSize = u32(body, at);
        if (type(body, at + 4) === "mvhd") {
          const v = body[at + 8];
          const timescale = v === 1 ? u32(body, at + 28) : u32(body, at + 20);
          const duration = v === 1 ? u64(body, at + 32) : u32(body, at + 24);
          return timescale > 0 && duration > 0 ? duration / timescale : null;
        }
        if (childSize < 8) return null;
        at += childSize;
      }
      return null;
    }
    offset += boxSize;
  }
  return null;
}

/** A WAV file's length from its RIFF header (byte rate and data size), read a few bytes at a time; null if unreadable. */
export async function wavSeconds(read: ReadRange, size: number, maxChunks = 32): Promise<number | null> {
  const head = await read(0, 12);
  if (!head || head.length < 12 || type(head, 0) !== "RIFF" || type(head, 8) !== "WAVE") return null;
  const le = (b: Uint8Array, at: number) => b[at] + (b[at + 1] << 8) + (b[at + 2] << 16) + ((b[at + 3] << 24) >>> 0);
  let byteRate = 0;
  let offset = 12;
  for (let n = 0; n < maxChunks && offset + 8 <= size; n += 1) {
    const chunk = await read(offset, 20);
    if (!chunk || chunk.length < 8) return null;
    const id = type(chunk, 0);
    const length = le(chunk, 4);
    // fmt: format (2), channels (2), sample rate (4), then the byte rate.
    if (id === "fmt " && chunk.length >= 20) byteRate = le(chunk, 16);
    // The data chunk's declared size; streams that leave it 0 or oversized are measured to the end of the file.
    if (id === "data") return byteRate > 0 ? Math.min(length || size, size - offset - 8) / byteRate : null;
    offset += 8 + length + (length % 2);
  }
  return null;
}

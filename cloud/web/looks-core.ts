// The "Looks": finishing effects for a finished video, as pure functions over RGBA pixels (no DOM, so they are
// tested directly; looks.ts draws frames and calls these). Deterministic and free of randomness, so a look holds
// still from frame to frame instead of flickering.
//
// The pixel sort (runs of pixels inside a brightness band, sorted along one direction) and the CRT screen warp are
// adapted from GLEECH (https://github.com/Pixhell42/GLEECH, packages/effects/src/pixel-sort.ts and crt.ts):
//
//   MIT License
//   Copyright (c) 2026 Pixhell42 and GLEECH contributors
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
//   documentation files (the "Software"), to deal in the Software without restriction, including without limitation
//   the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
//   to permit persons to whom the Software is furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all copies or substantial portions
//   of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
//   THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
//   CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
//   IN THE SOFTWARE.

export type LookId = "pixel-sort" | "crt" | "rgb-split" | "deep-fried";

export const LOOKS: { id: LookId; name: string; note: string }[] = [
  { id: "pixel-sort", name: "Pixel sort", note: "Bright areas melt into sorted streaks" },
  { id: "crt", name: "CRT", note: "Curved old-TV screen, scanlines, RGB phosphors" },
  { id: "rgb-split", name: "RGB split", note: "Red and blue pulled apart, glitch fringe" },
  { id: "deep-fried", name: "Deep-fried", note: "Crushed, oversaturated, low-quality meme" },
];

type Pixels = Uint8ClampedArray | Uint8Array;
const luma = (d: Pixels, i: number) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;

/**
 * Vertical pixel sort: down each column, runs of pixels whose brightness is inside [low, high] (up to `maxRun`
 * long) are reordered darkest at the top to brightest at the bottom. Pixels outside the band stay where they are,
 * so faces and edges hold while highlights melt.
 */
export function pixelSort(d: Pixels, width: number, height: number, low = 0.32, high = 0.92, maxRun = Math.ceil(height / 3)): void {
  const index = new Int32Array(height), key = new Float64Array(height), order = new Int32Array(height);
  const colour = new Uint8Array(height * 4);
  for (let x = 0; x < width; x += 1) {
    let count = 0;
    const flush = () => {
      if (count > 1) {
        const run = order.subarray(0, count);
        for (let k = 0; k < count; k += 1) run[k] = k;
        run.sort((a, b) => key[a] - key[b] || a - b);
        for (let k = 0; k < count; k += 1) { const s = index[run[k]]; colour.set(d.subarray(s, s + 4), k * 4); }
        for (let k = 0; k < count; k += 1) d.set(colour.subarray(k * 4, k * 4 + 4), index[k]);
      }
      count = 0;
    };
    for (let y = 0; y < height; y += 1) {
      const i = (y * width + x) * 4, v = luma(d, i);
      if (v >= low && v <= high) {
        index[count] = i; key[count] = v; count += 1;
        if (count === maxRun) flush();
      } else flush();
    }
    flush();
  }
}

/** GLEECH's barrel warp for a CRT screen: maps a point on the output (0..1) to where it reads on the source. */
export function crtWarp(u: number, v: number, curvature: number): [number, number] {
  const x = 2 * u - 1, y = 2 * v - 1;
  return [(x * (1 + curvature * y * y) + 1) / 2, (y * (1 + curvature * x * x) + 1) / 2];
}

/**
 * CRT: the picture bent onto a curved screen (black outside it), scanlines every third row, an aperture grille
 * that favours one colour per column of each three, and a soft vignette. Reads `src`, writes `dst`.
 */
export function crt(src: Pixels, dst: Pixels, width: number, height: number, curvature = 0.08): void {
  const line = Math.max(3, Math.round(height / 360));
  for (let y = 0; y < height; y += 1) {
    const scan = y % line === line - 1 ? 0.55 : 1;
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 4;
      const [u, v] = crtWarp((x + 0.5) / width, (y + 0.5) / height, curvature);
      if (u < 0 || u > 1 || v < 0 || v > 1) { dst[o] = dst[o + 1] = dst[o + 2] = 0; dst[o + 3] = 255; continue; }
      const sx = Math.min(width - 1, Math.floor(u * width)), sy = Math.min(height - 1, Math.floor(v * height));
      const s = (sy * width + sx) * 4;
      const dx = u - 0.5, dy = v - 0.5, vignette = 1 - Math.min(0.55, (dx * dx + dy * dy) * 1.6);
      const lit = 1.28 * scan * vignette, phosphor = Math.floor(x / Math.max(1, Math.round(width / 540))) % 3;
      for (let c = 0; c < 3; c += 1) dst[o + c] = Math.min(255, src[s + c] * lit * (c === phosphor ? 1.04 : 0.88));
      dst[o + 3] = 255;
    }
  }
}

/** RGB split: red pulled left and up, blue right and down, by about 1.2% of the width; green stays put. */
export function rgbSplit(src: Pixels, dst: Pixels, width: number, height: number, shift = Math.max(3, Math.round(width * 0.012))): void {
  const lift = Math.max(1, Math.round(shift / 3));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 4;
      const r = ((Math.max(0, y - lift) * width) + Math.min(width - 1, x + shift)) * 4;
      const b = ((Math.min(height - 1, y + lift) * width) + Math.max(0, x - shift)) * 4;
      dst[o] = src[r]; dst[o + 1] = src[o + 1]; dst[o + 2] = src[b + 2]; dst[o + 3] = 255;
    }
  }
}

/** The colour half of deep-fried: saturation and contrast pushed hard, then sharpened (crunch() adds the blocks). */
export function fry(src: Pixels, dst: Pixels, width: number, height: number, saturation = 2.3, contrast = 1.6): void {
  const tmp = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const g = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    for (let c = 0; c < 3; c += 1) tmp[i + c] = (g + (src[i + c] - g) * saturation - 128) * contrast + 128 + 14;
    tmp[i + 3] = 255;
  }
  // A strong 3x3 sharpen (centre 5, cross -1) for the crunchy edges.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 4;
      const up = (Math.max(0, y - 1) * width + x) * 4, down = (Math.min(height - 1, y + 1) * width + x) * 4;
      const left = (y * width + Math.max(0, x - 1)) * 4, right = (y * width + Math.min(width - 1, x + 1)) * 4;
      for (let c = 0; c < 3; c += 1) dst[o + c] = Math.max(0, Math.min(255, 5 * tmp[o + c] - tmp[up + c] - tmp[down + c] - tmp[left + c] - tmp[right + c]));
      dst[o + 3] = 255;
    }
  }
}

/**
 * The JPEG half of deep-fried, done directly (the browser's encoder is too slow to call once per video frame):
 * in 8x8 blocks, colour is flattened to the block's mean (the chroma smear of a badly compressed meme), brightness
 * is pulled toward the block mean and cut into coarse steps (banding and visible blocks).
 */
export function crunch(src: Pixels, dst: Pixels, width: number, height: number, block = 8, flatten = 0.45, steps = 10): void {
  const q = 255 / steps;
  for (let by = 0; by < height; by += block) {
    for (let bx = 0; bx < width; bx += block) {
      const x1 = Math.min(width, bx + block), y1 = Math.min(height, by + block);
      let sy = 0, scb = 0, scr = 0, n = 0;
      for (let y = by; y < y1; y += 1) for (let x = bx; x < x1; x += 1) {
        const i = (y * width + x) * 4, l = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
        sy += l; scb += (src[i + 2] - l) / 1.772; scr += (src[i] - l) / 1.402; n += 1;
      }
      const my = sy / n, cb = scb / n, cr = scr / n;
      for (let y = by; y < y1; y += 1) for (let x = bx; x < x1; x += 1) {
        const i = (y * width + x) * 4, l0 = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
        const l = Math.round((l0 + (my - l0) * flatten) / q) * q;
        dst[i] = l + 1.402 * cr; dst[i + 1] = l - 0.344136 * cb - 0.714136 * cr; dst[i + 2] = l + 1.772 * cb; dst[i + 3] = 255;
      }
    }
  }
}

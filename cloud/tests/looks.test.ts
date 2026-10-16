// The Looks' pixel effects (web/looks-core.ts): what each does to a picture, and that the same frame always comes
// out the same (so a look never flickers across a video).
import assert from "node:assert/strict";
import { test } from "node:test";
import { crt, crunch, fry, LOOKS, pixelSort, rgbSplit } from "../web/looks-core.ts";

const W = 24, H = 32;
/** A test picture: a vertical brightness ramp with a hard dark bar across the middle. */
function picture(): Uint8ClampedArray {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const i = (y * W + x) * 4, v = y >= 14 && y < 18 ? 10 : Math.round(255 - (y / H) * 160) - (x % 5);
    d[i] = v; d[i + 1] = Math.max(0, v - 30); d[i + 2] = Math.min(255, v + 20); d[i + 3] = 255;
  }
  return d;
}
const lum = (d: Uint8ClampedArray, x: number, y: number) => { const i = (y * W + x) * 4; return 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; };

test("there are four looks, each named and described", () => {
  assert.deepEqual(LOOKS.map((l) => l.id), ["pixel-sort", "crt", "rgb-split", "deep-fried"]);
  assert.ok(LOOKS.every((l) => l.name && l.note));
});

test("pixel sort orders each in-band run dark to bright, and leaves pixels outside the band alone", () => {
  const before = picture(), d = picture();
  pixelSort(d, W, H, 0.3, 0.95, H);
  for (let x = 0; x < W; x += 1) {
    const inBand = (y: number) => { const v = lum(before, x, y) / 255; return v >= 0.3 && v <= 0.95; };
    for (let y = 1; y < 14; y += 1) if (inBand(y) && inBand(y - 1)) assert.ok(lum(d, x, y) >= lum(d, x, y - 1) - 1e-9, `column ${x} sorted above the bar at row ${y}`);
    for (let y = 0; y < 14; y += 1) if (!inBand(y)) assert.equal(lum(d, x, y), lum(before, x, y), `column ${x} row ${y} is out of band and stays`);
    for (let y = 14; y < 18; y += 1) assert.equal(lum(d, x, y), lum(before, x, y), "the dark bar is out of band and stays");
  }
  assert.notDeepEqual(d, before, "something moved");
  const again = picture(); pixelSort(again, W, H, 0.3, 0.95, H);
  assert.deepEqual(again, d, "the same frame sorts the same way every time");
});

test("CRT bends the picture onto a curved screen: corners go black, the centre stays lit", () => {
  const src = new Uint8ClampedArray(W * H * 4).fill(200), dst = new Uint8ClampedArray(W * H * 4);
  crt(src, dst, W, H, 0.3);
  assert.deepEqual([dst[0], dst[1], dst[2]], [0, 0, 0], "top-left corner is off the screen");
  const c = ((H / 2) * W + W / 2) * 4;
  assert.ok(dst[c] + dst[c + 1] + dst[c + 2] > 300, "the centre is lit");
  assert.ok(new Set(Array.from({ length: W }, (_, x) => dst[((H / 2) * W + x) * 4])).size > 1, "phosphor columns vary across a row");
});

test("RGB split moves red and blue apart and keeps green in place", () => {
  const src = new Uint8ClampedArray(W * H * 4), dst = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) { const i = (y * W + 12) * 4; src[i] = src[i + 1] = src[i + 2] = 255; }
  rgbSplit(src, dst, W, H, 3);
  const at = (x: number, c: number) => dst[(16 * W + x) * 4 + c];
  assert.deepEqual([at(12, 1), at(9, 0), at(15, 2)], [255, 255, 255], "green stays, red shows left, blue right");
  assert.deepEqual([at(12, 0), at(12, 2)], [0, 0], "the white line itself loses its red and blue");
});

test("deep-fried pushes saturation and contrast up", () => {
  const src = picture(), dst = new Uint8ClampedArray(src.length);
  fry(src, dst, W, H);
  const spread = (d: Uint8ClampedArray) => { let s = 0; for (let i = 0; i < d.length; i += 4) s += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); return s; };
  assert.ok(spread(dst) > spread(src) * 1.3, "colours are pulled further apart");
});

test("the crunch makes 8x8 blocks: one colour cast per block, brightness in coarse steps", () => {
  const src = picture(), dst = new Uint8ClampedArray(src.length);
  crunch(src, dst, W, H, 8, 0.35, 14);
  const levels = new Set<number>();
  for (let i = 0; i < dst.length; i += 4) levels.add(Math.round(0.299 * dst[i] + 0.587 * dst[i + 1] + 0.114 * dst[i + 2]));
  assert.ok(levels.size <= 20, `brightness is banded (${levels.size} levels)`);
  const cast = (x: number, y: number) => { const i = (y * W + x) * 4; return dst[i] - dst[i + 1]; };
  assert.ok(Math.abs(cast(1, 1) - cast(6, 6)) <= 30, "inside one block the colour cast is about the same");
});

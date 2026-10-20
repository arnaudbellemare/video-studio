// A Look (web/looks-core.ts: pixel sort, CRT, RGB split, deep-fried) applied to one of the person's pictures on
// the server, for AI apps through the MCP tool apply_look. The picture is decoded and the result encoded with
// jSquash's WebAssembly codecs (src/wasm), and saved as a new picture in their library; the original stays. Free:
// no model is called. Bounded so one call stays inside a Worker's memory and time: at most 4 megapixels, and 50
// looks a day per person.
import decodeJpeg, { init as initJpegDecode } from "@jsquash/jpeg/decode";
import encodeJpeg, { init as initJpegEncode } from "@jsquash/jpeg/encode";
import { decode as decodePng, init as initPng } from "@jsquash/png/decode";
import decodeWebp, { init as initWebpDecode } from "@jsquash/webp/decode";
import type { Key } from "./auth.ts";
import { reserveOps } from "./budget.ts";
import { type Env, HttpError } from "./env.ts";
import { imageSize } from "./image-size.ts";
import { mediaView, ownMedia, storeMedia } from "./media.ts";
import { crt, crunch, fry, type LookId, LOOKS, pixelSort, rgbSplit } from "../web/looks-core.ts";
import JPEG_DECODE from "./wasm/mozjpeg_dec.wasm";
import JPEG_ENCODE from "./wasm/mozjpeg_enc.wasm";
import PNG_CODEC from "./wasm/squoosh_png_bg.wasm";
import WEBP_DECODE from "./wasm/webp_dec.wasm";

/** A Worker has 128 MB: the decoded picture, its codec's heap and one working copy must fit, so 4 megapixels. */
export const MAX_LOOK_PIXELS = 4_000_000;
export const LOOKS_PER_DAY = 50;

type Raw = { data: Uint8ClampedArray; width: number; height: number };

let ready: Promise<unknown> | null = null;
const codecs = () => (ready ??= Promise.all([initJpegDecode(JPEG_DECODE), initJpegEncode(JPEG_ENCODE), initPng(PNG_CODEC), initWebpDecode(WEBP_DECODE)]));

async function decode(bytes: ArrayBuffer, ext: string): Promise<Raw> {
  await codecs();
  const raw = ext === "png" ? await decodePng(bytes) : ext === "webp" ? await decodeWebp(bytes) : await decodeJpeg(bytes);
  return { data: new Uint8ClampedArray(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength), width: raw.width, height: raw.height };
}

/**
 * The look on a decoded picture (full size; a Worker has no canvas to scale with, and one picture is quick). Works in
 * the decoded pixels where it can, with at most one more copy, so memory stays near two pictures' worth.
 */
export function lookPixels(look: LookId, image: Raw): Uint8ClampedArray {
  const { data, width, height } = image;
  if (look === "pixel-sort") { pixelSort(data, width, height); return data; }
  const out = new Uint8ClampedArray(data.length);
  if (look === "crt") crt(data, out, width, height);
  else if (look === "rgb-split") rgbSplit(data, out, width, height);
  else { fry(data, out, width, height); crunch(out, data, width, height); return data; }
  return out;
}

/** apply_look: a new picture in the person's library with the look; the original is unchanged. */
export async function applyLookToImage(env: Env, key: Key, input: { media?: unknown; look?: unknown }, origin: string) {
  const look = LOOKS.find((l) => l.id === input.look)?.id;
  if (!look) throw new HttpError(400, "invalid_look", `look must be one of: ${LOOKS.map((l) => l.id).join(", ")}`);
  const picture = await ownMedia(env, key, typeof input.media === "string" ? input.media : "", "image");
  if (picture.ext === "gif") throw new HttpError(415, "unsupported_media", "looks work on PNG, JPEG and WebP pictures, not GIFs");
  // Counted before the work, in one statement, so looks asked for all at once cannot pass the day's limit.
  const counted = await env.DB.prepare(
    `INSERT INTO model_checks (id, key_id, kind, subject, result, created_at)
     SELECT ?1, ?2, 'look', ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM model_checks WHERE key_id = ?2 AND kind = 'look' AND created_at > ?6) < ?7`,
  ).bind(`chk_${crypto.randomUUID()}`, key.id, picture.id, look, new Date().toISOString(), new Date(Date.now() - 86_400_000).toISOString(), LOOKS_PER_DAY).run();
  if (counted.meta.changes !== 1) throw new HttpError(429, "too_many_looks", `at most ${LOOKS_PER_DAY} looks a day`);
  await reserveOps(env, "B", 1, key.id);
  const object = await env.MEDIA.get(`media/${picture.id}`);
  if (!object) throw new HttpError(404, "not_found", "that picture's file is gone");
  const bytes = await object.arrayBuffer();
  const size = imageSize(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 256 * 1024)), picture.ext);
  if (!size) throw new HttpError(415, "unsupported_media", "this picture's size cannot be read");
  if (size.width * size.height > MAX_LOOK_PIXELS) throw new HttpError(413, "too_large", `looks take pictures up to ${MAX_LOOK_PIXELS / 1e6} megapixels; this one is ${(size.width * size.height / 1e6).toFixed(1)}`);
  const image = await decode(bytes, picture.ext);
  const pixels = lookPixels(look, image);
  // jSquash takes an ImageData-shaped object; Workers have no ImageData type, so the shape is passed as is.
  const encoded = await encodeJpeg({ data: pixels, width: image.width, height: image.height, colorSpace: "srgb" } as unknown as Parameters<typeof encodeJpeg>[0], { quality: 90 });
  const base = picture.name.replace(/\.[a-z0-9]+$/i, "").replace(/[^\w .-]+/g, "").trim().slice(0, 60) || "picture";
  const id = await storeMedia(env, key.id, encoded, "jpg", "image", `look-${look}-${base}.jpg`, "upload", encoded.byteLength);
  const row = await env.DB.prepare("SELECT id, kind, ext, name, source, created_at FROM media WHERE id = ?").bind(id).first<{ id: string; kind: "image"; ext: string; name: string; source: string; created_at: string }>();
  return { look, media: await mediaView(env, origin, row as NonNullable<typeof row>) };
}

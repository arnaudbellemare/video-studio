// Customer media (logos, screenshots, product photos, screen recordings) is never
// loaded by the render browser from the open internet. Before a render or preview,
// every https URL found under a media key of the input is downloaded through
// fetchToFile (https only, public addresses only, size and time bounded) into the
// job's served folder, and the props point at the local copy.
import { createHash } from "node:crypto";
import path from "node:path";
import { fetchToFile, FetchError } from "./fetch.ts";
import { InputError } from "./run.ts";

/** Input keys whose https strings are media (convention for every template's schema). */
export const MEDIA_KEYS = /^(image|images|logo|mark|screenshot|screenshots|shot|shots|clip|clips|video|photo|photos|media)$/i;
const TYPES: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
};

/** A reference to a file in the key's media library (see server/library.ts). */
export const MEDIA_REF = /^media:med_[0-9a-f]{16}$/;

/** The https URLs and media: references under media keys, in input order, without duplicates. */
export function mediaUrls(input: unknown): string[] {
  const found = new Set<string>();
  const walk = (value: unknown, underMedia: boolean) => {
    if (typeof value === "string") {
      if (underMedia && (value.startsWith("https://") || MEDIA_REF.test(value))) found.add(value);
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item, underMedia);
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) walk(child, underMedia || MEDIA_KEYS.test(key));
    }
  };
  walk(input, false);
  return [...found];
}

/** Downloads each media URL (or copies each library file) into `dir`, flat so it can be served, and returns url -> local file. */
export async function localizeMedia(input: unknown, dir: string, fetcher: typeof fetchToFile = fetchToFile, resolveRef: (ref: string) => string | null = () => null): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const url of mediaUrls(input)) {
    const base = path.join(dir, `media-${createHash("sha256").update(url).digest("hex").slice(0, 16)}`);
    if (MEDIA_REF.test(url)) {
      const source = resolveRef(url);
      if (!source) throw new InputError(`${url} is not in this key's media library`, [{ path: ["media"], message: "unknown media reference" }]);
      const target = `${base}${path.extname(source)}`;
      const { copyFile } = await import("node:fs/promises");
      await copyFile(source, target);
      files.set(url, target);
      continue;
    }
    let got: { bytes: number; contentType: string };
    try {
      got = await fetcher(url, `${base}.part`, { maxBytes: 150 * 1024 * 1024 });
    } catch (error) {
      const reason = error instanceof FetchError ? error.message : error instanceof Error ? error.message : String(error);
      throw new InputError(`could not fetch media ${url}: ${reason}`, [{ path: ["media"], message: reason }]);
    }
    const ext = TYPES[got.contentType.split(";")[0].trim().toLowerCase()];
    if (!ext) throw new InputError(`media ${url} is ${got.contentType || "an unknown type"}; use PNG, JPEG, WebP, GIF, SVG, MP4, WebM or MOV`, [{ path: ["media"], message: "unsupported media type" }]);
    const { rename } = await import("node:fs/promises");
    await rename(`${base}.part`, `${base}.${ext}`);
    files.set(url, `${base}.${ext}`);
  }
  return files;
}

/** A copy of `value` with every string that is a localized URL replaced by `toUrl(file)`. */
export function swapMedia<T>(value: T, files: Map<string, string>, toUrl: (file: string) => string): T {
  if (!files.size) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return files.has(v) ? toUrl(files.get(v) as string) : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, child]) => [k, walk(child)]));
    return v;
  };
  return walk(value) as T;
}

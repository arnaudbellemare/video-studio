// The starter cast: ready-made characters and clothes anyone can drop into a template or their references in one
// tap. Made for slopacc (cloud/web/cast/README.md); the page copies the picture into the person's own media first,
// so a starter is used exactly like a picture they uploaded.
import { type Key, requireRights } from "./auth.ts";
import { type Env, HttpError } from "./env.ts";
import { deleteMedia, type MediaRow, mediaView, storeMedia } from "./media.ts";
import { addRef, type RefRole } from "./refs.ts";

type Starter = { id: string; name: string; role: RefRole; about: string };

export const STARTERS: Starter[] = [
  { id: "bowl-cut", name: "BOWL CUT", role: "character", about: "Blond bob, curled moustache, houndstooth" },
  { id: "mochi", name: "MOCHI", role: "character", about: "Fuzzy plush mascot" },
  { id: "vibes-guy", name: "VIBES GUY", role: "character", about: "Bearded guy, slogan sweatshirt" },
  { id: "big-dad", name: "BIG DAD", role: "character", about: "Chunky 3D cartoon dad" },
  { id: "zorp", name: "ZORP", role: "character", about: "Big-eyed skinny creature" },
  { id: "plank", name: "PLANK", role: "character", about: "A cheerful wooden plank" },
  { id: "orange", name: "ORANGE", role: "character", about: "A very buff orange" },
  { id: "creator", name: "CREATOR", role: "character", about: "UGC creator with a phone" },
  { id: "vibes-sweatshirt", name: "Vibes sweatshirt", role: "wardrobe", about: "Black slogan sweatshirt" },
  { id: "silver-puffer", name: "Silver puffer", role: "wardrobe", about: "Metallic puffer jacket" },
  { id: "gold-chain", name: "Gold chain", role: "wardrobe", about: "Chunky gold chain" },
  { id: "houndstooth-suit", name: "Houndstooth suit", role: "wardrobe", about: "Brown blazer, striped tie" },
];

export const listStarters = () => STARTERS.map((s) => ({ ...s, url: `/cast/${s.id}.webp` }));

/**
 * A starter as one of the person's own pictures, in one request: their earlier copy when they have one, else a copy
 * made here from the site's own file (the page no longer downloads and re-uploads it).
 */
export async function starterMedia(env: Env, key: Key, id: unknown, origin: string) {
  const starter = STARTERS.find((s) => s.id === id);
  if (!starter) throw new HttpError(404, "not_found", "no such starter");
  await requireRights(env, key);
  const name = `starter-${starter.id}.webp`;
  const have = await env.DB.prepare("SELECT * FROM media WHERE key_id = ? AND name = ? AND status = 'ready' ORDER BY created_at DESC LIMIT 1").bind(key.id, name).first<MediaRow>();
  if (have) return { media: await mediaView(env, origin, have), copied: false };
  const file = await env.ASSETS.fetch(new Request(`${origin}/cast/${starter.id}.webp`));
  if (!file.ok) throw new HttpError(502, "starter_missing", "that starter's picture could not be read");
  const bytes = await file.arrayBuffer();
  const mediaId = await storeMedia(env, key.id, bytes, "webp", "image", name, "upload", bytes.byteLength);
  // Asked for several times at once, each copy is made; the earliest is kept and the others go.
  const first = await env.DB.prepare("SELECT * FROM media WHERE key_id = ? AND name = ? AND status = 'ready' ORDER BY created_at, id LIMIT 1").bind(key.id, name).first<MediaRow>();
  if (first && first.id !== mediaId) {
    await deleteMedia(env, mediaId);
    return { media: await mediaView(env, origin, first), copied: false };
  }
  const row = await env.DB.prepare("SELECT * FROM media WHERE id = ?").bind(mediaId).first<MediaRow>();
  return { media: await mediaView(env, origin, row as MediaRow), copied: true };
}

/** A starter straight into the person's references, under its own name and role (one request). */
export async function addStarterRef(env: Env, key: Key, id: unknown, origin: string) {
  const starter = STARTERS.find((s) => s.id === id);
  if (!starter) throw new HttpError(404, "not_found", "no such starter");
  const { media } = await starterMedia(env, key, id, origin);
  const added = await addRef(env, key, { media: media.ref, name: starter.name, role: starter.role });
  return { ...added, media };
}

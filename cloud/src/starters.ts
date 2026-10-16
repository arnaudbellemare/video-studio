// The starter cast: ready-made characters and clothes anyone can drop into a template or their references in one
// tap. Made for slopacc (cloud/web/cast/README.md); the page copies the picture into the person's own media first,
// so a starter is used exactly like a picture they uploaded.
import type { RefRole } from "./refs.ts";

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

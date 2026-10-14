// Brand colour helpers for the V5 cut. Plain functions (no Remotion imports).

/** The horizon's three glow colours as made (light core, warm body, cool halo). */
export const HORIZON_ORIGINAL = { light: "#f6c08a", mid: "#e2683b", cool: "#557fa3" } as const;

const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** `a` blended toward `b` by `k` (0..1), as a hex colour. */
export function mixHex(a: string, b: string, k: number): string {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  const part = (x: number, y: number) => Math.round(x + (y - x) * k).toString(16).padStart(2, "0");
  return `#${part(ar, br)}${part(ag, bg)}${part(ab, bb)}`;
}

/** `hex` as an rgba() string. */
export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = channels(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** The horizon glow's colours: the film's own, or the customer's accent (core lightened, halo deepened). */
export function horizonColors(accent?: string | null): { light: string; mid: string; cool: string } {
  if (!accent) return HORIZON_ORIGINAL;
  return { light: mixHex(accent, "#ffffff", 0.5), mid: accent, cool: mixHex(accent, "#000000", 0.45) };
}

import React from "react";
import { BrandMark, COS_LOGO_PATH, type Brand } from "../../brand/BrandMark";
import { filmInput, fromInput } from "../input";
import { INK7, SERIF } from "./kit";

/** The Company OS original: what the film shows when the input carries no brand. */
export const V11_DEFAULT_BRAND: Brand = { name: "Company OS", logo: null, accent: null };

/** This render's brand (name, logo, accent), else the original's. */
export const BRAND: Brand = fromInput((filmInput("v11") as { brand?: Brand }).brand, V11_DEFAULT_BRAND);

/**
 * The 9:16 cut of the original shows the COS logo where the 16:9 cut sets the name. A render
 * with no logo and the original's name keeps that; any other brand without a logo gets its
 * name as a wordmark.
 */
export const TALL_COS_LOGO = BRAND.logo === null && BRAND.name === V11_DEFAULT_BRAND.name;

/** The accent when set, else the original colour `fallback`. */
export const accentOr = (fallback: string): string => BRAND.accent ?? fallback;

/** A colour pulled toward white: an accent is usually too dark to read on the night scenes. */
export function lighten(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * amount));
  return `rgb(${c.join(",")})`;
}

/** Colour of the dark scenes' particles and waveform: the original's pale blue, or a light tint of the accent. */
export const NIGHT_DOTS = BRAND.accent ? lighten(BRAND.accent, 0.55) : "#e8f0ff";

/** The rotated tile that marks the brand in the film's own lockups. */
export const Tile: React.FC<{ size: number; radius: number }> = ({ size, radius }) => (
  <div style={{ width: size, height: size, borderRadius: radius, background: accentOr(INK7), transform: "rotate(-8deg)", flexShrink: 0 }} />
);

/** Small brand mark: the customer's logo alone, else the tile beside the name. */
export const SmallMark: React.FC<{ tile: number; radius: number; height: number }> = ({ tile, radius, height }) =>
  BRAND.logo ? <BrandMark brand={BRAND} height={height} color={INK7} /> : <><Tile size={tile} radius={radius} />{BRAND.name}</>;

/** The end card's lockup in the 16:9 cut: tile and serif name (as made for Company OS), or the customer's logo. */
export const EndLockup: React.FC = () => {
  if (BRAND.logo) return <BrandMark brand={BRAND} height={150} color={INK7} style={{ maxWidth: 1400 }} />;
  const size = Math.min(150, Math.floor(1400 / (BRAND.name.length * 0.5)));
  return (
    <>
      <Tile size={Math.round((size * 64) / 150)} radius={Math.round((size * 18) / 150)} />
      <span style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1, color: INK7 }}>{BRAND.name}</span>
    </>
  );
};

export { COS_LOGO_PATH };

export type Monitor = { shot: string | null; fit: "cover" | "contain"; position: string };

/** The customer's screenshot or recording for the studio display (null: the film's own mock product screen). */
export const MONITOR: Monitor = fromInput((filmInput("v11") as { monitor?: Monitor }).monitor, { shot: null, fit: "cover", position: "50% 0%" });

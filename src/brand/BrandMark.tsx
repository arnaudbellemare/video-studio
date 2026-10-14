import React from "react";
import { Img, staticFile } from "remotion";
import { COS_LOGO, Logo } from "./Logo";

/** The bundled Company OS logo, drawn from its letter masks so it can take any colour and animate. */
export const COS_LOGO_PATH = "brand/cos-logo.png";

/** A media reference from the input: an absolute URL (downloaded by the server) or a bundled file. */
export const mediaSrc = (src: string) => (/^(https?|file):/.test(src) ? src : staticFile(src));

export type Brand = { name: string; logo: string | null; accent: string | null };

/**
 * The customer's mark at a given height: their logo image, the COS logo (animated per
 * letter with `progress`) for the Company OS showcase, or — with no logo — the name set
 * as a wordmark in the template's type.
 */
export const BrandMark: React.FC<{
  brand: Brand;
  height: number;
  color: string;
  font?: string;
  weight?: number;
  progress?: (letter: number) => number;
  style?: React.CSSProperties;
}> = ({ brand, height, color, font = "Inter, -apple-system, 'Helvetica Neue', Arial, sans-serif", weight = 700, progress, style }) => {
  if (brand.logo === COS_LOGO_PATH) return <Logo height={height} color={color} progress={progress} style={style} />;
  const k = progress ? Math.max(0, Math.min(1, progress(0))) : 1;
  const enter: React.CSSProperties = progress ? { opacity: k, transform: `translateY(${(1 - k) * 30}%)` } : {};
  if (brand.logo) return <Img src={mediaSrc(brand.logo)} style={{ height, width: "auto", objectFit: "contain", ...enter, ...style }} />;
  return (
    <div style={{ height, display: "flex", alignItems: "center", fontFamily: font, fontWeight: weight, fontSize: height * 0.82, lineHeight: 1, letterSpacing: "-0.04em", color, whiteSpace: "nowrap", ...enter, ...style }}>
      {brand.name}
    </div>
  );
};

/** Width the mark will take at `height` (the COS logo's aspect; a wordmark or image estimate otherwise). */
export const brandMarkWidth = (brand: Brand, height: number) =>
  brand.logo === COS_LOGO_PATH ? (COS_LOGO.width * height) / COS_LOGO.height : brand.logo ? height * 3 : brand.name.length * height * 0.5;

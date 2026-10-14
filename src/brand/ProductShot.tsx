import React from "react";
import { Img, OffthreadVideo } from "remotion";
import { mediaSrc } from "./BrandMark";

const VIDEO = /\.(mp4|webm|mov)(\?|$)/i;

/**
 * A customer's screenshot or screen recording, filling its box: images with <Img>
 * (Remotion waits for them to load), recordings with <OffthreadVideo> (frame-exact,
 * muted). `fit` cover crops to fill; contain letterboxes on `background`.
 */
export const ProductShot: React.FC<{ src: string; fit?: "cover" | "contain"; position?: string; background?: string; radius?: number; style?: React.CSSProperties }> = ({ src, fit = "cover", position = "50% 0%", background = "transparent", radius = 0, style }) => {
  const common: React.CSSProperties = { width: "100%", height: "100%", objectFit: fit, objectPosition: position, display: "block" };
  return (
    <div style={{ position: "relative", overflow: "hidden", borderRadius: radius, background, ...style }}>
      {VIDEO.test(src) ? <OffthreadVideo src={mediaSrc(src)} muted style={common} /> : <Img src={mediaSrc(src)} style={common} />}
    </div>
  );
};

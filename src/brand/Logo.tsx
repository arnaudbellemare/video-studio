import React, { useEffect, useState } from "react";
import { continueRender, delayRender, staticFile } from "remotion";

/**
 * The Company OS "COS" logo, from public/brand/: alpha masks cut from the supplied
 * artwork (the whole mark, and each letter for animation). Drawn as CSS masks, so it
 * takes any colour and stays sharp to about 570 px tall.
 */
export const COS_LOGO = {
  width: 1809,
  height: 570,
  letters: [
    { src: "brand/cos-logo-0.png", x: 0, width: 616 },
    { src: "brand/cos-logo-1.png", x: 620, width: 624 },
    { src: "brand/cos-logo-2.png", x: 1246, width: 563 },
  ],
} as const;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * CSS mask images load asynchronously and Remotion does not wait for them, so a frame
 * (frame 0, the feed thumbnail, included) could be captured before the logo appears.
 * Hold rendering until every mask image has loaded.
 */
function useLogoLoaded(): void {
  const [handle] = useState(() => delayRender("COS logo masks"));
  useEffect(() => {
    let done = false;
    Promise.all(COS_LOGO.letters.map((letter) => new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => (img.decode ? img.decode().catch(() => undefined).then(() => resolve()) : resolve());
      img.onerror = () => resolve();
      img.src = staticFile(letter.src);
    }))).then(() => {
      if (!done) continueRender(handle);
    });
    return () => { done = true; continueRender(handle); };
  }, [handle]);
}

/** The logo at `height` px. `progress(i)` (0..1, may overshoot) lifts letter i out of a mask line; omit it for a still logo. `letterColor(i)` overrides the colour per letter. */
export const Logo: React.FC<{ height: number; color: string; progress?: (letter: number) => number; letterColor?: (letter: number) => string; style?: React.CSSProperties }> = ({ height, color, progress, letterColor, style }) => {
  useLogoLoaded();
  const scale = height / COS_LOGO.height;
  return (
    <div style={{ position: "relative", width: COS_LOGO.width * scale, height, overflow: progress ? "hidden" : undefined, ...style }}>
      {COS_LOGO.letters.map((letter, i) => {
        const k = progress ? progress(i) : 1;
        const url = `url(${staticFile(letter.src)})`;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: letter.x * scale,
              top: 0,
              width: letter.width * scale,
              height,
              background: letterColor ? letterColor(i) : color,
              WebkitMaskImage: url,
              maskImage: url,
              WebkitMaskSize: "100% 100%",
              maskSize: "100% 100%",
              WebkitMaskRepeat: "no-repeat",
              maskRepeat: "no-repeat",
              opacity: progress ? clamp01(k * 3) : 1,
              transformOrigin: "50% 100%",
              transform: progress ? `translateY(${(1 - k) * 105}%) rotate(${(1 - clamp01(k)) * -8}deg)` : undefined,
            }}
          />
        );
      })}
    </div>
  );
};

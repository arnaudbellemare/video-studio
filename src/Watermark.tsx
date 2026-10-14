import React from "react";
import { AbsoluteFill, getInputProps, useVideoConfig } from "remotion";

/**
 * The free-trial watermark: a small pill over every template, drawn inside the video so
 * it cannot be stripped from a container. Present only when the render service passes
 * `watermark` (a line of text) in the input props. On 9:16
 * frames it sits centred just below the Stories/Reels safe area, clear of every film's
 * captions and above the app's reply bar.
 */
const TEXT = (getInputProps() as { watermark?: unknown }).watermark;

export const Watermark: React.FC = () => {
  const { width, height } = useVideoConfig();
  if (typeof TEXT !== "string" || !TEXT) return null;
  const tall = height / width >= 1.7;
  const unit = Math.min(width, height) / 1080;
  const margin = Math.round(28 * unit);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          // 9:16: centred just below the safe area, clear of film captions and above the app's own reply bar.
          ...(tall ? { left: "50%", top: Math.round(height * 0.65) + margin, transform: "translateX(-50%)" } : { right: margin, bottom: margin }),
          padding: `${Math.round(10 * unit)}px ${Math.round(18 * unit)}px`,
          borderRadius: 999,
          background: "rgba(12,12,14,.62)",
          border: "1px solid rgba(255,255,255,.18)",
          color: "rgba(255,255,255,.92)",
          fontFamily: "-apple-system, 'Helvetica Neue', Arial, sans-serif",
          fontSize: Math.round(22 * unit),
          fontWeight: 600,
          letterSpacing: "-0.01em",
          whiteSpace: "nowrap",
        }}
      >
        {TEXT}
      </div>
    </AbsoluteFill>
  );
};

const wrapped = new Map<React.ComponentType<never>, React.FC>();
/** The component with the trial watermark drawn over it (one stable wrapper per component). */
export function withWatermark<P extends object>(Component: React.ComponentType<P>): React.FC<P> {
  const cached = wrapped.get(Component as React.ComponentType<never>);
  if (cached) return cached as React.FC<P>;
  const Wrapped: React.FC<P> = (props) => (
    <>
      <Component {...props} />
      <Watermark />
    </>
  );
  Wrapped.displayName = `WithWatermark(${Component.displayName ?? Component.name ?? "Film"})`;
  wrapped.set(Component as React.ComponentType<never>, Wrapped as React.FC);
  return Wrapped;
}

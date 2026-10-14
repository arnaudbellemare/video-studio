import { useVideoConfig } from "remotion";

/**
 * The frame a film is rendering into, and where content may go. 9:16 renders are
 * Instagram Stories/Reels: Meta asks to keep "roughly 14% of the top, 35% of the bottom,
 * and 6% on each side" free of text and key elements, because the app's header, reply
 * bar and buttons sit over the video there (facebook.com/business/ads-guide/update/video/
 * instagram-story). Other frames use the whole picture.
 */
export type Stage = {
  W: number;
  H: number;
  /** A 9:16 (or taller) frame. */
  tall: boolean;
  safe: { top: number; bottom: number; side: number };
  /** Centre of the safe area. */
  cx: number;
  cy: number;
};

export function stageOf(W: number, H: number): Stage {
  if (H / W >= 1.7) {
    const safe = { top: Math.round(H * 0.14), bottom: Math.round(H * 0.35), side: Math.round(Math.max(80, W * 0.06)) };
    return { W, H, tall: true, safe, cx: W / 2, cy: (safe.top + H - safe.bottom) / 2 };
  }
  return { W, H, tall: false, safe: { top: 0, bottom: 0, side: 0 }, cx: W / 2, cy: H / 2 };
}

export function useStage(): Stage {
  const { width, height } = useVideoConfig();
  return stageOf(width, height);
}

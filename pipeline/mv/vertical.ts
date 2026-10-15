// The vertical cut of a reel: 1080x1920, the whole picture fitted over a blurred copy of itself (laid out again, not
// cropped), the hook window of at most 60 s, mastered sound kept, and BT.709 tags written so it passes master_tags.
import { run, settings } from "../env.ts";
import { VERTICAL } from "./master.ts";

export async function makeVertical(input: string, output: string, window: { start: number; seconds: number }): Promise<void> {
  const { width: W, height: H } = VERTICAL;
  const filter = [
    "[0:v]split=2[bg0][fg0]",
    `[bg0]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=24:2[bg]`,
    `[fg0]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg]`,
    "[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[v]",
  ].join(";");
  await run(settings().ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-y", "-ss", window.start.toFixed(3), "-t", window.seconds.toFixed(3), "-i", input,
    "-filter_complex", filter, "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
    "-x264-params", "colorprim=bt709:transfer=bt709:colormatrix=bt709", "-color_range", "tv", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", output,
  ]);
}

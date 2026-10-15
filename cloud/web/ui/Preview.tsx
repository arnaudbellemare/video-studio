// The canvas in the middle: plays the timeline. Each clip has a hidden <video>; the one under the playhead is
// kept at the right time and drawn through the shared renderer, and the song plays in an <audio> kept in sync.
import { useEffect, useRef } from "react";
import { captionAt, clipAt, OUTPUT_SIZE, type Project, songGain, totalLength } from "../project.ts";
import { drawFrame, videoFrame } from "../render.ts";

type Props = { project: Project; time: number; playing: boolean; onTime: (t: number) => void; onEnded: () => void };

const DRIFT = 0.25;

export function Preview({ project, time, playing, onTime, onEnded }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const audio = useRef<HTMLAudioElement | null>(null);
  // The render loop reads the newest props through this ref, so it never restarts on a change.
  const live = useRef({ project, time, playing, onTime, onEnded });
  live.current = { project, time, playing, onTime, onEnded };
  const clock = useRef({ base: time, wall: performance.now(), wasPlaying: false });

  // One <video> per clip source, created on demand and dropped when the clip leaves the timeline.
  useEffect(() => {
    const wanted = new Set(project.clips.map((c) => c.id));
    for (const clip of project.clips) {
      if (videos.current.has(clip.id)) continue;
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.crossOrigin = "anonymous";
      video.src = clip.url;
      videos.current.set(clip.id, video);
    }
    for (const [id, video] of videos.current) {
      if (wanted.has(id)) continue;
      video.pause();
      video.removeAttribute("src");
      videos.current.delete(id);
    }
  }, [project.clips]);

  useEffect(() => {
    if (!project.song) {
      audio.current?.pause();
      audio.current = null;
      return;
    }
    if (audio.current?.dataset.src === project.song.url) return;
    audio.current?.pause();
    const element = new Audio(project.song.url);
    element.dataset.src = project.song.url;
    element.preload = "auto";
    audio.current = element;
  }, [project.song?.url]);

  useEffect(() => {
    let frame = 0;
    let lastReport = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const { project: p, time: t0, playing: isPlaying, onTime: report, onEnded: ended } = live.current;
      const total = totalLength(p);
      const c = clock.current;
      if (isPlaying && !c.wasPlaying) Object.assign(c, { base: t0, wall: performance.now() });
      c.wasPlaying = isPlaying;
      let t = isPlaying ? c.base + (performance.now() - c.wall) / 1000 : t0;
      if (isPlaying && t >= total) {
        t = total;
        ended();
      }
      const hit = clipAt(p, Math.min(t, Math.max(0, total - 1e-3)));
      for (const [id, video] of videos.current) if (id !== hit?.clip.id && !video.paused) video.pause();
      const video = hit ? videos.current.get(hit.clip.id) : undefined;
      if (video && hit) {
        if (isPlaying) {
          if (video.paused) {
            video.currentTime = hit.local;
            void video.play().catch(() => undefined);
          } else if (Math.abs(video.currentTime - hit.local) > DRIFT) video.currentTime = hit.local;
        } else {
          if (!video.paused) video.pause();
          if (Math.abs(video.currentTime - hit.local) > 0.04 && !video.seeking) video.currentTime = hit.local;
        }
      }
      const song = audio.current;
      if (song && p.song) {
        song.volume = Math.min(1, Math.max(0, songGain(p.song, t, total)));
        const want = p.song.offset + t;
        if (isPlaying && t < total) {
          if (song.paused) {
            song.currentTime = want;
            void song.play().catch(() => undefined);
          } else if (Math.abs(song.currentTime - want) > DRIFT) song.currentTime = want;
        } else if (!song.paused) song.pause();
      }
      const el = canvas.current;
      const ctx = el?.getContext("2d");
      if (el && ctx) drawFrame(ctx, el.width, el.height, p, video ? videoFrame(video) : null, captionAt(p, t)?.text ?? null);
      if (isPlaying && performance.now() - lastReport > 50) {
        lastReport = performance.now();
        report(t);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Seeking while playing restarts the clock from the new time.
  useEffect(() => {
    if (playing && Math.abs(time - (clock.current.base + (performance.now() - clock.current.wall) / 1000)) > 0.3) Object.assign(clock.current, { base: time, wall: performance.now() });
  }, [time, playing]);

  const size = OUTPUT_SIZE[project.aspect];
  return (
    <div className={`stage aspect-${project.aspect.replace(":", "x")}`}>
      <canvas ref={canvas} width={size.width / 2} height={size.height / 2} className="stage-canvas" />
      {project.clips.length === 0 ? <div className="stage-empty"><p>Your reel shows up here.</p><p className="muted small">Create one with a picture and a song, or upload clips.</p></div> : null}
    </div>
  );
}

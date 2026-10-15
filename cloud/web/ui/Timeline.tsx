// The timeline under the canvas: a ruler, the video track (clips back to back, trimmed by their handles and
// reordered by dragging), the song, and the captions, with the playhead across all of them.
import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { clipLength, clipStarts, formatTime, type Project, totalLength } from "../project.ts";
import { Film, Note, Text } from "./icons.tsx";

type Props = {
  project: Project;
  time: number;
  zoom: number;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onSeek: (t: number) => void;
  edit: (change: (p: Project) => Project, merge?: boolean) => void;
};

const MIN_CLIP = 0.2;
const HEAD = 76;

export function Timeline({ project, time, zoom, selected, onSelect, onSeek, edit }: Props) {
  const pps = zoom; // pixels per second
  const total = totalLength(project);
  const lane = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<{ id: string; dx: number } | null>(null);
  const starts = clipStarts(project);
  const span = Math.max(total + 4, 20);

  const timeAt = (clientX: number) => {
    const box = lane.current?.getBoundingClientRect();
    if (!box) return 0;
    return Math.min(total, Math.max(0, (clientX - box.left + (lane.current?.scrollLeft ?? 0) - HEAD) / pps));
  };

  const seekDrag = (e: ReactPointerEvent) => {
    onSeek(timeAt(e.clientX));
    const move = (ev: PointerEvent) => onSeek(timeAt(ev.clientX));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Drags a trim handle: the change merges into one undo step. */
  const trim = (e: ReactPointerEvent, id: string, edge: "in" | "out") => {
    e.stopPropagation();
    const x0 = e.clientX;
    const clip0 = project.clips.find((c) => c.id === id);
    if (!clip0) return;
    let first = true;
    const move = (ev: PointerEvent) => {
      const delta = (ev.clientX - x0) / pps;
      edit((p) => ({
        ...p,
        clips: p.clips.map((c) => {
          if (c.id !== id) return c;
          return edge === "in"
            ? { ...c, trimIn: Math.min(Math.max(0, clip0.trimIn + delta), c.trimOut - MIN_CLIP) }
            : { ...c, trimOut: Math.max(Math.min(c.duration, clip0.trimOut + delta), c.trimIn + MIN_CLIP) };
        }),
      }), !first);
      first = false;
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Drags a clip body: on release it moves to the slot under the pointer. */
  const reorder = (e: ReactPointerEvent, id: string) => {
    onSelect(id);
    const x0 = e.clientX;
    const move = (ev: PointerEvent) => setDragging({ id, dx: ev.clientX - x0 });
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDragging(null);
      if (Math.abs(ev.clientX - x0) < 4) return onSeek(timeAt(ev.clientX));
      const at = timeAt(ev.clientX);
      edit((p) => {
        const from = p.clips.findIndex((c) => c.id === id);
        const rest = p.clips.filter((c) => c.id !== id);
        let to = 0;
        let acc = 0;
        for (const c of rest) {
          if (at < acc + clipLength(c) / 2) break;
          acc += clipLength(c);
          to += 1;
        }
        if (to === from) return p;
        rest.splice(to, 0, p.clips[from]);
        return { ...p, clips: rest };
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const tickEvery = pps >= 60 ? 1 : pps >= 30 ? 2 : 5;
  const ticks = Array.from({ length: Math.ceil(span / tickEvery) + 1 }, (_, i) => i * tickEvery);

  return (
    <div className="timeline" ref={lane}>
      <div className="timeline-inner" style={{ width: HEAD + span * pps }}>
        <div className="ruler" onPointerDown={seekDrag}>
          {ticks.map((t) => (
            <div key={t} className="tick" style={{ left: HEAD + t * pps }}><span>{formatTime(t)}</span></div>
          ))}
        </div>
        <div className="track">
          <div className="track-label">Video</div>
          {project.clips.map((clip, i) => {
            const isDragged = dragging?.id === clip.id;
            return (
              <div
                key={clip.id}
                className={`clip video${selected === clip.id ? " selected" : ""}${isDragged ? " dragging" : ""}`}
                style={{ left: HEAD + starts[i] * pps + (isDragged ? dragging.dx : 0), width: Math.max(8, clipLength(clip) * pps - 2) }}
                onPointerDown={(e) => reorder(e, clip.id)}
                title={clip.name}
              >
                <span className="handle in" onPointerDown={(e) => trim(e, clip.id, "in")} />
                <span className="clip-label"><Film size={13} />{clip.name}<em>{clipLength(clip).toFixed(1)}s</em></span>
                <span className="handle out" onPointerDown={(e) => trim(e, clip.id, "out")} />
              </div>
            );
          })}
        </div>
        <div className="track">
          <div className="track-label">Audio</div>
          {project.song ? (
            <div className="clip audio" style={{ left: HEAD, width: Math.max(8, total * pps - 2) }} onPointerDown={seekDrag}>
              <span className="clip-label"><Note size={13} />{project.song.name}<em>from {formatTime(project.song.offset)}</em></span>
            </div>
          ) : null}
        </div>
        <div className="track">
          <div className="track-label">Captions</div>
          {project.captions.map((c) => (
            <div key={c.id} className={`clip caption${selected === c.id ? " selected" : ""}`} style={{ left: HEAD + c.start * pps, width: Math.max(8, (c.end - c.start) * pps - 2) }} onPointerDown={(e) => { e.stopPropagation(); onSelect(c.id); onSeek(c.start); }}>
              <span className="clip-label"><Text size={13} />{c.text}</span>
            </div>
          ))}
        </div>
        <div className="playhead" style={{ left: HEAD + time * pps }} />
      </div>
    </div>
  );
}

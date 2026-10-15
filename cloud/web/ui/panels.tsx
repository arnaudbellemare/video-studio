// The side panels besides Create: the frame around the video, the clips, the song, and the captions.
import { useState } from "react";
import { type Media, uploadFile } from "../api.ts";
import { type BackgroundKind, clipLength, COLORS, formatTime, GRADIENTS, type Project, totalLength } from "../project.ts";
import { uid } from "../state.ts";
import { useAccount } from "./account.tsx";
import { Slider } from "./CreatePanel.tsx";
import { Film, Note, Plus, Trash, Upload } from "./icons.tsx";

type Edit = (change: (p: Project) => Project, merge?: boolean) => void;

/** A file's length, read from its metadata in a throwaway element. */
export function mediaDuration(url: string, kind: "video" | "audio"): Promise<number> {
  return new Promise((resolve, reject) => {
    const el = document.createElement(kind);
    el.preload = "metadata";
    el.onloadedmetadata = () => resolve(el.duration);
    el.onerror = () => reject(new Error("the file could not be read"));
    el.src = url;
  });
}

export async function addVideo(edit: Edit, media: Media) {
  const duration = await mediaDuration(media.url, "video");
  edit((p) => ({ ...p, clips: [...p.clips, { id: uid(), name: media.name, url: media.url, duration, trimIn: 0, trimOut: duration }] }));
}

export async function setSong(edit: Edit, media: Media) {
  const duration = await mediaDuration(media.url, "audio");
  edit((p) => ({ ...p, song: { url: media.url, name: media.name, duration, offset: 0, volume: 1, fadeIn: 0, fadeOut: 1.5 } }));
}

export function BackgroundPanel({ project, edit }: { project: Project; edit: Edit }) {
  const bg = project.background;
  const set = (change: Partial<Project["background"]>, merge = false) => edit((p) => ({ ...p, background: { ...p.background, ...change } }), merge);
  const tabs: { kind: BackgroundKind; label: string }[] = [{ kind: "gradient", label: "Gradient" }, { kind: "color", label: "Color" }, { kind: "blurred", label: "Blur" }, { kind: "none", label: "None" }];
  return (
    <div className="panel-body stack">
      <div className="segmented">
        {tabs.map((t) => (
          <button key={t.kind} className={bg.kind === t.kind ? "on" : ""} onClick={() => set({ kind: t.kind, value: t.kind === "gradient" ? GRADIENTS[0].id : t.kind === "color" ? COLORS[0] : "" })}>{t.label}</button>
        ))}
      </div>
      {bg.kind === "gradient" ? (
        <>
          <h4 className="section">Gradients</h4>
          <div className="swatches">
            {GRADIENTS.map((g) => <button key={g.id} className={`swatch${bg.value === g.id ? " on" : ""}`} style={{ background: `linear-gradient(${g.angle}deg, ${g.stops.join(", ")})` }} onClick={() => set({ value: g.id })} aria-label={g.id} />)}
          </div>
        </>
      ) : null}
      {bg.kind === "color" ? (
        <>
          <h4 className="section">Colors</h4>
          <div className="swatches">
            {COLORS.map((c) => <button key={c} className={`swatch${bg.value === c ? " on" : ""}`} style={{ background: c }} onClick={() => set({ value: c })} aria-label={c} />)}
          </div>
        </>
      ) : null}
      {bg.kind === "blurred" ? <p className="muted small">The video itself, blurred, fills the frame behind it.</p> : null}
      {bg.kind !== "none" ? (
        <>
          <h4 className="section">Frame</h4>
          <Slider label="Padding" value={bg.padding} min={0} max={20} step={0.5} onChange={(v) => set({ padding: v }, true)} />
          <Slider label="Rounded corners" value={bg.radius} min={0} max={12} step={0.5} onChange={(v) => set({ radius: v }, true)} />
          <Slider label="Shadow" value={bg.shadow} min={0} max={15} step={0.5} onChange={(v) => set({ shadow: v }, true)} />
        </>
      ) : null}
    </div>
  );
}

export function VideoPanel({ project, edit, selected, onSelect }: { project: Project; edit: Edit; selected: string | null; onSelect: (id: string) => void }) {
  const { studio, refresh } = useAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const library = (studio?.media ?? []).filter((m) => m.kind === "video");
  const upload = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "video/mp4,video/quicktime,video/webm";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setBusy(true);
      setError(null);
      try {
        await addVideo(edit, await uploadFile(file, file.name));
        void refresh();
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
    };
    input.click();
  };
  return (
    <div className="panel-body stack">
      <h4 className="section">On the timeline</h4>
      {project.clips.length === 0 ? <p className="muted small">No clips yet.</p> : null}
      {project.clips.map((clip, i) => (
        <div key={clip.id} className={`item${selected === clip.id ? " on" : ""}`} onClick={() => onSelect(clip.id)}>
          <Film size={15} /><span className="grow ellipsis">{i + 1}. {clip.name}</span><em>{clipLength(clip).toFixed(1)}s</em>
          <button className="icon-button" aria-label="Remove clip" onClick={(e) => { e.stopPropagation(); edit((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== clip.id) })); }}><Trash size={15} /></button>
        </div>
      ))}
      <button className="ghost" onClick={upload} disabled={busy}><Upload />{busy ? "Uploading…" : "Upload a video"}</button>
      {error ? <p className="error">{error}</p> : null}
      {library.length ? <h4 className="section">Your videos</h4> : null}
      <div className="library">
        {library.slice(0, 24).map((m) => (
          <button key={m.id} className="thumb" onClick={() => { setError(null); addVideo(edit, m).catch((e: Error) => setError(e.message)); }} title={`Add ${m.name}`}>
            <video src={`${m.url}#t=0.5`} muted preload="metadata" />
            <span><Plus size={12} />{m.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function AudioPanel({ project, edit }: { project: Project; edit: Edit }) {
  const { studio } = useAccount();
  const songs = (studio?.media ?? []).filter((m) => m.kind === "audio" && !/^scene-\d+\.wav$/.test(m.name));
  const song = project.song;
  const total = totalLength(project);
  const set = (change: Partial<NonNullable<Project["song"]>>) => edit((p) => (p.song ? { ...p, song: { ...p.song, ...change } } : p), true);
  return (
    <div className="panel-body stack">
      {song ? (
        <>
          <div className="item on"><Note size={15} /><span className="grow ellipsis">{song.name}</span><button className="icon-button" aria-label="Remove song" onClick={() => edit((p) => ({ ...p, song: null }))}><Trash size={15} /></button></div>
          <Slider label="Starts at" value={song.offset} min={0} max={Math.max(0, song.duration - Math.min(total, song.duration))} step={0.1} format={formatTime} onChange={(v) => set({ offset: v })} />
          <Slider label="Volume" value={Math.round(song.volume * 100)} min={0} max={100} step={1} format={(v) => `${v}%`} onChange={(v) => set({ volume: v / 100 })} />
          <Slider label="Fade in" value={song.fadeIn} min={0} max={5} step={0.1} format={(v) => `${v.toFixed(1)}s`} onChange={(v) => set({ fadeIn: v })} />
          <Slider label="Fade out" value={song.fadeOut} min={0} max={5} step={0.1} format={(v) => `${v.toFixed(1)}s`} onChange={(v) => set({ fadeOut: v })} />
        </>
      ) : <p className="muted small">No song yet. Pick one of yours below.</p>}
      {songs.length ? <h4 className="section">Your songs</h4> : null}
      {songs.slice(0, 20).map((m) => (
        <button key={m.id} className="item" onClick={() => void setSong(edit, m).catch(() => undefined)}><Note size={15} /><span className="grow ellipsis">{m.name}</span><Plus size={14} /></button>
      ))}
    </div>
  );
}

export function CaptionsPanel({ project, edit, time, selected, onSelect }: { project: Project; edit: Edit; time: number; selected: string | null; onSelect: (id: string) => void }) {
  const total = totalLength(project);
  const add = () => {
    const id = uid();
    const start = Math.min(time, Math.max(0, total - 0.5));
    edit((p) => ({ ...p, captions: [...p.captions, { id, start, end: Math.min(total || start + 2, start + 2), text: "New caption" }].sort((a, b) => a.start - b.start) }));
    onSelect(id);
  };
  const set = (id: string, change: Partial<Project["captions"][number]>) => edit((p) => ({ ...p, captions: p.captions.map((c) => (c.id === id ? { ...c, ...change } : c)) }), true);
  return (
    <div className="panel-body stack">
      <p className="muted small">Captions are drawn on the video and kept in the export.</p>
      <button className="ghost" onClick={add}><Plus />Add a caption at {formatTime(time)}</button>
      {project.captions.map((c) => (
        <div key={c.id} className={`caption-row${selected === c.id ? " on" : ""}`} onClick={() => onSelect(c.id)}>
          <textarea className="field" rows={2} value={c.text} onChange={(e) => set(c.id, { text: e.target.value })} />
          <div className="row">
            <label className="mini">From<input type="number" step={0.1} min={0} value={c.start.toFixed(1)} onChange={(e) => set(c.id, { start: Math.min(Number(e.target.value), c.end - 0.1) })} /></label>
            <label className="mini">To<input type="number" step={0.1} min={0} value={c.end.toFixed(1)} onChange={(e) => set(c.id, { end: Math.max(Number(e.target.value), c.start + 0.1) })} /></label>
            <button className="icon-button" aria-label="Remove caption" onClick={() => edit((p) => ({ ...p, captions: p.captions.filter((x) => x.id !== c.id) }))}><Trash size={15} /></button>
          </div>
        </div>
      ))}
    </div>
  );
}

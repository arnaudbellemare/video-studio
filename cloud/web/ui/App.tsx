// The editor: rail and side panel on the left, the canvas in the middle with Layers on the right, the
// transport and the timeline below, and the account and export dialogs on top.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Reel, uploadFile } from "../api.ts";
import { decodeSong } from "../audio.ts";
import { type ExportMeasurements, exportReel } from "../export.ts";
import { type Clip, clipLength, formatTime, newProject, type Project, splitAt, totalLength } from "../project.ts";
import { uid, useProject } from "../state.ts";
import { AccessDialog, Dialog, useAccount } from "./account.tsx";
import { CreatePanel } from "./CreatePanel.tsx";
import { Back5, Coins, Export, Film, Frame, Fwd5, Layers, Logo, Note, Panel, Pause, Play, Redo, Scissors, Sparkle, Text, Undo, Upload } from "./icons.tsx";
import { AudioPanel, BackgroundPanel, CaptionsPanel, mediaDuration, VideoPanel } from "./panels.tsx";
import { Preview } from "./Preview.tsx";
import { Timeline } from "./Timeline.tsx";

type Menu = "create" | "background" | "video" | "audio" | "captions";
const MENUS: { id: Menu; label: string; Icon: typeof Sparkle }[] = [
  { id: "create", label: "Create", Icon: Sparkle },
  { id: "background", label: "Background", Icon: Frame },
  { id: "video", label: "Video", Icon: Film },
  { id: "audio", label: "Audio", Icon: Note },
  { id: "captions", label: "Captions", Icon: Text },
];

const initialMenu = (): Menu => {
  const asked = new URLSearchParams(location.search).get("menu");
  return MENUS.some((m) => m.id === asked) ? (asked as Menu) : "create";
};

export function App() {
  const { project, edit, undo, redo, replace, canUndo, canRedo } = useProject();
  const { studio, signedIn, refresh } = useAccount();
  const [menu, setMenu] = useState<Menu>(initialMenu);
  const [panelOpen, setPanelOpen] = useState(true);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(60);
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"access" | "export" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const total = totalLength(project);

  const chooseMenu = (id: Menu) => {
    setMenu(id);
    setPanelOpen(true);
    const url = new URL(location.href);
    url.searchParams.set("menu", id);
    history.replaceState(null, "", url);
  };

  // Back from Stripe Checkout.
  useEffect(() => {
    const purchase = new URLSearchParams(location.search).get("purchase");
    if (!purchase) return;
    setNotice(purchase === "cancelled" ? "Payment cancelled. Nothing was charged." : "Payment received. Your credits arrive in a few seconds.");
    const url = new URL(location.href);
    url.searchParams.delete("purchase");
    history.replaceState(null, "", url);
    if (purchase !== "cancelled") for (const ms of [2000, 6000, 15000]) setTimeout(() => void refresh(), ms);
  }, [refresh]);

  /**
   * A generated reel on the timeline. "open" builds the project fresh from the reel (its finished scenes in
   * order, its song from the right point, a caption per sung line, fresh file links). "update" is for a reel
   * that is still being made and already open: it only adds scenes that finished since, where they belong,
   * refreshes file links, and leaves the person's edits (order, trims, splits, captions) alone; any other
   * project is never touched.
   */
  const openReel = useCallback(async (reel: Reel, mode: "open" | "update" = "open") => {
    const media = studio?.media ?? [];
    const song = media.find((m) => m.ref === reel.song) ?? null;
    const songDuration = song ? await mediaDuration(song.url, "audio").catch(() => 0) : 0;
    const scenes = (await Promise.all(reel.scenes.map(async (scene, index) => {
      if (scene.take?.status !== "succeeded" || !scene.take.clip) return null;
      const duration = await mediaDuration(scene.take.clip, "video").catch(() => scene.seconds);
      return { index, scene, url: scene.take.clip, duration };
    }))).filter((s) => s !== null);
    const clipOf = (s: (typeof scenes)[number]): Clip => ({ id: uid(), name: `Scene ${s.index + 1}`, url: s.url, duration: s.duration, trimIn: 0, trimOut: Math.min(s.duration, s.scene.cut ?? s.scene.seconds), scene: { reelId: reel.id, index: s.index } });
    const freshSong = song ? { url: song.url, name: song.name, duration: songDuration, offset: reel.songStart ?? 0, volume: 1, fadeIn: 0, fadeOut: 1.5 } : null;
    if (mode === "open") {
      let at = 0;
      const captions = scenes.flatMap((s) => {
        const length = Math.min(s.duration, s.scene.cut ?? s.scene.seconds);
        const start = at;
        at += length;
        return s.scene.line ? [{ id: uid(), start, end: start + length, text: s.scene.line }] : [];
      });
      replace({ ...newProject(), title: reel.title, aspect: reel.aspect, reelId: reel.id, clips: scenes.map(clipOf), captions, song: freshSong });
      return;
    }
    edit((p) => {
      if (p.reelId !== reel.id) return p;
      const urls = new Map(scenes.map((s) => [s.index, s.url]));
      let clips = p.clips.map((c) => (c.scene && urls.has(c.scene.index) && c.url !== urls.get(c.scene.index) ? { ...c, url: urls.get(c.scene.index) as string } : c));
      const present = new Set(clips.map((c) => c.scene?.index).filter((i) => i !== undefined));
      for (const s of scenes) {
        if (present.has(s.index)) continue;
        const after = clips.findIndex((c) => c.scene !== undefined && c.scene.index > s.index);
        clips = after < 0 ? [...clips, clipOf(s)] : [...clips.slice(0, after), clipOf(s), ...clips.slice(after)];
      }
      const song = p.song && freshSong && p.song.name === freshSong.name && p.song.url !== freshSong.url ? { ...p.song, url: freshSong.url } : p.song ?? freshSong;
      const next = { ...p, clips, song };
      return JSON.stringify(next) === JSON.stringify(p) ? p : next;
    }, true);
  }, [studio, edit, replace]);

  // ?reel=<id> (from the studio's "Edit in Takeframe"): open that reel once the account has loaded.
  const askedReel = useRef(new URLSearchParams(location.search).get("reel"));
  useEffect(() => {
    const id = askedReel.current;
    if (!id || !studio) return;
    askedReel.current = null;
    void api<{ reel: Reel }>("GET", `/v1/reels/${encodeURIComponent(id)}`).then((r) => openReel(r.reel, "open")).catch((e: Error) => setNotice(`Could not open that reel: ${e.message}`));
    const url = new URL(location.href);
    url.searchParams.delete("reel");
    history.replaceState(null, "", url);
  }, [studio, openReel]);

  // Keyboard: space plays, ⌘Z / ⇧⌘Z undo and redo, Delete removes the selected clip or caption.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea");
      if (typing) return;
      if (e.code === "Space") { e.preventDefault(); setPlaying((p) => !p); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); (e.shiftKey ? redo : undo)(); }
      if ((e.key === "Delete" || e.key === "Backspace") && selected) {
        edit((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== selected), captions: p.captions.filter((c) => c.id !== selected) }));
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, edit, selected]);

  useEffect(() => { if (time > total) setTime(total); }, [total, time]);

  const seek = (t: number) => setTime(Math.min(total, Math.max(0, t)));
  const togglePlay = () => {
    if (!playing && time >= total - 0.05) setTime(0);
    setPlaying(!playing);
  };

  return (
    <div className="app">
      <nav className="rail" aria-label="Tools">
        {MENUS.map(({ id, label, Icon }) => (
          <button key={id} className={`rail-item${menu === id && panelOpen ? " on" : ""}`} onClick={() => chooseMenu(id)}>
            <span className="rail-icon"><Icon size={20} /></span>
            <span>{label}</span>
          </button>
        ))}
        <div className="rail-spacer" />
        <button className="rail-item" onClick={() => chooseMenu("video")}><span className="rail-icon"><Upload size={20} /></span><span>Upload</span></button>
      </nav>

      {panelOpen ? (
        <aside className="side">
          <div className="brand">
            <Logo /><strong>Takeframe</strong>
            <button className="icon-button" aria-label="Close panel" onClick={() => setPanelOpen(false)}><Panel /></button>
          </div>
          <div className="panel-title">{(() => { const m = MENUS.find((x) => x.id === menu) as (typeof MENUS)[number]; return <><m.Icon size={18} /><h3>{m.label}</h3></>; })()}</div>
          <div className="panel-scroll">
            {menu === "create" ? <CreatePanel project={project} edit={edit} openReel={openReel} onSignIn={() => setDialog("access")} /> : null}
            {menu === "background" ? <BackgroundPanel project={project} edit={edit} /> : null}
            {menu === "video" ? <VideoPanel project={project} edit={edit} selected={selected} onSelect={setSelected} /> : null}
            {menu === "audio" ? <AudioPanel project={project} edit={edit} /> : null}
            {menu === "captions" ? <CaptionsPanel project={project} edit={edit} time={time} selected={selected} onSelect={setSelected} /> : null}
          </div>
        </aside>
      ) : null}

      <main className="work">
        <div className="topbar">
          {!panelOpen ? <button className="icon-button" aria-label="Open panel" onClick={() => setPanelOpen(true)}><Panel /></button> : null}
          <input className="title-input" value={project.title} onChange={(e) => edit((p) => ({ ...p, title: e.target.value }), true)} aria-label="Reel title" />
          <div className="grow" />
          <button className="icon-button" onClick={undo} disabled={!canUndo} aria-label="Undo"><Undo /></button>
          <button className="icon-button" onClick={redo} disabled={!canRedo} aria-label="Redo"><Redo /></button>
          <button className="access" onClick={() => setDialog("access")}>
            {signedIn ? <><Coins size={15} />{studio?.credits.balance ?? "…"}</> : "Access"}
          </button>
          <button className="export" onClick={() => setDialog("export")} disabled={!project.clips.length}><Export size={16} />Export</button>
        </div>
        {notice ? <div className="toast" onClick={() => setNotice(null)}>{notice}</div> : null}

        <div className="middle">
          <div className="canvas-area">
            <Preview project={project} time={time} playing={playing} onTime={setTime} onEnded={() => setPlaying(false)} />
          </div>
          <aside className="layers">
            <h4 className="section"><Layers size={14} /> Layers</h4>
            {project.captions.length ? <div className="layer"><Text size={14} />Captions <em>{project.captions.length}</em></div> : null}
            {project.clips.map((clip, i) => (
              <div key={clip.id} className={`layer${selected === clip.id ? " on" : ""}`} onClick={() => setSelected(clip.id)}><Film size={14} /><span className="ellipsis">{i + 1}. {clip.name}</span><em>{clipLength(clip).toFixed(1)}s</em></div>
            ))}
            {project.song ? <div className="layer"><Note size={14} /><span className="ellipsis">{project.song.name}</span></div> : null}
            {!project.clips.length && !project.song ? <p className="muted small center">No layers</p> : null}
          </aside>
        </div>

        <div className="transport">
          <button className="icon-button" aria-label="Split at playhead" disabled={!project.clips.length} onClick={() => edit((p) => splitAt(p, time, uid))}><Scissors /></button>
          <input className="zoom" type="range" min={15} max={200} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Timeline zoom" />
          <div className="grow" />
          <span className="time">{formatTime(time)}</span>
          <button className="icon-button" aria-label="Back 5 seconds" onClick={() => seek(time - 5)}><Back5 /></button>
          <button className="play" aria-label={playing ? "Pause" : "Play"} onClick={togglePlay} disabled={!project.clips.length}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
          <button className="icon-button" aria-label="Forward 5 seconds" onClick={() => seek(time + 5)}><Fwd5 /></button>
          <span className="time muted">{formatTime(total)}</span>
          <div className="grow" />
          <select className="aspect" value={project.aspect} onChange={(e) => edit((p) => ({ ...p, aspect: e.target.value as Project["aspect"] }))} aria-label="Aspect">
            <option value="9:16">9:16</option><option value="1:1">1:1</option><option value="16:9">16:9</option>
          </select>
        </div>
        <Timeline project={project} time={time} zoom={zoom} selected={selected} onSelect={setSelected} onSeek={(t) => { setPlaying(false); seek(t); }} edit={edit} />
      </main>

      {dialog === "access" ? <AccessDialog onClose={() => setDialog(null)} /> : null}
      {dialog === "export" ? <ExportDialog project={project} onClose={() => setDialog(null)} onSaved={() => void refresh()} /> : null}
    </div>
  );
}

function ExportDialog({ project, onClose, onSaved }: { project: Project; onClose: () => void; onSaved: () => void }) {
  const { studio, signedIn } = useAccount();
  const [share, setShare] = useState(0);
  const [note, setNote] = useState("Ready");
  const [file, setFile] = useState<{ blob: Blob; url: string; qa: ExportMeasurements } | null>(null);
  // The preview link holds the whole file in memory until it is let go.
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reel = studio?.reels.find((r) => r.id === project.reelId) ?? null;
  const name = `${project.title.replace(/[^\w\- ]+/g, "").trim() || "reel"}.mp4`;

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const song = project.song ? await decodeSong(await (await fetch(project.song.url)).arrayBuffer()) : null;
      const { blob, qa } = await exportReel(project, song, (s, n) => { setShare(s); setNote(n); });
      setFile({ blob, url: URL.createObjectURL(blob), qa });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  const save = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const media = await uploadFile(file.blob, name, (s) => setNote(`Saving… ${Math.round(s * 100)}%`));
      if (reel && reel.status === "approved" && reel.scenes.every((s) => s.take?.status === "succeeded")) {
        await api("POST", `/v1/reels/${reel.id}/finish`, { video: media.ref, qa: { flash: file.qa.flash, ...(file.qa.tags ? { tags: file.qa.tags } : {}) } });
        setSaved("Saved to your reels.");
      } else setSaved("Saved to your videos.");
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog title="Export" onClose={onClose}>
      <p className="muted small">{project.aspect} · {formatTime(totalLength(project))} · MP4, made in your browser</p>
      {!file ? (
        <>
          <div className="progress"><div style={{ width: `${Math.round(share * 100)}%` }} /></div>
          <p className="muted small">{note}</p>
          <button className="primary" onClick={() => void start()} disabled={busy}>{busy ? "Exporting…" : "Export MP4"}</button>
        </>
      ) : (
        <div className="stack">
          <video className="export-preview" src={file.url} controls playsInline />
          <p className="muted small" data-testid="export-checks">
            Checks: {file.qa.flash.worstPerSecond <= 3 ? "no strobing" : `${file.qa.flash.worstPerSecond} flashes in one second (over 3)`}
            {file.qa.tags ? ` · colour ${file.qa.tags.primaries ?? "untagged"}/${file.qa.tags.transfer ?? "untagged"}, ${file.qa.tags.range ?? "?"} range · ${file.qa.tags.frames ?? "?"} frames · ${file.qa.tags.audio ? "sound" : "no sound"}` : " · the file could not be read back"}
          </p>
          <div className="row">
            <a className="primary grow center" href={file.url} download={name}>Download</a>
            {signedIn ? <button className="ghost grow" onClick={() => void save()} disabled={busy || Boolean(saved)}>{saved ?? (busy ? note : reel ? "Save to my reels" : "Save to my videos")}</button> : null}
          </div>
        </div>
      )}
      {error ? <p className="error">{error}</p> : null}
    </Dialog>
  );
}

// Create: a picture (the character) and a song become a reel of singing scenes. The page plans the scenes,
// gets the exact price, and after the person approves it, cuts each scene's slice of the song, starts the
// scenes and asks about them until their clips are ready; each clip lands on the timeline as it arrives.
import { useEffect, useState } from "react";
import { api, ApiError, type Media, type Reel, uploadFile } from "../api.ts";
import { decodeSong, wavSlice } from "../audio.ts";
import { type Aspect, formatTime, type Project } from "../project.ts";
import { useAccount } from "./account.tsx";
import { Coins, Note, Redo2, Sparkle, Upload } from "./icons.tsx";

type Props = { project: Project; edit: (change: (p: Project) => Project) => void; openReel: (reel: Reel, mode?: "open" | "update") => Promise<void>; onSignIn: () => void };

const SHOTS = ["close-up on the face", "medium shot", "wide shot showing the whole place", "low angle, looking up", "slow push-in", "handheld tracking shot", "over-the-shoulder shot", "dramatic side light"];
const POLL_MS = 5000;
/** Reels being followed, for the whole page: switching panels must not start a second follower. */
const watching = new Set<string>();

export function CreatePanel({ project, edit, openReel, onSignIn }: Props) {
  const { studio, signedIn, refresh } = useAccount();
  const [picture, setPicture] = useState<Media | null>(null);
  const [song, setSong] = useState<Media | null>(null);
  const [songBuffer, setSongBuffer] = useState<AudioBuffer | null>(null);
  const [style, setStyle] = useState<string>("");
  const [aspect, setAspect] = useState<Aspect>("9:16");
  const [start, setStart] = useState(0);
  const [scenes, setScenes] = useState(3);
  const [seconds, setSeconds] = useState(6);
  const [sing, setSing] = useState(true);
  const [idea, setIdea] = useState("");
  const [lines, setLines] = useState("");
  const [quote, setQuote] = useState<Reel | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => { if (studio?.styles.length && !style) setStyle(studio.styles[0].id); }, [studio, style]);

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  };

  /** Asks about a reel's running scenes until none is running, opening it on the timeline as clips land. */
  const watch = async (reelId: string) => {
    if (watching.has(reelId)) return;
    watching.add(reelId);
    try {
      for (;;) {
        let reel = (await api<{ reel: Reel }>("GET", `/v1/reels/${reelId}`)).reel;
        const running = reel.scenes.map((s, i) => (s.take?.status === "running" ? i : -1)).filter((i) => i >= 0);
        for (const i of running) reel = (await api<{ reel: Reel }>("POST", `/v1/reels/${reelId}/scenes/${i + 1}/poll`)).reel;
        await openReel(reel, "update");
        if (!reel.scenes.some((s) => s.take?.status === "running")) break;
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
    } finally {
      watching.delete(reelId);
      void refresh();
    }
  };

  // Reels still being made (after a reload) keep updating.
  useEffect(() => {
    for (const reel of studio?.reels ?? []) if (reel.scenes.some((s) => s.take?.status === "running")) void watch(reel.id);
  }, [studio?.reels]);

  if (!signedIn) {
    return (
      <div className="panel-body">
        <p className="muted">Sign in to make a reel: a picture and a song in, a music video out.</p>
        <button className="primary" onClick={onSignIn}>Sign in</button>
      </div>
    );
  }
  if (!studio) return <div className="panel-body"><p className="muted">Loading…</p></div>;

  if (!studio.rights.accepted) {
    return (
      <div className="panel-body stack">
        <h4 className="section">Before you upload</h4>
        <p className="rights">{studio.rights.text}</p>
        <label className="check"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} /> I accept this statement</label>
        <button className="primary" disabled={!accepted || Boolean(busy)} onClick={() => void run("rights", async () => { await api("POST", "/v1/rights", { version: studio.rights.version }); await refresh(); })}>Continue</button>
        {error ? <p className="error">{error}</p> : null}
      </div>
    );
  }

  const pick = (accept: string, then: (file: File) => Promise<void>) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => { const file = input.files?.[0]; if (file) void run("upload", () => then(file)); };
    input.click();
  };
  const choosePicture = () => pick("image/png,image/jpeg,image/webp", async (file) => { setPicture(await uploadFile(file, file.name)); void refresh(); });
  const chooseSong = () => pick("audio/*", async (file) => {
    setSongBuffer(await decodeSong(await file.arrayBuffer()));
    setSong(await uploadFile(file, file.name));
    setStart(0);
    void refresh();
  });
  const useLibrarySong = async (media: Media) => run("song", async () => {
    setSongBuffer(await decodeSong(await (await fetch(media.url)).arrayBuffer()));
    setSong(media);
    setStart(0);
  });

  const songLength = songBuffer?.duration ?? 0;
  const span = scenes * seconds;
  const lineList = lines.split("\n").map((l) => l.trim());
  const sceneIdeas = idea.split("\n").map((l) => l.trim()).filter(Boolean);

  const plan = () => ({
    title: (idea.trim() || "My reel").slice(0, 80),
    aspect,
    song: song?.ref ?? null,
    songStart: song ? start : undefined,
    style: style || undefined,
    cast: picture ? [{ name: "STAR", image: picture.ref, kind: "character" }] : [],
    scenes: Array.from({ length: scenes }, (_, i) => {
      const base = sceneIdeas.length > 1 ? sceneIdeas[i % sceneIdeas.length] : sceneIdeas[0] ?? "STAR performs the song";
      return {
        with: ["STAR"],
        ...(sing && song ? { singer: "STAR", lipSync: true } : {}),
        prompt: `${base}. ${SHOTS[i % SHOTS.length]}.`.slice(0, 600),
        seconds,
        cut: seconds,
        ...(lineList[i] ? { line: lineList[i].slice(0, 300) } : {}),
      };
    }),
  });

  const getQuote = () => run("quote", async () => {
    if (!picture) throw new Error("add a picture of your character first");
    if (sing && !song) throw new Error("add the song they sing");
    setQuote((await api<{ reel: Reel }>("POST", "/v1/reels/quote", { plan: plan() })).reel);
  });

  const approve = () => run("approve", async () => {
    if (!quote || !picture) return;
    await api("POST", `/v1/reels/${quote.id}/approve`, { credits: quote.credits });
    await refresh();
    await openReel(quote, "open");
    // Each scene exactly as priced: its slice of the song (when it sings), then the start. Scenes run at the
    // model in parallel.
    let at = quote.songStart ?? 0;
    for (const [i, scene] of quote.scenes.entries()) {
      let audio: string | null = null;
      const from = at;
      at += scene.cut ?? scene.seconds;
      if (scene.lipSync && songBuffer) {
        const slice = wavSlice(songBuffer, from, scene.seconds);
        audio = (await uploadFile(slice, `scene-${i + 1}.wav`)).ref;
      }
      try {
        await api("POST", `/v1/reels/${quote.id}/scenes/${i + 1}/start`, { images: [picture.ref], audio });
      } catch (e) {
        if (!(e instanceof ApiError && e.code === "already_started")) throw e;
      }
    }
    const reelId = quote.id;
    setQuote(null);
    void watch(reelId);
  });

  const reels = studio.reels.filter((r) => r.status !== "quoted" && r.status !== "expired");
  const songs = studio.media.filter((m) => m.kind === "audio" && m.source === "upload" && !/^scene-\d+\.wav$/.test(m.name));

  return (
    <div className="panel-body stack">
      {!studio.generation.available ? <p className="notice">Video generation is offline right now. You can still edit and export.</p> : null}

      <h4 className="section">Character</h4>
      <button className="drop" onClick={choosePicture} disabled={Boolean(busy)}>
        {picture ? <img src={picture.url} alt="" /> : <><Upload /><span>Add a picture</span><em>PNG, JPEG or WebP</em></>}
      </button>

      <h4 className="section">Song</h4>
      <div className="row">
        <button className="ghost grow" onClick={chooseSong} disabled={Boolean(busy)}><Note />{song ? song.name : "Upload a song"}</button>
      </div>
      {!song && songs.length ? (
        <div className="chips">{songs.slice(0, 6).map((m) => <button key={m.id} className="chip" onClick={() => void useLibrarySong(m)}>{m.name}</button>)}</div>
      ) : null}
      {song && songLength ? (
        <Slider label="Starts at" value={start} min={0} max={Math.max(0, songLength - span)} step={0.1} format={(v) => formatTime(v)} onChange={setStart} />
      ) : null}

      <h4 className="section">Style</h4>
      <div className="styles">
        {studio.styles.map((s) => (
          <button key={s.id} className={`style${style === s.id ? " on" : ""}`} onClick={() => setStyle(s.id)} title={s.tagline}>
            <strong>{s.name}</strong><span>{s.tagline}</span>
          </button>
        ))}
      </div>

      <h4 className="section">Scenes</h4>
      <Slider label="Scenes" value={scenes} min={1} max={studio.generation.maxScenes} step={1} onChange={(v) => setScenes(Math.round(v))} />
      <Slider label="Seconds each" value={seconds} min={5} max={10} step={1} onChange={(v) => setSeconds(Math.round(v))} />
      <div className="segmented">
        {(["9:16", "1:1", "16:9"] as Aspect[]).map((a) => <button key={a} className={aspect === a ? "on" : ""} onClick={() => setAspect(a)}>{a}</button>)}
      </div>
      <label className="check"><input type="checkbox" checked={sing} onChange={(e) => setSing(e.target.checked)} /> They sing the song</label>

      <h4 className="section">What happens</h4>
      <textarea className="field" rows={3} placeholder={"STAR sings on a rooftop at night\n(one line per scene for different scenes)"} value={idea} onChange={(e) => setIdea(e.target.value)} />
      <textarea className="field" rows={3} placeholder="Words sung in each scene, one line per scene (optional)" value={lines} onChange={(e) => setLines(e.target.value)} />

      {quote ? (
        <div className="quote">
          <div className="row between"><span>{quote.scenes.length} scenes · {span}s</span><strong><Coins size={15} /> {quote.credits}</strong></div>
          <p className="muted small">Your balance: {studio.credits.balance} credits. Scenes that fail are refunded.</p>
          <div className="row">
            <button className="ghost" onClick={() => setQuote(null)}>Change</button>
            <button className="primary grow" disabled={Boolean(busy) || studio.credits.balance < quote.credits} onClick={() => void approve()}>
              {busy === "approve" ? "Starting…" : `Approve ${quote.credits} credits`}
            </button>
          </div>
          {studio.credits.balance < quote.credits ? <p className="muted small">You need {quote.credits - studio.credits.balance} more credits.</p> : null}
        </div>
      ) : (
        <button className="primary" disabled={Boolean(busy) || !studio.generation.available} onClick={() => void getQuote()}><Sparkle />{busy === "quote" ? "Pricing…" : "Get the price"}</button>
      )}
      {busy === "upload" || busy === "song" ? <p className="muted small">Uploading…</p> : null}
      {error ? <p className="error">{error}</p> : null}

      {reels.length ? <h4 className="section">Your reels</h4> : null}
      {reels.map((reel) => {
        const done = reel.scenes.filter((s) => s.take?.status === "succeeded").length;
        const failed = reel.scenes.filter((s) => s.take?.status === "failed").length;
        return (
          <button key={reel.id} className={`reel${project.reelId === reel.id ? " on" : ""}`} onClick={() => void run("open", () => openReel(reel, "open"))}>
            <strong>{reel.title}</strong>
            <span className="muted small">{done}/{reel.scenes.length} scenes{failed ? ` · ${failed} refunded` : ""} · {reel.status === "succeeded" ? "saved" : reel.status}</span>
            {reel.scenes.some((s) => s.take?.status === "running") ? <Redo2 size={14} /> : null}
          </button>
        );
      })}
    </div>
  );
}

export function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <label className="slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <em>{format ? format(value) : value}</em>
    </label>
  );
}

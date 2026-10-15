// The reel being edited: clips back to back on one video track, the song under them, timed captions, and the
// frame around the video. Pure data and pure functions; the preview and the export both read it.

export type Aspect = "9:16" | "1:1" | "16:9";

export type Clip = {
  id: string;
  name: string;
  url: string;
  /** Length of the source file, seconds. */
  duration: number;
  /** The part of the source that plays, seconds into the file. */
  trimIn: number;
  trimOut: number;
  /**
   * Seconds into the played part after which the frame holds: a sung take that stopped following the song is left
   * there (sync repair), and the scene keeps its length on the song.
   */
  holdFrom?: number;
  /** Set when the clip is a scene of a generated reel. */
  scene?: { reelId: string; index: number };
};

export type Song = { url: string; name: string; duration: number; offset: number; volume: number; fadeIn: number; fadeOut: number };
export type Caption = { id: string; start: number; end: number; text: string };
export type BackgroundKind = "gradient" | "color" | "blurred" | "none";
export type Background = { kind: BackgroundKind; value: string; padding: number; radius: number; shadow: number };

export type Project = { title: string; aspect: Aspect; clips: Clip[]; song: Song | null; captions: Caption[]; background: Background; reelId: string | null };

export const OUTPUT_SIZE: Record<Aspect, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
  "16:9": { width: 1920, height: 1080 },
};

export const GRADIENTS: { id: string; stops: string[]; angle: number }[] = [
  { id: "dusk", stops: ["#ff9a8b", "#ff6a88", "#7f5af0"], angle: 135 },
  { id: "lagoon", stops: ["#0f2027", "#2c7da0", "#a9def9"], angle: 160 },
  { id: "peach", stops: ["#ffe0c2", "#ffb38a", "#ff7e5f"], angle: 120 },
  { id: "aurora", stops: ["#00c9a7", "#845ec2", "#2c1a5a"], angle: 150 },
  { id: "citrus", stops: ["#f9f871", "#ffc75f", "#ff9671"], angle: 110 },
  { id: "noir", stops: ["#232526", "#414345", "#0b0b0c"], angle: 180 },
  { id: "bubblegum", stops: ["#fbc2eb", "#a18cd1"], angle: 135 },
  { id: "ocean", stops: ["#1a2a6c", "#2a5298", "#58b4ff"], angle: 145 },
  { id: "ember", stops: ["#3a0ca3", "#f72585", "#ffb703"], angle: 125 },
  { id: "mint", stops: ["#d4fc79", "#96e6a1", "#3fbf9f"], angle: 135 },
  { id: "plum", stops: ["#41295a", "#2f0743"], angle: 160 },
  { id: "sky", stops: ["#e0f2ff", "#9bd0ff", "#5aa9ff"], angle: 180 },
];

export const COLORS = ["#0b0b0c", "#ffffff", "#f4efe6", "#ffd6e0", "#ffe9a8", "#c8f7dc", "#bde0fe", "#cdb4db", "#ff5d5d", "#ff9f1c", "#2ec4b6", "#3a86ff"];

export const newProject = (): Project => ({
  title: "Untitled reel",
  aspect: "9:16",
  clips: [],
  song: null,
  captions: [],
  background: { kind: "gradient", value: "dusk", padding: 6, radius: 4, shadow: 6 },
  reelId: null,
});

export const clipLength = (clip: Clip) => Math.max(0, clip.trimOut - clip.trimIn);
export const totalLength = (project: Project) => project.clips.reduce((sum, clip) => sum + clipLength(clip), 0);

/** Where each clip starts on the timeline. */
export function clipStarts(project: Project): number[] {
  const starts: number[] = [];
  let at = 0;
  for (const clip of project.clips) {
    starts.push(at);
    at += clipLength(clip);
  }
  return starts;
}

/** The time inside a clip's file `into` seconds into its played part: held from `holdFrom` and at its end. */
export const sourceTime = (clip: Clip, into: number) => clip.trimIn + Math.min(Math.max(0, into), clipLength(clip), clip.holdFrom ?? Infinity);

/** The clip playing at timeline time `t` and the time inside its file, or null past the end. */
export function clipAt(project: Project, t: number): { clip: Clip; index: number; local: number } | null {
  let at = 0;
  for (const [index, clip] of project.clips.entries()) {
    const length = clipLength(clip);
    if (t < at + length || index === project.clips.length - 1) {
      if (t > at + length + 1e-6) return null;
      return { clip, index, local: sourceTime(clip, t - at) };
    }
    at += length;
  }
  return null;
}

export const captionAt = (project: Project, t: number) => project.captions.find((c) => t >= c.start && t < c.end) ?? null;

/** The song's gain at timeline time `t`: its volume, faded in from the start and out before the end. */
export function songGain(song: Song, t: number, total: number): number {
  let gain = song.volume;
  if (song.fadeIn > 0 && t < song.fadeIn) gain *= Math.max(0, t / song.fadeIn);
  if (song.fadeOut > 0 && t > total - song.fadeOut) gain *= Math.max(0, (total - t) / song.fadeOut);
  return gain;
}

/** Splits the clip under `t` into two at that point. */
export function splitAt(project: Project, t: number, newId: () => string): Project {
  const hit = clipAt(project, t);
  if (!hit) return project;
  const { clip, index, local } = hit;
  if (local - clip.trimIn < 0.1 || clip.trimOut - local < 0.1) return project;
  const clips = [...project.clips];
  clips.splice(index, 1, { ...clip, trimOut: local }, { ...clip, id: newId(), trimIn: local });
  return { ...project, clips };
}

export const formatTime = (seconds: number) => {
  const s = Math.max(0, seconds);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

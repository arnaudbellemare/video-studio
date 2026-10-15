// The reel styles ("cannons"): the same JSON files as the Node studio (../../styles), bundled into the Worker.
import s0 from "../../styles/anime.json";
import s1 from "../../styles/cinematic.json";
import s2 from "../../styles/claymation.json";
import s3 from "../../styles/neon-night.json";
import s4 from "../../styles/phone-lofi.json";
import s5 from "../../styles/plush-3d.json";
import s6 from "../../styles/vhs-90s.json";

export type ReelStyle = { id: string; order: number; name: string; tagline: string; pace: "calm" | "music" | "hype"; look: string };

export const STYLES: ReelStyle[] = ([s0, s1, s2, s3, s4, s5, s6] as ReelStyle[]).sort((a, b) => a.order - b.order);

export const styleById = (id: string | undefined) => (id ? STYLES.find((s) => s.id === id) ?? null : null);

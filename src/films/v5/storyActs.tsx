import React from "react";
import { BrandMark, COS_LOGO_PATH } from "../../brand/BrandMark";
import { Bot, Brain, Check, FileText, MessageCircle, RotateCcw, Sparkles, UserCheck } from "lucide-react";
import { Button, Card, Chip, Glyph, IconTile, Person, Pointer, Step, typedText } from "../v3/kit";
import type { Stage } from "../stage";
import { useStage } from "../stage";
import { EdgeWord, GEIST, GMONO, Grain, Grid, INK, L, MATERIALS, PAPER, PEARL, Relief, SANS, SERIF, Vignette, q, snap, type ReliefFrame } from "./kit";
import { OPENING_CUTS, type ACT2 } from "./slottedActs";
import { BRAND, S } from "./slots";
import { V5_DEFAULT_BRAND } from "./defaults";
import { horizonColors, rgba } from "./brandTheme";
import { ShotBody, ShotCard } from "./shotCards";

/** The customer's accent stands in for the status green (approval dot, approve glow, "ok" pills); unset, the original green. */
const OK = BRAND.accent ?? L.ok;
const OK_GLOW = BRAND.accent ? rgba(BRAND.accent, 0.45) : "rgba(74,158,92,.45)";

/**
 * V5 recomposed for a 9:16 story (1080x1920). Nothing here runs in 16:9: CompanyOSV5
 * picks these cuts only when the stage is tall. Same cues, same timings, same words —
 * the layout is redrawn for a phone: the line stays a horizontal thread the camera
 * dollies along, but type is sized for a hand-held screen, stacks vertically, and every
 * word and UI element sits inside Meta's Stories safe zone (stage.safe). Only textures,
 * glow and the line itself run past it.
 */

type P = { t: number; g: number };
type Frame = (typeof ACT2)[number];

/** Where things sit in the tall frame. */
function geo(st: Stage) {
  const lineY = Math.round(st.cy + 92);
  return {
    lineY,
    /** The material's edge in Act I; the line rises out of it. */
    edgeY: lineY + 110,
    /** Horizon rim (top of the dark planet) before it rises. */
    horizonY: st.H - st.safe.bottom + 172,
    headerY: st.safe.top + 20,
    side: st.safe.side,
    inner: st.W - st.safe.side * 2,
  };
}

/** Text passing through the side margins fades out instead of crossing them. */
function sideMask(st: Stage): React.CSSProperties {
  const a = st.safe.side;
  const image = `linear-gradient(90deg, transparent ${a}px, #000 ${a + 90}px, #000 ${st.W - a - 90}px, transparent ${st.W - a}px)`;
  return { WebkitMaskImage: image, maskImage: image };
}

/** Splits a headline into two even lines, preferring a break after punctuation. */
function balanced(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 3 || text.length < 14) return [text];
  let best = 1;
  let bestScore = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const a = words.slice(0, i).join(" ").length;
    const b = words.slice(i).join(" ").length;
    const score = Math.abs(a - b) - (/[,.:;]$/.test(words[i - 1]) ? 4 : 0);
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

/** Fits one line of `chars` characters (average glyph `em` wide) inside the safe width. */
const fit = (st: Stage, chars: number, em: number, max: number) => Math.min(max, Math.floor((st.W - st.safe.side * 2) / (Math.max(3, chars) * em)));

/* ============================== ACT I · materials ============================== */

const reliefFrame = (st: Stage): ReliefFrame => ({ w: st.W, h: st.H, edgeY: geo(st).edgeY, radius: 1250 });

export const StoryMaterialCut: React.FC<P & { index: number }> = ({ t, g, index }) => {
  const st = useStage();
  const G = geo(st);
  const cut = OPENING_CUTS[index];
  const m = MATERIALS[cut.first];
  const held = cut.first !== index;
  const heldT = t + (index - cut.first) * 12;
  const drift = index === OPENING_CUTS.length - 1 ? Math.max(0, t - 2) * 0.9 : 0;
  const size = fit(st, cut.text.length, 0.44, 210);
  return (
    <>
      <Relief m={m} id={`m${cut.first}`} push={1 + g * 0.0011} frame={reliefFrame(st)} />
      <EdgeWord text={cut.text} t={heldT} color={m.ink} enter={!held} blur={drift} top={G.edgeY - 18 - size} size={size} />
      <Grain frame={g} w={st.W} h={st.H} />
      <Vignette strength={0.35} />
    </>
  );
};

/** Two beats: the word dissolves and the curved edge flattens into the line. */
export const StoryFlatten: React.FC<P> = ({ t, g }) => {
  const st = useStage();
  const G = geo(st);
  const k = q(t, 0, 22);
  const lineY = G.edgeY + (G.lineY - G.edgeY) * q(t, 8, 16);
  return (
    <>
      <div style={{ position: "absolute", inset: 0, background: "#000" }} />
      <div style={{ position: "absolute", inset: 0, opacity: 1 - q(t, 4, 14) }}>
        <Relief m={MATERIALS[16]} id="flat" push={1 + g * 0.0011} flatten={k} fade={k} frame={reliefFrame(st)} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: lineY - 1, height: 2, background: "#fff", opacity: q(t, 6, 10), boxShadow: "0 0 18px rgba(255,255,255,.6)" }} />
    </>
  );
};

/* ============================== ACT II · the line ============================== */

const NODE_X = [360, 620, 880, 1140, 1400, 1660];
/** The zoom-1 shots show the whole line; 1300 world px must fit the safe width, so they sit at this zoom. */
const OVERVIEW_ZOOM = 0.68;

const Header: React.FC<{ st: Stage; left: string; right?: string; color: string }> = ({ st, left, right, color }) => {
  const G = geo(st);
  // 26px unless a long brand name and label would not fit the width (then smaller).
  const size = Math.min(26, Math.floor((G.inner - 140) / (Math.max(left.length, 1) * 0.74)));
  const style: React.CSSProperties = { position: "absolute", top: G.headerY, fontFamily: GMONO, fontSize: size, letterSpacing: "0.13em", color, whiteSpace: "nowrap" };
  return (
    <>
      <div style={{ ...style, left: G.side }}>{left}</div>
      {right ? <div style={{ ...style, right: G.side }}>{right}</div> : null}
    </>
  );
};

export const StoryLineCut: React.FC<P & { frame: Frame }> = ({ t, frame }) => {
  const st = useStage();
  const G = geo(st);
  const fg = frame.dark ? "#fff" : "#000";
  const dim = frame.dark ? "rgba(255,255,255,.55)" : "rgba(0,0,0,.55)";
  const overview = frame.zoom === 1;
  const zoom = (overview ? OVERVIEW_ZOOM : frame.zoom) * (1 + t * 0.004);
  const pulseX = frame.pulse ? 200 + ((t / 12) * 1560) : -100;
  const sx = (x: number) => st.cx + (x - frame.focus) * zoom;
  const ring = Math.max(20, 26 / zoom);
  const showLabels = frame.word === undefined;
  // Nodes whose dot is on screen, the one nearest the camera first.
  const onScreen = NODE_X.map((x, index) => ({ index, px: sx(x) })).filter(({ index, px }) => index <= frame.upto && px >= G.side - 30 && px <= st.W - G.side + 30);
  const nearest = onScreen.reduce((best, n) => (Math.abs(n.px - st.cx) < Math.abs(best.px - st.cx) - 1 ? n : best), onScreen[0] ?? { index: -1, px: 0 });
  const labels = onScreen.map((n) => ({ ...n, above: overview ? n.index % 2 === 0 : n.index === nearest.index }));
  return (
    <>
      <Grid dark={frame.dark} zoom={zoom} offsetX={frame.focus} />
      <div style={{ position: "absolute", left: st.cx, top: G.lineY, width: 0, height: 0, transform: `scale(${zoom}) translateX(${-frame.focus}px)`, transformOrigin: "0 0" }}>
        <div style={{ position: "absolute", left: -2000, width: 6000, top: -Math.max(1, 1.4 / zoom), height: Math.max(2, 2.8 / zoom), background: fg }} />
        {frame.pulse ? <div style={{ position: "absolute", left: pulseX - 80, width: 160, top: -2, height: Math.max(4, 5 / zoom), background: `linear-gradient(90deg, transparent, ${fg}, transparent)`, filter: "blur(1px)" }} /> : null}
        {NODE_X.map((x, index) => {
          if (index > frame.upto) return null;
          const popping = frame.pop === index;
          const s = popping ? 0.4 + 0.6 * q(t, 0, 5) + 0.25 * Math.sin(Math.PI * q(t, 0, 7)) : 1;
          const lit = frame.pulse ? pulseX > x - 40 : true;
          const dot = index === 4 ? (frame.approved ? OK : "#d4a843") : fg;
          return (
            <div key={index} style={{ position: "absolute", left: x, top: 0 }}>
              <div style={{ position: "absolute", left: -ring / 2, top: -ring / 2, width: ring, height: ring, boxSizing: "border-box", borderRadius: "50%", border: `${Math.max(2, 2 / zoom)}px solid ${fg}`, background: frame.dark ? "#000" : "#fff", transform: `scale(${s})` }}>
                <div style={{ position: "absolute", inset: ring * 0.12, borderRadius: "50%", background: lit ? dot : "transparent" }} />
              </div>
            </div>
          );
        })}
      </div>
      {showLabels ? (
        <div style={{ position: "absolute", inset: 0 }}>
          {labels.map(({ index, px, above }) => {
            const node = S.nodes[index];
            const popping = frame.pop === index;
            const sub = index === 4 && frame.approved ? S.approvedNote : node.sub;
            // Close-ups: the node under the camera is labelled above the line, its neighbours below, so labels never share a row.
            // Overview: six labels share the width, alternating above and below, wrapped, kept inside the margins.
            const subSize = overview ? 30 : Math.min(Math.max(44, zoom * 30), Math.floor(880 / (Math.max(6, sub.length) * 0.52)));
            const monoSize = overview ? 24 : Math.max(28, Math.round(subSize * 0.42));
            const width = overview ? 250 : Math.min(G.inner, Math.max(sub.length * 0.52 * subSize, node.label.length * 0.66 * monoSize));
            const centre = Math.max(G.side + width / 2, Math.min(st.W - G.side - width / 2, px));
            const gap = overview ? 40 : ring / 2 + 30;
            const place: React.CSSProperties = above ? { bottom: st.H - (G.lineY - gap) } : { top: G.lineY + gap };
            return (
              <div key={index} style={{ position: "absolute", left: centre - width / 2 - 20, width: width + 40, textAlign: "center", ...place, ...(popping ? snap(t, 1, 5, 8) : {}) }}>
                <div style={{ fontFamily: GMONO, fontSize: monoSize, letterSpacing: "0.14em", color: dim, whiteSpace: "nowrap" }}>{node.label.toUpperCase()}</div>
                <div style={{ marginTop: 6, fontFamily: GEIST, fontSize: subSize, fontWeight: 500, color: fg, whiteSpace: overview ? "normal" : "nowrap", lineHeight: 1.12 }}>{sub}</div>
              </div>
            );
          })}
        </div>
      ) : null}
      {frame.word !== undefined ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: G.lineY - 96 - 250, textAlign: "center", fontFamily: GEIST, fontSize: fit(st, S.closingWords[frame.word].length, 0.5, 250), lineHeight: 1, fontWeight: 700, letterSpacing: "-0.06em", color: fg, ...snap(t, 0, 4, 30) }}>
          {S.closingWords[frame.word]}
        </div>
      ) : null}
      <Header st={st} left={`${S.brand.toUpperCase()} · ${S.recordLabel.toUpperCase()}`} right={`×${frame.zoom.toFixed(1)}`} color={dim} />
    </>
  );
};

/** Many tasks rushing along the line: scale. */
export const StoryStream: React.FC<P & { dark: boolean; speed: number; index: number }> = ({ t, dark, speed, index }) => {
  const st = useStage();
  const G = geo(st);
  const fg = dark ? "#fff" : "#000";
  const dim = dark ? "rgba(255,255,255,.6)" : "rgba(0,0,0,.6)";
  const offset = (index * 12 + t) * speed;
  const names = S.streamTasks;
  const SPACING = 450;
  const PERIOD = SPACING * 22;
  const items = Array.from({ length: 22 }, (_, i) => ({ i, x: ((i * SPACING - offset) % PERIOD + PERIOD) % PERIOD - SPACING }));
  const blur = `blur(${Math.min(2.5, speed / 45)}px)`;
  return (
    <>
      <Grid dark={dark} offsetX={offset} />
      <div style={{ position: "absolute", left: 0, right: 0, top: G.lineY - 1, height: 2, background: fg }} />
      {items.map(({ i, x }) => (
        <div key={i} style={{ position: "absolute", left: x, top: G.lineY, filter: blur }}>
          <div style={{ position: "absolute", left: -13, top: -13, width: 26, height: 26, boxSizing: "border-box", borderRadius: "50%", border: `2px solid ${fg}`, background: dark ? "#000" : "#fff" }} />
        </div>
      ))}
      <div style={{ position: "absolute", inset: 0, ...sideMask(st) }}>
        {items.map(({ i, x }) => (
          <div key={i} style={{ position: "absolute", left: x, top: G.lineY, filter: blur }}>
            <div style={{ position: "absolute", left: -225, width: 450, bottom: 40, textAlign: "center", fontFamily: GMONO, fontSize: 29, letterSpacing: "0.12em", color: dim }}>{`${S.streamTag.toUpperCase()} #${483 + i + index * 7}`}</div>
            <div style={{ position: "absolute", left: -225, width: 450, top: 36, textAlign: "center", fontFamily: GEIST, fontSize: 46, fontWeight: 500, color: fg, whiteSpace: "nowrap" }}>{names[(i + index) % names.length]}</div>
          </div>
        ))}
      </div>
      <Header st={st} left={S.streamLabel.toUpperCase()} color={dim} />
    </>
  );
};

export const StoryFlash: React.FC<{ t: number }> = ({ t }) => {
  const G = geo(useStage());
  return (
    <div style={{ position: "absolute", inset: 0, background: "#fff" }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: G.lineY - 1, height: 2, background: "#000", opacity: 1 - q(t, 0, 10) }} />
    </div>
  );
};

/* ============================== ACT III · product macros ============================== */

const CARD_Y = 545;
/** Top of the word under the card: fixed across the seven cuts. */
const WORD_Y = 880;

const PearlBg: React.FC<{ t: number }> = ({ t }) => (
  <>
    <div style={{ position: "absolute", inset: 0, background: `radial-gradient(90% 40% at ${55 + Math.sin(t / 30) * 3}% 22%, #ffffff 0%, ${PEARL} 55%, #e9e9ee 100%)` }} />
    <div style={{ position: "absolute", left: 0, right: 0, top: WORD_Y - 34, height: 1, background: "rgba(0,0,0,.06)" }} />
  </>
);

/** Shallow depth of field: a blurred copy under a sharp copy masked to a focus ellipse around the card. */
const DepthOfField: React.FC<{ children: React.ReactNode; st: Stage }> = ({ children, st }) => {
  const mask = `radial-gradient(64% 22% at 50% ${((CARD_Y / st.H) * 100).toFixed(1)}%, #000 55%, transparent 100%)`;
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div style={{ position: "absolute", inset: 0, filter: "blur(7px)", opacity: 0.9 }}>{children}</div>
      <div style={{ position: "absolute", inset: 0, WebkitMaskImage: mask, maskImage: mask }}>{children}</div>
    </div>
  );
};

/** The word and its line under the card, left-aligned on the safe margin. */
const Super: React.FC<{ word: string; sub: string; t: number; st: Stage }> = ({ word, sub, t, st }) => {
  const G = geo(st);
  return (
    <div style={{ position: "absolute", left: G.side, width: G.inner, top: WORD_Y, zIndex: 5, textAlign: "center" }}>
      <div style={{ fontFamily: SANS, fontSize: fit(st, word.length, 0.58, 150), fontWeight: 600, letterSpacing: "-0.055em", color: INK, lineHeight: 1, whiteSpace: "nowrap", ...snap(t, 0, 5, 24) }}>{word}</div>
      <div style={{ marginTop: 22, fontFamily: SANS, fontSize: 38, lineHeight: 1.25, color: L.secondary, textWrap: "balance", ...snap(t, 3, 6, 12) }}>{sub}</div>
    </div>
  );
};

/** A card seen at an angle, centred on CARD_Y; scale is chosen so its width lands at ~720px. */
const Macro: React.FC<{ t: number; scale: number; rx?: number; ry?: number; children: React.ReactNode }> = ({ t, scale, rx = 7, ry = -14, children }) => (
  <div style={{ position: "absolute", inset: 0, perspective: 1600, perspectiveOrigin: `50% ${CARD_Y}px` }}>
    <div style={{ position: "absolute", left: 0, right: 0, top: CARD_Y - 320, height: 640, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ transformOrigin: "50% 50%", transform: `rotateX(${rx}deg) rotateY(${ry + t * 0.25}deg) scale(${scale * (1 + t * 0.006)})` }}>{children}</div>
    </div>
  </div>
);

const Pill: React.FC<{ color: string; size?: number; children: React.ReactNode }> = ({ color, size = 15, children }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: size * 0.55, padding: `${size * 0.36}px ${size * 0.85}px`, borderRadius: 999, border: `1px solid ${L.border}`, background: L.paper, fontFamily: SANS, fontSize: size, fontWeight: 500, color: L.text, whiteSpace: "nowrap" }}>
    <span style={{ display: "inline-block", width: size * 0.5, height: size * 0.5, borderRadius: "50%", background: color, flexShrink: 0 }} />
    {children}
  </span>
);

const KIND_KEY = ["owned", "assisted", "approved", "recorded", "remembered", "answered", "recovered"] as const;

export const StoryMacroCut: React.FC<{ t: number; kind: (typeof KIND_KEY)[number] }> = ({ t, kind }) => {
  const st = useStage();
  const M = S.macros;
  const { word, sub } = M[kind];
  const shot = M[kind].shot;
  // With a customer screenshot or recording the mock card is not drawn.
  const plain = shot ? null : kind;
  return (
    <>
      <PearlBg t={t} />
      <DepthOfField st={st}>
        {shot ? (
          <Macro t={t} scale={720 / 440}>
            <ShotCard src={shot} width={440} height={318} t={t} />
          </Macro>
        ) : null}
        {plain === "owned" ? (
          <Macro t={t} scale={720 / 440}>
            <Card style={{ position: "relative", width: 440, padding: "32px 30px" }}>
              <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary }}>{M.owned.label}</div>
              <div style={{ marginTop: 10, fontFamily: SANS, fontSize: 31, fontWeight: 600, color: L.ink }}>{M.owned.title}</div>
              <div style={{ marginTop: 28, display: "flex", alignItems: "center", gap: 14, ...snap(t, 4, 6, 10) }}>
                <Person initials={M.owned.initials} size={54} />
                <span style={{ fontFamily: SANS, fontSize: 26, color: L.ink }}>{M.owned.owner}</span>
                <span style={{ fontFamily: SANS, fontSize: 20, color: L.secondary }}>{M.owned.role}</span>
              </div>
            </Card>
          </Macro>
        ) : null}
        {plain === "assisted" ? (
          <Macro t={t} scale={720 / 440}>
            <Card style={{ position: "relative", width: 440, padding: "22px 26px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}><Glyph icon={Bot} size={24} /><span style={{ fontFamily: SANS, fontSize: 22, fontWeight: 600, color: L.ink }}>{M.assisted.agent}</span></div>
              {M.assisted.steps.map((step, index) => (
                <div key={index} style={{ display: "flex", alignItems: "center", gap: 14, height: 62, borderTop: `1px solid ${L.border}`, marginTop: index ? 0 : 14 }}>
                  <Step t={t} start={index * 6 - 4} done={index * 6 + 1} size={30} />
                  <span style={{ fontFamily: SANS, fontSize: 25, color: L.ink }}>{step}</span>
                </div>
              ))}
            </Card>
          </Macro>
        ) : null}
        {plain === "approved" ? (
          <Macro t={t} scale={2.3} ry={-8}>
            <div style={{ position: "relative", display: "inline-block" }}>
              {t < 11 ? <Button primary pressed={t >= 9 ? 1 : 0} style={{ height: 70, fontSize: 26, padding: "0 32px" }}><Glyph icon={UserCheck} size={24} color={PAPER} />{M.approved.button}</Button> : (
                <Button primary style={{ height: 70, fontSize: 26, padding: "0 32px", boxShadow: `0 0 50px ${OK_GLOW}` }}><Glyph icon={Check} size={24} color={PAPER} />{M.approved.done}</Button>
              )}
              <Pointer t={t} x={150 + 60 * (1 - q(t, 0, 8))} y={50 + 60 * (1 - q(t, 0, 8))} show={1} clickAt={9} />
            </div>
          </Macro>
        ) : null}
        {plain === "recorded" ? (
          <Macro t={t} scale={720 / 460}>
            <Card style={{ position: "relative", width: 460, height: 310, overflow: "hidden", padding: "0 24px" }}>
              <div style={{ transform: `translateY(${-t * 5}px)` }}>
                {M.recorded.log.map((line, index) => (
                  <div key={index} style={{ display: "flex", alignItems: "center", gap: 12, height: 72, borderBottom: `1px solid ${L.border}` }}>
                    <Glyph icon={Check} size={22} />
                    <span style={{ fontFamily: SANS, fontSize: 24, color: L.ink }}>{line}</span>
                  </div>
                ))}
              </div>
            </Card>
          </Macro>
        ) : null}
        {plain === "remembered" ? (
          <Macro t={t} scale={720 / 460}>
            <Card style={{ position: "relative", width: 460, padding: "26px 26px" }}>
              <div style={{ fontFamily: SANS, fontSize: 15, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary }}>{M.remembered.label}</div>
              <div style={{ marginTop: 8, fontFamily: SANS, fontSize: 28, fontWeight: 600, color: L.ink }}>{M.remembered.title}</div>
              <div style={{ marginTop: 20, height: 46, transform: `translate(${(1 - q(t, 2, 10)) * 260}px, ${(1 - q(t, 2, 10)) * -120}px)`, opacity: q(t, 0, 4) }}>
                <Chip icon={Brain} style={{ fontSize: 22, background: L.surface, borderColor: L.borderStrong }}>{M.remembered.chip}</Chip>
              </div>
            </Card>
          </Macro>
        ) : null}
        {plain === "answered" ? (
          <Macro t={t} scale={720 / 520}>
            <div style={{ position: "relative", width: 520, display: "flex", flexDirection: "column", gap: 18 }}>
              <div style={{ alignSelf: "flex-end", padding: "16px 20px", borderRadius: "20px 20px 4px 20px", background: L.ink, color: PAPER, fontFamily: SANS, fontSize: 24 }}>{M.answered.question}</div>
              <div style={{ display: "flex", gap: 14 }}>
                <IconTile icon={Sparkles} size={46} />
                <div>
                  <div style={{ fontFamily: SANS, fontSize: 26, color: L.ink, minHeight: 34 }}>{typedText(M.answered.answer, t, 2, 3)}</div>
                  <div style={{ marginTop: 12, display: "flex", gap: 10, opacity: q(t, 13, 5) }}>
                    <Chip icon={FileText} style={{ fontSize: 20 }}>{M.answered.chips[0]}</Chip>
                    <Chip icon={MessageCircle} style={{ fontSize: 20 }}>{M.answered.chips[1]}</Chip>
                  </div>
                </div>
              </div>
            </div>
          </Macro>
        ) : null}
        {plain === "recovered" ? (
          <Macro t={t} scale={720 / 460}>
            <Card style={{ position: "relative", width: 460, padding: "26px 26px" }}>
              <div style={{ fontFamily: SANS, fontSize: 28, fontWeight: 600, color: L.ink }}>{M.recovered.title}</div>
              <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 12 }}>
                <Person initials={t < 8 ? M.recovered.fromInitials : M.recovered.toInitials} size={44} faded={t < 8 ? q(t, 2, 6) : 0} />
                <span style={{ fontFamily: SANS, fontSize: 22, color: L.ink }}>{t < 8 ? M.recovered.from : M.recovered.to}</span>
              </div>
              <div style={{ marginTop: 20, display: "flex", alignItems: "center", gap: 12, ...snap(t, 10, 6, 10) }}>
                <Button primary style={{ height: 52, fontSize: 21, padding: "0 22px" }}><Glyph icon={RotateCcw} size={20} color={PAPER} />{M.recovered.button}</Button>
                <Pill color={OK} size={20}>{M.recovered.status}</Pill>
              </div>
            </Card>
          </Macro>
        ) : null}
      </DepthOfField>
      <Super word={word} sub={sub} t={t} st={st} />
    </>
  );
};

/** The floating product window: a compact app window, sized for a phone. */
export const StoryHero: React.FC<{ t: number }> = ({ t }) => {
  const st = useStage();
  const G = geo(st);
  const H = S.hero;
  const orbit = -20 + q(t, 0, 70) * 26;
  const winW = 620;
  const winH = 450;
  const window = (
    <div style={{ width: winW, height: winH, borderRadius: 20, background: L.surface, border: `1px solid ${L.border}`, boxShadow: "0 50px 120px rgba(0,0,0,.18)", overflow: "hidden", fontFamily: SANS }}>
      <div style={{ height: 46, display: "flex", alignItems: "center", gap: 8, padding: "0 18px", background: L.paper, borderBottom: `1px solid ${L.border}` }}>
        {[0, 1, 2].map((dot) => <span key={dot} style={{ width: 12, height: 12, borderRadius: "50%", background: L.borderStrong }} />)}
        <span style={{ marginLeft: 12, fontSize: 19, color: L.secondary }}>{`${S.brand} · ${H.crumb}`}</span>
      </div>
      {H.shot ? <ShotBody src={H.shot} width={winW} height={winH - 46} /> : <div style={{ display: "flex", height: winH - 46 }}>
        <div style={{ width: 168, borderRight: `1px solid ${L.border}`, padding: "18px 16px", display: "flex", flexDirection: "column", gap: 12, fontSize: 20, color: L.secondary }}>
          {H.sidebar.map((item, index) => <span key={index} style={{ color: index === 1 ? L.ink : L.secondary, fontWeight: index === 1 ? 600 : 400 }}>{item}</span>)}
        </div>
        <div style={{ flex: 1, padding: "24px 26px" }}>
          <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary }}>{H.label}</div>
          <div style={{ marginTop: 6, fontSize: 31, fontWeight: 600, letterSpacing: "-0.03em", color: L.ink, whiteSpace: "nowrap" }}>{H.title}</div>
          <div style={{ marginTop: 14, display: "flex", gap: 10 }}><Pill color={OK} size={17}>{H.statuses[0]}</Pill><Pill color={L.info} size={17}>{H.statuses[1]}</Pill></div>
          <div style={{ marginTop: 28, position: "relative", height: 2, background: L.border }}>
            {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} style={{ position: "absolute", left: `${i * 17}%`, top: -7, width: 16, height: 16, borderRadius: "50%", background: L.ink }} />)}
          </div>
          <div style={{ marginTop: 26, display: "flex", flexDirection: "column", gap: 12, fontSize: 20, color: L.text }}>
            {H.log.map((line, index) => <span key={index} style={{ whiteSpace: "nowrap" }}>{line}</span>)}
          </div>
        </div>
      </div>}
    </div>
  );
  const centreY = 885;
  return (
    <>
      <PearlBg t={t} />
      <div style={{ position: "absolute", inset: 0, perspective: 2200, perspectiveOrigin: `50% ${centreY}px` }}>
        <div style={{ position: "absolute", left: st.cx - winW / 2, top: centreY - winH / 2, transformStyle: "preserve-3d", transform: `rotateX(12deg) rotateY(${orbit}deg) scale(${1.3 + q(t, 0, 60) * 0.1})` }}>
          {window}
          <div style={{ position: "absolute", left: 0, top: winH + 12, transform: "scaleY(-1)", opacity: 0.12, WebkitMaskImage: "linear-gradient(to top, #000, transparent 17%)", maskImage: "linear-gradient(to top, #000, transparent 17%)" }}>{window}</div>
        </div>
      </div>
      <div style={{ position: "absolute", left: G.side, right: G.side, top: st.safe.top + 24, textAlign: "center", fontFamily: SANS, fontSize: 104, lineHeight: 1.04, fontWeight: 600, letterSpacing: "-0.045em", color: INK, ...snap(t, 26, 8, 16) }}>
        {balanced(H.headline).map((line, index) => <div key={index}>{line}</div>)}
      </div>
    </>
  );
};

/* ============================== FINALE ============================== */

/** The 1920x1080 HorizonGlow redrawn for the tall frame: a narrower planet, its rim low in the frame. */
const Horizon: React.FC<{ st: Stage; rise: number; strength: number }> = ({ st, rise, strength }) => {
  const { horizonY } = geo(st);
  const { W, H } = st;
  const c = horizonColors(BRAND.accent);
  const ry = 520;
  const cy = horizonY + ry - rise;
  return (
    <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
      <defs>
        <radialGradient id="v5s-hz" cx="50%" cy="0%" r="75%">
          <stop offset="0" stopColor={c.light} stopOpacity={0.95 * strength} />
          <stop offset="0.14" stopColor={c.mid} stopOpacity={0.75 * strength} />
          <stop offset="0.38" stopColor={c.cool} stopOpacity={0.4 * strength} />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <filter id="v5s-hz-blur"><feGaussianBlur stdDeviation="20" /></filter>
      </defs>
      <rect width={W} height={H} fill="#050607" />
      <ellipse cx={W / 2} cy={cy - 12} rx={HORIZON_RX} ry={ry} fill="url(#v5s-hz)" filter="url(#v5s-hz-blur)" />
      <ellipse cx={W / 2} cy={cy} rx={HORIZON_RX} ry={ry} fill="#050607" />
    </svg>
  );
};
const HORIZON_RX = 1100;

function rimY(st: Stage, x: number, rise: number): number {
  const ry = 520;
  const u = (x - st.W / 2) / HORIZON_RX;
  return geo(st).horizonY + ry - rise - ry * Math.sqrt(Math.max(0, 1 - u * u));
}

/** The flat line bends onto the horizon's rim, then settles into a faint rim light. */
export const StoryBend: React.FC<{ t: number }> = ({ t }) => {
  const st = useStage();
  const G = geo(st);
  const k = q(t, 0, 40);
  const rise = k * 120;
  const points: string[] = [];
  for (let x = -60; x <= st.W + 60; x += 20) {
    const y = G.lineY + (rimY(st, x, rise) - G.lineY) * k;
    points.push(`${x},${y.toFixed(1)}`);
  }
  const settle = q(t, 30, 20);
  return (
    <>
      <Horizon st={st} rise={rise} strength={k} />
      <svg width={st.W} height={st.H} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <linearGradient id="bend-fade-story" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity={0.15 + 0.85 * (1 - settle)} />
            <stop offset="0.5" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity={0.15 + 0.85 * (1 - settle)} />
          </linearGradient>
        </defs>
        <polyline points={points.join(" ")} stroke="url(#bend-fade-story)" strokeWidth={2 - settle} fill="none" opacity={1 - settle * 0.55} />
      </svg>
    </>
  );
};

export const StoryEndCard: React.FC<{ t: number }> = ({ t }) => {
  const st = useStage();
  const G = geo(st);
  const word = fit(st, S.brand.length, 0.46, 190);
  // The Company OS film keeps its animated logo; another brand shows its own logo, or its name beside the paper mark.
  const cos = BRAND.logo === COS_LOGO_PATH || (!BRAND.logo && BRAND.name === V5_DEFAULT_BRAND.name);
  // A long name stacks on two lines under the mark instead of shrinking to a sliver.
  const stacked = S.brand.length > 12;
  const lockup = Math.min(150, Math.floor(G.inner / (stacked ? 0.5 * Math.ceil(S.brand.length / 2) + 0.5 : 0.57 + 0.5 * Math.max(3, S.brand.length))));
  return (
    <>
      <Horizon st={st} rise={120 + t * 0.3} strength={1} />
      <Grain frame={t} opacity={0.05} w={st.W} h={st.H} />
      <div style={{ position: "absolute", left: G.side, right: G.side, top: st.cy - 230, textAlign: "center", color: PAPER }}>
        <div style={{ ...snap(t, 2, 14, 22) }}>
          {cos ? (
            <BrandMark brand={{ ...BRAND, logo: COS_LOGO_PATH }} height={Math.min(200, word * 1.05)} color={PAPER} progress={(i) => q(t, 2 + i * 4, 12)} style={{ margin: "0 auto" }} />
          ) : BRAND.logo ? (
            <BrandMark brand={BRAND} height={200} color={PAPER} style={{ margin: "0 auto", maxWidth: G.inner }} />
          ) : (
            <div style={{ display: "inline-flex", flexDirection: stacked ? "column" : "row", alignItems: "center", gap: lockup * 0.16 }}>
              <div style={{ width: lockup * 0.41, height: lockup * 0.41, borderRadius: lockup * 0.108, background: PAPER, transform: "rotate(-8deg)", flexShrink: 0 }} />
              <span style={{ fontFamily: SERIF, fontSize: lockup, lineHeight: 1.02, whiteSpace: stacked ? "normal" : "nowrap", textWrap: "balance" }}>{S.brand}</span>
            </div>
          )}
        </div>
        <div style={{ marginTop: 40, fontFamily: SANS, fontSize: 42, lineHeight: 1.25, letterSpacing: "-0.02em", textWrap: "balance", ...snap(t, 20, 12, 12) }}>{S.tagline}</div>
      </div>
    </>
  );
};

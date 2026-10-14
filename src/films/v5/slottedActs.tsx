import React from "react";
import { Bot, Brain, Check, FileText, MessageCircle, RotateCcw, Sparkles, UserCheck } from "lucide-react";
import { Button, Card, Chip, Glyph, IconTile, Person, Pointer, Status, Step, typedText } from "../v3/kit";
import { EdgeWord, GEIST, GMONO, Grain, Grid, INK, L, LINE_Y, MATERIALS, PAPER, PEARL, Relief, SANS, SERIF, Vignette, q, snap } from "./kit";
import { HorizonGlow, MACROS } from "./acts";
import { BRAND, S } from "./slots";
import { rgba } from "./brandTheme";
import { ShotBody, ShotCard } from "./shotCards";
import { BrandMark, COS_LOGO_PATH } from "../../brand/BrandMark";

/** The customer's accent stands in for the status green (approval dot, approve glow, "ok" pills); unset, the original green. */
const OK = BRAND.accent ?? L.ok;
const OK_GLOW = BRAND.accent ? rgba(BRAND.accent, 0.45) : "rgba(74,158,92,.45)";

/**
 * The cuts of acts.tsx that carry copy, reading it from slots (V5_DEFAULT_SLOTS
 * are the original words). acts.tsx stays as made: other films import it.
 */

type P = { t: number; g: number };

/* ============================== ACT I · materials ============================== */

const HELD_CUTS = [4, 11];

/** The opening sentence as cuts: `first` is the cut where the word began (a held word keeps its material). */
export const OPENING_CUTS = S.opening.reduce<{ text: string; first: number }[]>((cuts, text, i) => {
  const first = cuts.length;
  return [...cuts, { text, first }, ...(HELD_CUTS.includes(i) ? [{ text, first }] : [])];
}, []);

export const MaterialCut: React.FC<P & { index: number }> = ({ t, g, index }) => {
  const cut = OPENING_CUTS[index];
  const m = MATERIALS[cut.first];
  const held = cut.first !== index;
  const heldT = t + (index - cut.first) * 12;
  const drift = index === OPENING_CUTS.length - 1 ? Math.max(0, t - 2) * 0.9 : 0;
  return (
    <>
      <Relief m={m} id={`m${cut.first}`} push={1 + g * 0.0011} />
      <EdgeWord text={cut.text} t={heldT} color={m.ink} enter={!held} blur={drift} />
      <Grain frame={g} />
      <Vignette strength={0.35} />
    </>
  );
};

/* ============================== ACT II · the line ============================== */

const NODE_X = [360, 620, 880, 1140, 1400, 1660];

type Frame = { dark: boolean; zoom: number; focus: number; upto: number; pop?: number; approved?: boolean; pulse?: boolean; word?: number };

export const ACT2: Frame[] = [
  { dark: true, zoom: 1, focus: 960, upto: -1, pulse: true },
  { dark: true, zoom: 2.6, focus: 360, upto: 0, pop: 0 },
  { dark: false, zoom: 1.5, focus: 490, upto: 1, pop: 1 },
  { dark: true, zoom: 2.6, focus: 880, upto: 2, pop: 2 },
  { dark: false, zoom: 2.6, focus: 1140, upto: 3, pop: 3 },
  { dark: true, zoom: 1.7, focus: 1400, upto: 4, pop: 4 },
  { dark: false, zoom: 2.8, focus: 1400, upto: 4, approved: true },
  { dark: true, zoom: 2.6, focus: 1660, upto: 5, pop: 5, approved: true },
  { dark: true, zoom: 1, focus: 1010, upto: 5, pulse: true, approved: true },
  { dark: true, zoom: 1, focus: 1010, upto: 5, approved: true, word: 0 },
  { dark: false, zoom: 1, focus: 1010, upto: 5, approved: true, word: 1 },
  { dark: true, zoom: 1, focus: 1010, upto: 5, approved: true, word: 2 },
];

export const LineCut: React.FC<P & { frame: Frame }> = ({ t, frame }) => {
  const fg = frame.dark ? "#fff" : "#000";
  const dim = frame.dark ? "rgba(255,255,255,.45)" : "rgba(0,0,0,.45)";
  const zoom = frame.zoom * (1 + t * 0.004);
  const pulseX = frame.pulse ? 200 + ((t / 12) * 1560) : -100;
  return (
    <>
      <Grid dark={frame.dark} zoom={zoom} offsetX={frame.focus} />
      <div style={{ position: "absolute", left: 960, top: LINE_Y, width: 0, height: 0, transform: `scale(${zoom}) translateX(${-frame.focus}px)`, transformOrigin: "0 0" }}>
        <div style={{ position: "absolute", left: -2000, width: 6000, top: -1, height: 2, background: fg }} />
        {frame.pulse ? <div style={{ position: "absolute", left: pulseX - 80, width: 160, top: -2, height: 4, background: `linear-gradient(90deg, transparent, ${fg}, transparent)`, filter: "blur(1px)" }} /> : null}
        {NODE_X.map((x, index) => {
          if (index > frame.upto) return null;
          const node = S.nodes[index];
          const popping = frame.pop === index;
          const s = popping ? 0.4 + 0.6 * q(t, 0, 5) + 0.25 * Math.sin(Math.PI * q(t, 0, 7)) : 1;
          const lit = frame.pulse ? pulseX > x - 40 : true;
          const isApproval = index === 4;
          const dot = isApproval ? (frame.approved ? OK : "#d4a843") : fg;
          return (
            <div key={index} style={{ position: "absolute", left: x, top: 0 }}>
              <div style={{ position: "absolute", left: -10, top: -10, width: 20, height: 20, borderRadius: "50%", border: `2px solid ${fg}`, background: frame.dark ? "#000" : "#fff", transform: `scale(${s})` }}>
                <div style={{ position: "absolute", inset: 3, borderRadius: "50%", background: lit ? dot : "transparent" }} />
              </div>
              {frame.word !== undefined ? null : (
                <div style={{ position: "absolute", left: -120, width: 240, bottom: 26, textAlign: "center", ...(popping ? snap(t, 1, 5, 8) : {}) }}>
                  <div style={{ fontFamily: GMONO, fontSize: 15, letterSpacing: "0.14em", color: dim }}>{node.label.toUpperCase()}</div>
                  <div style={{ marginTop: 4, fontFamily: GEIST, fontSize: 21, fontWeight: 500, color: fg, whiteSpace: "nowrap" }}>
                    {isApproval && frame.approved ? S.approvedNote : node.sub}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {frame.word !== undefined ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: LINE_Y - 250, textAlign: "center", fontFamily: GEIST, fontSize: 200, fontWeight: 700, letterSpacing: "-0.06em", color: fg, ...snap(t, 0, 4, 30) }}>
          {S.closingWords[frame.word]}
        </div>
      ) : null}
      <div style={{ position: "absolute", left: 64, top: 56, fontFamily: GMONO, fontSize: 14, letterSpacing: "0.16em", color: dim }}>{`${S.brand.toUpperCase()} · ${S.recordLabel.toUpperCase()}`}</div>
      <div style={{ position: "absolute", right: 64, top: 56, fontFamily: GMONO, fontSize: 14, letterSpacing: "0.16em", color: dim }}>{`×${frame.zoom.toFixed(1)}`}</div>
    </>
  );
};

/** Many tasks rushing along the line: scale. */
export const Stream: React.FC<P & { dark: boolean; speed: number; index: number }> = ({ t, dark, speed, index }) => {
  const fg = dark ? "#fff" : "#000";
  const dim = dark ? "rgba(255,255,255,.5)" : "rgba(0,0,0,.5)";
  const offset = (index * 12 + t) * speed;
  const names = S.streamTasks;
  return (
    <>
      <Grid dark={dark} offsetX={offset} />
      <div style={{ position: "absolute", left: 0, right: 0, top: LINE_Y - 1, height: 2, background: fg }} />
      {Array.from({ length: 22 }, (_, i) => {
        const x = ((i * 300 - offset) % 6600 + 6600) % 6600 - 300;
        return (
          <div key={i} style={{ position: "absolute", left: x, top: LINE_Y, filter: `blur(${Math.min(2.5, speed / 45)}px)` }}>
            <div style={{ position: "absolute", left: -11, top: -11, width: 22, height: 22, borderRadius: "50%", border: `2px solid ${fg}`, background: dark ? "#000" : "#fff" }} />
            <div style={{ position: "absolute", left: -140, width: 280, bottom: 30, textAlign: "center", fontFamily: GMONO, fontSize: 17, letterSpacing: "0.12em", color: dim }}>{`${S.streamTag.toUpperCase()} #${483 + i + index * 7}`}</div>
            <div style={{ position: "absolute", left: -140, width: 280, top: 26, textAlign: "center", fontFamily: GEIST, fontSize: 26, fontWeight: 500, color: fg, whiteSpace: "nowrap" }}>{names[(i + index) % names.length]}</div>
          </div>
        );
      })}
      <div style={{ position: "absolute", left: 64, top: 56, fontFamily: GMONO, fontSize: 14, letterSpacing: "0.16em", color: dim }}>{S.streamLabel.toUpperCase()}</div>
    </>
  );
};

/* ============================== ACT III · product macros ============================== */

const PearlBg: React.FC<{ t: number }> = ({ t }) => (
  <>
    <div style={{ position: "absolute", inset: 0, background: `radial-gradient(70% 60% at ${60 + Math.sin(t / 30) * 3}% 20%, #ffffff 0%, ${PEARL} 55%, #e9e9ee 100%)` }} />
    <div style={{ position: "absolute", left: 0, right: 0, top: LINE_Y, height: 1, background: "rgba(0,0,0,.06)" }} />
  </>
);

/** Shallow depth of field: a blurred copy under a sharp copy masked to a focus ellipse. */
const DepthOfField: React.FC<{ children: React.ReactNode; fx: number; fy: number; style?: React.CSSProperties }> = ({ children, fx, fy, style }) => (
  <div style={{ position: "absolute", inset: 0, ...style }}>
    <div style={{ position: "absolute", inset: 0, filter: "blur(7px)", opacity: 0.9 }}>{children}</div>
    <div style={{ position: "absolute", inset: 0, WebkitMaskImage: `radial-gradient(38% 34% at ${fx}% ${fy}%, #000 55%, transparent 100%)`, maskImage: `radial-gradient(38% 34% at ${fx}% ${fy}%, #000 55%, transparent 100%)` }}>{children}</div>
  </div>
);

const Super: React.FC<{ word: string; sub: string; t: number }> = ({ word, sub, t }) => (
  <div style={{ position: "absolute", left: 120, top: 700, zIndex: 5 }}>
    <div style={{ fontFamily: SANS, fontSize: 124, fontWeight: 600, letterSpacing: "-0.055em", color: INK, lineHeight: 1, ...snap(t, 0, 5, 24) }}>{word}</div>
    <div style={{ marginTop: 16, fontFamily: SANS, fontSize: 30, color: L.secondary, ...snap(t, 3, 6, 12) }}>{sub}</div>
  </div>
);

const Macro: React.FC<{ t: number; scale: number; x: number; y: number; rx?: number; ry?: number; children: React.ReactNode }> = ({ t, scale, x, y, rx = 8, ry = -14, children }) => (
  <div style={{ position: "absolute", inset: 0, perspective: 1600 }}>
    <div style={{ position: "absolute", left: x, top: y, transformOrigin: "0 0", transform: `rotateX(${rx}deg) rotateY(${ry + t * 0.25}deg) scale(${scale * (1 + t * 0.006)})` }}>{children}</div>
  </div>
);

export const MacroCut: React.FC<{ t: number; kind: (typeof MACROS)[number] }> = ({ t, kind }) => {
  const M = S.macros;
  const { word, sub } = M[kind];
  const shot = M[kind].shot;
  // With a customer screenshot or recording the mock card is not drawn.
  const plain = shot ? null : kind;
  return (
    <>
      <PearlBg t={t} />
      <DepthOfField fx={kind === "answered" ? 50 : kind === "recorded" ? 64 : 62} fy={kind === "answered" ? 30 : 40}>
        {shot ? (
          <Macro t={t} scale={1.75} x={780} y={130}>
            <ShotCard src={shot} width={560} height={309} t={t} />
          </Macro>
        ) : null}
        {plain === "owned" ? (
          <Macro t={t} scale={1.9} x={820} y={140}>
            <Card style={{ position: "relative", width: 520, padding: "26px 28px" }}>
              <div style={{ fontFamily: SANS, fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary }}>{M.owned.label}</div>
              <div style={{ marginTop: 8, fontFamily: SANS, fontSize: 28, fontWeight: 600, color: L.ink }}>{M.owned.title}</div>
              <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 12, ...snap(t, 4, 6, 10) }}>
                <Person initials={M.owned.initials} size={40} />
                <span style={{ fontFamily: SANS, fontSize: 20, color: L.ink }}>{M.owned.owner}</span>
                <span style={{ fontFamily: SANS, fontSize: 16, color: L.secondary }}>{M.owned.role}</span>
              </div>
            </Card>
          </Macro>
        ) : null}
        {plain === "assisted" ? (
          <Macro t={t} scale={1.75} x={760} y={150}>
            <Card style={{ position: "relative", width: 560, padding: "22px 26px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}><Glyph icon={Bot} size={20} /><span style={{ fontFamily: SANS, fontSize: 19, fontWeight: 600, color: L.ink }}>{M.assisted.agent}</span></div>
              {M.assisted.steps.map((step, index) => (
                <div key={index} style={{ display: "flex", alignItems: "center", gap: 14, height: 56, borderTop: `1px solid ${L.border}`, marginTop: index ? 0 : 12 }}>
                  <Step t={t} start={index * 6 - 4} done={index * 6 + 1} size={26} />
                  <span style={{ fontFamily: SANS, fontSize: 22, color: L.ink }}>{step}</span>
                </div>
              ))}
            </Card>
          </Macro>
        ) : null}
        {plain === "approved" ? (
          <Macro t={t} scale={2.3} x={860} y={250} ry={-8}>
            <div style={{ position: "relative", width: 420 }}>
              {t < 11 ? <Button primary pressed={t >= 9 ? 1 : 0} style={{ height: 70, fontSize: 26, padding: "0 32px" }}><Glyph icon={UserCheck} size={24} color={PAPER} />{M.approved.button}</Button> : (
                <Button primary style={{ height: 70, fontSize: 26, padding: "0 32px", boxShadow: `0 0 50px ${OK_GLOW}` }}><Glyph icon={Check} size={24} color={PAPER} />{M.approved.done}</Button>
              )}
              <Pointer t={t} x={150 + 60 * (1 - q(t, 0, 8))} y={50 + 60 * (1 - q(t, 0, 8))} show={1} clickAt={9} />
            </div>
          </Macro>
        ) : null}
        {plain === "recorded" ? (
          <Macro t={t} scale={1.7} x={780} y={120}>
            <Card style={{ position: "relative", width: 560, height: 330, overflow: "hidden", padding: "0 24px" }}>
              <div style={{ transform: `translateY(${-t * 5}px)` }}>
                {M.recorded.log.map((line, index) => (
                  <div key={index} style={{ display: "flex", alignItems: "center", gap: 12, height: 64, borderBottom: `1px solid ${L.border}` }}>
                    <Glyph icon={Check} size={18} />
                    <span style={{ fontFamily: SANS, fontSize: 21, color: L.ink }}>{line}</span>
                  </div>
                ))}
              </div>
            </Card>
          </Macro>
        ) : null}
        {plain === "remembered" ? (
          <Macro t={t} scale={1.8} x={780} y={170}>
            <Card style={{ position: "relative", width: 560, padding: "24px 26px" }}>
              <div style={{ fontFamily: SANS, fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary }}>{M.remembered.label}</div>
              <div style={{ marginTop: 8, fontFamily: SANS, fontSize: 26, fontWeight: 600, color: L.ink }}>{M.remembered.title}</div>
              <div style={{ marginTop: 16, height: 40, transform: `translate(${(1 - q(t, 2, 10)) * 260}px, ${(1 - q(t, 2, 10)) * -120}px)`, opacity: q(t, 0, 4) }}>
                <Chip icon={Brain} style={{ fontSize: 18, background: L.surface, borderColor: L.borderStrong }}>{M.remembered.chip}</Chip>
              </div>
            </Card>
          </Macro>
        ) : null}
        {plain === "answered" ? (
          <Macro t={t} scale={1.45} x={700} y={170}>
            <div style={{ position: "relative", width: 620, display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ alignSelf: "flex-end", padding: "14px 18px", borderRadius: "18px 18px 4px 18px", background: L.ink, color: PAPER, fontFamily: SANS, fontSize: 20 }}>{M.answered.question}</div>
              <div style={{ display: "flex", gap: 12 }}>
                <IconTile icon={Sparkles} size={40} />
                <div>
                  <div style={{ fontFamily: SANS, fontSize: 22, color: L.ink, minHeight: 30 }}>{typedText(M.answered.answer, t, 2, 3)}</div>
                  <div style={{ marginTop: 10, display: "flex", gap: 8, opacity: q(t, 13, 5) }}>
                    <Chip icon={FileText}>{M.answered.chips[0]}</Chip>
                    <Chip icon={MessageCircle}>{M.answered.chips[1]}</Chip>
                  </div>
                </div>
              </div>
            </div>
          </Macro>
        ) : null}
        {plain === "recovered" ? (
          <Macro t={t} scale={1.8} x={800} y={170}>
            <Card style={{ position: "relative", width: 540, padding: "24px 26px" }}>
              <div style={{ fontFamily: SANS, fontSize: 26, fontWeight: 600, color: L.ink }}>{M.recovered.title}</div>
              <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 12 }}>
                <Person initials={t < 8 ? M.recovered.fromInitials : M.recovered.toInitials} size={38} faded={t < 8 ? q(t, 2, 6) : 0} />
                <span style={{ fontFamily: SANS, fontSize: 20, color: L.ink }}>{t < 8 ? M.recovered.from : M.recovered.to}</span>
              </div>
              <div style={{ marginTop: 18, display: "flex", gap: 10, ...snap(t, 10, 6, 10) }}>
                <Button primary><Glyph icon={RotateCcw} size={16} color={PAPER} />{M.recovered.button}</Button>
                <Status color={OK}>{M.recovered.status}</Status>
              </div>
            </Card>
          </Macro>
        ) : null}
      </DepthOfField>
      <Super word={word} sub={sub} t={t} />
    </>
  );
};

export const Hero: React.FC<{ t: number }> = ({ t }) => {
  const H = S.hero;
  const orbit = -20 + q(t, 0, 70) * 26;
  const window = (
    <div style={{ width: 1100, height: 600, borderRadius: 20, background: L.surface, border: `1px solid ${L.border}`, boxShadow: "0 50px 120px rgba(0,0,0,.18)", overflow: "hidden", fontFamily: SANS }}>
      <div style={{ height: 46, display: "flex", alignItems: "center", gap: 8, padding: "0 18px", background: L.paper, borderBottom: `1px solid ${L.border}` }}>
        {[0, 1, 2].map((dot) => <span key={dot} style={{ width: 11, height: 11, borderRadius: "50%", background: L.borderStrong }} />)}
        <span style={{ marginLeft: 12, fontSize: 15, color: L.secondary }}>{`${S.brand} · ${H.crumb}`}</span>
      </div>
      {H.shot ? <ShotBody src={H.shot} width={1100} height={554} /> : <div style={{ display: "flex", height: 554 }}>
        <div style={{ width: 200, borderRight: `1px solid ${L.border}`, padding: 18, display: "flex", flexDirection: "column", gap: 12, fontSize: 16, color: L.secondary }}>
          {H.sidebar.map((item, index) => <span key={index} style={{ color: index === 1 ? L.ink : L.secondary, fontWeight: index === 1 ? 600 : 400 }}>{item}</span>)}
        </div>
        <div style={{ flex: 1, padding: "26px 30px" }}>
          <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary }}>{H.label}</div>
          <div style={{ marginTop: 6, fontSize: 32, fontWeight: 600, letterSpacing: "-0.03em", color: L.ink }}>{H.title}</div>
          <div style={{ marginTop: 14, display: "flex", gap: 10 }}><Status color={OK}>{H.statuses[0]}</Status><Status color={L.info}>{H.statuses[1]}</Status></div>
          <div style={{ marginTop: 26, position: "relative", height: 2, background: L.border }}>
            {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} style={{ position: "absolute", left: `${i * 19}%`, top: -7, width: 16, height: 16, borderRadius: "50%", background: L.ink }} />)}
          </div>
          <div style={{ marginTop: 26, display: "flex", flexDirection: "column", gap: 12, fontSize: 18, color: L.text }}>
            {H.log.map((line, index) => <span key={index}>{line}</span>)}
          </div>
        </div>
      </div>}
    </div>
  );
  return (
    <>
      <PearlBg t={t} />
      <div style={{ position: "absolute", inset: 0, perspective: 2200 }}>
        <div style={{ position: "absolute", left: 330, top: 230, transformStyle: "preserve-3d", transform: `rotateX(12deg) rotateY(${orbit}deg) scale(${1.08 + q(t, 0, 60) * 0.08})` }}>
          {window}
          <div style={{ position: "absolute", left: 0, top: 612, transform: "scaleY(-1)", opacity: 0.12, WebkitMaskImage: "linear-gradient(to top, #000, transparent 40%)", maskImage: "linear-gradient(to top, #000, transparent 40%)" }}>{window}</div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 90, textAlign: "center", fontFamily: SANS, fontSize: 64, fontWeight: 600, letterSpacing: "-0.045em", color: INK, ...snap(t, 26, 8, 16) }}>
        {H.headline}
      </div>
    </>
  );
};

/* ============================== FINALE ============================== */

export const EndCard: React.FC<{ t: number }> = ({ t }) => {
  // The name keeps its size (176) unless it would run past the frame; the paper mark scales with it.
  const size = Math.min(176, Math.floor(1700 / (0.57 + 0.5 * S.brand.length)));
  const k = size / 176;
  const cos = BRAND.logo === COS_LOGO_PATH;
  return (
    <>
      <HorizonGlow rise={120 + t * 0.3} strength={1} accent={BRAND.accent} />
      <Grain frame={t} opacity={0.05} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 370, textAlign: "center", color: PAPER }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 28 * k, ...snap(t, 2, 14, 22) }}>
          {BRAND.logo ? (
            <BrandMark brand={BRAND} height={200} color={PAPER} progress={cos ? (i) => q(t, 2 + i * 4, 12) : undefined} style={{ maxWidth: 1400 }} />
          ) : (
            <>
              <div style={{ width: 72 * k, height: 72 * k, borderRadius: 19 * k, background: PAPER, transform: "rotate(-8deg)" }} />
              <span style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1 }}>{S.brand}</span>
            </>
          )}
        </div>
        <div style={{ marginTop: 30, fontFamily: SANS, fontSize: 34, letterSpacing: "-0.02em", ...snap(t, 20, 12, 12) }}>{S.tagline}</div>
      </div>
    </>
  );
};

import React from "react";
import { Check, UserCheck, Bot } from "lucide-react";
import { Button, Card, Glyph, Person, Pointer, Step } from "../v3/kit";
import { spring01 } from "../../takes/kit";
import { INK, L, PAPER, PEARL, SANS, q, snap } from "../v5/kit";
import { useStage } from "../stage";
import { Grain8, HorizonGlow8, Lockup, lineY } from "./frame";
import { S } from "./slots";

/**
 * The four product close-ups and the end card, as in V5's macros and end card but
 * carrying this film's copy (slots.features, slots.brand, slots.endTagline).
 */

const PearlBg: React.FC<{ t: number }> = ({ t }) => {
  const st = useStage();
  return (
    <>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(70% 60% at ${(st.tall ? 50 : 60) + Math.sin(t / 30) * 3}% ${st.tall ? 24 : 20}%, #ffffff 0%, ${PEARL} 55%, #e9e9ee 100%)` }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: lineY(st), height: 1, background: "rgba(0,0,0,.06)" }} />
    </>
  );
};

/** Shallow depth of field: a blurred copy under a sharp copy masked to a focus ellipse. */
const DepthOfField: React.FC<{ children: React.ReactNode; fx: number; fy: number; rx?: number; ry?: number }> = ({ children, fx, fy, rx = 38, ry = 34 }) => (
  <div style={{ position: "absolute", inset: 0 }}>
    <div style={{ position: "absolute", inset: 0, filter: "blur(7px)", opacity: 0.9 }}>{children}</div>
    <div style={{ position: "absolute", inset: 0, WebkitMaskImage: `radial-gradient(${rx}% ${ry}% at ${fx}% ${fy}%, #000 55%, transparent 100%)`, maskImage: `radial-gradient(${rx}% ${ry}% at ${fx}% ${fy}%, #000 55%, transparent 100%)` }}>{children}</div>
  </div>
);

const Macro: React.FC<{ t: number; scale: number; x: number; y: number; rx?: number; ry?: number; children: React.ReactNode }> = ({ t, scale, x, y, rx = 8, ry = -14, children }) => {
  const st = useStage();
  // Settles in on a spring (a hair of overshoot), then drifts slowly.
  const k = spring01(t / 30, { freq: 1.8, damping: 0.84 });
  const size = `scale(${scale * (0.94 + 0.06 * k) * (1 + t * 0.004)})`;
  // Tall: (x, y) is the card's centre, and it turns about it, so it stays inside the side margins.
  return (
    <div style={{ position: "absolute", inset: 0, perspective: 1600 }}>
      {st.tall ? (
        <div style={{ position: "absolute", left: x, top: y + (1 - k) * 60, transformOrigin: "50% 50%", transform: `translate(-50%, -50%) rotateX(${rx}deg) rotateY(${ry + t * 0.25}deg) ${size}` }}>{children}</div>
      ) : (
        <div style={{ position: "absolute", left: x, top: y + (1 - k) * 60, transformOrigin: "0 0", transform: `rotateX(${rx}deg) rotateY(${ry + t * 0.25}deg) ${size}` }}>{children}</div>
      )}
    </div>
  );
};

/** The feature word rises out of a mask line on a spring; its sub-line follows. */
const Super: React.FC<{ word: string; sub: string; t: number }> = ({ word, sub, t }) => {
  const st = useStage();
  const a = spring01((t - 2) / 30, { freq: 2.2, damping: 0.86 });
  const b = spring01((t - 7) / 30, { freq: 2.2, damping: 0.9 });
  // Tall: the word heads the frame and the card sits under it.
  return (
    <div style={{ position: "absolute", left: st.tall ? st.safe.side + 8 : 120, right: st.tall ? st.safe.side : undefined, top: st.tall ? 296 : 700, zIndex: 5 }}>
      <div style={{ overflow: "hidden", paddingBottom: 8 }}>
        <div style={{ fontFamily: SANS, fontSize: st.tall ? 152 : 124, fontWeight: 600, letterSpacing: "-0.055em", color: INK, lineHeight: 1, transform: `translateY(${(1 - a) * 110}%)` }}>{word}</div>
      </div>
      <div style={{ overflow: "hidden", marginTop: st.tall ? 16 : 12 }}>
        <div style={{ fontFamily: SANS, fontSize: st.tall ? 40 : 30, color: L.secondary, transform: `translateY(${(1 - b) * 110}%)` }}>{sub}</div>
      </div>
    </div>
  );
};

export const MACRO_KINDS = ["owned", "assisted", "approved", "recorded"] as const;
export type MacroKind = (typeof MACRO_KINDS)[number];

export const MacroCut: React.FC<{ t: number; kind: MacroKind }> = ({ t, kind }) => {
  const st = useStage();
  const T = st.tall;
  const F = S.features;
  const { word, sub } = F[kind];
  return (
    <>
      <PearlBg t={t} />
      <DepthOfField fx={T ? 50 : kind === "recorded" ? 64 : 62} fy={T ? 50 : 40} rx={T ? 70 : 38} ry={T ? 24 : 34}>
        {kind === "owned" ? (
          <Macro t={t} scale={T ? 1.5 : 1.9} x={T ? 540 : 820} y={T ? 900 : 140} ry={T ? -8 : undefined} rx={T ? 6 : undefined}>
            <Card style={{ position: "relative", width: 520, padding: "26px 28px" }}>
              <div style={{ fontFamily: SANS, fontSize: T ? 17 : 13, fontWeight: 600, letterSpacing: "0.08em", color: L.tertiary }}>{F.owned.label}</div>
              <div style={{ marginTop: 8, fontFamily: SANS, fontSize: 28, fontWeight: 600, color: L.ink }}>{F.owned.title}</div>
              <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 12, ...snap(t, 4, 6, 10) }}>
                <Person initials={F.owned.initials} size={40} />
                <span style={{ fontFamily: SANS, fontSize: T ? 22 : 20, color: L.ink }}>{F.owned.name}</span>
                <span style={{ fontFamily: SANS, fontSize: T ? 20 : 16, color: L.secondary }}>{F.owned.role}</span>
              </div>
            </Card>
          </Macro>
        ) : null}
        {kind === "assisted" ? (
          <Macro t={t} scale={T ? 1.4 : 1.75} x={T ? 540 : 760} y={T ? 930 : 150} ry={T ? -8 : undefined} rx={T ? 6 : undefined}>
            <Card style={{ position: "relative", width: 560, padding: "22px 26px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}><Glyph icon={Bot} size={20} /><span style={{ fontFamily: SANS, fontSize: T ? 21 : 19, fontWeight: 600, color: L.ink }}>{F.assisted.agent}</span></div>
              {F.assisted.steps.map((step, index) => (
                <div key={index} style={{ display: "flex", alignItems: "center", gap: 14, height: 56, borderTop: `1px solid ${L.border}`, marginTop: index ? 0 : 12 }}>
                  <Step t={t} start={index * 6 - 4} done={index * 6 + 1} size={26} />
                  <span style={{ fontFamily: SANS, fontSize: T ? 23 : 22, color: L.ink }}>{step}</span>
                </div>
              ))}
            </Card>
          </Macro>
        ) : null}
        {kind === "approved" ? (
          <Macro t={t} scale={T ? 2.5 : 2.3} x={T ? 540 : 860} y={T ? 900 : 250} ry={-8} rx={T ? 6 : undefined}>
            <div style={{ position: "relative", width: T ? "max-content" : 420 }}>
              {t < 11 ? <Button primary pressed={t >= 9 ? 1 : 0} style={{ height: 70, fontSize: 26, padding: "0 32px" }}><Glyph icon={UserCheck} size={24} color={PAPER} />{F.approved.button}</Button> : (
                <Button primary style={{ height: 70, fontSize: 26, padding: "0 32px", boxShadow: "0 0 50px rgba(74,158,92,.45)" }}><Glyph icon={Check} size={24} color={PAPER} />{F.approved.done}</Button>
              )}
              <Pointer t={t} x={150 + 60 * (1 - q(t, 0, 8))} y={50 + 60 * (1 - q(t, 0, 8))} show={1} clickAt={9} />
            </div>
          </Macro>
        ) : null}
        {kind === "recorded" ? (
          <Macro t={t} scale={T ? 1.4 : 1.7} x={T ? 540 : 780} y={T ? 930 : 120} ry={T ? -8 : undefined} rx={T ? 6 : undefined}>
            <Card style={{ position: "relative", width: 560, height: 330, overflow: "hidden", padding: "0 24px" }}>
              <div style={{ transform: `translateY(${-t * 5}px)` }}>
                {F.recorded.log.map((line, index) => (
                  <div key={index} style={{ display: "flex", alignItems: "center", gap: 12, height: 64, borderBottom: `1px solid ${L.border}` }}>
                    <Glyph icon={Check} size={18} />
                    <span style={{ fontFamily: SANS, fontSize: T ? 22 : 21, color: L.ink }}>{line}</span>
                  </div>
                ))}
              </div>
            </Card>
          </Macro>
        ) : null}
      </DepthOfField>
      <Super word={word} sub={sub} t={t} />
    </>
  );
};

export const EndCard: React.FC<{ t: number }> = ({ t }) => {
  const st = useStage();
  const T = st.tall;
  return (
    <>
      <HorizonGlow8 rise={120 + t * 0.3} strength={1} />
      <Grain8 frame={t} opacity={0.05} />
      <div style={{ position: "absolute", left: 0, right: 0, top: T ? 500 : 370, textAlign: "center", color: PAPER }}>
        <Lockup tall={T} markSize={T ? 96 : 72} radius={T ? 26 : 19} nameSize={T ? 168 : 176} style={snap(t, 2, 14, 22)} />
        <div style={{ marginTop: T ? 56 : 30, padding: T ? `0 ${st.safe.side}px` : undefined, fontFamily: SANS, fontSize: T ? 46 : 34, letterSpacing: "-0.02em", ...snap(t, 20, 12, 12) }}>{S.endTagline}</div>
      </div>
    </>
  );
};

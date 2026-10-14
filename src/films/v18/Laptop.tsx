import React from "react";

/**
 * An unbranded laptop built from CSS 3D planes (no WebGL, so it renders the same on
 * any server and every frame is a pure function of its props). The base is a slab
 * with a keyboard deck and trackpad; the lid hinges on the base's back edge and
 * carries a live React screen; a soft contact shadow sits on the floor. The approach
 * follows the pure-CSS device frames of devices.css and react-device-frameset (both
 * MIT), rebuilt here in 3D with our own geometry.
 *
 * World units are CSS pixels. The origin is the hinge: x right, y down, z toward the
 * viewer; the base extends forward (+z) from the hinge and the lid rises above it.
 */

export const LAPTOP = { W: 1100, D: 720, T: 16, LT: 9, bezel: 20, chin: 26 } as const;
export const SCREEN = { W: LAPTOP.W - 2 * LAPTOP.bezel, H: 660 } as const;
const LID_H = SCREEN.H + LAPTOP.bezel + LAPTOP.chin;
/** Lid angle past vertical when fully open (tilted back, degrees). */
export const LID_BACK = 14;

export type Cam = { rx: number; ry: number; zoom: number; tx: number; ty: number; tz: number };

/** A screen point (px inside the screen) in world coordinates, for a fully open lid. */
export function screenPoint(sx: number, sy: number): { x: number; y: number; z: number } {
  const h = LAPTOP.chin + (SCREEN.H - sy);
  const a = (LID_BACK * Math.PI) / 180;
  return { x: sx - SCREEN.W / 2, y: -h * Math.cos(a) - LAPTOP.LT / 2, z: -h * Math.sin(a) };
}

const plane = (w: number, h: number, transform: string, style: React.CSSProperties = {}, children?: React.ReactNode, hideBack = false) => (
  <div style={{ position: "absolute", left: -w / 2, top: -h / 2, width: w, height: h, transform, backfaceVisibility: hideBack ? "hidden" : undefined, WebkitBackfaceVisibility: hideBack ? "hidden" : undefined, ...style }}>{children}</div>
);

const ALU = "linear-gradient(180deg, #e6e7eb 0%, #d7d8dd 100%)";

const Keyboard: React.FC = () => {
  const rows = [14, 14, 14, 13, 12];
  return (
    <div style={{ position: "absolute", left: 96, right: 96, top: 58, height: 300, borderRadius: 14, background: "#c9cacf", padding: 12, boxShadow: "inset 0 2px 6px rgba(0,0,0,.18)" }}>
      <div style={{ display: "flex", gap: 7, height: 26, marginBottom: 8 }}>
        {Array.from({ length: 14 }, (_, i) => <div key={i} style={{ flex: 1, borderRadius: 5, background: "#2c2c2f" }} />)}
      </div>
      {rows.map((count, r) => (
        <div key={r} style={{ display: "flex", gap: 7, height: 38, marginBottom: 8 }}>
          {Array.from({ length: count }, (_, i) => {
            const wide = (i === 0 && r > 0) || (i === count - 1 && r > 0);
            return <div key={i} style={{ flex: wide ? 1.6 + r * 0.25 : 1, borderRadius: 6, background: "linear-gradient(180deg, #333336, #262629)", boxShadow: "inset 0 1px 0 rgba(255,255,255,.08)" }} />;
          })}
        </div>
      ))}
      <div style={{ display: "flex", gap: 7, height: 38 }}>
        {[1, 1, 1.2, 5.6, 1.2, 1, 1].map((flex, i) => <div key={i} style={{ flex, borderRadius: 6, background: "linear-gradient(180deg, #333336, #262629)" }} />)}
      </div>
    </div>
  );
};

export const Laptop3D: React.FC<{ open: number; cam: Cam; wake: number; children: React.ReactNode; perspective?: number; top?: string }> = ({ open, cam, wake, children, perspective = 2400, top = "60%" }) => {
  const { W, D, T, LT, bezel } = LAPTOP;
  const lid = -90 + (90 + LID_BACK) * open;
  // The lid's back catches the key light more as it rises toward the camera.
  const lidLight = Math.round(214 + 22 * Math.sin(((lid + 90) * Math.PI) / 180 / 1.2));
  const back = `linear-gradient(180deg, rgb(${lidLight + 8},${lidLight + 9},${lidLight + 13}) 0%, rgb(${lidLight - 12},${lidLight - 11},${lidLight - 7}) 100%)`;
  return (
    <div style={{ position: "absolute", inset: 0, perspective, perspectiveOrigin: `50% ${top}` }}>
      <div style={{ position: "absolute", left: "50%", top, width: 0, height: 0, transformStyle: "preserve-3d", transform: `translateZ(${cam.zoom}px) rotateX(${-cam.rx}deg) rotateY(${cam.ry}deg) translate3d(${-cam.tx}px, ${-cam.ty}px, ${-cam.tz}px)` }}>
        {/* contact shadow on the floor */}
        {plane(W * 1.25, D * 1.3, `translate3d(0, ${T + 1}px, ${D / 2}px) rotateX(90deg)`, { background: "radial-gradient(50% 50% at 50% 50%, rgba(0,0,0,.28), rgba(0,0,0,.1) 55%, transparent 72%)", filter: "blur(18px)" })}
        {/* base: top deck, front lip and sides */}
        {plane(W, D, `translateZ(${D / 2}px) rotateX(90deg)`, { borderRadius: 26, background: ALU, boxShadow: "inset 0 0 0 1px rgba(0,0,0,.05)" }, (
          <>
            <Keyboard />
            <div style={{ position: "absolute", left: (W - 440) / 2, top: 394, width: 440, height: 270, borderRadius: 16, background: "linear-gradient(180deg, #dcdde1, #d0d1d6)", boxShadow: "inset 0 0 0 1px rgba(0,0,0,.07)" }} />
          </>
        ))}
        {plane(W - 20, T, `translate3d(0, ${T / 2}px, ${D}px)`, { borderRadius: "0 0 14px 14px", background: "linear-gradient(180deg, #c4c5ca, #9fa0a6)" })}
        {plane(D - 20, T, `translate3d(${-W / 2}px, ${T / 2}px, ${D / 2}px) rotateY(-90deg)`, { background: "linear-gradient(180deg, #c9cacf, #a3a4aa)" })}
        {plane(D - 20, T, `translate3d(${W / 2}px, ${T / 2}px, ${D / 2}px) rotateY(90deg)`, { background: "linear-gradient(180deg, #c9cacf, #a3a4aa)" })}
        {/* lid, hinged on the base's back edge */}
        <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformStyle: "preserve-3d", transform: `translateY(${-LT / 2}px) rotateX(${lid}deg)` }}>
          {plane(W, LID_H, `translate3d(0, ${-LID_H / 2}px, ${LT / 2}px)`, { borderRadius: 26, background: "#0c0c0e", boxShadow: "inset 0 0 0 2px #2a2a2d" }, (
            <div style={{ position: "absolute", left: bezel, top: bezel, width: SCREEN.W, height: SCREEN.H, borderRadius: 10, overflow: "hidden", background: "#000" }}>
              {children}
              <div style={{ position: "absolute", inset: 0, background: "#000", opacity: 1 - wake }} />
              <div style={{ position: "absolute", inset: 0, background: "linear-gradient(115deg, rgba(255,255,255,.07) 0%, rgba(255,255,255,0) 38%)" }} />
            </div>
          ), true)}
          {plane(W, LID_H, `translate3d(0, ${-LID_H / 2}px, ${-LT / 2}px) rotateY(180deg)`, { borderRadius: 26, background: back }, null, true)}
          {plane(W - 30, LT, `translate3d(0, ${-LID_H}px, 0) rotateX(90deg)`, { borderRadius: 5, background: "#b9bac0" })}
        </div>
      </div>
    </div>
  );
};

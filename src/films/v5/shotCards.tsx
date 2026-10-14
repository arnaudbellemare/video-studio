import React from "react";
import { ProductShot } from "../../brand/ProductShot";
import { Card } from "../v3/kit";
import { snap } from "./kit";

/**
 * A customer's screenshot or recording in place of a macro's mock card: the same
 * rounded, shadowed card the mock UI sits on, filled edge to edge by the media
 * (cropped to fill, anchored at the top).
 */
export const ShotCard: React.FC<{ src: string; width: number; height: number; t: number }> = ({ src, width, height, t }) => (
  <div style={snap(t, 0, 6, 12)}>
    <Card style={{ position: "relative", width, height, overflow: "hidden", padding: 0 }}>
      <ProductShot src={src} style={{ width: "100%", height: "100%" }} />
    </Card>
  </div>
);

/** The body of the hero window (below its title bar) filled with the customer's media. */
export const ShotBody: React.FC<{ src: string; width: number; height: number }> = ({ src, width, height }) => (
  <ProductShot src={src} style={{ width, height }} />
);

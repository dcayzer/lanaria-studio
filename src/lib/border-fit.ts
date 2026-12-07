// Canvas sizes on which a hand-charted border closes cleanly.
//
// Some borders only close evenly at particular lengths (Flowers: every 16
// stitches, so the two colours alternate all the way round). On other canvas
// sizes the frame is drawn at the largest clean size that fits and the canvas
// keeps an unworked margin outside it. This works out the nearest canvas size
// down and up -- in the 0.1 inch steps the size fields take -- on which the
// border reaches the edge, so the stitcher can switch with one tap.

import type { HandBorder } from "@/data/hand-charted-borders";
import { frameLength } from "./hand-charted-border-tiling";

export interface CanvasOption {
  widthIn: number;
  heightIn: number;
  gridW: number;
  gridH: number;
}

export interface BorderFitAdvice {
  /** Unworked stitches outside the border, summed over both sides. */
  marginW: number;
  marginH: number;
  smaller: CanvasOption | null;
  larger: CanvasOption | null;
}

/** Spare stitches tolerated before a fit counts as not clean (one each side). */
const CLEAN_MARGIN = 1;

const stitches = (inches: number, mesh: number) => Math.max(1, Math.round(inches * mesh));
const tenth = (x: number) => Math.round(x * 10) / 10;

/**
 * The canvas size (inches, 0.1 steps) nearest `inches` in the given direction
 * on which the border fits with no more than CLEAN_MARGIN to spare.
 */
function cleanAxis(
  border: HandBorder,
  inches: number,
  mesh: number,
  dir: -1 | 1,
): { inches: number; grid: number } | null {
  const start = Math.round(inches * 10);
  for (let step = 0; step <= 400; step++) {
    const k = start + dir * step;
    if (k <= 0) return null;
    const v = k / 10;
    const g = stitches(v, mesh);
    const frame = frameLength(border, g);
    if (frame <= g && g - frame <= CLEAN_MARGIN) return { inches: tenth(v), grid: g };
  }
  return null;
}

export function borderFitAdvice(
  border: HandBorder,
  widthIn: number,
  heightIn: number,
  mesh: number,
): BorderFitAdvice | null {
  if (!(widthIn > 0) || !(heightIn > 0) || !(mesh > 0)) return null;
  const gw = stitches(widthIn, mesh),
    gh = stitches(heightIn, mesh);
  const marginW = gw - frameLength(border, gw);
  const marginH = gh - frameLength(border, gh);
  const cleanW = marginW >= 0 && marginW <= CLEAN_MARGIN;
  const cleanH = marginH >= 0 && marginH <= CLEAN_MARGIN;
  if (cleanW && cleanH) return null;
  const option = (dir: -1 | 1): CanvasOption | null => {
    const w = cleanW ? { inches: widthIn, grid: gw } : cleanAxis(border, widthIn, mesh, dir);
    const h = cleanH ? { inches: heightIn, grid: gh } : cleanAxis(border, heightIn, mesh, dir);
    if (!w || !h) return null;
    return { widthIn: w.inches, heightIn: h.inches, gridW: w.grid, gridH: h.grid };
  };
  let smaller = option(-1);
  // Too small to hold the border at all: no smaller option.
  if (
    smaller &&
    (frameLength(border, smaller.gridW) > smaller.gridW ||
      frameLength(border, smaller.gridH) > smaller.gridH)
  )
    smaller = null;
  return { marginW, marginH, smaller, larger: option(1) };
}

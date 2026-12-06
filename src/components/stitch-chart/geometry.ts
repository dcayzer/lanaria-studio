// Selection, lasso and zoom helpers for the chart editor (moved out of
// StitchChart.tsx unchanged).

import type { ChartPaletteEntry } from "@/lib/chart-data";

export type SelRect = { r0: number; c0: number; r1: number; c1: number };
export type Clipboard = { w: number; h: number; cells: (ChartPaletteEntry | null)[] };
export type Floating = {
  row: number;
  col: number;
  w: number;
  h: number;
  srcW: number;
  srcH: number;
  // Nullable per-cell entries: null means "not part of the lifted/pasted
  // shape" (a lasso selection's gaps within its own bounding box). A plain
  // rectangle selection just never produces any nulls -- existing behaviour
  // is byte-for-byte unchanged. sampleFloating/stampFloating/the draw effect
  // ALL already treat a falsy entry as "skip this cell, leave whatever's
  // underneath", which is exactly right: a selection that partly overlapped
  // the shape boundary should only relocate its REAL stitchable content.
  cells: (ChartPaletteEntry | null)[];
  // If lifted from the chart (vs pasted from clipboard), the original area to
  // clear when applying. Origin cells are visually replaced by `bgEntry` while
  // the floating layer is in play, so a Move actually removes the source.
  // `mask`: relative indices (r*w+c) within the origin rect that were
  // actually part of the lifted selection. Undefined = clear the WHOLE
  // rect (today's rectangle-select behaviour, unchanged). Defined = only
  // clear those specific cells (lasso lift) -- a lasso move must not blank
  // out chart content that was never part of the selection just because it
  // sat inside the selection's bounding box.
  origin?: { row: number; col: number; w: number; h: number; mask?: Set<number> };
  bgEntry?: ChartPaletteEntry;
  lockAspect?: boolean;
};
export type FloatHandle = "move" | "nw" | "ne" | "sw" | "se";

export function normRect(s: SelRect): SelRect {
  return {
    r0: Math.min(s.r0, s.r1),
    c0: Math.min(s.c0, s.c1),
    r1: Math.max(s.r0, s.r1),
    c1: Math.max(s.c0, s.c1),
  };
}

// ── Lasso (freeform select) helpers ─────────────────────────────────────────
// Standard even-odd ray-casting point-in-polygon test. Same algorithm already
// used elsewhere in this project (the stocking canvas-shape safe-rect
// computation) -- proven correct there, reused here rather than a new one.
export type LassoPoint = { x: number; y: number };

export function pointInPolygon(x: number, y: number, poly: LassoPoint[]): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i].x,
      yi = poly[i].y;
    const xj = poly[j].x,
      yj = poly[j].y;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Rasterize a freehand-drawn path (points in fractional CELL-space
 * coordinates) into the set of grid cell indices whose centre falls inside
 * the closed polygon. Fewer than 3 points, or a polygon entirely off-grid,
 * safely returns an empty set rather than throwing.
 */
export function rasterizeLassoSelection(
  points: LassoPoint[],
  gridW: number,
  gridH: number,
): Set<number> {
  const sel = new Set<number>();
  if (points.length < 3) return sel;
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const c0 = Math.max(0, Math.floor(minX));
  const c1 = Math.min(gridW - 1, Math.ceil(maxX));
  const r0 = Math.max(0, Math.floor(minY));
  const r1 = Math.min(gridH - 1, Math.ceil(maxY));
  for (let r = r0; r <= r1; r++) {
    const cy = r + 0.5;
    for (let c = c0; c <= c1; c++) {
      const cx = c + 0.5;
      if (pointInPolygon(cx, cy, points)) sel.add(r * gridW + c);
    }
  }
  return sel;
}

// ── Pinch-zoom helper ────────────────────────────────────────────────────────
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 4;
export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}
export function pointerDistance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

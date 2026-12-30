// Flipping and turning a freeform (lasso) selection in place, the way Select's
// Flip and Rotate work on a rectangle.
//
// A rectangle flipped or turned in place always covers the same stitches. A
// freeform shape need not: its mirror image can cover stitches the shape did
// not, and leave some it did. So the stitches inside the shape are lifted,
// the stitches they leave take the colour around the shape (as Move and
// Delete do), and the lifted stitches go down as their mirror image or turn,
// within the shape's own box. A quarter turn of a box that isn't square
// turns about its centre and is kept on the chart.

export type LassoTransform = "mirrorH" | "mirrorV" | "rot180" | "rot90";

/**
 * pixels: palette index per stitch, row by row, width W, height H.
 * sel: the selected stitches (y * W + x).
 * fillIdx: palette index for stitches the shape leaves (the colour around it).
 * locked: stitches that must not change (outside the canvas shape).
 * Returns the new stitches and where the selection now is, or null if the
 * turned shape cannot fit on the chart.
 */
export function transformLasso(
  pixels: ArrayLike<number>,
  W: number,
  H: number,
  sel: Set<number>,
  kind: LassoTransform,
  fillIdx: number,
  locked?: (idx: number) => boolean,
): { pixels: Uint16Array; selection: Set<number> } | null {
  if (sel.size === 0) return null;
  let r0 = Infinity, r1 = -Infinity, c0 = Infinity, c1 = -Infinity;
  for (const idx of sel) {
    const r = Math.floor(idx / W), c = idx % W;
    if (r < r0) r0 = r;
    if (r > r1) r1 = r;
    if (c < c0) c0 = c;
    if (c > c1) c1 = c;
  }
  const w = c1 - c0 + 1, h = r1 - r0 + 1;
  // Where the box's top-left goes: the same place, or for a quarter turn the
  // place that keeps its centre, moved back onto the chart if need be.
  let nr0 = r0, nc0 = c0;
  if (kind === "rot90") {
    if (w > H || h > W) return null;
    // Half a stitch out when one side is odd and the other even: round one
    // way turning a wide shape upright and the other way back, so four
    // turns bring it back exactly where it was.
    const rnd = w > h ? Math.floor : Math.ceil;
    nr0 = Math.min(Math.max(0, rnd(r0 + (h - w) / 2)), H - w);
    nc0 = Math.min(Math.max(0, rnd(c0 + (w - h) / 2)), W - h);
  }
  const dest = (lr: number, lc: number): [number, number] => {
    switch (kind) {
      case "mirrorH": return [lr, w - 1 - lc];
      case "mirrorV": return [h - 1 - lr, lc];
      case "rot180": return [h - 1 - lr, w - 1 - lc];
      case "rot90": return [lc, h - 1 - lr]; // clockwise
    }
  };
  const out = Uint16Array.from(pixels as ArrayLike<number>);
  const isLocked = (i: number) => !!locked && locked(i);
  for (const idx of sel) if (!isLocked(idx)) out[idx] = fillIdx;
  const selection = new Set<number>();
  for (const idx of sel) {
    if (isLocked(idx)) continue;
    const r = Math.floor(idx / W), c = idx % W;
    const [dr, dc] = dest(r - r0, c - c0);
    const R = nr0 + dr, C = nc0 + dc;
    if (R < 0 || C < 0 || R >= H || C >= W) continue;
    const to = R * W + C;
    if (isLocked(to)) continue;
    out[to] = pixels[idx];
    selection.add(to);
  }
  return { pixels: out, selection };
}

/** The stitches of a freeform selection cleared to the colour around it. */
export function clearLasso(
  pixels: ArrayLike<number>,
  sel: Set<number>,
  fillIdx: number,
  locked?: (idx: number) => boolean,
): Uint16Array {
  const out = Uint16Array.from(pixels as ArrayLike<number>);
  for (const idx of sel) if (!(locked && locked(idx))) out[idx] = fillIdx;
  return out;
}

/**
 * A placed motif's own stitches flipped so that, after its quarter-turn
 * rotation, it shows mirrored across the chart: "h" left to right, "v" top
 * to bottom. A motif turned a quarter shows its rows as columns, so a flip
 * across the chart is the other flip of its own stitches.
 */
export function flipMotifCells(cells: string[][], rotation: 0 | 90 | 180 | 270, axis: "h" | "v"): string[][] {
  const turned = rotation === 90 || rotation === 270;
  const leftRight = (axis === "h") !== turned;
  return leftRight ? cells.map((row) => row.slice().reverse()) : cells.slice().reverse().map((row) => row.slice());
}

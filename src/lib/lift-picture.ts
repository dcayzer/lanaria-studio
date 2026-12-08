// The charted picture as its own movable layer.
//
// After a chart is made, the subject (everything that is not the backdrop)
// is lifted off into a motif, and the backdrop underneath is filled in. The
// chart looks exactly the same, but the picture can now be moved, resized,
// rotated and stacked in the Motifs panel like any other motif.

export type Lifted = {
  /** The chart with the picture removed and its space filled with backdrop. */
  base: string[][];
  /** The picture's own stitches; `sentinel` where it is see-through. */
  cells: string[][];
  offset: { x: number; y: number };
  width: number;
  height: number;
};

/** The backdrop: the commonest stitch round the chart's edge. */
export function backdropCode(grid: string[][], skip: ReadonlySet<string>): string | null {
  const h = grid.length, w = grid[0]?.length ?? 0;
  const tally = new Map<string, number>();
  const add = (c: string) => { if (!skip.has(c)) tally.set(c, (tally.get(c) ?? 0) + 1); };
  for (let x = 0; x < w; x++) { add(grid[0][x]); add(grid[h - 1][x]); }
  for (let y = 0; y < h; y++) { add(grid[y][0]); add(grid[y][w - 1]); }
  let best: string | null = null, n = 0;
  for (const [c, k] of tally) if (k > n) { n = k; best = c; }
  return best;
}

/**
 * Returns null when there is no clear subject on a backdrop (a full scene or
 * photo, or a blank chart), so those charts are left as they are.
 */
export function liftPicture(grid: string[][], sentinel: string, skip: ReadonlySet<string>): Lifted | null {
  const h = grid.length, w = grid[0]?.length ?? 0;
  if (!h || !w) return null;
  const bg = backdropCode(grid, skip);
  if (!bg) return null;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, subject = 0, bgCount = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = grid[y][x];
    if (c === bg) { bgCount++; continue; }
    if (skip.has(c)) continue;
    subject++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  // A subject needs a backdrop round it to be lifted off.
  if (subject < 4 || bgCount < w * h * 0.2) return null;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const cells: string[][] = [];
  const base = grid.map((row) => row.slice());
  for (let y = 0; y < ch; y++) {
    const row: string[] = [];
    for (let x = 0; x < cw; x++) {
      const c = grid[y + y0][x + x0];
      if (c === bg || skip.has(c)) { row.push(sentinel); continue; }
      row.push(c);
      base[y + y0][x + x0] = bg;
    }
    cells.push(row);
  }
  return { base, cells, offset: { x: x0, y: y0 }, width: cw, height: ch };
}

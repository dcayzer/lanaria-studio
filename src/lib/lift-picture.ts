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
 * The backdrop colours. Usually one, but a photographed or scanned picture
 * often sits on a backdrop that charts as two or three flat shades (paper and
 * its shadow, a margin and the page). Any edge colour holding a good share of
 * the edge joins the commonest one, as long as together they make up nearly
 * all of the edge; a full scene, whose edge runs through many colours, keeps
 * just the commonest and is left alone as before.
 */
export function backdropCodes(grid: string[][], skip: ReadonlySet<string>): string[] {
  const h = grid.length, w = grid[0]?.length ?? 0;
  const tally = new Map<string, number>();
  let edge = 0;
  const add = (c: string) => { if (!skip.has(c)) { tally.set(c, (tally.get(c) ?? 0) + 1); edge++; } };
  for (let x = 0; x < w; x++) { add(grid[0][x]); add(grid[h - 1][x]); }
  for (let y = 1; y < h - 1; y++) { add(grid[y][0]); add(grid[y][w - 1]); }
  const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return [];
  const many = ranked.filter(([, k], i) => i < 3 && k >= edge * 0.1);
  const share = many.reduce((n, [, k]) => n + k, 0);
  return many.length > 1 && share >= edge * 0.85 ? many.map(([c]) => c) : [ranked[0][0]];
}

/**
 * Returns null when there is no clear subject on a backdrop (a full scene or
 * photo, or a blank chart), so those charts are left as they are.
 */
export function liftPicture(grid: string[][], sentinel: string, skip: ReadonlySet<string>): Lifted | null {
  const h = grid.length, w = grid[0]?.length ?? 0;
  if (!h || !w) return null;
  const backdrop = new Set(backdropCodes(grid, skip));
  if (!backdrop.size) return null;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, subject = 0, bgCount = 0;
  const hidden = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = grid[y][x];
    if (backdrop.has(c)) { bgCount++; continue; }
    if (skip.has(c)) continue;
    subject++;
    hidden[y * w + x] = 1;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  // A subject needs a backdrop round it to be lifted off.
  if (subject < 4 || bgCount < w * h * 0.2) return null;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const cells: string[][] = [];
  for (let y = 0; y < ch; y++) {
    const row: string[] = [];
    for (let x = 0; x < cw; x++) {
      const c = grid[y + y0][x + x0];
      row.push(hidden[(y + y0) * w + x + x0] ? c : sentinel);
    }
    cells.push(row);
  }
  // Under the picture, each stitch takes the nearest backdrop shade.
  const base = fillFromNearest(grid, hidden, backdrop, backdropCodes(grid, skip)[0]);
  return { base, cells, offset: { x: x0, y: y0 }, width: cw, height: ch };
}

function fillFromNearest(grid: string[][], hidden: Uint8Array, backdrop: ReadonlySet<string>, fallback: string): string[][] {
  const h = grid.length, w = grid[0]?.length ?? 0;
  const out = grid.map((r) => r.slice());
  const done = new Uint8Array(w * h);
  let queue: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (hidden[i]) continue;
    done[i] = 1;
    if (backdrop.has(grid[(i / w) | 0][i % w])) queue.push(i);
  }
  while (queue.length) {
    const next: number[] = [];
    for (const i of queue) {
      const x = i % w, y = (i - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X;
        if (done[j]) continue;
        done[j] = 1;
        out[Y][X] = out[y][x];
        next.push(j);
      }
    }
    queue = next;
  }
  for (let i = 0; i < w * h; i++) if (!done[i]) out[(i / w) | 0][i % w] = fallback;
  return out;
}

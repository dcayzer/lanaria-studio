// Background changes reach the stitches hidden under motifs and lettering.
//
// The chart is a base with layers (the picture, library motifs, lettering,
// the border) drawn on top. A fill or recolour is made on what the stitcher
// sees, so the base stitches hidden under a layer used to keep their old
// colour. Moving the motif then left its silhouette behind in the old
// background colour, and the holes inside letters such as O, A and B were
// cut off from a background fill.
//
// When an edit recolours a whole area of one colour (a fill, Make background,
// a merge), the same area is carried on underneath the layers: every base
// stitch of that colour joined to the recoloured stitches through hidden
// stitches takes the new colour too. A brush stroke that leaves stitches of
// the same colour untouched beside it is not a fill, and is left alone.

import type { Layer } from "./layer-model";

/** 1 where an opaque layer stitch hides the base. */
export function hiddenMask(layers: readonly Layer[], w: number, h: number, sentinel: string): Uint8Array {
  const m = new Uint8Array(w * h);
  for (const l of layers) {
    for (let r = 0; r < l.height; r++) {
      const row = l.cells[r];
      for (let c = 0; c < l.width; c++) {
        if (row[c] === sentinel) continue;
        for (let dy = 0; dy < l.scale; dy++) {
          const y = l.offset.y + r * l.scale + dy;
          if (y < 0 || y >= h) continue;
          for (let dx = 0; dx < l.scale; dx++) {
            const x = l.offset.x + c * l.scale + dx;
            if (x >= 0 && x < w) m[y * w + x] = 1;
          }
        }
      }
    }
  }
  return m;
}

/**
 * `oldBase` and `newBase` are the base before and after the edit was folded
 * in; `before` and `after` the composite the stitcher saw and edited.
 * Returns the new base with fills carried under the layers (or `newBase`
 * itself when there is nothing to carry).
 */
export function fillUnderLayers(
  oldBase: string[][],
  newBase: string[][],
  before: string[][],
  after: string[][],
  hidden: Uint8Array,
): string[][] {
  const h = oldBase.length, w = oldBase[0]?.length ?? 0;
  if (!h || !w || before.length !== h || after.length !== h) return newBase;
  // Recolours on visible base stitches, grouped by old -> new colour.
  const groups = new Map<string, number[]>();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (hidden[i]) continue;
      const a = before[y][x], b = after[y][x];
      if (a === b) continue;
      const k = `${a}\u0000${b}`;
      let g = groups.get(k);
      if (!g) groups.set(k, (g = []));
      g.push(i);
    }
  if (!groups.size) return newBase;
  let out: string[][] | null = null;
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [k, cells] of groups) {
    const [from, to] = k.split("\u0000");
    // A fill leaves no visible stitch of the old colour untouched beside it.
    let isFill = true;
    for (const i of cells) {
      const x = i % w, y = (i - x) / w;
      for (const [dx, dy] of nb) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X;
        if (!hidden[j] && before[Y][X] === from && after[Y][X] === from) { isFill = false; break; }
      }
      if (!isFill) break;
    }
    if (!isFill) continue;
    // Spread from the recoloured stitches through base stitches of the old
    // colour. A fill has no untouched visible neighbour of that colour, so
    // the spread can only go on by way of hidden stitches (and from there
    // into areas the layers had cut off, such as the inside of an O).
    const seen = new Uint8Array(w * h);
    const queue: number[] = [];
    for (const i of cells) { seen[i] = 1; queue.push(i); }
    while (queue.length) {
      const i = queue.pop()!;
      const x = i % w, y = (i - x) / w;
      for (const [dx, dy] of nb) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X;
        if (seen[j]) continue;
        if (oldBase[Y][X] !== from || newBase[Y][X] !== from) continue;
        seen[j] = 1;
        queue.push(j);
        out ??= newBase.map((r) => r.slice());
        out[Y][X] = to;
      }
    }
  }
  return out ?? newBase;
}

/**
 * For designs saved before the stitches under lettering and motifs were kept:
 * each hidden stitch takes the colour of the nearest stitch that shows, so
 * the base underneath matches its surroundings.
 */
export function uncoverBase(grid: string[][], hidden: Uint8Array): string[][] {
  const h = grid.length, w = grid[0]?.length ?? 0;
  const out = grid.map((r) => r.slice());
  const done = new Uint8Array(w * h);
  let queue: number[] = [];
  for (let i = 0; i < w * h; i++) if (!hidden[i]) { done[i] = 1; queue.push(i); }
  if (!queue.length) return out;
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
  return out;
}

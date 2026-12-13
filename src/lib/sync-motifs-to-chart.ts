// Keep placed motifs in step with the chart they are drawn on.
//
// A saved design stores two things: the finished chart, and the placed motifs
// (including the "Picture" motif the chart engine lifts out of the artwork)
// that are drawn back over the chart whenever anything is moved or edited.
// If the chart's colours were changed without those changes being written
// into the motifs -- a whole-colour swap in the key, say, saved before
// anything was moved -- the motifs keep their old colours. Reopening the
// design then draws the old colours straight back over the saved chart
// (reported: the Blue Staffordshire Dogs reopened red and paprika).
//
// syncMotifsToChart reads each motif's colours back from the chart wherever
// that motif is the topmost object, so the chart as saved is what reopens:
//   1. Colour swaps: if most of a motif's stitches of one colour now show a
//      different colour, every stitch of that colour in the motif changes,
//      including stitches hidden under another object.
//   2. Single stitches: where a motif shows one-to-one on the canvas (not
//      shrunk), each visible stitch takes the chart's colour, so painted
//      edits survive too. A chart colour that is not one of the motif's own
//      (after the swaps) is left alone: it is most likely lettering drawn on
//      top, which is its own layer.

import type { ChartData } from "@/components/StitchChart";
import { chartToCodeGrid } from "./chart-layer-compositor";
import { rotateCells, type Quarter } from "./layer-model";

export interface SyncableMotif {
  cells: string[][];
  width: number;
  height: number;
  offset: { x: number; y: number };
  scale: number;
  rotation?: Quarter;
  shrink?: number;
}

/** Share of a colour's visible stitches that must agree before it is swapped. */
const SWAP_SHARE = 0.6;
/** Fewest visible stitches of a colour needed to judge a swap. */
const SWAP_MIN = 3;

/**
 * @param shownCells the cells a motif actually draws (after any background
 *   removal and shrinking), before rotation -- the same grid the compositor uses.
 * @param ignore codes in the chart that never belong to a motif (the layer
 *   transparency sentinel, cells outside the canvas shape).
 */
export function syncMotifsToChart<M extends SyncableMotif>(
  chart: ChartData,
  motifs: readonly M[],
  shownCells: (m: M) => string[][],
  transparent: string,
  ignore: ReadonlySet<string>,
): M[] {
  if (motifs.length === 0) return motifs.slice();
  const grid = chartToCodeGrid(chart);
  const W = chart.width, H = chart.height;

  const layers = motifs.map((m) => {
    const cells = rotateCells(shownCells(m), m.rotation ?? 0);
    return { cells, h: cells.length, w: cells[0]?.length ?? 0, scale: m.scale || 1 };
  });

  // votes[i]: from-code -> (to-code -> count); seen[i]: native index -> (code -> count)
  const votes = motifs.map(() => new Map<string, Map<string, number>>());
  const seen = motifs.map(() => new Map<number, Map<string, number>>());

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const shown = grid[y][x];
      if (shown === undefined || ignore.has(shown) || shown === transparent) continue;
      for (let i = motifs.length - 1; i >= 0; i--) {
        const L = layers[i], m = motifs[i];
        const lx = x - m.offset.x, ly = y - m.offset.y;
        if (lx < 0 || ly < 0) continue;
        const col = Math.floor(lx / L.scale), row = Math.floor(ly / L.scale);
        if (row >= L.h || col >= L.w) continue;
        const own = L.cells[row][col];
        if (own === transparent) continue;
        let to = votes[i].get(own);
        if (!to) votes[i].set(own, (to = new Map()));
        to.set(shown, (to.get(shown) ?? 0) + 1);
        if ((m.shrink ?? 1) === 1) {
          const native = toNative(row, col, m.rotation ?? 0, m.height, m.width);
          if (native) {
            const idx = native.r * m.width + native.c;
            let c = seen[i].get(idx);
            if (!c) seen[i].set(idx, (c = new Map()));
            c.set(shown, (c.get(shown) ?? 0) + 1);
          }
        }
        break; // topmost motif owns this stitch
      }
    }
  }

  return motifs.map((m, i) => {
    const swap = new Map<string, string>();
    for (const [from, to] of votes[i]) {
      let total = 0, best = from, bestN = 0;
      for (const [code, n] of to) {
        total += n;
        if (n > bestN) { bestN = n; best = code; }
      }
      if (best !== from && total >= SWAP_MIN && bestN / total >= SWAP_SHARE) swap.set(from, best);
    }
    const ownAfter = new Set<string>();
    for (const row of m.cells) for (const c of row) if (c !== transparent) ownAfter.add(swap.get(c) ?? c);

    let changed = false;
    const cells = m.cells.map((row, r) =>
      row.map((c, col) => {
        if (c === transparent) return c;
        let next = swap.get(c) ?? c;
        const counts = seen[i].get(r * m.width + col);
        if (counts) {
          let best = next, bestN = 0;
          for (const [code, n] of counts) if (n > bestN) { bestN = n; best = code; }
          if (ownAfter.has(best)) next = best;
        }
        if (next !== c) changed = true;
        return next;
      }),
    );
    return changed ? { ...m, cells } : m;
  });
}

/** Map a cell of the rotated grid back to the motif's own (unrotated) cell. */
function toNative(row: number, col: number, deg: Quarter, nh: number, nw: number): { r: number; c: number } | null {
  let r: number, c: number;
  if (deg === 0) { r = row; c = col; }
  else if (deg === 180) { r = nh - 1 - row; c = nw - 1 - col; }
  else if (deg === 90) { r = nh - 1 - col; c = row; }
  else { r = col; c = nw - 1 - row; }
  if (r < 0 || c < 0 || r >= nh || c >= nw) return null;
  return { r, c };
}

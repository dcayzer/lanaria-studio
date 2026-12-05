// Even stitch steps along thin lines (stems, straight and gently curved
// strokes).
//
// A line one stitch wide is drawn on the grid as a staircase: one cell per
// row (for a steep line) or per column (for a shallow one), stepping sideways
// every so often. Quantisation makes those steps uneven -- a run of 6, then 2,
// then 5, a step back and forth -- so a straight stem reads as kinked. Here the
// staircase is refitted with regularizeEdge, which keeps the ends fixed, never
// moves any step by more than `tol` and turns a near-straight run into an
// exactly even staircase while leaving genuine bends alone.
//
// Scope, deliberately narrow:
//   * Only strokes the caller has identified as lines (traced line segments).
//   * Only stretches where the stroke is at most 2 cells across at every step
//     and has no gaps; wider parts (a leaf the stem runs into) split the
//     stroke and are never touched.
//   * Only stretches of at least MIN_STEPS steps.
//   * A cell is only added where the grid holds the line's ground colour, and
//     protected cells are never changed.
//   * The line keeps its width (1 or 2 stitches) and, for single-stitch
//     lines, its corner style; only where the steps fall changes.

import { regularizeEdge } from "./curve-regularization.ts";

const MIN_STEPS = 8;

export interface EvenResult { added: number; removed: number; runs: number }

export function evenStroke(
  grid: Uint16Array | Int32Array | number[],
  W: number,
  H: number,
  stroke: Set<number>,
  thread: number,
  isProtected: (cell: number) => boolean,
  tol = 1,
): EvenResult {
  const res: EvenResult = { added: 0, removed: 0, runs: 0 };
  if (stroke.size < MIN_STEPS) return res;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const c of stroke) {
    const x = c % W, y = (c / W) | 0;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const vertical = maxY - minY >= maxX - minX;
  const at = (s: number, p: number) => (vertical ? s * W + p : p * W + s);
  const s0 = vertical ? minY : minX, s1 = vertical ? maxY : maxX;

  // Cells per step, along the major axis.
  const steps: number[][] = [];
  for (let s = s0; s <= s1; s++) steps.push([]);
  for (const c of stroke) {
    const x = c % W, y = (c / W) | 0;
    steps[(vertical ? y : x) - s0].push(vertical ? x : y);
  }

  // Each step's extent across the line. The line's own width w is the most
  // common extent (1 or 2 stitches); a step one wider is where the line jogs
  // sideways. Anything else (gaps, a leaf the stem runs into) splits the line.
  const lo: number[] = [], ext: number[] = [];
  for (const ps of steps) {
    if (!ps.length) { lo.push(-1); ext.push(0); continue; }
    const a = Math.min(...ps), b = Math.max(...ps);
    lo.push(a); ext.push(b - a + 1 === ps.length ? b - a + 1 : 0);
  }
  const counts = [0, 0, 0];
  for (const e of ext) if (e === 1 || e === 2) counts[e]++;
  const w = counts[2] > counts[1] ? 2 : 1;
  const simple = ext.map((e) => e === w || e === w + 1);
  // Single-stitch lines keep whichever corner style they already use.
  let joined = 0, cornered = 0;
  for (let k = 1; k < steps.length; k++) {
    if (!simple[k] || !simple[k - 1] || lo[k] === lo[k - 1]) continue;
    if (ext[k] === 2 || ext[k - 1] === 2) joined++; else cornered++;
  }
  const useJoins = w === 1 && joined >= cornered;

  let i = 0;
  while (i < steps.length) {
    if (!simple[i]) { i++; continue; }
    let j = i;
    while (j + 1 < steps.length && simple[j + 1]) j++;
    if (j - i + 1 >= MIN_STEPS) evenStretch(i, j);
    i = j + 1;
  }
  return res;

  function evenStretch(a: number, b: number) {
    // One position (left/top edge of the line) per step; at a jog step,
    // whichever end is nearer the previous step.
    const orig: number[] = [];
    let jogs = 0;
    for (let k = a; k <= b; k++) {
      if (ext[k] === w || orig.length === 0) { orig.push(lo[k]); if (ext[k] !== w) jogs++; continue; }
      jogs++;
      const prev = orig[orig.length - 1];
      orig.push(Math.abs(lo[k] - prev) <= Math.abs(lo[k] + 1 - prev) ? lo[k] : lo[k] + 1);
    }
    // Only sloping lines. A stretch that starts and ends in the same column
    // (or row) is an upright or level bar -- window frames, glazing bars --
    // which the structural pass draws exactly, so it is left to that pass.
    if (orig[0] === orig[orig.length - 1]) return;
    for (let k = 1; k < orig.length; k++) if (Math.abs(orig[k] - orig[k - 1]) > 1) return;
    const fit = regularizeEdge(orig, { tol, minLen: 5, straightEps: 0.75 });
    let same = true;
    for (let k = 0; k < fit.length; k++) if (fit[k] !== orig[k]) { same = false; break; }

    // New cells: one per step, plus a joining cell at each sideways step.
    const want = new Set<number>();
    for (let k = 0; k < fit.length; k++) {
      for (let t = 0; t < w; t++) want.add(at(a + s0 + k, fit[k] + t));
      if (useJoins && k > 0 && fit[k] !== fit[k - 1]) want.add(at(a + s0 + k - 1, fit[k]));
    }
    const have = new Set<number>();
    for (let k = a; k <= b; k++) for (const p of steps[k]) have.add(at(k + s0, p));
    if (same) {
      // Positions unchanged; only tidy doubled cells into the joining pattern.
      let extra = 0;
      for (const c of have) if (!want.has(c)) extra++;
      if (extra === 0) return;
    }

    const toAdd = [...want].filter((c) => !have.has(c));
    const toRemove = [...have].filter((c) => !want.has(c));
    // Ground: the commonest non-line colour touching the stretch.
    const tally = new Map<number, number>();
    for (const c of have) {
      const x = c % W, y = (c / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        const v = grid[n] as number;
        if (v === thread || stroke.has(n)) continue;
        tally.set(v, (tally.get(v) ?? 0) + 1);
      }
    }
    let ground = -1, best = 0;
    for (const [v, n] of tally) if (n > best) { best = n; ground = v; }
    if (ground < 0) return;
    for (const c of toAdd) {
      if (c < 0 || c >= W * H || isProtected(c) || grid[c] !== ground) return;
    }
    for (const c of toRemove) if (isProtected(c)) return;
    // Moving steps barely changes how many stitches the line has. A large
    // difference means this was not one clean line (it ran into a shape of
    // the same colour), so leave it alone.
    if (Math.abs(toAdd.length - toRemove.length) > Math.max(2, 0.1 * want.size)) return;

    for (const c of toRemove) { grid[c] = ground; stroke.delete(c); res.removed++; }
    for (const c of toAdd) { grid[c] = thread; stroke.add(c); res.added++; }
    res.runs++;
  }
}

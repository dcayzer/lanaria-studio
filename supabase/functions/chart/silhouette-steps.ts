// Even steps round a shape's outer edge (Delaney, 25 Dec 2026: "the stitch
// progression and steps on the boot's right outer edge is not smooth for the
// shape that it is").
//
// Charting a painted shape stitch by stitch leaves its outer edge wobbling a
// stitch in and out where the picture's edge is a clean straight line or a
// smooth curve: a long side that tapers gently comes out as 26, 25, 26, 24, 25
// instead of steady steps. Here each shape's outer edge is read row by row
// (its left and right sides) and column by column (its top and bottom), split
// where the edge really jumps (a cuff's lip, a heel), and each stretch is
// redrawn with the smoothest steps that stay within a stitch of the original
// (curve-regularization.ts): a straight stretch gets perfectly even steps, a
// curve keeps its bend with steps that lengthen or shorten in order. Features
// larger than a stitch are kept exactly, and the ends of every stretch stay
// put so the edge still meets whatever it joins.

import { regularizeEdge, uniformStaircase } from "./curve-regularization.ts";

const MIN_SHAPE = 60;   // shapes smaller than this are left alone
const JUMP = 3;         // a step this big between neighbouring rows is a real feature
const MIN_STRETCH = 5;  // stretches shorter than this are left alone

/** A straight edge from a to b over n rows, in runs as equal as possible
 * (the longer runs in the middle), so every step is the same length. */
function balancedStaircase(a: number, b: number, n: number): number[] {
  const levels = Math.abs(b - a) + 1, dir = Math.sign(b - a);
  if (levels > n) return uniformStaircase(a, b, n);
  const base = Math.floor(n / levels), extra = n - base * levels;
  const runs = new Array(levels).fill(base);
  // Spread the longer runs evenly, starting from the middle.
  for (let k = 0; k < extra; k++) runs[Math.floor(((k + 0.5) * levels) / extra)]++;
  const out: number[] = [];
  runs.forEach((r, k) => { for (let i = 0; i < r; i++) out.push(a + dir * k); });
  return out;
}

function evenStretch(orig: number[]): number[] {
  const n = orig.length;
  const fit = regularizeEdge(orig, { tol: 1, minLen: MIN_STRETCH });
  // A straight stretch is redrawn with equal runs rather than rounded positions.
  const straight = uniformStaircase(orig[0], orig[n - 1], n);
  if (fit.every((v, i) => v === straight[i])) {
    const even = balancedStaircase(orig[0], orig[n - 1], n);
    if (even.every((v, i) => Math.abs(v - orig[i]) <= 1)) return even;
  }
  return fit;
}

export function evenSilhouettes(
  grid: Uint16Array, W: number, H: number,
  ground: number,
  usage: Record<string, number>,
  locked?: Set<number>,
  // Only shapes with a stitch marked here (the outlined shapes, where every
  // step of the edge shows); others, which may be jagged on purpose (holly
  // leaves), are left alone.
  only?: Uint8Array,
): { shapes: number; moved: number } {
  const out = { shapes: 0, moved: 0 };
  const N = W * H;
  const set = (i: number, c: number) => {
    if (grid[i] === c || locked?.has(i)) return false;
    usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
    usage[String(c)] = (usage[String(c)] ?? 0) + 1;
    grid[i] = c;
    return true;
  };

  const seen = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    if (seen[s] || grid[s] === ground) continue;
    const shape = [s];
    seen[s] = 1;
    for (let k = 0; k < shape.length; k++) {
      const i = shape[k], x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X;
        if (!seen[j] && grid[j] !== ground) { seen[j] = 1; shape.push(j); }
      }
    }
    if (shape.length < MIN_SHAPE) continue;
    if (only && !shape.some((i) => only[i])) continue;
    const inShape = new Uint8Array(N);
    for (const i of shape) inShape[i] = 1;
    let moved = 0;

    // One side of the shape: `along` steps down the rows (or across the
    // columns), `pos` is the edge's position on the other axis.
    const side = (byRow: boolean, far: boolean) => {
      const lenA = byRow ? H : W, lenB = byRow ? W : H;
      const at = (a: number, b: number) => (byRow ? a * W + b : b * W + a);
      const edge: number[] = new Array(lenA).fill(-1);
      for (let a = 0; a < lenA; a++) {
        if (far) { for (let b = lenB - 1; b >= 0; b--) if (inShape[at(a, b)]) { edge[a] = b; break; } }
        else { for (let b = 0; b < lenB; b++) if (inShape[at(a, b)]) { edge[a] = b; break; } }
      }
      // Stretches: consecutive rows with the shape, split at real jumps.
      let a = 0;
      while (a < lenA) {
        if (edge[a] < 0) { a++; continue; }
        let e = a;
        while (e + 1 < lenA && edge[e + 1] >= 0 && Math.abs(edge[e + 1] - edge[e]) < JUMP) e++;
        if (e - a + 1 >= MIN_STRETCH) {
          const orig = edge.slice(a, e + 1);
          const even = evenStretch(orig);
          for (let k = 0; k < orig.length; k++) {
            const from = orig[k], to = even[k];
            if (from === to) continue;
            const row = a + k;
            const out = far ? 1 : -1;           // direction pointing out of the shape
            if ((to - from) * out > 0) {
              // The edge moves out by one: the edge stitch's colour moves out
              // with it, and the stitch it leaves takes the colour inside it.
              const edgeCell = at(row, from), newCell = at(row, to);
              const innerB = from - out;
              const inner = innerB >= 0 && innerB < lenB && inShape[at(row, innerB)] ? grid[at(row, innerB)] : grid[edgeCell];
              if (grid[newCell] !== ground || locked?.has(newCell) || locked?.has(edgeCell)) continue;
              // Never a lone bump: the row before or after already reaches there.
              const before = row > 0 ? inShape[at(row - 1, to)] : 0, after = row + 1 < lenA ? inShape[at(row + 1, to)] : 0;
              if (!before && !after) continue;
              const edgeColour = grid[edgeCell];
              set(newCell, edgeColour); set(edgeCell, inner);
              inShape[newCell] = 1;
              moved++;
            } else {
              // The edge moves in by one: the edge stitch goes to the
              // background and the stitch inside it takes the edge's colour.
              const edgeCell = at(row, from), newEdge = at(row, to);
              if (!inShape[newEdge] || locked?.has(newEdge) || locked?.has(edgeCell)) continue;
              const edgeColour = grid[edgeCell];
              set(edgeCell, ground); set(newEdge, edgeColour);
              inShape[edgeCell] = 0;
              moved++;
            }
          }
        }
        a = e + 1;
      }
    };
    side(true, true); side(true, false); side(false, true); side(false, false);
    if (moved) { out.shapes++; out.moved += moved; }
  }
  return out;
}

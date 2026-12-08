import { applyShapeRules, applyShapeRulesToBlock } from "./shape-rules.ts";
// Geometric designs as exact repeats (the Kindred Stars rules, Delaney,
// 8 Dec 2026): a quilt or tiled pattern is one block repeated, so every
// repeat must come out stitch-for-stitch identical; shapes inside a block are
// exactly symmetric where the design is; and stitches that are only blends
// between two colours (an AI picture's soft edges) are not threads of their
// own.
//
// 1. Blend colours: a colour used for under 3% of stitches whose stitches
//    sit between other colours takes its neighbours' colour.
// 2. The repeat: the horizontal and vertical periods at which the chart best
//    matches a shifted copy of itself.
// 3. Every repeat becomes the majority of all repeats, cell by cell.
// 4. Within the block, mirror symmetry left-right, top-bottom and across
//    the diagonal is made exact wherever the block already nearly has it.

export type RepeatResult = {
  blendsRemoved: number;
  period: { x: number; y: number } | null;
  symmetry: string[];
  changed: number;
  /** Set when the canvas is too small for the pattern to chart cleanly. */
  advice?: string;
};

function mergeBlends(g: Uint16Array, W: number, H: number, rgbOf?: (c: number) => [number, number, number] | null): number {
  const n = W * H;
  const count = new Map<number, number>();
  for (let i = 0; i < n; i++) count.set(g[i], (count.get(g[i]) ?? 0) + 1);
  const minor = new Set<number>();
  for (const [c, k] of count) if (k < n * 0.03) minor.add(c);
  // A less-used colour that lies between two other colours of the design
  // (pink between red and cream) is a soft edge, not a thread of its own.
  if (rgbOf) {
    const cols = [...count.keys()];
    for (const c of cols) {
      if (minor.has(c) || (count.get(c) ?? 0) >= n * 0.12) continue;
      const p = rgbOf(c);
      if (!p) continue;
      for (const a of cols) for (const b of cols) {
        if (a === c || b === c || a >= b || minor.has(c)) continue;
        const A = rgbOf(a), B = rgbOf(b);
        if (!A || !B || (count.get(a) ?? 0) <= (count.get(c) ?? 0) || (count.get(b) ?? 0) <= (count.get(c) ?? 0)) continue;
        const ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
        const len2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
        if (!len2) continue;
        const t = ((p[0] - A[0]) * ab[0] + (p[1] - A[1]) * ab[1] + (p[2] - A[2]) * ab[2]) / len2;
        if (t < 0.2 || t > 0.8) continue;
        const d = Math.hypot(A[0] + t * ab[0] - p[0], A[1] + t * ab[1] - p[1], A[2] + t * ab[2] - p[2]);
        if (d < 0.12 * Math.sqrt(len2)) minor.add(c);
      }
    }
  }
  if (!minor.size || minor.size === count.size) return 0;
  let changed = 0;
  for (let pass = 0; pass < 4; pass++) {
    let any = 0;
    const next = g.slice();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!minor.has(g[i])) continue;
      const votes = new Map<number, number>();
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const c = g[ny * W + nx];
        if (minor.has(c)) continue;
        votes.set(c, (votes.get(c) ?? 0) + 1);
      }
      let best = -1, top = 0;
      for (const [c, k] of votes) if (k > top) { top = k; best = c; }
      if (best >= 0) { next[i] = best; any++; }
    }
    g.set(next);
    changed += any;
    if (!any) break;
  }
  return changed;
}

/** Best period along one axis, or null if the chart does not repeat. */
function findPeriod(g: Uint16Array, W: number, H: number, horizontal: boolean): number | null {
  const len = horizontal ? W : H;
  const score: number[] = [];
  for (let p = 4; p <= Math.floor(len / 2); p++) {
    let same = 0, all = 0;
    for (let y = 0; y < (horizontal ? H : H - p); y++) for (let x = 0; x < (horizontal ? W - p : W); x++) {
      const a = g[y * W + x], b = horizontal ? g[y * W + x + p] : g[(y + p) * W + x];
      all++; if (a === b) same++;
    }
    score[p] = all ? same / all : 0;
  }
  let best = 0;
  for (let p = 4; p < score.length; p++) best = Math.max(best, score[p] ?? 0);
  if (best < 0.75) return null;
  // The smallest period that matches nearly as well as the best: the block
  // itself, not two or three blocks together.
  for (let p = 4; p < score.length; p++) if ((score[p] ?? 0) >= best - 0.03) return p;
  return null;
}

function majority(values: number[]): number {
  const m = new Map<number, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  let best = values[0], top = 0;
  for (const [v, k] of m) if (k > top) { top = k; best = v; }
  return best;
}

export function exactRepeats(
  g: Uint16Array, W: number, H: number, mesh: number,
  rgbOf?: (c: number) => [number, number, number] | null,
): RepeatResult {
  const before = g.slice();
  const blendsRemoved = mergeBlends(g, W, H, rgbOf);
  const px = findPeriod(g, W, H, true), py = findPeriod(g, W, H, false);
  const symmetry: string[] = [];
  let period: { x: number; y: number } | null = null;
  if (px && py) {
    period = { x: px, y: py };
    // 3. Consensus block.
    const T = new Uint16Array(px * py);
    for (let ty = 0; ty < py; ty++) for (let tx = 0; tx < px; tx++) {
      const vals: number[] = [];
      for (let y = ty; y < H; y += py) for (let x = tx; x < W; x += px) vals.push(g[y * W + x]);
      T[ty * px + tx] = majority(vals);
    }
    // 4. Symmetry within the block (cyclic, so the axis may sit anywhere).
    const at = (x: number, y: number) => T[(((y % py) + py) % py) * px + (((x % px) + px) % px)];
    const bestAxis = (mirror: (x: number, y: number, a: number) => [number, number], range: number) => {
      let best = -1, score = 0;
      for (let a = 0; a < range; a++) {
        let same = 0;
        for (let y = 0; y < py; y++) for (let x = 0; x < px; x++) {
          const [mx, my] = mirror(x, y, a);
          if (at(x, y) === at(mx, my)) same++;
        }
        if (same / (px * py) > score) { score = same / (px * py); best = a; }
      }
      return { a: best, score };
    };
    const maps: ((x: number, y: number) => [number, number])[] = [];
    const lr = bestAxis((x, y, a) => [a - x, y], 2 * px);
    if (lr.score >= 0.85) { maps.push((x, y) => [lr.a - x, y]); symmetry.push("left-right"); }
    const tb = bestAxis((x, y, a) => [x, a - y], 2 * py);
    if (tb.score >= 0.85) { maps.push((x, y) => [x, tb.a - y]); symmetry.push("top-bottom"); }
    if (px === py && maps.length === 2) {
      // Diagonal, about the point where the two mirror lines cross.
      const cx = lr.a / 2, cy = tb.a / 2;
      const diag = (x: number, y: number): [number, number] => [Math.round(cx + (y - cy)), Math.round(cy + (x - cx))];
      let same = 0;
      for (let y = 0; y < py; y++) for (let x = 0; x < px; x++) { const [mx, my] = diag(x, y); if (at(x, y) === at(mx, my)) same++; }
      if (same / (px * py) >= 0.85 && Number.isInteger(cx - cy)) { maps.push(diag); symmetry.push("diagonal"); }
    }
    if (maps.length) {
      // Each cell's orbit under the symmetries takes its majority colour.
      const key = (x: number, y: number) => (((y % py) + py) % py) * px + (((x % px) + px) % px);
      const done = new Uint8Array(px * py);
      const out = T.slice();
      for (let s = 0; s < px * py; s++) {
        if (done[s]) continue;
        const orbit = new Set<number>([s]);
        const queue = [s];
        while (queue.length) {
          const k = queue.pop()!;
          const x = k % px, y = (k / px) | 0;
          for (const m of maps) {
            const [mx, my] = m(x, y);
            const o = key(mx, my);
            if (!orbit.has(o)) { orbit.add(o); queue.push(o); }
          }
        }
        const v = majority([...orbit].map((k) => T[k]));
        for (const k of orbit) { out[k] = v; done[k] = 1; }
      }
      T.set(out);
    }
    applyShapeRulesToBlock(T, px, py);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = T[(y % py) * px + (x % px)];
  } else {
    applyShapeRules(g, W, H);
  }
  let changed = 0;
  for (let i = 0; i < g.length; i++) if (g[i] !== before[i]) changed++;
  const result: RepeatResult = { blendsRemoved, period, symmetry, changed };
  // A block narrower than about 12 stitches cannot hold clean stars and
  // squares; say how much larger the canvas needs to be.
  if (period && Math.min(period.x, period.y) < 12) {
    const k = 12 / Math.min(period.x, period.y);
    result.advice = `The pattern repeats every ${Math.min(period.x, period.y)} stitches, too few for clean shapes. ` +
      `For crisp stars and squares, make the canvas about ${Math.ceil(k * 10) / 10}× larger` +
      `${mesh < 18 ? " or use a finer mesh" : ""}, or crop the picture to a smaller part of the pattern.`;
  }
  return result;
}

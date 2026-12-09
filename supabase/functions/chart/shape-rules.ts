// Geometric shape rules (Delaney, 8 Dec 2026), for any geometric design:
// - a shape that is nearly a square becomes an exact square (equal rows and columns);
// - a shape that is nearly a right triangle becomes an exact half square;
// - a shape that is nearly a rectangle becomes an exact rectangle;
// - no floaters: shapes of 1-2 stitches take the surrounding colour.
// Works on one repeat block, tiled 3x3, so shapes that cross the block edge
// are seen whole.

type Comp = { c: number; cells: number[]; x0: number; y0: number; x1: number; y1: number };

function components(g: Uint16Array, W: number, H: number): Comp[] {
  const seen = new Uint8Array(W * H), out: Comp[] = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s]) continue;
    const c = g[s], cells: number[] = [], st = [s];
    seen[s] = 1;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (st.length) {
      const i = st.pop()!, x = i % W, y = (i / W) | 0;
      cells.push(i);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (!seen[j] && g[j] === c) { seen[j] = 1; st.push(j); }
      }
    }
    out.push({ c, cells, x0, y0, x1, y1 });
  }
  return out;
}

function surroundColour(g: Uint16Array, W: number, H: number, comp: Comp): number {
  const own = new Set(comp.cells), votes = new Map<number, number>();
  for (const i of comp.cells) {
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (!own.has(j)) votes.set(g[j], (votes.get(g[j]) ?? 0) + 1);
    }
  }
  let best = comp.c, top = 0;
  for (const [c, k] of votes) if (k > top) { top = k; best = c; }
  return best;
}

/** Applies the rules to the whole grid; returns stitches changed. */
export function applyShapeRules(g: Uint16Array, W: number, H: number): number {
  const before = g.slice();
  for (let pass = 0; pass < 3; pass++) {
    // Floaters.
    for (const comp of components(g, W, H)) {
      if (comp.cells.length <= 2) { const s = surroundColour(g, W, H, comp); for (const i of comp.cells) g[i] = s; }
    }
    // Squares, rectangles and half squares.
    for (const comp of components(g, W, H)) {
      const n = comp.cells.length;
      if (n < 4 || n > W * H * 0.25) continue;
      const bw = comp.x1 - comp.x0 + 1, bh = comp.y1 - comp.y0 + 1;
      if (comp.x0 === 0 || comp.y0 === 0 || comp.x1 === W - 1 || comp.y1 === H - 1) continue;
      const own = new Set(comp.cells);
      const cx = (comp.x0 + comp.x1) / 2, cy = (comp.y0 + comp.y1) / 2;
      const cands: [number, number][][] = [];
      // Exact square, side from the area.
      { const w = Math.max(2, Math.round(Math.sqrt(n)));
        const x0 = Math.round(cx - (w - 1) / 2), y0 = Math.round(cy - (w - 1) / 2), c: [number, number][] = [];
        for (let y = y0; y < y0 + w; y++) for (let x = x0; x < x0 + w; x++) c.push([x, y]);
        cands.push(c); }
      // Diamond (a square on its point): straight diagonal sides.
      if (Math.abs(bw - bh) <= 1 && bw >= 3) {
        const r = Math.floor((Math.max(bw, bh) - 1) / 2), ccx = Math.round(cx), ccy = Math.round(cy), c: [number, number][] = [];
        for (let y = ccy - r; y <= ccy + r; y++) for (let x = ccx - r; x <= ccx + r; x++) if (Math.abs(x - ccx) + Math.abs(y - ccy) <= r) c.push([x, y]);
        cands.push(c);
      }
      // Exact rectangle (bounding box).
      { const c: [number, number][] = [];
        for (let y = comp.y0; y <= comp.y1; y++) for (let x = comp.x0; x <= comp.x1; x++) c.push([x, y]);
        cands.push(c); }
      // Half squares, right angle in each corner.
      if (Math.abs(bw - bh) <= 1 && Math.max(bw, bh) >= 4) {
        const side = Math.max(bw, bh);
        for (const [ax, ay, sx, sy] of [[comp.x0, comp.y0, 1, 1], [comp.x1, comp.y0, -1, 1], [comp.x0, comp.y1, 1, -1], [comp.x1, comp.y1, -1, -1]]) {
          const c: [number, number][] = [];
          for (let dy = 0; dy < side; dy++) for (let dx = 0; dx < side - dy; dx++) c.push([ax + sx * dx, ay + sy * dy]);
          cands.push(c);
        }
      }
      let best: [number, number][] | null = null, bestIou = 0;
      for (const c of cands) {
        if (c.some(([x, y]) => x < 0 || y < 0 || x >= W || y >= H)) continue;
        let inter = 0;
        for (const [x, y] of c) if (own.has(y * W + x)) inter++;
        const iou = inter / (c.length + n - inter);
        // Fill chips, but never cut off points: at most 8% of the shape may
        // lie outside the exact shape.
        if (n - inter > Math.max(1, 0.08 * n)) continue;
        // Only fill chips: a few missing stitches, never a hole or a curve.
        // A circle is missing its four corners, a ring its middle; both stay.
        if (c.length - inter > Math.max(1, 0.12 * n)) continue;
        if (iou > bestIou + 0.02) { bestIou = iou; best = c; }
      }
      if (!best || bestIou < 0.7) continue;
      const keep = new Set(best.map(([x, y]) => y * W + x));
      const s = surroundColour(g, W, H, comp);
      for (const i of comp.cells) if (!keep.has(i)) g[i] = s;
      for (const k of keep) g[k] = comp.c;
    }
  }
  let changed = 0;
  for (let i = 0; i < g.length; i++) if (g[i] !== before[i]) changed++;
  return changed;
}

/** Same rules on a repeat block, seen tiled 3x3. */
export function applyShapeRulesToBlock(T: Uint16Array, px: number, py: number): number {
  const W = px * 3, H = py * 3, big = new Uint16Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) big[y * W + x] = T[(y % py) * px + (x % px)];
  applyShapeRules(big, W, H);
  let changed = 0;
  for (let y = 0; y < py; y++) for (let x = 0; x < px; x++) {
    const v = big[(y + py) * W + x + px];
    if (T[y * px + x] !== v) { T[y * px + x] = v; changed++; }
  }
  return changed;
}

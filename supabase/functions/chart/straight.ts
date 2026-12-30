// Fits the upright and level lines of a flat picture to the grid, before it is
// charted (Delaney, 30 Dec 2026: "As always - the bloody windows").
//
// A window is four panes with a stitch between them. Rounded one at a time,
// two of its lines land side by side, or a pane is six stitches wide and its
// twin five. So the lines are rounded together, the way type is fitted to a
// screen: every line one stitch wide, every gap at least one, things that are
// the same size in the picture the same size in the chart, and nothing moved
// further than it must be. The picture is then stretched, by less than a
// stitch, so that its lines lie where they will be stitched. Everything after
// that sees a picture that already fits the grid.
//
// Pure functions on a map of colour numbers: no colours, no threads.

/** One straight side of something: between column x-1 and column x, from row a to row b. */
export type Side = { x: number; a: number; b: number; left: number; right: number };

/**
 * The straight upright sides in a map. A slope or a curve is upright for a
 * stitch or two as well, but then carries on smoothly; a straight side stops at
 * a corner.
 */
export function uprights(map: ArrayLike<number>, W: number, H: number, s: number): Side[] {
  const out: Side[] = [], used = new Uint8Array(W * H), slack = Math.max(2, 0.14 * s);
  const edge = (x: number, y: number) => x > 0 && x < W && y >= 0 && y < H && map[y * W + x - 1] !== map[y * W + x];
  for (let y0 = 0; y0 < H; y0++) for (let x0 = 1; x0 < W; x0++) {
    if (used[y0 * W + x0] || !edge(x0, y0)) continue;
    const left = map[y0 * W + x0 - 1], right = map[y0 * W + x0];
    let x = x0, lo = x0, hi = x0, sum = 0, y = y0;
    const xs: number[] = [];
    for (; y < H; y++) {
      let n = -1;
      for (const X of [x, x - 1, x + 1]) if (edge(X, y) && (map[y * W + X - 1] === left || map[y * W + X] === right)) { n = X; break; }
      if (n < 0) break;
      const long = y - y0, give = Math.max(slack, Math.min(0.35 * s, 0.02 * long));
      if (Math.max(hi, n) - Math.min(lo, n) > give) break;
      x = n; lo = Math.min(lo, n); hi = Math.max(hi, n); sum += n; xs.push(n); used[y * W + n] = 1;
    }
    const n = xs.length;
    if (n < 1.6 * s) continue;
    const at = sum / n;
    // Does it run on smoothly past its end?
    const on = (from: number, step: number) => {
      let X = from === y0 ? xs[0] : xs[n - 1], Y = from;
      const far = Math.round(0.6 * s);
      for (let k = 0; k < far; k++) {
        Y += step;
        let m = -1;
        for (const d of [0, -1, 1, -2, 2]) if (edge(X + d, Y)) { m = X + d; break; }
        if (m < 0) return false;
        X = m;
      }
      return Math.abs(X - at) < 0.55 * s;
    };
    const soft = +on(y0, -1) + +on(y0 + n - 1, 1);
    if (soft && n < (soft === 2 ? 8 : 2.5) * s) continue;
    out.push({ x: at, a: y0, b: y0 + n - 1, left, right });
  }
  return out;
}

type Edge = { x: number; to: number; long: number; left: number; right: number; spans: Array<[number, number]> };
type Gap = { i: number; j: number; w: number; line: boolean; n: number; k: number; tall: number };

/** With fewer straight sides than this there is nothing to keep in step (a house has forty, a mug ten). */
const FEW_SIDES = 14;
/** From this width, in stitches, a line is charted two stitches wide or more. */
const BOLD = 1.7;
const HARD = 1000, ALIKE = 3, LEVEL = 4;

/**
 * Where each side goes: whole numbers of stitches. `line` says whether a pixel
 * is part of a drawn line; `light` is how light each colour is; `mirror` is the stitch the motif's middle is on.
 */
export function place(sides: Side[], map: ArrayLike<number>, line: Uint8Array, W: number, s: number, light: ArrayLike<number>, mirror: number | null, bands: number[] = []): Edge[] {
  // Sides in one line with each other (the panes of one column) move as one.
  const edges: Edge[] = [];
  for (const u of [...sides].sort((p, q) => q.b - q.a - (p.b - p.a))) {
    const x = u.x / s, e = edges.find((v) => Math.abs(v.x - x) < 0.2 && v.left === u.left && v.right === u.right), long = (u.b - u.a + 1) / s;
    if (e) { e.x = (e.x * e.long + x * long) / (e.long + long); e.long += long; e.spans.push([u.a, u.b]); }
    else edges.push({ x, to: 0, long, left: u.left, right: u.right, spans: [[u.a, u.b]] });
  }
  edges.sort((p, q) => p.x - q.x);
  const E = edges.length;
  if (!E) return edges;
  const shared = (p: Edge, q: Edge) => { let best: [number, number] = [0, -1]; for (const [a, b] of p.spans) for (const [c, d] of q.spans) { const lo = Math.max(a, c), hi = Math.min(b, d); if (hi - lo > best[1] - best[0]) best = [lo, hi]; } return best; };
  // What lies between one side and the next.
  const gaps: Gap[] = [];
  for (let i = 0; i < E; i++) for (let j = i + 1; j < E; j++) {
    const [lo, hi] = shared(edges[i], edges[j]);
    if (hi - lo < 0.7 * s) continue;
    // Only neighbours: one colour all the way from one to the other.
    const row = (lo + hi) >> 1, x0 = Math.round(edges[i].x * s) + 1, x1 = Math.round(edges[j].x * s) - 2, k = map[row * W + Math.min(W - 1, x0)];
    let same = true, inked = 0;
    for (let x = x0; x <= x1; x++) { if (map[row * W + x] !== k) { same = false; break; } if (line[row * W + x]) inked++; }
    const w = edges[j].x - edges[i].x;
    if (!same || w < 0.12) continue;
    // Bold lines are as many stitches wide as they are drawn, and never more.
    const inkedAll = x1 >= x0 && ((inked > 0.6 * (x1 - x0 + 1) && w < 2.7) || (w < 4.5 && hi - lo > 2.5 * w * s && light[edges[i].left] - light[k] > 15 && light[edges[j].right] - light[k] > 15));
    gaps.push({ i, j, w, line: inkedAll, n: inkedAll ? (w < BOLD ? 1 : Math.max(1, Math.floor(w + 0.35))) : 0, k, tall: (hi - lo) / s });
    if (inkedAll) bands.push(w);
  }
  // A line is charted about its middle, whatever its width.
  const want = edges.map((e) => e.x), set = new Uint8Array(E);
  for (const g of gaps) if (g.line) {
    const mid = (edges[g.i].x + edges[g.j].x) / 2;
    if (!set[g.i]) { want[g.i] = mid - g.n / 2; set[g.i] = 1; }
    if (!set[g.j]) { want[g.j] = mid + g.n / 2; set[g.j] = 1; }
  }
  const same: Array<[number, number]> = []; // gaps alike, each tied to the next few
  for (let p = 0; p < gaps.length; p++) for (let q = p + 1, n = 0; q < gaps.length && n < 6; q++) {
    const g = gaps[p], h = gaps[q];
    if (!g.line && !h.line && g.k === h.k && Math.abs(g.w - h.w) < 0.35 && Math.abs(g.tall - h.tall) < 0.6 + 0.1 * g.tall) { same.push([p, q]); n++; }
  }
  const level: Array<[number, number]> = [];
  for (let i = 0; i < E; i++) for (let j = i + 1; j < E && want[j] - want[i] < 0.4; j++) if (Math.abs(want[i] - want[j]) < 0.2 && shared(edges[i], edges[j])[1] < 0) level.push([i, j]);
  const twin = new Int32Array(E).fill(-1);
  if (mirror !== null) for (let i = 0; i < E; i++) {
    let b = -1, bd = 0.4;
    for (let j = 0; j < E; j++) { const d = Math.abs(2 * mirror + 1 - want[i] - want[j]); if (j !== i && d < bd && edges[j].left === edges[i].right && edges[j].right === edges[i].left && shared(edges[i], edges[j])[1] > 0) { bd = d; b = j; } }
    twin[i] = b;
  }
  for (let i = 0; i < E; i++) if (twin[i] >= 0 && twin[twin[i]] !== i) twin[i] = -1;
  // The two sides of a mirrored motif start alike, and are moved alike.
  for (let i = 0; i < E; i++) if (twin[i] > i) { const j = twin[i], v = (want[i] + 2 * mirror! + 1 - want[j]) / 2; want[i] = v; want[j] = 2 * mirror! + 1 - v; }
  const to = want.map((v) => Math.round(v));
  for (let i = 0; i < E; i++) if (twin[i] > i) to[twin[i]] = 2 * mirror! + 1 - to[i];
  // What each placing costs, as terms, so that a move counts only those it touches.
  type Term = { on: number[]; cost: () => number };
  const terms: Term[] = edges.map((e, i) => { const v = Math.min(3, Math.max(0.5, e.long / 4)); return { on: [i], cost: () => { const d = Math.abs(to[i] - want[i]); return v * d * d + (d > 1.2 ? 2 * HARD * (d - 1.2) : 0); } }; });
  for (const { i, j, w, line: inked, n: wide } of gaps) {
    if (inked) terms.push({ on: [i, j], cost: () => HARD * Math.abs(to[j] - to[i] - wide) });
    else { const least = 1, v = w < 2.6 ? 3 : 0.5; terms.push({ on: [i, j], cost: () => { const n = to[j] - to[i]; return (n < least ? HARD * (least - n) : 0) + v * (n - w) ** 2; } }); }
  }
  for (const [p, q] of same) { const g = gaps[p], h = gaps[q]; terms.push({ on: [g.i, g.j, h.i, h.j], cost: () => ALIKE * Math.min(4, Math.abs(to[g.j] - to[g.i] - to[h.j] + to[h.i])) }); }
  for (const [i, j] of level) terms.push({ on: [i, j], cost: () => LEVEL * Math.min(2, Math.abs(to[i] - to[j])) });
  const touching: number[][] = edges.map(() => []);
  terms.forEach((t, k) => { for (const i of new Set(t.on)) touching[i].push(k); });
  const stamp = new Int32Array(terms.length);
  let turn = 0;
  const tryMove = (cells: number[], by: number) => {
    const all = new Map<number, number>();
    for (const i of cells) all.set(i, by);
    for (const i of cells) if (twin[i] >= 0 && !all.has(twin[i])) all.set(twin[i], -by);
    turn++;
    const hit: Term[] = [];
    for (const i of all.keys()) for (const k of touching[i]) if (stamp[k] !== turn) { stamp[k] = turn; hit.push(terms[k]); }
    let was = 0, now = 0;
    for (const t of hit) was += t.cost();
    for (const [i, v] of all) to[i] += v;
    for (const t of hit) now += t.cost();
    if (now < was - 1e-6) return true;
    for (const [i, v] of all) to[i] -= v;
    return false;
  };
  const groups: number[][] = edges.map((_, i) => [i]);
  for (const g of gaps) if (g.line) groups.push([g.i, g.j]);
  for (const g of gaps) if (!g.line) { const m = new Set([g.i, g.j]); for (const h of gaps) if (h.line) { if (m.has(h.i)) m.add(h.j); else if (m.has(h.j)) m.add(h.i); } groups.push([...m]); }
  const span = Math.min(E, 14);
  for (let i = 0; i < E; i++) for (let n = 2; n <= span && i + n <= E; n++) groups.push(Array.from({ length: n }, (_, q) => i + q));
  for (let i = 1; i < E; i++) { groups.push(Array.from({ length: i }, (_, q) => q)); groups.push(Array.from({ length: E - i }, (_, q) => i + q)); }
  for (let pass = 0; pass < 12; pass++) {
    let any = false;
    for (const g of groups) for (const by of [1, -1]) if (tryMove(g, by)) any = true;
    if (!any) break;
  }
  edges.forEach((e, i) => { e.to = to[i]; });
  // The two sides of a line move together, for as long as either is straight.
  for (const g of gaps) if (g.line) { const both = [...edges[g.i].spans, ...edges[g.j].spans]; edges[g.i].spans = both; edges[g.j].spans = both; }
  return edges;
}

/** The map stretched sideways so that every side lies where it was placed. */
export function stretch(map: Uint8Array, W: number, H: number, s: number, edges: Edge[]): Uint8Array {
  const out = new Uint8Array(map.length), hold = 2.5 * s, over = 0.45 * s;
  for (let y = 0; y < H; y++) {
    const here: Array<{ from: number; to: number; off: number }> = [];
    for (const e of edges) {
      let off = Infinity;
      for (const [a, b] of e.spans) off = Math.min(off, y < a ? a - y : y > b ? y - b : 0);
      if (off <= over) here.push({ from: e.x * s, to: e.to * s, off });
    }
    if (!here.length) { for (let x = 0; x < W; x++) out[y * W + x] = map[y * W + x]; continue; }
    here.sort((p, q) => p.off - q.off);
    // Sides just out of this row give way to those in it.
    const kept: typeof here = [];
    for (const h of here) if (!kept.some((k) => (k.from - h.from) * (k.to - h.to) < 0 || (Math.abs(k.to - h.to) < 0.5 && Math.abs(k.from - h.from) > 0.5) || (Math.abs(k.from - h.from) < 0.5 && Math.abs(k.to - h.to) > 0.5))) kept.push(h);
    kept.sort((p, q) => p.from - q.from || p.to - q.to);
    const knots: Array<[number, number]> = [[0, 0]]; // [in the chart, in the picture]
    const add = (t: number, f: number) => { const l = knots[knots.length - 1]; if (t > l[0] + 0.5 && f >= l[1]) knots.push([t, f]); };
    kept.forEach((h, i) => {
      const before = i ? kept[i - 1] : null;
      if (!before) add(h.from - hold, h.from - hold);
      else if (h.from - before.from > 2 * hold) { add(before.from + hold, before.from + hold); add(h.from - hold, h.from - hold); }
      add(h.to, h.from);
    });
    const last = kept[kept.length - 1];
    add(last.from + hold, last.from + hold);
    add(W, W);
    if (knots[knots.length - 1][0] < W) knots.push([W + 1, W + 1]);
    let k = 0;
    for (let x = 0; x < W; x++) {
      while (k + 2 < knots.length && x + 0.5 >= knots[k + 1][0]) k++;
      const [t0, f0] = knots[k], [t1, f1] = knots[k + 1], f = f0 + ((x + 0.5 - t0) / (t1 - t0)) * (f1 - f0);
      out[y * W + x] = map[y * W + Math.max(0, Math.min(W - 1, Math.floor(f)))];
    }
  }
  return out;
}

const turned = <T extends Uint8Array>(m: T, W: number, H: number): Uint8Array => { const out = new Uint8Array(m.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[x * H + y] = m[y * W + x]; return out; };

/**
 * The picture's colour map with its straight sides on the grid, and the way to
 * do the same to a mask of it; or null if it has none to speak of.
 */
export function fitStraights(map: Uint8Array, line: Uint8Array, W: number, H: number, sx: number, sy: number, light: ArrayLike<number>, mirrorX: number | null, mirrorY: number | null): { map: Uint8Array; fit: (mask: Uint8Array) => Uint8Array; sides: number } | null {
  const mT = turned(map, W, H), lT = turned(line, W, H);
  // Only what is built of straight lines: an upright side that ends in a corner
  // with a level one. The flat of an animal's back is left to be a curve.
  const ups = uprights(map, W, H, sx), levels = uprights(mT, H, W, sy), nearX = 0.6 * sx, nearY = 0.6 * sy;
  const corner = (x: number, y: number) => levels.some((v) => Math.abs(v.x - y) < nearY && x > v.a - nearX && x < v.b + nearX);
  const cornerT = (y: number, x: number) => ups.some((u) => Math.abs(u.x - x) < nearX && y > u.a - nearY && y < u.b + nearY);
  const built = (u: Side, meets: (x: number, y: number) => boolean, s: number) => { const n = +meets(u.x, u.a) + +meets(u.x, u.b + 1); return n === 2 || (n === 1 && u.b - u.a > 4 * s); };
  // A line has two sides: where one is fitted, so is the other (the top of the
  // eaves runs out into the slope of the roof, and ends in no corner).
  const whole = (all: Side[], kept: Side[], lines: Uint8Array, width: number, s: number) => {
    const has = new Set(kept);
    return all.filter((u) => has.has(u) || kept.some((v) => {
      const lo = Math.max(u.a, v.a), hi = Math.min(u.b, v.b), x0 = Math.min(u.x, v.x), x1 = Math.max(u.x, v.x);
      if (x1 - x0 < 2 || x1 - x0 > 2.7 * s || hi - lo < 0.6 * Math.min(u.b - u.a, v.b - v.a)) return false;
      const row = (lo + hi) >> 1;
      let inked = 0, n = 0;
      for (let x = Math.ceil(x0) + 1; x < x1 - 1; x++) { n++; inked += lines[row * width + x]; }
      return n > 0 && inked >= 0.8 * n;
    }));
  };
  const bands: number[] = [];
  const across = place(whole(ups, ups.filter((u) => built(u, corner, sy)), line, W, sx), map, line, W, sx, light, mirrorX, bands);
  const down = place(whole(levels, levels.filter((v) => built(v, cornerT, sx)), lT, H, sy), mT, lT, H, sy, light, mirrorY, bands);
  if (across.length + down.length < FEW_SIDES) return null;
  // Lines two stitches wide and more have room to be rounded by themselves.
  bands.sort((a, b) => a - b);
  if (bands.length && bands[bands.length >> 1] >= BOLD) return null;
  // Level sides end at upright ones, which have moved by the time these do.
  const moved = (v: number) => { let b = v, bd = 0.6 * sx; for (const e of across) { const d = Math.abs(e.x * sx - v); if (d < bd) { bd = d; b = e.to * sx; } } return b; };
  const then = down.map((e) => ({ ...e, spans: e.spans.map(([a, b]): [number, number] => [Math.round(moved(a)), Math.round(moved(b + 1)) - 1]) }));
  const fit = (m: Uint8Array) => turned(stretch(turned(stretch(m, W, H, sx, across), W, H), H, W, sy, then), H, W);
  const both = fit(map);
  tidy(both, map, W, H);
  return { map: both, fit, sides: across.length + down.length };
}

/** Slivers a pixel or two wide left where one column was moved and its neighbour was not. */
function tidy(out: Uint8Array, was: Uint8Array, W: number, H: number) {
  for (let pass = 0; pass < 3; pass++) {
    let any = false;
    const now = out.slice();
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, k = now[i];
      if (k === was[i]) continue;
      const round = [now[i - 1], now[i + 1], now[i - W], now[i + W], now[i - W - 1], now[i - W + 1], now[i + W - 1], now[i + W + 1]];
      if (round.filter((v) => v === k).length > 3) continue;
      let b = k, bn = 3;
      for (const v of round) { const n = round.filter((u) => u === v).length; if (v !== k && n > bn) { b = v; bn = n; } }
      if (b !== k) { out[i] = b; any = true; }
    }
    if (!any) break;
  }
}

// Charts the slopes of a roof as whole lines (Delaney, 31 Dec 2026: a blue
// house whose cream trim was two stitches wide on one side, one on the other,
// and missing for two rows beside the chimney).
//
// A slope is a few bands side by side: a dark edge, a trim, the shadow under
// it. Stitch by stitch each takes a stitch more here and a stitch less there,
// and a chimney beside it pulls it about. So each band is read as what it is, a
// straight strip of one width, and is given that width in whole stitches all
// the way down. Where a house has two slopes that are alike in the picture,
// they are made alike in the chart.
//
// It only ever says where bands that are in the picture go. A slope that is
// there on one side only is charted on that side only, and whatever stands on
// or behind it (a chimney) is never copied to the other.
//
// Pure functions on a map of colour numbers and a chart of thread numbers.
import { apart, SHADES, type Lab } from "./straight-shaded.ts";

/** A straight sloping side in a map: x = a + b * y, from row y0 to row y1, all in pixels. */
type Slant = { a: number; b: number; y0: number; y1: number; left: number; right: number };
/** Bands side by side, from the outermost side of the slope inwards; `w` in stitches; `out` is -1 if its outside is on the left. */
export type Slope = { sides: Slant[]; bands: Array<{ k: number; w: number }>; out: -1 | 1; bare?: boolean };

/** A slope shorter than this, in rows of stitches, is left alone, unless it is the lower end of one that is not (a chimney hides the rest). */
const LONG = 5, PIECE = 3.5;
/** Steeper and shallower than this (stitches across for each down) is left alone. */
const STEEP = 0.3, SHALLOW = 1.3;
/** In flat artwork, whose slopes are laid column by column where they are shallow, they may be as shallow as this. */
const LOW = 2.6;
/** How far from straight a side may be, in stitches. */
const TRUE = 0.22;
/** Bands wider than this are a part of the picture, and no edge of it. */
const BAND = 5;

/** A shallow side is as true to its slope when it is off by more across. */
const loose = (b: number) => Math.max(1, Math.abs(b) > SHALLOW ? b * b : 1);

/** The straight sloping sides of a map whose rows were cleaned of soft edges. */
function slants(map: Uint8Array, W: number, H: number, sx: number, sy: number, low: number): Slant[] {
  type Chain = { left: number; right: number; ys: number[]; xs: number[] };
  const done: Chain[] = [], back = Math.round(sy);
  let open: Chain[] = [];
  for (let y = 0; y < H; y++) {
    const here: number[] = [], used = new Set<number>();
    for (let x = 1; x < W; x++) if (map[y * W + x] !== map[y * W + x - 1]) here.push(x);
    open.sort((p, q) => q.ys.length - p.ys.length);
    for (const c of open) {
      const n = c.ys.length, last = c.xs[n - 1], m = Math.max(0, n - 1 - back), steep = n > back / 2 ? (last - c.xs[m]) / Math.max(1, c.ys[n - 1] - c.ys[m]) : null;
      const gap = y - c.ys[n - 1], want = last + (steep ?? 0) * gap, reach = steep === null ? 2 * gap + 1 : 1.5 + 0.03 * sx + 0.4 * gap;
      let b = -1, bd = Infinity;
      for (const x of here) {
        if (used.has(x) || Math.abs(x - want) > reach) continue;
        const l = map[y * W + x - 1] === c.left, r = map[y * W + x] === c.right;
        if (!l && !r) continue;
        const d = Math.abs(x - want) + (l && r ? 0 : 1.5);
        if (d < bd) { bd = d; b = x; }
      }
      if (b >= 0) { used.add(b); c.ys.push(y); c.xs.push(b); }
    }
    open = open.filter((c) => { if (y - c.ys[c.ys.length - 1] <= 0.6 * sy) return true; done.push(c); return false; });
    for (const x of here) if (!used.has(x)) open.push({ left: map[y * W + x - 1], right: map[y * W + x], ys: [y], xs: [x] });
  }
  done.push(...open);
  const out: Slant[] = [];
  const fit = (c: Chain, i: number, j: number) => { // least squares over points i..j
    let n = 0, my = 0, mx = 0, yy = 0, xy = 0;
    for (let q = i; q <= j; q++) { n++; my += c.ys[q]; mx += c.xs[q]; }
    my /= n; mx /= n;
    for (let q = i; q <= j; q++) { yy += (c.ys[q] - my) ** 2; xy += (c.ys[q] - my) * (c.xs[q] - mx); }
    const b = yy ? xy / yy : 0;
    return { a: mx - b * my, b };
  };
  const split = (c: Chain, i: number, j: number) => {
    if (c.ys[j] - c.ys[i] < PIECE * sy) return;
    const b = (c.xs[j] - c.xs[i]) / (c.ys[j] - c.ys[i]);
    let m = -1, far = TRUE * sx * Math.hypot(1, b);
    for (let q = i + 1; q < j; q++) { const d = Math.abs(c.xs[q] - c.xs[i] - b * (c.ys[q] - c.ys[i])); if (d > far) { far = d; m = q; } }
    if (m > 0) { split(c, i, m); split(c, m, j); return; }
    const l = fit(c, i, j), steep = Math.abs(l.b) * sy / sx;
    if (steep >= STEEP && steep <= low) out.push({ ...l, y0: c.ys[i], y1: c.ys[j], left: c.left, right: c.right });
  };
  for (const c of done) if (c.ys.length > 2) split(c, 0, c.ys.length - 1);
  // One side read in two lengths (something stands on it).
  for (let again = true; again; ) {
    again = false;
    for (const p of out) for (const q of out) {
      if (p === q || q.y0 < p.y0 || q.y0 - p.y1 > Math.max(4 * sy, 0.4 * (p.y1 - p.y0 + q.y1 - q.y0)) || q.y0 < p.y1 - sy || (p.left !== q.left && p.right !== q.right)) continue;
      const y = (p.y1 + q.y0) / 2;
      if (Math.abs(p.b - q.b) > 0.08 * loose(p.b) || Math.abs(p.a + p.b * y - q.a - q.b * y) > 0.3 * sx) continue;
      const np = p.y1 - p.y0, nq = q.y1 - q.y0, b = (p.b * np + q.b * nq) / (np + nq), mid = (p.a + p.b * (p.y0 + p.y1) / 2) * np + (q.a + q.b * (q.y0 + q.y1) / 2) * nq, my = ((p.y0 + p.y1) / 2 * np + (q.y0 + q.y1) / 2 * nq) / (np + nq);
      p.b = b; p.a = mid / (np + nq) - b * my; p.y1 = Math.max(p.y1, q.y1); out.splice(out.indexOf(q), 1); again = true; break;
    }
  }
  return out;
}

/** What is beyond the first side of a slope, and beyond the last. */
const outside = (s: Slope) => (s.out < 0 ? s.sides[0].left : s.sides[0].right), inside = (s: Slope) => (s.out < 0 ? s.sides[s.sides.length - 1].right : s.sides[s.sides.length - 1].left);

/** The slopes of a map: sides that run along one another, with one colour between each and the next. */
export function findSlopes(map: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[], flat = false): Slope[] {
  const all = slants(map, W, H, sx, sy, flat ? LOW : SHALLOW), at = (p: Slant, y: number) => p.a + p.b * y, out: Slope[] = [], used = new Set<Slant>();
  const near = (a: number, b: number) => a === b || apart(labs[a], labs[b]) < SHADES;
  // What is next to a side, inwards.
  const next = (p: Slant, way: number) => {
    let best: { q: Slant; k: number; w: number } | null = null;
    for (const q of all) {
      if (q === p || Math.abs(q.b - p.b) > 0.09 * loose(p.b)) continue;
      const lo = Math.max(p.y0, q.y0), hi = Math.min(p.y1, q.y1), mid = (lo + hi) / 2, w = (way * (at(q, mid) - at(p, mid))) / sx;
      if (hi - lo < 0.6 * Math.min(p.y1 - p.y0, q.y1 - q.y0) || Math.min(p.y1 - p.y0, q.y1 - q.y0) < 0.4 * Math.max(p.y1 - p.y0, q.y1 - q.y0) || w < 0.2 || w > BAND * loose(p.b) || (best && best.w <= w)) continue;
      const n = new Map<number, number>();
      let rows = 0;
      const seen = (x: number, y: number) => map[y * W + Math.max(0, Math.min(W - 1, Math.round(x)))];
      for (let y = Math.ceil(lo); y <= hi; y += 2) { rows++; const k = seen((at(p, y) + at(q, y)) / 2, y); n.set(k, (n.get(k) ?? 0) + 1); }
      const [k, most] = [...n].sort((a, b) => b[1] - a[1])[0];
      // One colour from side to side: where another runs along inside it, too faint to follow, it is left alone.
      let mixed = 0;
      if (w > 1.5) for (let y = Math.ceil(lo); y <= hi; y += 2) if (!near(seen(at(p, y) + way * 0.5 * sx, y), k) || !near(seen(at(q, y) - way * 0.5 * sx, y), k)) mixed++;
      if (most > 0.7 * rows && mixed < 0.5 * rows) best = { q, k, w };
    }
    return best;
  };
  // From the outermost side, which is the upper one.
  const outer = [...all].sort((p, q) => (p.b < 0 ? at(p, p.y0) : -at(p, p.y0)) - (q.b < 0 ? at(q, q.y0) : -at(q, q.y0)));
  for (const p of outer) {
    if (used.has(p)) continue;
    const way = p.b < 0 ? 1 : -1, s: Slope = { sides: [p], bands: [], out: p.b < 0 ? -1 : 1 };
    // Not if something runs along outside it: then it is not the first.
    if (all.some((q) => !used.has(q) && next(q, way)?.q === p)) continue;
    used.add(p);
    for (let q = next(p, way); q && !used.has(q.q); q = next(q.q, way)) { used.add(q.q); s.sides.push(q.q); s.bands.push({ k: q.k, w: q.w }); }
    // Shades of one band are one band.
    for (let i = s.bands.length - 1; i > 0; i--) if (near(s.bands[i].k, s.bands[i - 1].k)) { s.bands[i - 1].w += s.bands[i].w; s.bands.splice(i, 1); s.sides.splice(i, 1); }
    // So is the soft rim between two of them: narrower than either, and of a colour between theirs.
    for (let i = s.bands.length - 1; i > 0; i--) for (const [at_, by] of [[i, i - 1], [i - 1, i]]) {
      const v = s.bands[at_], u = s.bands[by], o = s.bands[2 * at_ - by]?.k ?? (at_ ? inside(s) : outside(s));
      if (v.w > 0.45 * u.w || apart(labs[v.k], labs[u.k]) + apart(labs[v.k], labs[o]) > 1.15 * apart(labs[u.k], labs[o]) || apart(labs[v.k], labs[u.k]) > apart(labs[v.k], labs[o])) continue;
      u.w += v.w; s.bands.splice(at_, 1); s.sides.splice(Math.max(at_, by), 1); break;
    }
    // In flat artwork a bare edge (a roof with no trim) is a slope too: its first stitch, whatever it is, is its band.
    if (flat && !s.bands.length) { s.bare = true; s.bands.push({ k: inside(s), w: 1 }); s.sides.push({ ...p, a: p.a + way * sx }); }
    if (s.bands.length) out.push(s);
  }
  return out;
}

/** Whole stitches for each band: its own width, never less than one; the slightest is left out where there is no room for all. */
function widths(bands: Array<{ k: number; w: number }>, slight: number[]): number[] {
  const all = bands.reduce((t, b) => t + b.w, 0), n = bands.map((b) => Math.max(1, Math.round(b.w)));
  const over = () => n.reduce((t, v) => t + v, 0) - all;
  while (over() > 0.75) {
    let b = -1, bd = -Infinity;
    n.forEach((v, i) => { if (v > 1 && v - bands[i].w > bd) { bd = v - bands[i].w; b = i; } });
    if (b >= 0 && bd > 0) { n[b]--; continue; }
    b = -1;
    n.forEach((v, i) => { if (v && bands[i].w < 1) { const w = bands[i].w * slight[i]; if (b < 0 || w < bands[b].w * slight[b]) b = i; } });
    if (b < 0 || n.filter(Boolean).length < 2) break;
    n[b] = 0;
  }
  while (over() < -0.75) { let b = 0; n.forEach((v, i) => { if (v && bands[i].w - v > bands[b].w - n[b]) b = i; }); n[b]++; }
  return n;
}

/**
 * Lays the slopes into a finished chart. `threads` are the colours of the
 * chart's numbers, `ground` its number for what is not stitched and `bare` the
 * colour of that; `axis` is the stitch the picture's middle is on, if it has
 * one; `now` is the picture fitted to the grid, and `drawn` its drawn lines.
 * Stitches in `keep` are settled already.
 */
export function laySlopes(grid: Int16Array, gridW: number, gridH: number, map: Uint8Array, W: number, H: number, labs: Lab[], slopes: Slope[], threads: Lab[], ground: number, bare: Lab | null, axis: number | null, now: Uint8Array, drawn: Uint8Array, keep: ArrayLike<number> | null = null): number {
  if (!threads.length) return 0;
  const sx = W / gridW, sy = H / gridH, was = grid.slice(), near = (a: number, b: number) => a === b || apart(labs[a], labs[b]) < SHADES;
  const threadOf = labs.map((l) => { let b = 0; threads.forEach((t, i) => { if (apart(t, l) < apart(threads[b], l)) b = i; }); return b; });
  const at = (p: Slant, r: number) => (p.a + p.b * (r + 0.5) * sy) / sx; // where a side is, in stitches, half way down a row
  const slight = (s: Slope) => s.bands.map((b, i) => { const l = i ? s.bands[i - 1].k : outside(s), r = s.bands[i + 1]?.k ?? inside(s); return Math.min(apart(labs[b.k], labs[l]), apart(labs[b.k], labs[r])); });
  // The rows a band is really there in: its sides may run on along something else.
  const rows = (s: Slope, i: number) => {
    const p = s.sides[i], q = s.sides[i + 1], y0 = Math.max(p.y0, q.y0), y1 = Math.min(p.y1, q.y1), on = (y: number) => !!s.bare || near(map[Math.round(y) * W + Math.max(0, Math.min(W - 1, Math.round((p.a + q.a + (p.b + q.b) * y) / 2)))], s.bands[i].k);
    let a = y0, b = y1;
    while (a < b && !on(a)) a++;
    while (b > a && !on(b)) b--;
    return [a / sy, b / sy];
  };

  // Two slopes of one roof: alike, one each way, over the same rows.
  const mates = new Map<Slope, Slope>();
  // Each with the one that is as far from the middle as it is, or, where the
  // picture has none, that it meets nearest its top: a wide trim has a line on each side of it.
  const skew = (l: Slope, r: Slope) => {
    const p = l.sides[0], q = r.sides[0], y = (Math.max(p.y0, q.y0) + Math.min(p.y1, q.y1)) / 2;
    return axis !== null ? Math.abs((p.a + p.b * y + q.a + q.b * y) / 2 / sx - axis - 0.5) : Math.abs((q.a - p.a) / (p.b - q.b) - Math.min(p.y0, q.y0)) / sy;
  };
  for (const [l, r] of slopes.filter((s) => s.out < 0).flatMap((l) => slopes.filter((s) => s.out > 0).map((r): [Slope, Slope] => [l, r])).sort((p, q) => Math.round(2 * skew(...p)) - Math.round(2 * skew(...q)))) {
    if (l.out !== -1 || r.out !== 1 || mates.has(l) || mates.has(r) || Math.abs(l.sides[0].b + r.sides[0].b) > 0.12 * loose(l.sides[0].b)) continue;
    const p = l.sides[0], q = r.sides[0], lo = Math.max(p.y0, q.y0), hi = Math.min(p.y1, q.y1);
    const twins = axis !== null && [lo, hi].every((y) => Math.abs((p.a + p.b * y + q.a + q.b * y) / 2 / sx - axis - 0.5) < 0.3) && hi - lo > 0.8 * Math.min(p.y1 - p.y0, q.y1 - q.y0);
    if ((hi - lo < 0.7 * Math.max(p.y1 - p.y0, q.y1 - q.y0) && !twins) || Math.max(p.y1 - p.y0, q.y1 - q.y0) < LONG * sy || p.a + p.b * hi > q.a + q.b * hi) continue;
    let n = 0;
    while (n < l.bands.length && n < r.bands.length && near(l.bands[n].k, r.bands[n].k) && Math.abs(l.bands[n].w - r.bands[n].w) < 0.6 + 0.15 * l.bands[n].w) n++;
    if (!n) continue;
    for (const s of [l, r]) { s.bands.length = n; s.sides.length = n + 1; }
    // Where a chimney hides the inner side of the line on one of them, the other says how wide it is.
    if (!l.bare !== !r.bare) { const [from, to] = l.bare ? [r, l] : [l, r]; to.bare = false; to.bands = from.bands.map((b) => ({ ...b })); }
    // What is hidden of the one goes on as the other does, as far as it is seen again (lay() asks for that).
    if (twins) l.sides.forEach((u, i) => { const v = r.sides[i]; u.y0 = v.y0 = Math.min(u.y0, v.y0); u.y1 = v.y1 = Math.max(u.y1, v.y1); });
    mates.set(l, r); mates.set(r, l);
  }

  let laid = 0;
  const as = (k: number) => (bare !== null && apart(labs[k], bare) < apart(labs[k], threads[threadOf[k]]) ? ground : threadOf[k]);
  /** What a map has in a stitch, on one side of a line: the most of it. */
  const seen = (x: number, r: number, side: Slant, beyond: number, of = map): number | null => {
    const v = new Map<number, number>();
    for (let y = Math.ceil(r * sy); y < Math.min(H, (r + 1) * sy); y += 2) for (let u = Math.ceil(x * sx); u < Math.min(W, (x + 1) * sx); u += 2) { if (u < 0 || (u - side.a - side.b * y) * beyond < 0.12 * sx) continue; const k = of[y * W + u]; v.set(k, (v.get(k) ?? 0) + 1); }
    let b: number | null = null, bn = 0.1 * (sx * sy) / 4;
    for (const [k, m] of v) if (m > bn) { bn = m; b = k; }
    return b;
  };
  const set = (x: number, r: number, v: number) => { if (x < 0 || x >= gridW || r < 0 || r >= gridH) return; const c = r * gridW + x; if (grid[c] !== v && !keep?.[c]) { grid[c] = v; laid++; } };
  /** Whether a fair part of a stitch, on one side of a line, is what it was charted as: another drawn line, that only meets this one. */
  const holds = (x: number, r: number, side: Slant, beyond: number): boolean => {
    if (!keep) return false;
    let n = 0, all = 0;
    for (let y = Math.ceil(r * sy); y < Math.min(H, (r + 1) * sy); y += 2) for (let u = Math.ceil(x * sx); u < Math.min(W, (x + 1) * sx); u += 2) { all++; if ((u - side.a - side.b * y) * beyond >= 0.12 * sx && as(map[y * W + u]) === was[r * gridW + x]) n++; }
    return n > 0.2 * all;
  };
  /** What goes in a stitch of a slope: its band, or whatever is just inside a bare edge. */
  const fills = (s: Slope, i: number, x: number, r: number) => { const k = s.bare ? seen(x, r, s.sides[0], -s.out) ?? seen(x - s.out, r, s.sides[0], -s.out) : null; return k === null ? threadOf[s.bands[i].k] : as(k); };
  const lay = (s: Slope, first: (r: number) => number, n: number[], from: number, last: (r: number) => number) => {
    // `first` is the stitch the slope starts on, counted from its outside; `last` how many it may take there.
    const way = -s.out, own = new Set(s.bands.map((b) => threadOf[b.k])), span = s.bands.map((_, i) => rows(s, i));
    const room0 = last(from), lo = Math.min(...span.map((v) => v[0])), hi = Math.max(...span.map((v) => v[1]));
    for (let r = Math.max(0, Math.min(from, Math.round(lo)) - 1); r < from; r++) for (let q = -1; q <= 1; q++) { const u = first(from) + q, c = r * gridW + u; if (u >= 0 && u < gridW && own.has(was[c])) { const k = seen(u, r, s.sides[0], -way); if (k !== null && !s.bands.some((b) => near(b.k, k))) set(u, r, as(k)); else if (k === null || room0 < Infinity) set(u, r, r ? grid[c - gridW] : ground); } }
    for (let r = Math.max(0, from); r <= Math.min(gridH - 1, Math.round(hi)); r++) {
      const x0 = first(r), room = last(r);
      if (room < 1) continue;
      let x = x0, took = 0;
      n.forEach((wide, i) => { const first = took, met = room < Infinity && (r < lo + 2 || (keep !== null && r <= from + first + 2 && span[i][0] <= r + 2.1)); for (let q = 0; q < wide; q++) { if (took < room && r + 0.5 >= (met ? -1 : span[i][0] - 0.1) && r + 0.5 <= span[i][1] + 0.1) set(x, r, fills(s, i, x, r)); x += way; took++; } });
      // What was charted as one of its bands beside it, and is not, goes back to what is there.
      const edge = at(s.sides[0], r), end = at(s.sides[s.sides.length - 1], r);
      for (let q = 1; q <= 2; q++) {
        const u = x0 - q * way, c = r * gridW + u;
        if (u < 0 || u >= gridW || (u + 0.5 - edge) * -way > 1.6) continue;
        const sliver = r > 0 && was[c] !== ground && was[c] !== was[c - gridW];
        if ((!own.has(was[c]) && !sliver) || holds(u, r, s.sides[0], -way)) continue;
        let k = seen(u, r, s.sides[0], -way, now) ?? seen(u - way, r, s.sides[0], -way, now);
        // Where the fitted picture has the slope itself there, it is what is above it.
        if (k !== null && s.bands.some((b) => b.k === k)) k = seen(u, r - 1, s.sides[0], -way, now) ?? k;
        if (k !== null && as(k) !== was[c]) set(u, r, as(k));
      }
      for (let q = 0; q < 2; q++) {
        const u = x + q * way, c = r * gridW + u;
        if (u < 0 || u >= gridW || took + q >= room || (u + 0.5 - end) * way > 1.3 || (!own.has(was[c]) && !(keep && was[c] === as(outside(s)))) || holds(u, r, s.sides[s.sides.length - 1], way)) continue;
        const k = seen(u, r, s.sides[s.sides.length - 1], way) ?? seen(u + way, r, s.sides[s.sides.length - 1], way);
        if (k !== null && as(k) !== was[c]) set(u, r, as(k));
      }
    }
  };
  /**
   * A slope that goes further across than down is laid column by column: every
   * band then has its stitch in each, and a line along it has no gaps in it.
   */
  const down = (pair: Slope[], mean: Array<{ k: number; w: number }>, dim: number[], mid: number, steep: number) => {
    const tall = mean.map((b) => ({ k: b.k, w: b.w / steep })), n = widths(tall, dim), own = new Set(mean.map((v) => threadOf[v.k]));
    let deep = 0, whole = 0, off = 0;
    tall.forEach((b, i) => { deep += b.w; whole += n[i]; off += (deep - whole) / (tall.length + 1); });
    const lo = Math.min(...pair.map((p) => p.sides[0].y0)) / sy, hi = Math.max(...pair.map((p) => p.sides[0].y1)) / sy, inv = plain(1 / steep, (hi - lo) * steep);
    // Both start as far from the middle, which is on a stitch or between two.
    const two = pair.length > 1, [l, r] = two ? pair : [pair[0], pair[0]], xl = at(l.sides[0], mid - 0.5), xr = at(r.sides[0], mid - 0.5), real = (xl + xr) / 2;
    const sum = two ? (axis !== null && Math.abs(real - axis - 0.5) < 0.6 ? 2 * axis : Math.round(2 * real - 1)) : 0, c = (sum + 1) / 2;
    const depth = (x: number) => (two ? mid + (Math.abs(x + 0.5 - c) - (xr - xl) / 2) * inv : mid + (x + 0.5 - xl) * -pair[0].out * -inv) + off;
    // They meet in one stitch, and not in a row of them, if they meet in the picture.
    let more = 0;
    const meet = two && depth(sum / 2) > lo - 1.2, x0 = sum >> 1;
    if (meet && sum % 2 === 0) for (const d of [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3, 0.4, -0.4]) if (Math.round(depth(x0) + d) < Math.round(depth(x0 - 1) + d)) { more = d; break; }
    for (const s of pair) { // the two start and end alike
      const span = s.bands.map((_, i) => { const both = pair.map((p) => rows(p, i)); return [Math.min(...both.map((v) => v[0])), Math.max(...both.map((v) => v[1]))]; }), out = s.out, first = s.sides[0], last = s.sides[s.sides.length - 1], over = [as(outside(s)), as(inside(s))];
      const eaves = (i: number) => !!keep![i] && [[-1, 1], [1, 2], [-1, -2]].some(([p, q]) => !!keep![i + p] && !!keep![i + q]); // three in a row, or the end of them
      for (let x = 0; x < gridW; x++) {
        if (two && (out < 0 ? x > sum / 2 : x < sum / 2)) continue;
        let top = Math.round(depth(x) + more);
        const end = Math.max(...span.map((v) => v[1])), rest = top + n.reduce((t, v) => t + v, 0), ended = top + 0.5 > end + (rest < gridH && eaves(rest * gridW + x) ? 0.6 : 0.1); // the last of it may rest on the eaves
        if (ended) { // past its end: what is left of it on the line of the eaves goes
          let e = Math.round(end) - 2;
          while (e < end + 2 && !(e > 0 && e < gridH && eaves(e * gridW + x))) e++;
          if (e >= end + 2) continue;
          top = e;
        }
        if (top + 0.5 < span[0][0] - 0.6 && !meet) continue;
        let y = top;
        // It ends at the line of the eaves, if there is one.
        let past = ended || top > 0 && eaves((top - 1) * gridW + x);
        n.forEach((wide, i) => { for (let q = 0; q < wide; q++, y++) { if (eaves(y * gridW + x)) past = true; if (!past && y + 0.5 <= span[i][1] + 0.6) set(x, y, fills(s, i, x, y)); } });
        for (let q = 1; q <= 2; q++) { const u = top - q, i = u * gridW + x; if (u < 0 || (!own.has(was[i]) && was[i] !== over[1]) || (holds(x, u, first, out) && !eaves(i + gridW))) continue; const k = seen(x, u, first, out) ?? seen(x, u - 1, first, out); if (k !== null && as(k) !== was[i]) set(x, u, as(k)); }
        if (!past) for (let q = 0; q < 2; q++) { const u = y + q, i = u * gridW + x; if (u >= gridH || (!own.has(was[i]) && was[i] !== over[0]) || holds(x, u, last, -out)) continue; const k = seen(x, u, last, -out) ?? seen(x, u + 1, last, -out); if (k !== null && as(k) !== was[i]) set(x, u, as(k)); }
      }
    }
  };
  const together = twin(grid, gridW, map, W, H, sx, sy, as);
  /** A slope of nearly one across for each down, or two, or a half, is exactly that: its steps are then all alike. */
  const plain = (b: number, long: number) => { for (const v of [1, 0.5]) if (Math.abs(b - v) * long < 0.8) return v; return b; };
  const done = new Set<Slope>();
  for (const s of slopes) {
    if (done.has(s)) continue;
    done.add(s);
    const m = mates.get(s);
    if (!m && (axis !== null || s.sides[0].y1 - s.sides[0].y0 < LONG * sy)) continue; // one of two that are not alike
    const pair = m ? (s.out < 0 ? [s, m] : [m, s]) : [s];
    if (m) done.add(m);
    const mean = pair[0].bands.map((b, i) => ({ k: b.k, w: pair.reduce((t, p) => t + p.bands[i].w, 0) / pair.length })), dim = slight(pair[0]), n = widths(mean, dim);
    // Where the outer side goes so that all of them are nearest where they are.
    let deep = 0, whole = 0, off = 0;
    mean.forEach((b, i) => { deep += b.w; whole += n[i]; off += (deep - whole) / (mean.length + 1); });
    const lo = Math.min(...pair.map((p) => p.sides[0].y0)) / sy, hi = Math.max(...pair.map((p) => p.sides[0].y1)) / sy, mid = (lo + hi) / 2, steep = pair.reduce((t, p) => t + Math.abs(p.sides[0].b), 0) / pair.length * sy / sx, b = plain(steep, hi - lo);
    if (keep && steep > 1.04) { down(pair, mean, dim, mid, steep); continue; }
    if (m) {
      const [l, r] = pair, half = (at(r.sides[0], mid) - at(l.sides[0], mid)) / 2 - off, real = (at(r.sides[0], mid) + at(l.sides[0], mid)) / 2;
      // Both start as far from the middle, which is on a stitch or between two.
      const sum = axis !== null && Math.abs(real - axis - 0.5) < 0.6 ? 2 * axis : Math.round(2 * real - 1), c = (sum + 1) / 2;
      let left = (y: number) => Math.round(c - half - b * (y - mid)), top = Math.round(lo);
      // Up to where they meet, if they meet there in the picture too: one row at the very top, and no spike.
      // (Its sides may run on up along something else: the inner line of a wide trim.)
      const high = Math.max(lo, (r.sides[0].a - l.sides[0].a) / (l.sides[0].b - r.sides[0].b) / sy - 0.6);
      const peak = () => {
        let t = Math.round(high);
        while (t > 0 && left(t - 1) <= sum - left(t - 1)) t--;
        if (t < high - 1.6) return Math.round(high);
        while (left(t) === left(t + 1) || left(t) > sum - left(t)) t++;
        return t;
      };
      top = peak();
      // The odd step of a slope is not taken just under the peak.
      if (b > 0.7 && sum - 2 * left(top) < 2) for (const d of [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3, 0.4, -0.4]) {
        const was = left, at0 = top;
        left = (y) => Math.round(c - half + d - b * (y - mid)); top = peak();
        if (sum - 2 * left(top) < 2 && [0, 1, 2, 3].every((q) => top + q + 1 > hi || left(top + q) - left(top + q + 1) === Math.max(1, Math.floor(b)))) break;
        left = was; top = at0;
      }
      const room = (y: number) => { const w = sum - 2 * left(y) + 1; return w; };
      lay(l, left, n, top, (y) => Math.ceil(room(y) / 2));
      lay(r, (y) => sum - left(y), n, top, (y) => Math.ceil(room(y) / 2));
      // The ends, at the eaves. The wall under them has its own place.
      const wide = n.reduce((t, v) => t + v, 0), own = new Set(mean.map((v) => threadOf[v.k])), roof = (x: number, y: number) => { const c = y * gridW + x, v = x >= 0 && x < gridW ? grid[c] : ground; return own.has(v) || (v !== ground && grid[c + gridW] === ground); };
      for (let y = Math.max(top, Math.round(hi) - 2); y <= Math.min(gridH - 1, Math.round(hi) + 2); y++) for (let x = left(y) - 2; x <= left(y) + wide; x++) if (roof(x, y) || roof(sum - x, y)) laid += together(x, y, sum, (real - c) * sx);
    } else {
      const o = s.out, x = at(s.sides[0], mid) - o * off, turn = Math.sign(s.sides[0].b) * b;
      lay(s, (y) => (o < 0 ? Math.round(x + turn * (y - mid)) : Math.round(x + turn * (y - mid)) - 1), n, Math.round(lo), () => Infinity);
    }
  }
  // The rest of a picture that is the same on both sides.
  if (axis !== null) {
    const twins = twin(grid, gridW, now, W, H, sx, sy, as, drawn);
    for (let y = 0; y < gridH; y++) for (let x = Math.max(0, 2 * axis - gridW + 1); x < axis; x++) laid += twins(x, y, 2 * axis, 0);
  }
  return laid;
}

/**
 * Two stitches that are each other's twin, in what is the same on both sides,
 * get the same colour if the picture has the same in both: they are read
 * together, and one of them half full does not fall one way and one the other.
 * What stands on one side only (a chimney, a door knob) is never in both, and
 * stays on that side. It answers with 1 if it changed anything; `sum` is what
 * the numbers of two twins add up to.
 */
export function twin(grid: Int16Array, gridW: number, map: Uint8Array, W: number, H: number, sx: number, sy: number, as: (k: number) => number, not: Uint8Array | null = null) {
  const parts = (x: number, r: number, off: number) => {
    const v = new Map<number, number>();
    let all = 0;
    for (let y = Math.ceil(r * sy); y < Math.min(H, (r + 1) * sy); y += 2) for (let u = Math.ceil(x * sx + off); u < (x + 1) * sx + off; u += 2) { const i = y * W + Math.max(0, Math.min(W - 1, u)); all++; if (not?.[i]) return null; const k = as(map[i]); v.set(k, (v.get(k) ?? 0) + 1); }
    v.forEach((n, k) => v.set(k, n / all));
    return v;
  };
  return (x: number, r: number, sum: number, off: number): number => {
    const p = r * gridW + x, q = r * gridW + sum - x;
    if (x < 0 || sum - x >= gridW || x >= sum - x || grid[p] === grid[q]) return 0;
    const a = parts(x, r, off), b = parts(sum - x, r, off);
    if (!a || !b) return 0;
    let both = 0;
    a.forEach((n, k) => { both += Math.min(n, b.get(k) ?? 0); });
    if (both < SAME) return 0;
    const share = (k: number) => Math.min(a.get(k) ?? 0, b.get(k) ?? 0), k = share(grid[p]) >= share(grid[q]) ? grid[p] : grid[q];
    if (share(k) < 0.2) return 0;
    grid[p] = grid[q] = k;
    return 1;
  };
}

/** How much of two stitches must be the same for them to be twins. */
const SAME = 0.65;

// Fits the upright and level lines of a shaded picture to the grid (Delaney,
// 30 Dec 2026: "I thought you were getting clean windows and surrounds?").
//
// straight.ts does this for flat artwork, which is drawn in a few clean
// colours. A painted window is harder: glare splits a pane into two blues, the
// grain of a sill hides its edge, there is a shadow under it and a hairline
// round it. So here a pane is read as a whole rectangle, shades of one thing
// count as that thing, and strips too faint to stitch are left out. The rest is
// the same: every line whole stitches wide, like sizes alike, and nothing moved
// further than it must be.
//
// Kept apart from straight.ts because flat artwork is charted well by that, and
// worse by this (a racket's strings, the icing on a cake).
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
    if (n < 1.4 * s) continue;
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
    // What is either side of it, half way along: it may start against something else.
    const mid = (y0 + (n >> 1)) * W + xs[n >> 1];
    out.push({ x: at, a: y0, b: y0 + n - 1, left: map[mid - 1], right: map[mid] });
  }
  return out;
}

export type Lab = ArrayLike<number>;
/** Colours this near are one thing in light and in shade (the glare across a pane). */
export const SHADES = 13;
export const apart = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A strip wider than this, in stitches, is never only an edge. */
const EDGE_WIDE = 0.5;

/**
 * Whether a strip `w` stitches wide between two unlike colours is only their
 * edge: the soft rim of a pane, the shadow under a sill, a hairline round a
 * frame. What counts is how much of it would show, which is its width times
 * how far it stands out: black ink half a stitch wide is a line, and a shade
 * of the wall as wide is not. Anything wider has a place of its own, and a
 * strip with the same thing on both sides of it (a glazing bar) is always a
 * line.
 */
export const onlyEdge = (w: number, left: number, right: number, sides: number, faint: number) => w < EDGE_WIDE && sides > SHADES && w * Math.min(left, right) < faint;

/**
 * From how much it must show, for each colour of a map, that a strip of it is
 * a line. This is settled once for the whole picture: a picture's outlines are
 * all stitched or all left out, and never some of each.
 */
export function inksOf(map: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[], faint: number): number[] {
  const shows: number[][] = labs.map(() => []), between = labs.map((a) => labs.map((b) => apart(a, b)));
  for (const [n, m, line, on, s] of [[H, W, W, 1, sx], [W, H, 1, W, sy]]) for (let a = 0; a < n; a += 2) for (let b = 1; b < m; ) {
    let e = b;
    const k = map[a * line + b * on];
    while (e < m && map[a * line + e * on] === k) e++;
    if (e < m && e - b < 0.8 * s) { const l = between[k][map[a * line + (b - 1) * on]], r = between[k][map[a * line + e * on]], w = (e - b) / s; if (between[map[a * line + (b - 1) * on]][map[a * line + e * on]] > SHADES) shows[k].push(w * Math.min(l, r)); }
    b = e;
  }
  return shows.map((v) => (v.sort((p, q) => p - q)[v.length >> 1] ?? 0) < faint ? 2 * faint : 0.5 * faint);
}

/**
 * The map with every row's strips that are only edges given to what lies either
 * side of them. A strip that runs straight down is judged by its usual width,
 * once for all of its length: row by row, a line on the verge of being one (the
 * side of a wall) would be stitched here and left out there.
 */
export function edgesOnly(map: Uint8Array, W: number, H: number, s: number, labs: Lab[], faint: number[]): Uint8Array {
  const out = map.slice(), wide = 0.8 * s;
  const rows: Array<{ at: number[]; k: number[]; of: number[] }> = [], strips: Array<{ k: number; x: number; y: number; sum: number; n: number }> = [];
  let open: number[] = [];
  for (let y = 0; y < H; y++) {
    const at: number[] = [], k: number[] = []; // where each run starts, and its colour
    for (let x = 0; x < W; x++) { const v = map[y * W + x]; if (!k.length || v !== k[k.length - 1]) { at.push(x); k.push(v); } }
    open = open.filter((q) => y - strips[q].y <= s);
    const of = k.map((v, i) => {
      if (!i || i === k.length - 1 || at[i + 1] - at[i] >= wide) return -1;
      const x = (at[i] + at[i + 1]) / 2;
      let q = open.find((o) => strips[o].k === v && strips[o].y < y && Math.abs(strips[o].x / strips[o].n - x) < 0.3 * s);
      if (q === undefined) { q = strips.length; strips.push({ k: v, x: 0, y, sum: 0, n: 0 }); open.push(q); }
      const strip = strips[q]; strip.y = y; strip.x += x; strip.sum += at[i + 1] - at[i]; strip.n++;
      return q;
    });
    rows.push({ at, k, of });
  }
  for (let y = 0; y < H; y++) {
    const { at, k, of } = rows[y];
    // How much wider its strip is, as a rule, than it is here.
    const more = of.map((q, i) => (q >= 0 && strips[q].n > 2 * s ? strips[q].sum / strips[q].n - at[i + 1] + at[i] : 0));
    let any = false;
    while (true) {
      let b = -1, bw = wide;
      for (let i = 1; i < k.length - 1; i++) {
        const w = at[i + 1] - at[i] + more[i], l = labs[k[i - 1]], r = labs[k[i + 1]], own = labs[k[i]];
        if (w < bw && onlyEdge(w / s, apart(own, l), apart(own, r), apart(l, r), faint[k[i]])) { bw = w; b = i; }
      }
      if (b < 0) break;
      any = true;
      at[b + 1] = Math.round((at[b] + at[b + 1]) / 2);
      at.splice(b, 1); k.splice(b, 1); more.splice(b, 1);
    }
    if (any) for (let i = 0; i < k.length; i++) out.fill(k[i], y * W + at[i], y * W + (i + 1 < k.length ? at[i + 1] : W));
  }
  return out;
}

/** `set` numbers the rectangles of one window, which were drawn in whole stitches and are to stay so. */
export type Box = { x0: number; y0: number; x1: number; y1: number; k: number; set?: number };
/** Share of its box that a rectangle fills. */
const FULL = 0.9;

/**
 * The rectangles in a map: a pane, a door, a sill, a frame with its panes
 * filled in. Read as a whole, a pane with rounded corners or a streak of glare
 * across it still has four sides, and they are found where they are.
 */
export function boxes(map: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[], known: Box[] = []): Box[] {
  type Patch = { k: number; n: number; x0: number; y0: number; x1: number; y1: number };
  const out: Box[] = [...known], N = W * H, of = new Int32Array(N).fill(-1), todo = new Int32Array(N), all: Patch[] = [];
  // The patches of one colour, and which of them touch.
  for (let s = 0; s < N; s++) {
    if (of[s] >= 0) continue;
    const k = map[s], me = all.length;
    let n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    todo[n++] = s; of[s] = me;
    for (let q = 0; q < n; q++) {
      const i = todo[q], y = (i / W) | 0, x = i - y * W;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && of[i - 1] < 0 && map[i - 1] === k) { of[i - 1] = me; todo[n++] = i - 1; }
      if (x < W - 1 && of[i + 1] < 0 && map[i + 1] === k) { of[i + 1] = me; todo[n++] = i + 1; }
      if (y > 0 && of[i - W] < 0 && map[i - W] === k) { of[i - W] = me; todo[n++] = i - W; }
      if (y < H - 1 && of[i + W] < 0 && map[i + W] === k) { of[i + W] = me; todo[n++] = i + W; }
    }
    all.push({ k, n, x0, y0, x1, y1 });
  }
  const touch: Array<Set<number>> = all.map(() => new Set());
  const meet = (a: number, b: number) => { if (a !== b) { touch[a].add(b); touch[b].add(a); } };
  for (let i = 0; i < N; i++) { if ((i + 1) % W && map[i] !== map[i + 1]) meet(of[i], of[i + 1]); if (i + W < N && map[i] !== map[i + W]) meet(of[i], of[i + W]); }

  const mine = new Int32Array(all.length);
  let turn = 0;
  const keep = (g: Patch, k: number) => {
    const w = g.x1 - g.x0 + 1, h = g.y1 - g.y0 + 1;
    if (w < 0.6 * sx || h < 0.6 * sy || (w < 1.2 * sx && h < 1.2 * sy) || w > 0.9 * W || h > 0.9 * H || g.x0 === 0 || g.y0 === 0 || g.x1 === W - 1 || g.y1 === H - 1) return;
    // How far in each row and column it reaches, so that what it holds counts as part of it.
    const l: number[] = [], r: number[] = [], t: number[] = [], b: number[] = [];
    for (let y = g.y0; y <= g.y1; y++) { let a = g.x0, z = g.x1; while (a <= z && mine[of[y * W + a]] !== turn) a++; while (z > a && mine[of[y * W + z]] !== turn) z--; if (a <= z) { l.push(a); r.push(z); } }
    if (l.reduce((v, a, i) => v + r[i] - a + 1, 0) < FULL * w * h) return;
    for (let x = g.x0; x <= g.x1; x++) { let a = g.y0, z = g.y1; while (a <= z && mine[of[a * W + x]] !== turn) a++; while (z > a && mine[of[z * W + x]] !== turn) z--; if (a <= z) { t.push(a); b.push(z); } }
    if (t.reduce((v, a, i) => v + b[i] - a + 1, 0) < FULL * w * h) return;
    const mid = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1], box = { x0: mid(l), y0: mid(t), x1: mid(r) + 1, y1: mid(b) + 1, k };
    if (!out.some((o) => Math.max(Math.abs(o.x0 - box.x0), Math.abs(o.x1 - box.x1)) < 0.25 * sx && Math.max(Math.abs(o.y0 - box.y0), Math.abs(o.y1 - box.y1)) < 0.25 * sy)) out.push(box);
  };
  const near = labs.map((l) => labs.map((m) => apart(m, l) < SHADES)), had = new Uint8Array(all.length);
  all.forEach((g, s) => {
    if (g.n < 0.3 * sx * sy) return;
    mine[s] = ++turn;
    keep(g, g.k);
    // The same with the shades of its colour that touch it.
    if (had[s] || near[g.k].filter(Boolean).length < 2) return;
    mine[s] = ++turn;
    const own = [s], u = { ...g };
    for (let q = 0; q < own.length; q++) for (const p of touch[own[q]]) if (mine[p] !== turn && near[g.k][all[p].k]) {
      mine[p] = turn; own.push(p);
      if (all[p].k === g.k) had[p] = 1;
      u.x0 = Math.min(u.x0, all[p].x0); u.x1 = Math.max(u.x1, all[p].x1); u.y0 = Math.min(u.y0, all[p].y0); u.y1 = Math.max(u.y1, all[p].y1);
    }
    keep(u, g.k);
  });
  return out;
}

type Edge = { x: number; to: number; long: number; left: number; right: number; spans: Array<[number, number]> };
type Gap = { i: number; j: number; w: number; line: boolean; n: number; k: number; tall: number; least: number; set: boolean };

/** With fewer straight sides than this there is nothing to keep in step (a house has forty, a mug ten). */
const FEW_SIDES = 14;
/**
 * ...nor with less than this share of all its edges lying along them. In a
 * house or a bus it is a third or more, in an animal, a flower or a crowded
 * scene a seventh at most, whose short straights are the steps of its curves.
 */
const BUILT = 0.2;
/** From this width, in stitches, a line is charted two stitches wide or more. */
const BOLD = 1.7;
const HARD = 1000, ALIKE = 3, LEVEL = 4, TWINS = 20;
/** Between a stitch more and a stitch fewer, a small part gets the one more. */
const ROOM = 0.15;
/** A step smaller than this in an edge is not charted. */
const STEP = 0.3;
/** A strip less than a stitch wide, and this near what is on one side of it, may be left out where there is no room for it. */
const SLIGHT = 20;
/** What it costs to leave out a strip less than a stitch wide between two unlike things, when there is no room for it. */
const SQUEEZE = 6;

/**
 * Where each side goes: whole numbers of stitches. `line` says whether a pixel
 * is part of a drawn line; `labs` are the colours; `mirror` is the stitch the motif's middle is on.
 */
export function place(sides: Side[], map: ArrayLike<number>, line: Uint8Array, W: number, s: number, labs: Lab[], mirror: number | null, bands: number[] = [], known: Box[] = []): Edge[] {
  const light = labs.map((l) => l[0]), akin = (a: number, b: number) => a === b || apart(labs[a], labs[b]) < SHADES;
  // Sides in one line with each other (the panes of one column) move as one.
  // Those of windows drawn in whole stitches go only with each other: the door
  // below has lines of its own to find room for.
  const edges: Edge[] = [], firm = new Set<Edge>(), isKnown = (u: Side) => known.some((b) => (Math.abs(b.x0 - u.x) < 1 || Math.abs(b.x1 - u.x) < 1) && Math.abs(b.y0 - u.a) < 2 && Math.abs(b.y1 - 1 - u.b) < 2);
  const first = new Set(known.length ? sides.filter(isKnown) : []);
  for (const u of [...sides].sort((p, q) => +first.has(q) - +first.has(p) || q.b - q.a - (p.b - p.a))) {
    const x = u.x / s, e = edges.find((v) => firm.has(v) === first.has(u) && Math.abs(v.x - x) < 0.2 && akin(v.left, u.left) && akin(v.right, u.right)), long = (u.b - u.a + 1) / s;
    if (e) { if (!firm.has(e)) e.x = (e.x * e.long + x * long) / (e.long + long); e.long += long; e.spans.push([u.a, u.b]); }
    else { const n = { x, to: 0, long, left: u.left, right: u.right, spans: [[u.a, u.b]] as Array<[number, number]> }; edges.push(n); if (first.has(u)) firm.add(n); }
  }
  // A side broken by something narrow (a glazing bar) carries on behind it.
  for (const e of edges) { e.spans.sort((p, q) => p[0] - q[0]); for (let i = e.spans.length - 1; i > 0; i--) if (e.spans[i][0] - e.spans[i - 1][1] < 1.7 * s) { e.spans[i - 1][1] = Math.max(e.spans[i - 1][1], e.spans[i][1]); e.spans.splice(i, 1); } }
  edges.sort((p, q) => p.x - q.x);
  const E = edges.length;
  if (!E) return edges;
  const shared = (p: Edge, q: Edge) => { let best: [number, number] = [0, -1]; for (const [a, b] of p.spans) for (const [c, d] of q.spans) { const lo = Math.max(a, c), hi = Math.min(b, d); if (hi - lo > best[1] - best[0]) best = [lo, hi]; } return best; };
  // The sides of each window, from left to right.
  const own = [...new Set(known.map((b) => b.set))].map((q) => {
    const of = known.filter((b) => b.set === q), out = new Set<number>();
    edges.forEach((e, i) => { if (firm.has(e) && of.some((b) => Math.min(Math.abs(b.x0 / s - e.x), Math.abs(b.x1 / s - e.x)) < 0.1 && e.spans.some(([p, r]) => p <= b.y0 + 2 && r >= b.y1 - 3))) out.add(i); });
    return [...out];
  });
  // What lies between one side and the next.
  const gaps: Gap[] = [];
  for (let i = 0; i < E; i++) for (let j = i + 1; j < E; j++) {
    const [lo, hi] = shared(edges[i], edges[j]);
    if (hi - lo < 0.7 * s) continue;
    // Only neighbours: one colour, or shades of it, all the way from one to the other.
    if (edges.some((e, q) => q > i && q < j && e.x - edges[i].x > 0.1 && edges[j].x - e.x > 0.1 && e.spans.some(([a, b]) => a <= (lo + hi) / 2 && b >= (lo + hi) / 2))) continue;
    const x0 = Math.round(edges[i].x * s) + 1, x1 = Math.round(edges[j].x * s) - 2, w = edges[j].x - edges[i].x;
    let row = -1, k = 0, inked = 0;
    for (const f of [5, 3, 7, 2, 8, 4, 6, 1, 9]) {
      const y = lo + Math.round(((hi - lo) * f) / 10), c = map[y * W + Math.min(W - 1, x0)];
      let same = true;
      for (let x = x0; x <= x1 && same; x++) if (!akin(map[y * W + x], c)) same = false;
      if (!same) continue;
      const own = akin(c, edges[i].right) && akin(c, edges[j].left);
      if (row < 0 || own) { row = y; k = c; }
      if (own) break; // across the pane, and not along the bar beside it
    }
    const together = own.some((w) => w.includes(i) && w.includes(j)), between = firm.has(edges[i]) && firm.has(edges[j]) && !together;
    if (row < 0 || (w < 0.12 && !between)) continue;
    for (let x = x0; x <= x1; x++) if (line[row * W + x]) inked++;
    // Bold lines are as many stitches wide as they are drawn, and never more.
    // The wall between two windows is no line, but there is always some of it.
    const inkedAll = x1 >= x0 && !firm.has(edges[i]) && !firm.has(edges[j]) && ((inked > 0.6 * (x1 - x0 + 1) && w < 2.7) || (w < 4.5 && hi - lo > 2.5 * w * s && light[edges[i].left] - light[k] > 15 && light[edges[j].right] - light[k] > 15)
      || (w < BOLD && hi - lo > 1.5 * w * s && akin(edges[i].left, edges[j].right) && !akin(k, edges[i].left) && !akin(k, edges[j].right)));
    gaps.push({ i, j, w, line: inkedAll, n: inkedAll ? (w < BOLD ? 1 : Math.max(1, Math.floor(w + 0.35))) : 0, k, tall: (hi - lo) / s,
      least: between ? 1 : w < STEP ? 0 : w < 1 && !akin(edges[i].left, edges[j].right) && Math.min(apart(labs[k], labs[edges[i].left]), apart(labs[k], labs[edges[j].right])) < SLIGHT ? 0.5 : 1, set: together });
    if (inkedAll) bands.push(w);
  }
  // A line is charted about its middle, whatever its width.
  const want = edges.map((e) => e.x), set = new Uint8Array(E);
  for (const g of gaps) if (g.line) {
    const mid = (edges[g.i].x + edges[g.j].x) / 2;
    if (!set[g.i]) { want[g.i] = mid - g.n / 2; set[g.i] = 1; }
    if (!set[g.j]) { want[g.j] = mid + g.n / 2; set[g.j] = 1; }
  }
  // Two panes with one bar between them are seen together, and any difference shows.
  const beside = (g: Gap, h: Gap) => { const [a, b] = want[g.i] < want[h.i] ? [g.j, h.i] : [h.j, g.i]; return a !== b && want[b] >= want[a] && edges[b].x - edges[a].x < BOLD; };
  const same: Array<[number, number, number]> = []; // gaps alike: twins, and each tied to the next few
  for (let p = 0; p < gaps.length; p++) for (let q = p + 1, n = 0; q < gaps.length; q++) {
    const g = gaps[p], h = gaps[q];
    if (g.line || h.line || !akin(g.k, h.k) || Math.abs(g.w - h.w) >= 0.35 || Math.abs(g.tall - h.tall) >= 0.6 + 0.1 * g.tall) continue;
    if (beside(g, h)) same.push([p, q, TWINS]);
    else if (n < 10) { same.push([p, q, ALIKE]); n++; }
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
  // A window is mirrored as a whole in another window (or in itself), or not at all.
  for (let again = true; again; ) {
    again = false;
    for (const w of own) if (w.some((i) => twin[i] >= 0) && !own.some((v) => w.every((i) => twin[i] >= 0 && v.includes(twin[i])))) { for (const i of w) if (twin[i] >= 0) { twin[twin[i]] = -1; twin[i] = -1; } again = true; }
  }
  // The two sides of a mirrored motif start alike, and are moved alike.
  for (let i = 0; i < E; i++) if (twin[i] > i) { const j = twin[i], v = (want[i] + 2 * mirror! + 1 - want[j]) / 2; want[i] = v; want[j] = 2 * mirror! + 1 - v; }
  const to = want.map((v) => Math.round(v));
  for (const w of own) if (w.length) { const a = w.reduce((m, i) => Math.min(m, edges[i].x), Infinity), b = Math.round(a); for (const i of w) to[i] = b + Math.round(edges[i].x - a); }
  for (let i = 0; i < E; i++) if (twin[i] > i) to[twin[i]] = 2 * mirror! + 1 - to[i];
  // What each placing costs, as terms, so that a move counts only those it touches.
  type Term = { on: number[]; cost: () => number };
  const terms: Term[] = edges.map((e, i) => { const v = Math.min(3, Math.max(0.5, e.long / 4)); return { on: [i], cost: () => { const d = Math.abs(to[i] - want[i]); return v * d * d + (d > 1.2 ? 2 * HARD * (d - 1.2) : 0); } }; });
  for (const { i, j, w, line: inked, n: wide, least, set: whole } of gaps) {
    if (whole) continue;
    if (inked) terms.push({ on: [i, j], cost: () => HARD * Math.abs(to[j] - to[i] - wide) });
    else { const v = w < 2.6 ? 3 : 0.5, floor = Math.floor(least), short = least === 0.5 ? SQUEEZE : 0; terms.push({ on: [i, j], cost: () => { const n = to[j] - to[i]; return (n < floor ? HARD * (floor - n) : n < 1 ? short : 0) + v * (n - w - (least ? ROOM : 0)) ** 2; } }); }
  }
  for (const [p, q, v] of same) { const g = gaps[p], h = gaps[q]; terms.push({ on: [g.i, g.j, h.i, h.j], cost: () => v * Math.min(4, Math.abs(to[g.j] - to[g.i] - to[h.j] + to[h.i])) }); }
  for (const [i, j] of level) terms.push({ on: [i, j], cost: () => LEVEL * Math.min(2, Math.abs(to[i] - to[j])) });
  for (const w of own) for (let q = 1; q < w.length; q++) { const i = w[q - 1], j = w[q], n = Math.round(edges[j].x - edges[i].x); terms.push({ on: [i, j], cost: () => HARD * Math.abs(to[j] - to[i] - n) }); }
  const touching: number[][] = edges.map(() => []);
  terms.forEach((t, k) => { for (const i of new Set(t.on)) touching[i].push(k); });
  const stamp = new Int32Array(terms.length);
  let turn = 0;
  const tryMove = (cells: number[], by: number) => tryAll(new Map(cells.map((i) => [i, by])));
  const tryAll = (all: Map<number, number>) => {
    for (const [i, v] of [...all]) if (twin[i] >= 0 && !all.has(twin[i])) all.set(twin[i], -v);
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
  // The panes of a window grow or shrink together, or they would never start to.
  const rows: Gap[][] = [];
  for (const [p, q, v] of same) if (v === TWINS) { const r = rows.find((c) => c.includes(gaps[p]) || c.includes(gaps[q])); if (!r) rows.push([gaps[p], gaps[q]]); else for (const g of [gaps[p], gaps[q]]) if (!r.includes(g)) r.push(g); }
  for (const r of rows) r.sort((g, h) => g.i - h.i);
  const grow = (c: Gap[], by: number, hold: number, reach: number) => {
    const all = new Map<number, number>();
    for (let i = Math.max(0, c[0].i - reach); i <= Math.min(E - 1, c[c.length - 1].j + reach); i++) { const n = c.filter((g) => g.j <= i).length - hold; if (n) all.set(i, n * by); }
    return tryAll(all);
  };
  const groups: number[][] = edges.map((_, i) => [i]);
  for (const g of gaps) if (g.line) groups.push([g.i, g.j]);
  for (const g of gaps) if (!g.line) { const m = new Set([g.i, g.j]); for (const h of gaps) if (h.line) { if (m.has(h.i)) m.add(h.j); else if (m.has(h.j)) m.add(h.i); } groups.push([...m]); }
  for (const w of own) for (let n = 1; n <= w.length; n++) groups.push(w.slice(0, n), w.slice(-n));
  const span = Math.min(E, 14);
  for (let i = 0; i < E; i++) for (let n = 2; n <= span && i + n <= E; n++) groups.push(Array.from({ length: n }, (_, q) => i + q));
  for (let i = 1; i < E; i++) { groups.push(Array.from({ length: i }, (_, q) => q)); groups.push(Array.from({ length: E - i }, (_, q) => i + q)); }
  for (let pass = 0; pass < 12; pass++) {
    let any = false;
    for (const g of groups) for (const by of [1, -1]) if (tryMove(g, by)) any = true;
    for (const c of rows) for (const by of [1, -1]) for (let hold = 0; hold <= c.length; hold++) for (const reach of [0, 1, 2, 3, 5, 8]) if (grow(c, by, hold, reach)) any = true;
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
    for (const h of here) if (!kept.some((k) => (k.from - h.from) * (k.to - h.to) < 0 || (Math.abs(k.to - h.to) < 0.5 && Math.abs(k.from - h.from) > 0.5 && h.off > 0) || (Math.abs(k.from - h.from) < 0.5 && Math.abs(k.to - h.to) > 0.5))) kept.push(h);
    kept.sort((p, q) => p.from - q.from || p.to - q.to);
    const knots: Array<[number, number]> = [[0, 0]]; // [in the chart, in the picture]
    const add = (t: number, f: number) => { const l = knots[knots.length - 1]; if ((t > l[0] + 0.5 || (t > l[0] - 0.5 && f > l[1] + 0.5)) && f >= l[1]) knots.push([Math.max(t, l[0]), f]); }; // two at one place: what was between them is left out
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
      const p = knots[k], q = knots[k + 1], f = p[1] + ((x + 0.5 - p[0]) / (q[0] - p[0])) * (q[1] - p[1]);
      out[y * W + x] = map[y * W + Math.max(0, Math.min(W - 1, Math.floor(f)))];
    }
  }
  return out;
}

export const turned = <T extends Uint8Array>(m: T, W: number, H: number): Uint8Array => { const out = new Uint8Array(m.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[x * H + y] = m[y * W + x]; return out; };

/**
 * The picture's colour map with its straight sides on the grid, and the way to
 * do the same to a mask of it; or null if it has none to speak of. `faint`
 * is from inksOf, `known` rectangles already found.
 */
export function fitStraights(map: Uint8Array, line: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[], mirrorX: number | null, mirrorY: number | null, faint: number[], known: Box[] = []): { map: Uint8Array; fit: (mask: Uint8Array) => Uint8Array; near: Uint8Array; sides: number } | null {
  const lT = turned(line, W, H);
  const mX = edgesOnly(map, W, H, sx, labs, faint), mT = edgesOnly(turned(map, W, H), H, W, sy, labs, faint);
  // Only what is built of straight lines: an upright side that ends in a corner
  // with a level one. The flat of an animal's back is left to be a curve.
  const clean = turned(edgesOnly(turned(mX, W, H), H, W, sy, labs, faint), H, W), rects = boxes(map, W, H, sx, sy, labs, known);
  for (const b of boxes(clean, W, H, sx, sy, labs)) if (!rects.some((r) => Math.max(Math.abs(r.x0 - b.x0), Math.abs(r.x1 - b.x1)) < 0.5 * sx && Math.max(Math.abs(r.y0 - b.y0), Math.abs(r.y1 - b.y1)) < 0.5 * sy)) rects.push(b);
  // A pane whose outline is only its edge is one box, not one in another.
  for (let a = rects.length - 1; a >= 0; a--) {
    const o = rects[a];
    const inner = rects.find((r) => r !== o && r.k !== o.k && [r.x0 - o.x0, o.x1 - r.x1].every((d) => d > -0.1 * sx && d < 0.8 * sx) && [r.y0 - o.y0, o.y1 - r.y1].every((d) => d > -0.1 * sy && d < 0.8 * sy));
    if (!inner) continue;
    const w = (inner.x0 - o.x0 + o.x1 - inner.x1) / (4 * sx) + (inner.y0 - o.y0 + o.y1 - inner.y1) / (4 * sy);
    const out = map[Math.min(H - 1, (o.y0 + o.y1) >> 1) * W + Math.max(0, o.x0 - 3)];
    if (!onlyEdge(w, apart(labs[o.k], labs[out]), apart(labs[o.k], labs[inner.k]), apart(labs[out], labs[inner.k]), faint[o.k])) continue;
    inner.x0 = (inner.x0 + o.x0) / 2; inner.x1 = (inner.x1 + o.x1) / 2; inner.y0 = (inner.y0 + o.y0) / 2; inner.y1 = (inner.y1 + o.y1) / 2;
    rects.splice(a, 1);
  }
  const ups = withBoxes(uprights(mX, W, H, sx), boxSides(rects, clean, W, H), sx);
  const levels = withBoxes(uprights(mT, H, W, sy), boxSides(rects.map((b) => ({ x0: b.y0, y0: b.x0, x1: b.y1, y1: b.x1, k: b.k })), turned(clean, W, H), H, W), sy);
  const nearX = 0.6 * sx, nearY = 0.6 * sy;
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
  // A bar has the same thing on both sides of it (glass), and is straight
  // whatever it ends at: the glazing bars of a round window meet no corner.
  const bars = (all: Side[], s: number) => {
    const out = new Set<Side>();
    for (const u of all) for (const v of all) if (v.x > u.x && v.x - u.x < 1.2 * s && u.right === v.left && u.left !== 0 && v.right !== 0 && apart(labs[u.left], labs[v.right]) < SHADES && Math.min(u.b, v.b) - Math.max(u.a, v.a) > 0.7 * Math.max(u.b - u.a, v.b - v.a)) { out.add(u); out.add(v); }
    return out;
  };
  const barsX = bars(ups, sx), barsY = bars(levels, sy);
  // One wall can be read in two lengths, of which only the lower ends in a corner.
  const along = (all: Side[], kept: Side[], s: number) => {
    const out = new Set(kept);
    for (let grew = true; grew; ) { grew = false; for (const u of all) if (!out.has(u) && [...out].some((v) => Math.abs(u.x - v.x) < 0.25 * s && u.left === v.left && u.right === v.right && Math.max(u.a, v.a) - Math.min(u.b, v.b) < s)) { out.add(u); grew = true; } }
    return all.filter((u) => out.has(u));
  };
  const bands: number[] = [];
  const across = place(whole(ups, along(ups, ups.filter((u) => barsX.has(u) || built(u, corner, sy)), sx), line, W, sx), mX, line, W, sx, labs, mirrorX, bands, known);
  const down = place(whole(levels, along(levels, levels.filter((v) => barsY.has(v) || built(v, cornerT, sx)), sy), lT, H, sy), mT, lT, H, sy, labs, mirrorY, bands, known.map((b) => ({ ...b, x0: b.y0, y0: b.x0, x1: b.y1, y1: b.x1 })));
  if (across.length + down.length < FEW_SIDES) return null;
  let edging = 0, straight = 0;
  for (let i = 0; i < W * H; i++) { if ((i + 1) % W && mX[i] !== mX[i + 1]) edging++; if (i + W < W * H && mX[i] !== mX[i + W]) edging++; }
  for (const e of [...across, ...down]) for (const [a, b] of e.spans) straight += b - a + 1;
  if (straight < BUILT * edging) return null;
  // Lines two stitches wide and more have room to be rounded by themselves; the
  // lines of small windows have not.
  bands.sort((a, b) => a - b);
  if (!known.length && bands.length && bands[bands.length >> 1] >= BOLD) return null;
  // Level sides end at upright ones, which have moved by the time these do.
  const moved = (v: number) => { let b = v, bd = 0.6 * sx; for (const e of across) { const d = Math.abs(e.x * sx - v); if (d < bd) { bd = d; b = e.to * sx; } } return b; };
  const then = down.map((e) => ({ ...e, spans: e.spans.map(([a, b]): [number, number] => [Math.round(moved(a)), Math.round(moved(b + 1)) - 1]) }));
  const fit = (m: Uint8Array) => turned(stretch(turned(stretch(m, W, H, sx, across), W, H), H, W, sy, then), H, W);
  const both = fit(map);
  tidy(both, map, W, H);
  // Everything within a stitch of a side or in a rectangle.
  const near = new Uint8Array(W * H), fill = (x0: number, y0: number, x1: number, y1: number) => { for (let y = Math.max(0, Math.round(y0 - sy)); y < Math.min(H, y1 + sy); y++) near.fill(1, y * W + Math.max(0, Math.round(x0 - sx)), y * W + Math.min(W, Math.round(x1 + sx))); };
  for (const r of rects) if (r.x1 - r.x0 < 12 * sx && r.y1 - r.y0 < 16 * sy) fill(r.x0, r.y0, r.x1, r.y1);
  for (const e of across) for (const [a, b] of e.spans) fill(e.x * sx, a, e.x * sx, b);
  for (const e of down) for (const [a, b] of e.spans) fill(a, e.x * sy, b, e.x * sy);
  return { map: both, fit, near: fit(near), sides: across.length + down.length };
}

/** The two upright sides of each rectangle. */
function boxSides(rects: Box[], map: Uint8Array, W: number, H: number): Side[] {
  return rects.flatMap((r) => {
    const row = Math.min(H - 1, (r.y0 + r.y1) >> 1) * W, a = Math.round(r.y0), b = Math.round(r.y1) - 1;
    return [{ x: r.x0, a, b, left: map[row + Math.max(0, Math.round(r.x0) - 3)], right: r.k }, { x: r.x1, a, b, left: r.k, right: map[row + Math.min(W - 1, Math.round(r.x1) + 2)] }];
  });
}

/** The sides of the rectangles, and of the rest whatever is not one of those already. */
function withBoxes(sides: Side[], of: Side[], s: number): Side[] {
  return [...of, ...sides.filter((u) => !of.some((v) => Math.abs(u.x - v.x) < 0.25 * s && Math.min(u.b, v.b) - Math.max(u.a, v.a) > 0.6 * (u.b - u.a)))];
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

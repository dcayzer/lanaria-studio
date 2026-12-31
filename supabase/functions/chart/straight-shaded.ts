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
 * side of a wall) would be stitched here and left out there. Nor is it stitched
 * down one side of a house and left out down the other: with the picture's
 * middle on stitch `mirror`, two that are twins are judged by the wider.
 */
export function edgesOnly(map: Uint8Array, W: number, H: number, s: number, labs: Lab[], faint: number[], mirror: number | null = null): Uint8Array {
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
  if (mirror !== null) for (const p of strips) for (const q of strips) {
    if (p.k !== q.k || p.x / p.n >= q.x / q.n || Math.min(p.n, q.n) < 2 * s || Math.min(p.n, q.n) < 0.7 * Math.max(p.n, q.n) || Math.abs(p.y - q.y) > 2 * s || Math.abs(p.x / p.n + q.x / q.n - (2 * mirror + 1) * s) > 0.4 * s) continue;
    const wide = Math.max(p.sum / p.n, q.sum / q.n);
    p.sum = wide * p.n; q.sum = wide * q.n;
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
export function boxes(map: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[], known: Box[] = [], thin = false): Box[] {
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
    if (w < 0.6 * sx || h < (thin && w > 2 * sx ? 0.25 : 0.6) * sy || (w < 1.2 * sx && h < 1.2 * sy) || w > 0.9 * W || h > 0.9 * H || g.x0 === 0 || g.y0 === 0 || g.x1 === W - 1 || g.y1 === H - 1) return;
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
type Gap = { i: number; j: number; w: number; line: boolean; drawn: boolean; n: number; k: number; tall: number; least: number; set: boolean };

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
 * is part of a drawn line; `labs` are the colours; `mirror` is the stitch the motif's middle is on;
 * `posts` are the four sides of each thing that stands in the middle of another (withPosts).
 */
export function place(sides: Side[], map: ArrayLike<number>, line: Uint8Array, W: number, s: number, labs: Lab[], mirror: number | null, bands: number[] = [], known: Box[] = [], posts: Side[][] = [], even = false): Edge[] {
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
    // Two short ones side by side (the end of a sill) are neighbours too, but not two that only pass each other.
    const short = Math.min(...[edges[i], edges[j]].map((e) => e.spans.reduce((t, [a, b]) => t + b - a, 0)));
    if (hi - lo < (even && hi - lo > 0.6 * short ? 0.25 : 0.7) * s) continue;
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
    gaps.push({ i, j, w, line: inkedAll, drawn: inkedAll && inked > 0.6 * (x1 - x0 + 1), n: inkedAll ? (w < BOLD ? 1 : Math.max(1, Math.floor(w + 0.35))) : 0, k, tall: (hi - lo) / s,
      least: between ? 1 : w < STEP ? 0 : w < 1 && !akin(edges[i].left, edges[j].right) && Math.min(apart(labs[k], labs[edges[i].left]), apart(labs[k], labs[edges[j].right])) < SLIGHT ? 0.5 : 1, set: together });
    if (inkedAll) bands.push(w);
  }
  // What sits in the middle of something wider or narrower (the cap of a
  // chimney, a door on its steps) stands out as far on one side as on the other.
  const edgeOf = (u: Side) => edges.findIndex((e, i) => !firm.has(edges[i]) && Math.abs(e.x - u.x / s) < 0.25 && e.spans.some(([a, b]) => Math.min(b, u.b) - Math.max(a, u.a) > 0.5 * (u.b - u.a)));
  const over = posts.filter((q) => q.length === 4).map((q) => q.map(edgeOf)).filter((q) => q.every((i) => i >= 0) && q[0] !== q[1] && q[2] !== q[3]);
  for (const q of over) for (const g of gaps) if (g.line && g.w >= BOLD && ((g.i === q[0] && g.j === q[1]) || (g.i === q[2] && g.j === q[3]))) { g.line = false; g.n = 0; } // a post, and no line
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
  for (let i = 0; i < E; i++) for (let j = i + 1; j < E && want[j] - want[i] < 0.4; j++) { const [a, b] = shared(edges[i], edges[j]); if (Math.abs(want[i] - want[j]) < 0.2 && (b < 0 || b - a < 0.2 * s)) level.push([i, j]); }
  // A short one that goes on where a long one ends (a shadow at the foot of a wall) is on its line.
  const goes: Array<[number, number]> = [];
  if (even) for (let i = 0; i < E; i++) for (let j = 0; j < E; j++) if (Math.abs(edges[i].x - edges[j].x) < 0.2 && edges[i].long > 6 && edges[i].long > 3 * edges[j].long && (edges[i].left === edges[j].left || edges[i].right === edges[j].right) && shared(edges[i], edges[j])[1] < 0.2 * s
    && edges[i].spans.some(([a, b]) => edges[j].spans.some(([c, d]) => Math.max(a, c) - Math.min(b, d) < 0.5 * s))) goes.push([i, j]);
  // One a little inside another that goes on where it ends (a plinth under a wall) is never outside it.
  const inside: Array<[number, number]> = [];
  for (let i = 0; i < E; i++) for (let j = i + 1; j < E && want[j] - want[i] < 0.8; j++) if (want[j] - want[i] > 0.05 && edges[i].spans.some(([a, b]) => edges[j].spans.some(([c, d]) => Math.max(a, c) - Math.min(b, d) < s && Math.min(b, d) - Math.max(a, c) < 0.2 * s))) inside.push([i, j]);
  const twin = new Int32Array(E).fill(-1);
  if (mirror !== null) for (let i = 0; i < E; i++) {
    let b = -1, bd = 0.4;
    for (let j = 0; j < E; j++) { const d = Math.abs(2 * mirror + 1 - want[i] - want[j]); if (j !== i && d < bd && edges[j].left === edges[i].right && edges[j].right === edges[i].left && shared(edges[i], edges[j])[1] > 0) { bd = d; b = j; } }
    twin[i] = b;
  }
  for (let i = 0; i < E; i++) if (twin[i] >= 0 && twin[twin[i]] !== i) twin[i] = -1;
  // A line whose one side has a twin has the other side's too.
  if (even) for (const g of gaps) if (g.drawn) for (const [a, b] of [[g.i, g.j], [g.j, g.i]]) {
    if (twin[a] < 0 || twin[b] >= 0) continue;
    const h = gaps.find((v) => v.drawn && (v.i === twin[a] || v.j === twin[a])), c = h ? (h.i === twin[a] ? h.j : h.i) : -1;
    if (c >= 0 && c !== b && twin[c] < 0 && Math.abs(2 * mirror! + 1 - want[b] - want[c]) < 0.5) { twin[b] = c; twin[c] = b; }
  }
  // What stands in the middle is the same on both sides, whatever is beside it.
  if (mirror !== null) for (const q of posts) if (q.length === 2) { const [i, j] = q.map(edgeOf); const clear = (a: number) => !edges.some((e, b) => b !== a && Math.abs(e.x - edges[a].x) < 0.6 && Math.abs(e.x - edges[a].x) > 0.1 && shared(e, edges[a])[1] >= 0); if (i >= 0 && j >= 0 && i !== j && twin[i] < 0 && twin[j] < 0 && clear(i) && clear(j)) { twin[i] = j; twin[j] = i; } }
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
  for (const q of over) {
    const [a, b, c, d] = q, out = (edges[c].x - edges[a].x + edges[b].x - edges[d].x) / 2 >= 0.5; // whether it stands out by a stitch
    terms.push({ on: q, cost: () => 2 * ALIKE * (Math.min(3, Math.abs(to[c] - to[a] - to[b] + to[d])) + (out && (to[c] <= to[a] || to[d] >= to[b]) ? 1 : 0)) });
  }
  for (const [i, j] of level) terms.push({ on: [i, j], cost: () => LEVEL * Math.min(2, Math.abs(to[i] - to[j])) });
  for (const [i, j] of goes) terms.push({ on: [i, j], cost: () => 3 * LEVEL * Math.min(2, Math.abs(to[i] - to[j])) });
  for (const [i, j] of inside) terms.push({ on: [i, j], cost: () => 6 * LEVEL * Math.max(0, to[i] - to[j]) });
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
  for (const q of over) groups.push([q[0], q[2]], [q[1], q[3]], [...q], [q[1], q[2]], [q[0], q[3]]);
  for (const g of gaps) if (!g.line) { const m = new Set([g.i, g.j]); for (const h of gaps) if (h.line) { if (m.has(h.i)) m.add(h.j); else if (m.has(h.j)) m.add(h.i); } groups.push([...m]); }
  for (const w of own) for (let n = 1; n <= w.length; n++) groups.push(w.slice(0, n), w.slice(-n));
  const span = Math.min(E, 14);
  for (let i = 0; i < E; i++) for (let n = 2; n <= span && i + n <= E; n++) groups.push(Array.from({ length: n }, (_, q) => i + q));
  for (let i = 1; i < E; i++) { groups.push(Array.from({ length: i }, (_, q) => q)); groups.push(Array.from({ length: E - i }, (_, q) => i + q)); }
  for (let pass = 0; pass < 12; pass++) {
    let any = false;
    for (const g of groups) for (const by of [1, -1]) if (tryMove(g, by)) any = true;
    // Where there is still no room for something (a pair of shutters), both ends of the house give way at once.
    if (even && !any && terms.some((t) => t.cost() >= HARD)) for (let i = 1; i < E && !any; i++) for (let j = i; j < E && !any; j++) {
      const all = new Map<number, number>();
      for (let q = 0; q < i; q++) all.set(q, -1);
      for (let q = j; q < E; q++) all.set(q, 1);
      any = tryAll(all);
    }
    for (const c of rows) for (const by of [1, -1]) for (let hold = 0; hold <= c.length; hold++) for (const reach of [0, 1, 2, 3, 5, 8]) if (grow(c, by, hold, reach)) any = true;
    if (!any) break;
  }
  edges.forEach((e, i) => { e.to = to[i]; });
  // The two sides of a line move together, for as long as either is straight.
  if (even) { // no further than that: what is next to the line is not the line
    const own = edges.map((e) => e.spans.slice());
    for (const g of gaps) if (g.drawn) { edges[g.i].spans.push(...own[g.j]); edges[g.j].spans.push(...own[g.i]); }
  } else for (const g of gaps) if (g.line) { const both = [...edges[g.i].spans, ...edges[g.j].spans]; edges[g.i].spans = both; edges[g.j].spans = both; }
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
export function fitStraights(map: Uint8Array, line: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[], mirrorX: number | null, mirrorY: number | null, faint: number[], known: Box[] = [], even = false): { map: Uint8Array; fit: (mask: Uint8Array) => Uint8Array; near: Uint8Array; sides: number } | null {
  const lT = turned(line, W, H);
  const mX = edgesOnly(map, W, H, sx, labs, faint, mirrorX), mT = edgesOnly(turned(map, W, H), H, W, sy, labs, faint);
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
  const posts: Side[][] = [];
  const ups = withPosts(withBoxes(uprights(mX, W, H, sx), boxSides(rects, clean, W, H), sx, even ? labs : null), mX, W, H, sx, sy, labs, mirrorX, posts);
  const levels = withBoxes(uprights(mT, H, W, sy), boxSides(rects.map((b) => ({ x0: b.y0, y0: b.x0, x1: b.y1, y1: b.x1, k: b.k })), turned(clean, W, H), H, W), sy, even ? labs : null);
  // The side of a part, or the far side of the line drawn round it, which is
  // short at the end of a sill or of a chimney's cap and may be missed there.
  const beyond = (x: number, way: number, top: number, foot: number): Side => {
    const row = Math.round((top + foot) / 2) * W, from = Math.round(x) + (way > 0 ? 1 : -2), k = map[row + from];
    let n = from;
    while (n > 0 && n < W - 1 && map[row + n] === k) n += way;
    const out = Math.abs(n - from) < 1.3 * sx && line[row + from] ? (way > 0 ? n : n + 1) : x;
    const at = (v: number) => {
      let u = ups.find((o) => Math.abs(o.x - v) < 0.15 * sx && Math.min(o.b, foot) - Math.max(o.a, top) > 0.5 * (foot - top) && o.b - o.a < foot - top + 1.7 * sy);
      if (!u) { u = { x: v, a: Math.round(top), b: Math.round(foot) - 1, left: map[row + Math.round(v) - 1], right: map[row + Math.round(v)] }; ups.push(u); }
      return u;
    };
    at(x);
    return at(out);
  };
  // A chimney and its cap go by the lines round them.
  if (even) for (const q of posts) if (q.length === 4 && (mirrorX === null || Math.abs((q[0].x + q[1].x) / 2 / sx - mirrorX - 0.5) > 0.5)) for (const i of [0, 2]) {
    const [l, r] = [q[i], q[i + 1]], row = ((Math.max(l.a, r.a) + Math.min(l.b, r.b)) >> 1) * W;
    const top = Math.max(l.a, r.a), foot = Math.min(l.b, r.b) + 1;
    // From the near side of the line, whichever of the two these are.
    let x0 = Math.round(l.x), x1 = Math.round(r.x);
    if (line[row + x0 + 1] && line[row + x1 - 2]) { while (x0 < l.x + 1.3 * sx && map[row + x0] === map[row + Math.round(l.x) + 1]) x0++; while (x1 > r.x - 1.3 * sx && map[row + x1 - 1] === map[row + Math.round(r.x) - 2]) x1--; }
    if (x1 - x0 < 0.5 * sx || !line[row + x0 - 2] || !line[row + x1 + 1]) continue;
    q[i] = beyond(x0, -1, top, foot); q[i + 1] = beyond(x1, 1, top, foot);
  }
  // A sill stands out as far on one side of its window as on the other.
  if (even) for (const r of boxes(map, W, H, sx, sy, labs, [], true)) {
    if (r.y1 - r.y0 > 2.5 * sy || r.x1 - r.x0 < 2 * (r.y1 - r.y0) || r.x1 - r.x0 > 12 * sx || known.some((b) => r.x0 < b.x1 && r.x1 > b.x0 && r.y0 < b.y1 && r.y1 > b.y0)) continue;
    const over = (p: Side, q: Side) => q.x > p.x && Math.abs(p.x + q.x - r.x0 - r.x1) < 0.3 * sx && Math.abs(q.x - p.x - r.x1 + r.x0) < 3 * sx && apart(labs[p.left], labs[q.right]) < SHADES && [p, q].every((u) => Math.abs(u.b - r.y0) < 1.3 * sy && (u.a + u.b) / 2 < r.y0 - 0.5 * sy);
    let best: [Side, Side] | null = null;
    for (const p of ups) for (const q of ups) if (over(p, q) && (!best || q.x - p.x > best[1].x - best[0].x)) best = [p, q];
    if (!best) continue;
    const q = [beyond(r.x0, -1, r.y0, r.y1), beyond(r.x1, 1, r.y0, r.y1)];
    posts.push(q[0].x < best[0].x ? [...q, ...best] : [...best, ...q]);
  }
  const nearX = 0.6 * sx, nearY = 0.6 * sy;
  const corner = (x: number, y: number) => levels.some((v) => Math.abs(v.x - y) < nearY && x > v.a - nearX && x < v.b + nearX);
  const cornerT = (y: number, x: number) => ups.some((u) => Math.abs(u.x - x) < nearX && y > u.a - nearY && y < u.b + nearY);
  const built = (u: Side, meets: (x: number, y: number) => boolean, s: number) => { const n = +meets(u.x, u.a) + +meets(u.x, u.b + 1); return n === 2 || (n === 1 && u.b - u.a > 4 * s); };
  // A very long level one is that whatever it ends at (the foot of a wall behind its steps), but for a hairline.
  const foot = (u: Side) => u.b - u.a > 6 * sx && !levels.some((v) => v !== u && Math.abs(v.x - u.x) < 0.8 * sy && Math.min(u.b, v.b) - Math.max(u.a, v.a) > 0.5 * (u.b - u.a));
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
  // One with a twin across the middle of the picture that is fitted is too.
  const paired = (all: Side[], kept: Side[]) => mirrorX === null ? kept : all.filter((u) => kept.includes(u) || kept.some((v) => Math.abs(u.x + v.x - (2 * mirrorX + 1) * sx) < 0.35 * sx && Math.min(u.b, v.b) - Math.max(u.a, v.a) > 0.7 * Math.max(u.b - u.a, v.b - v.a) && apart(labs[u.left], labs[v.right]) < SHADES && apart(labs[u.right], labs[v.left]) < SHADES));
  const sure = whole(ups, along(ups, ups.filter((u) => barsX.has(u) || built(u, corner, sy)), sx), line, W, sx), flat = whole(levels, along(levels, levels.filter((v) => barsY.has(v) || built(v, cornerT, sx)), sy), lT, H, sy);
  // In what is built of them, a drawn line that ends in one corner is straight too (the side of a chimney, down to the roof).
  const drawn = (u: Side, meets: (x: number, y: number) => boolean, lines: Uint8Array, width: number, s: number) => {
    if (!even || u.b - u.a < 1.2 * s || (!meets(u.x, u.a) && !meets(u.x, u.b + 1))) return false;
    let n = 0;
    for (let y = u.a; y <= u.b; y++) for (const x of [Math.round(u.x) - 3, Math.round(u.x) + 2]) if (x >= 0 && x < width && lines[y * width + x]) { n++; break; }
    return n > 0.8 * (u.b - u.a + 1);
  };
  const across = place(whole(ups, along(ups, paired(ups, ups.filter((u) => sure.includes(u) || posts.some((q) => q.includes(u)) || drawn(u, corner, line, W, sx))), sx), line, W, sx), mX, line, W, sx, labs, mirrorX, bands, known, posts, even);
  const down = place(whole(levels, along(levels, levels.filter((v) => flat.includes(v) || foot(v) || drawn(v, cornerT, lT, H, sy)), sy), lT, H, sy), mT, lT, H, sy, labs, mirrorY, bands, known.map((b) => ({ ...b, x0: b.y0, y0: b.x0, x1: b.y1, y1: b.x1 })), [], even);
  // Whether it is built of straight lines goes by those that are sure to be.
  const real = [...across.filter((e) => sure.some((u) => Math.abs(u.x / sx - e.x) < 0.25)), ...down.filter((e) => flat.some((u) => Math.abs(u.x / sy - e.x) < 0.25))];
  if (real.length < FEW_SIDES) return null;
  let edging = 0, straight = 0;
  for (let i = 0; i < W * H; i++) { if ((i + 1) % W && mX[i] !== mX[i + 1]) edging++; if (i + W < W * H && mX[i] !== mX[i + W]) edging++; }
  for (const e of real) for (const [a, b] of e.spans) straight += b - a + 1;
  if (straight < BUILT * edging) return null;
  // Lines two stitches wide and more have room to be rounded by themselves; the
  // lines of small windows have not.
  bands.sort((a, b) => a - b);
  if (!known.length && bands.length && bands[bands.length >> 1] >= BOLD) return null;
  // The bottom of a cap goes on past what stands under it, to its own corners.
  for (const q of posts) if (q.length === 4 && !known.some((b) => Math.abs(b.x0 - q[0].x) < 3 && Math.abs(b.y0 - q[0].a) < 3)) for (const e of down) for (const v of e.spans) {
    const x0 = Math.round(q[0].x), x1 = Math.round(q[1].x) - 1;
    if ([q[0].a, q[0].b + 1].some((y) => Math.abs(e.x * sy - y) < 0.4 * sy) && Math.min(v[1], x1) - Math.max(v[0], x0) > 0.5 * (x1 - x0)) { v[0] = Math.min(v[0], x0); v[1] = Math.max(v[1], x1); }
  }
  // A drawn line is moved for all of its length: the eaves run on past the wall under them.
  if (even) for (const e of down) for (const y of [Math.round(e.x * sy) - 3, Math.round(e.x * sy) + 2]) {
    if (y < 0 || y >= H) continue;
    for (const v of e.spans) {
      const mid = (v[0] + v[1]) >> 1;
      if (!line[y * W + mid] || !line[y * W + v[0]] || !line[y * W + v[1]]) continue;
      for (const [i, way] of [[0, -1], [1, 1]]) for (let q = 0; q < 4 * sx && v[i] + way >= 0 && v[i] + way < W && line[y * W + v[i] + way]; q++) v[i] += way;
    }
  }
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
function withBoxes(sides: Side[], of: Side[], s: number, labs: Lab[] | null = null): Side[] {
  // In flat artwork the two sides of a thin line are told apart by what is beside them.
  const other = (u: Side, v: Side) => !!labs && Math.abs(u.x - v.x) > 0.1 * s && (apart(labs[u.left], labs[v.left]) > SHADES || apart(labs[u.right], labs[v.right]) > SHADES);
  return [...of, ...sides.filter((u) => !of.some((v) => Math.abs(u.x - v.x) < 0.25 * s && !other(u, v) && Math.min(u.b, v.b) - Math.max(u.a, v.a) > 0.6 * (u.b - u.a)))];
}

type Part = { x0: number; x1: number; a: number; b: number; n: number; s0: number; s1: number; strip: [number, number]; k: number };

/** The upright parts of a map: a run of one colour, with or without a strip of shade along it (`strip` is how wide that is on each side), that is as wide for a stitch or so. */
function partsOf(map: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[]): Part[] {
  const akin = (a: number, b: number) => a === b || apart(labs[a], labs[b]) < SHADES, done: Part[] = [];
  let open: Part[] = [];
  for (let y = 0; y <= H; y++) {
    const at: number[] = [];
    if (y < H) { let k = -1; for (let x = 0; x < W; x++) { const v = map[y * W + x]; if (k < 0 || !akin(v, k)) { at.push(x); k = v; } } at.push(W); }
    for (let i = 1; i + 2 < at.length; i++) for (const l of [0, 1]) for (const r of [0, 1]) {
      if (i - l < 1 || i + 1 + r > at.length - 2 || (l && at[i] - at[i - 1] > 1.3 * sx) || (r && at[i + 2] - at[i + 1] > 1.3 * sx)) continue;
      const x0 = at[i - l], x1 = at[i + 1 + r];
      if (x1 - x0 < 1.5 * sx || x1 - x0 > 12 * sx) continue;
      const p = open.find((q) => q.b >= y - 2 && Math.abs(q.s0 / q.n - x0) < 0.12 * sx + 1 && Math.abs(q.s1 / q.n - x1) < 0.12 * sx + 1);
      if (!p) open.push({ x0, x1, a: y, b: y, n: 1, s0: x0, s1: x1, strip: [l ? at[i] - x0 : 0, r ? x1 - at[i + 1] : 0], k: map[y * W + ((at[i] + at[i + 1]) >> 1)] });
      else if (p.b < y) { p.b = y; p.n++; p.s0 += x0; p.s1 += x1; }
    }
    open = open.filter((q) => { if (q.b >= y - 2) return true; if (q.n >= 0.7 * sy) done.push(q); return false; });
  }
  for (const q of done) { q.x0 = q.s0 / q.n; q.x1 = q.s1 / q.n; q.k = map[((q.a + q.b) >> 1) * W + Math.round((q.x0 + q.x1) / 2)]; }
  return done;
}

/** Pairs of parts of which one stands in the middle over or under the other and is a little narrower, both against the same thing (a door in its frame is another matter): the wider first, each in one pair. */
function stacks(done: Part[], map: Uint8Array, W: number, sx: number, sy: number, labs: Lab[]): Array<[Part, Part]> {
  const akin = (a: number, b: number) => a === b || apart(labs[a], labs[b]) < SHADES;
  const behind = (q: Part) => { const y = ((q.a + q.b) >> 1) * W, d = Math.max(3, Math.round(0.35 * sx)); return [map[y + Math.max(0, Math.round(q.x0) - d)], map[y + Math.min(W - 1, Math.round(q.x1) + d - 1)]]; };
  const alone = (g: Part, h: Part) => { const p = behind(g), q = behind(h); return akin(p[0], q[0]) && akin(p[1], q[1]) && akin(p[0], p[1]); };
  // One of them runs straight for a while. A slice of a tree and the next slice of it do not.
  const straight = (g: Part, h: Part) => Math.max(g.b - g.a, h.b - h.a) > Math.max(1.5 * sy, 0.35 * (h.x1 - h.x0));
  const found: Array<{ off: number; g: Part; h: Part }> = [];
  for (const g of done) for (const h of done) {
    const p = h.x0 - g.x0, q = g.x1 - h.x1, off = Math.abs(p - q);
    if (g === h || Math.min(p, q) < 0.1 * sx || Math.max(p, q) > Math.max(1.2 * sx, 0.15 * (h.x1 - h.x0)) || off >= 0.35 * sx || Math.max(g.a, h.a) - Math.min(g.b, h.b) > Math.max(1.2 * sy, 0.25 * (h.x1 - h.x0)) || Math.min(g.b, h.b) - Math.max(g.a, h.a) > 0.3 * sy || !straight(g, h) || !alone(g, h)) continue;
    found.push({ off, g, h });
  }
  // Of the ways to read one pair, the one with the shade down its side: that is part of it.
  const wide = ({ g, h }: { g: Part; h: Part }) => +!!g.strip[0] + +!!g.strip[1] + +!!h.strip[0] + +!!h.strip[1];
  const out: Array<[Part, Part]> = [], had = (q: Part) => out.some((o) => o.some((r) => Math.min(q.x1, r.x1) - Math.max(q.x0, r.x0) > 0.7 * (r.x1 - r.x0) && Math.min(q.b, r.b) - Math.max(q.a, r.a) > 0.5 * (Math.min(q.b - q.a, r.b - r.a))));
  for (const { g, h } of found.sort((a, b) => wide(b) - wide(a) || a.off - b.off)) if (!had(h) && !had(g)) out.push([g, h]);
  return out;
}

/** A cap that stands out by less than this on each side, in stitches, does not. */
const FLUSH = 0.35;

/**
 * Draws each chimney square: the bevel of its cap, and the shade down one side
 * of it, are part of it where they are less than a stitch. `rgb` and `map` are
 * changed where they stand.
 */
export function squareStacks(rgb: Uint8Array, map: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[], rgbs: Array<[number, number, number]>, faint: number[], line: Uint8Array | null = null) {
  const seen = edgesOnly(map, W, H, sx, labs, faint), akin = (a: number, b: number) => a === b || apart(labs[a], labs[b]) < SHADES;
  const put = (j: number, k: number) => { map[j] = k; for (let c = 0; c < 3; c++) rgb[j * 3 + c] = rgbs[k][c]; };
  for (const [g, h] of stacks(partsOf(seen, W, H, sx, sy, labs), seen, W, sx, sy, labs)) {
    if (!akin(g.k, h.k)) continue;
    // A cap that stands out by less than a stitch can show is as wide as the rest.
    const stood = Math.max(h.x0 - g.x0, g.x1 - h.x1), flush = h.x0 - g.x0 + g.x1 - h.x1 < 2 * FLUSH * sx;
    if (flush) { g.x0 = h.x0; g.x1 = h.x1; }
    const from = (q: Part, way: number) => way > 0 ? Math.round(q.x0) : Math.round(q.x1) - 1;
    // How wide the shade down a side is.
    const shade = (q: Part, way: number, y: number) => { let n = from(q, way); const end = Math.round((q.x0 + q.x1) / 2); while (n !== end && !akin(map[y * W + n], map[y * W + end])) n += way; return way * (n - from(q, way)); };
    // One with a line drawn down both its sides has no soft edge.
    const inked = (way: number) => [g, h].some((q) => { let n = 0; for (let y = q.a; y <= q.b; y++) for (let d = -0.2 * sx; d < 0.8 * sx; d++) { const x = Math.round(from(q, way) - way * d); if (x >= 0 && x < W && line![y * W + x]) { n++; break; } } return n > 0.5 * (q.b - q.a + 1); });
    if (line && inked(1) && inked(-1)) continue;
    for (const way of [1, -1]) {
      let cap = [g.a, g.b];
      const keep = [g, h].every((q) => shade(q, way, (q.a + q.b) >> 1) >= 0.75 * sx);
      for (const q of [g, h]) {
        const mid = Math.round((q.x0 + q.x1) / 2), own = (y: number) => y >= 0 && y < H && akin(map[y * W + mid], q.k), at = from(q, way), far = at - way * Math.round(0.6 * sx + (flush && q === g ? stood : 0));
        const side = map[((q.a + q.b) >> 1) * W + at + way * Math.round(0.3 * sx)], most = shade(q, way, (q.a + q.b) >> 1) + 0.3 * sx;
        let a = q.a, b = q.b;
        const other = q === g ? h : g, free = (y: number) => y < other.a || y > other.b; // the rows of the one are not the other's
        while (q.a - a < 0.8 * sy && free(a - 1) && own(a - 1)) a--;
        while (b - q.b < 0.8 * sy && free(b + 1) && own(b + 1)) b++;
        // What is between the two is as wide as the narrower.
        if (q === g) cap = [a, b]; else if (h.a > g.a) a = Math.min(a, cap[1] + 1); else b = Math.max(b, cap[0] - 1);
        for (let y = a; y <= b; y++) {
          const back = far >= 0 && far < W ? map[y * W + far] : q.k;
          // The outer half of a soft edge is what is behind, as the inner half is the chimney.
          if (!akin(back, q.k)) for (let x = at - way; x !== far && !akin(map[y * W + x], back); x -= way) put(y * W + x, back);
          // Where more is in front of it, that is the roof.
          const deep = shade(q, way, y);
          for (let x = at, n = deep > most ? 0 : deep; n > 0; n--, x += way) if (!keep) put(y * W + x, map[y * W + mid]); else if (akin(map[y * W + x], back)) put(y * W + x, side);
        }
      }
    }
  }
}

/**
 * The sides, with those of whatever stands in the middle over or under
 * something a little wider or narrower (a chimney and its cap). Such sides are
 * short, or run almost smoothly on into the next, and would be missed; or one
 * of them would, and the cap stand out on one side only. The four sides of each
 * pair go into `posts`, and the two of what is in the middle of the picture (a
 * doorstep), if that is on stitch `mirror`. It only says where sides that are
 * in the picture go: what stands on one side of a house is never looked for on
 * the other.
 */
function withPosts(sides: Side[], map: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[], mirror: number | null, posts: Side[][]): Side[] {
  const out = [...sides], done = partsOf(map, W, H, sx, sy, labs);
  const side = (x: number, q: Part) => {
    const at = Math.round(x), y = (q.a + q.b) >> 1;
    let own = out.find((u) => Math.abs(u.x - x) < 0.25 * sx && Math.min(u.b, q.b) - Math.max(u.a, q.a) > 0.5 * (q.b - q.a));
    if (!own) { own = { x, a: q.a, b: q.b, left: map[y * W + Math.max(0, at - 3)], right: map[y * W + Math.min(W - 1, at + 2)] }; out.push(own); }
    return own;
  };
  for (const [g, h] of stacks(done, map, W, sx, sy, labs)) {
    const q = [side(g.x0, g), side(g.x1, g), side(h.x0, h), side(h.x1, h)];
    // What is between them, the shadow of the one on the other, goes with the narrower.
    for (const u of [q[2], q[3]]) if (h.a > g.a) u.a = Math.min(u.a, g.b + 1); else u.b = Math.max(u.b, g.a - 1);
    posts.push(q);
  }
  if (mirror !== null) for (const q of done) if (Math.abs((q.x0 + q.x1) / 2 / sx - mirror - 0.5) < 0.15 && !q.strip[0] && !q.strip[1]) posts.push([side(q.x0, q), side(q.x1, q)]);
  return out;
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

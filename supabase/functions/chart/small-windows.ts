// Windows in whole stitches, even where they have more lines than there are
// stitches (Delaney, 30 Dec
// 2026: "a window could be 3 x 3 and still have even glazing bars").
//
// Six panes and two frames want seven stitches by nine. In a window four
// stitches wide something has to go, and left to itself it is whatever falls
// badly: half a bar, one side of a frame. A stitcher drawing it by hand would
// draw a simpler window: fewer panes, one frame, and all of it even. This does
// that, in the picture, before its straight lines are fitted to the grid. With
// more room the same is done with all its panes, both frames as thick as they
// are drawn, and its sill: the glass is one colour, and every window of a wall
// is made like the next.
//
// Pure functions on a map of colour numbers: no threads.
import { apart, boxes, SHADES, type Box, type Lab } from "./straight-shaded.ts";

/** A window: its glass and bars, how that is divided, and how far its frames reach on each side (left, top, right, bottom). */
export type Window = Rect & { across: number; down: number; glass: number; bar: number; wall: number; frames: number; frame: number; outer: number; reach: [number, number, number, number]; clear: [number, number, number, number]; sill: number; trim: Set<number>; thick: Thick };
/** How thick its bars, its inner and outer frames and its sill are. */
type Thick = { bar: number; frame: number; outer: number; sill: number };
type Rect = { x0: number; y0: number; x1: number; y1: number };

/** Rectangles are looked for as finely as this share of the picture's width, whatever the canvas. */
const FINE = 1 / 150;
/** Two panes side by side are this alike in size, */
const ALIKE = 0.3;
/** and no further apart than this share of the smaller way across them. */
const BAR = 0.6;
/** Panes and bars that are even are this near the usual size of them. */
const EVEN = 0.4;
/** How much larger than it is drawn, in stitches, a window may be made to keep its bars. */
const GROW = 1.5;
/** A window this many stitches wide keeps its frame whatever a smaller one beside it does. */
const SPARE = 6;
/** Room there must be left between a window and the next, in stitches. */
const CLEAR = 1;
/** ...or at the least this much of one, when it is only made up to a whole number of them. */
const SNUG = 0.75;

/** The windows of a picture: glass of one colour, crossed by thin bars into even rows and columns. */
export function findWindows(map: Uint8Array, W: number, H: number, labs: Lab[]): Window[] {
  const near = labs.map((a) => Uint8Array.from(labs, (b) => (apart(a, b) < SHADES ? 1 : 0)));
  const s = W * FINE, wide = (b: Rect) => b.x1 - b.x0, tall = (b: Rect) => b.y1 - b.y0, small = (b: Rect) => Math.min(wide(b), tall(b));
  // A pane is solid: the outline round one is a rectangle too, but a hollow one.
  const solid = (b: Box) => { let n = 0, all = 0; for (let y = b.y0; y < b.y1; y += 2) for (let x = b.x0; x < b.x1; x += 2) { all++; n += near[b.k][map[y * W + x]]; } return n > 0.7 * all; };
  const panes = boxes(map, W, H, s, s, labs).filter((b) => wide(b) < W / 7 && tall(b) < H / 7 && solid(b));
  const like = (p: Box, q: Box) => near[p.k][q.k] && Math.abs(wide(p) - wide(q)) < ALIKE * Math.max(wide(p), wide(q)) + 2 && Math.abs(tall(p) - tall(q)) < ALIKE * Math.max(tall(p), tall(q)) + 2;
  const level = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > 0.7 * Math.min(a1 - a0, b1 - b0);
  const next = (p: Box, q: Box) => like(p, q) && (
    (level(p.y0, p.y1, q.y0, q.y1) && [q.x0 - p.x1, p.x0 - q.x1].some((d) => d > 0 && d < BAR * small(p))) ||
    (level(p.x0, p.x1, q.x0, q.x1) && [q.y0 - p.y1, p.y0 - q.y1].some((d) => d > 0 && d < BAR * small(p))));
  // Every patch of a colour, whatever its shape: glass with a bar half read is one crooked patch.
  const patches = new Map<number, Rect[]>();
  const patchesOf = (k: number) => {
    let out = patches.get(k);
    if (out) return out;
    patches.set(k, (out = []));
    const seen = new Uint8Array(W * H), todo = new Int32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      if (seen[i] || !near[k][map[i]]) continue;
      let n = 0; const r = { x0: W, y0: H, x1: 0, y1: 0 };
      todo[n++] = i; seen[i] = 1;
      for (let q = 0; q < n; q++) {
        const c = todo[q], y = (c / W) | 0, x = c - y * W;
        if (x < r.x0) r.x0 = x; if (x >= r.x1) r.x1 = x + 1; if (y < r.y0) r.y0 = y; if (y >= r.y1) r.y1 = y + 1;
        for (const d of [x ? c - 1 : -1, x < W - 1 ? c + 1 : -1, y ? c - W : -1, y < H - 1 ? c + W : -1]) if (d >= 0 && !seen[d] && near[k][map[d]]) { seen[d] = 1; todo[n++] = d; }
      }
      if (n >= s * s && r.x0 > 0 && r.y0 > 0 && r.x1 < W && r.y1 < H) out.push(r);
    }
    return out;
  };
  const out: Window[] = [], used = new Set<Box>();
  for (const p of panes) {
    if (used.has(p)) continue;
    const own = [p]; used.add(p);
    for (let i = 0; i < own.length; i++) for (const q of panes) if (!used.has(q) && next(own[i], q)) { used.add(q); own.push(q); }
    if (own.length < 2 || out.some((o) => p.x0 < o.x1 && p.x1 > o.x0 && p.y0 < o.y1 && p.y1 > o.y0)) continue;
    const r: Rect = { x0: Math.min(...own.map((b) => b.x0)), y0: Math.min(...own.map((b) => b.y0)), x1: Math.max(...own.map((b) => b.x1)), y1: Math.max(...own.map((b) => b.y1)) };
    const step = BAR * small(p), most = 5 * Math.max(wide(p), tall(p));
    for (let grew = true; grew; ) {
      grew = false;
      for (const q of patchesOf(p.k)) {
        if (q.x0 >= r.x0 && q.y0 >= r.y0 && q.x1 <= r.x1 && q.y1 <= r.y1) continue;
        if (q.x0 > r.x1 + step || q.x1 < r.x0 - step || q.y0 > r.y1 + step || q.y1 < r.y0 - step || wide(q) > most || tall(q) > most) continue;
        r.x0 = Math.min(r.x0, q.x0); r.y0 = Math.min(r.y0, q.y0); r.x1 = Math.max(r.x1, q.x1); r.y1 = Math.max(r.y1, q.y1); grew = true;
      }
    }
    const w = read(map, W, H, labs, near, r, p.k, s);
    if (w) out.push(w);
  }
  return out;
}

/** What crosses a stretch of glass, and what lies round it; or null if it is not evenly divided. */
function read(map: Uint8Array, W: number, H: number, labs: Lab[], near: Uint8Array[], r: Rect, glass: number, s: number): Window | null {
  const wide = r.x1 - r.x0, tall = r.y1 - r.y0, at = (x: number, y: number) => map[y * W + x];
  const bars: number[] = [], parts = (n: number, share: (i: number) => number) => {
    const runs: Array<{ glass: boolean; n: number }> = [], v = Array.from({ length: n }, (_, i) => share(i)), top = [...v].sort((a, b) => b - a)[Math.floor(n / 4)];
    for (const q of v) { const g = q > 0.55 * top, last = runs[runs.length - 1]; if (last && last.glass === g) last.n++; else runs.push({ glass: g, n: 1 }); }
    const g = runs.filter((q) => q.glass).map((q) => q.n), mid = [...g].sort((a, b) => a - b)[g.length >> 1];
    for (const q of runs) if (!q.glass) bars.push(q.n);
    return g.length <= 5 && g.every((q) => Math.abs(q - mid) < EVEN * mid + 2) && runs.every((q) => q.glass || q.n < 0.8 * mid + 2) ? g.length : 0;
  };
  const across = parts(wide, (i) => { let n = 0; for (let y = r.y0; y < r.y1; y++) n += near[glass][at(r.x0 + i, y)]; return n / tall; });
  const down = parts(tall, (i) => { let n = 0; for (let x = r.x0; x < r.x1; x++) n += near[glass][at(x, r.y0 + i)]; return n / wide; });
  if (across * down < 2) return null;
  const n = new Float64Array(labs.length), pane = new Float64Array(labs.length), common = (v: Float64Array) => v.indexOf(Math.max(...v));
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) (near[glass][at(x, y)] ? pane : n)[at(x, y)]++;
  if (!n[common(n)]) return null;
  // The bar is what is next to the glass: where each pane has an outline of its own, that.
  const beside = new Float64Array(labs.length), off = Math.max(2, Math.round(0.3 * s));
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) if (!near[glass][at(x, y)] && [[off, 0], [-off, 0], [0, off], [0, -off]].some(([u, v]) => x + u >= r.x0 && x + u < r.x1 && y + v >= r.y0 && y + v < r.y1 && near[glass][at(x + u, y + v)])) beside[at(x, y)]++;
  const bar = common(beside);
  // Outwards from each side: the usual colour of each row of pixels, over the middle of it.
  const deep = Math.round(0.6 * Math.min(wide, tall)) + Math.round(s);
  const ways = [[-1, 0], [0, -1], [1, 0], [0, 1]].map(([dx, dy]) => Array.from({ length: deep }, (_, d) => {
    const v = new Float64Array(labs.length), a = dx ? r.y0 : r.x0, z = dx ? r.y1 : r.x1, trim = 0.1 * (z - a);
    for (let q = Math.round(a + trim); q < z - trim; q++) { const x = dx < 0 ? r.x0 - 1 - d : dx > 0 ? r.x1 + d : q, y = dy < 0 ? r.y0 - 1 - d : dy > 0 ? r.y1 + d : q; if (x >= 0 && y >= 0 && x < W && y < H) v[at(x, y)]++; }
    return common(v);
  }));
  const far = new Float64Array(labs.length);
  for (const i of [0, 1, 2]) for (const k of ways[i].slice(Math.floor(deep / 2))) far[k]++;
  // The wall is the most of what is further out, if it is met above and on one
  // side; or the next most, where a tree or a corner is close by. With none it
  // is set between two other things (shutters), and not a window by itself.
  const reach = (wall: number) => ways.map((v) => v.findIndex((k, i) => near[wall][k] && near[wall][v[Math.min(deep - 1, i + 2)]])), met = (d: number[]) => d[1] >= 0 && (d[0] >= 0 || d[2] >= 0);
  const wall = [...far.keys()].filter((k) => far[k]).sort((a, b) => far[b] - far[a]).find((k) => met(reach(k)));
  if (wall === undefined) return null;
  const ends = reach(wall).map((d) => Math.max(0, d));
  // Nor are windows in a row with wall between them (a bus) the panes of one.
  let between = 0, walled = 0;
  for (let k = 0; k < labs.length; k++) { between += n[k]; if (near[wall][k]) walled += n[k]; }
  if (Math.min(across, down) < 2 && walled > 0.15 * between) return null;
  // How many frames, one in another, and whether there is a sill.
  const lines = (v: number[]) => { const runs: Array<{ k: number; n: number }> = []; for (const k of v) { const l = runs[runs.length - 1]; if (l && near[l.k][k]) l.n++; else runs.push({ k, n: 1 }); } return runs.filter((q) => q.n >= 0.6 * s); };
  const rings = [0, 1, 2].map((i) => lines(ways[i].slice(0, ends[i]))).sort((a, b) => b.length - a.length)[0], frames = Math.min(2, rings.length);
  // How much wall there is before the next thing.
  const clear = ways.map((v, i) => { let d = ends[i]; while (d < deep && near[wall][v[d]]) d++; return d === deep ? Infinity : d - ends[i]; });
  const trim = new Set(ways.flatMap((v, i) => v.slice(0, ends[i])).filter((k) => !near[wall][k]));
  const below = lines(ways[3].slice(0, ends[3])), last = below[below.length - 1], sill = last && !near[bar][last.k] && !rings.some((q) => near[q.k][last.k]) ? last.k : -1;
  return { ...r, across, down, glass: common(pane), bar, wall, frames, frame: !rings.length || near[bar][rings[0].k] ? bar : rings[0].k, outer: rings.length ? rings[rings.length - 1].k : bar, reach: ends as Window["reach"], clear: clear as Window["clear"], sill, trim,
    thick: { bar: bars.reduce((a, b) => a + b, 0) / Math.max(1, bars.length), frame: rings.length ? rings[0].n : 0, outer: rings.length > 1 ? rings[rings.length - 1].n : 0, sill: sill >= 0 ? last.n : 0 } };
}

/** How a window is charted: panes across and down, stitches a pane, frames round them, rows for the sill, and how thick it all is. */
type Plan = { across: number; down: number; wide: number; tall: number; frames: number; sill: number; thick: Thick };

/** What so many frames take up on each side. */
const edges = (frames: number, t: Thick) => (frames ? t.frame : 0) + (frames > 1 ? t.outer : 0);

/**
 * The most of a window that so many stitches will hold. A bar each way comes
 * first ("a window could be 3 x 3"), then a frame, then the glass at its own
 * size with all its panes, and last the second frame and the sill.
 */
function plan(w: Window, roomX: number, roomY: number, sx: number, sy: number, frames: number, thick: Thick): { plan: Plan; worth: number } {
  const glassX = (w.x1 - w.x0) / sx, glassY = (w.y1 - w.y0) / sy, allX = glassX + (w.reach[0] + w.reach[2]) / sx, allY = glassY + (w.reach[1] + w.reach[3]) / sy;
  let best: Plan = { across: 1, down: 1, wide: 1, tall: 1, frames: 0, sill: 0, thick }, worth = -Infinity;
  const sizes = (glass: number) => Array.from({ length: Math.ceil(glass) + 1 }, (_, i) => i + 1);
  for (let across = 1; across <= w.across; across++) for (const wide of sizes(glassX / across)) {
    const edge = edges(frames, thick), ox = across * (wide + thick.bar) - thick.bar, x = ox + 2 * edge;
    if (x > roomX) continue;
    for (let down = 1; down <= w.down; down++) for (const tall of sizes(glassY / down)) for (const sill of w.sill >= 0 ? [0, thick.sill] : [0]) {
      const oy = down * (tall + thick.bar) - thick.bar, y = oy + 2 * edge + sill;
      if (y > roomY) continue;
      const v = 100 * (Math.min(2, across) + Math.min(2, down)) + (frames ? 50 : 0) + 25 * (across + down) + 4 * frames + (sill ? 10 : 0) - 12 * (Math.abs(ox - glassX) + Math.abs(oy - glassY)) - 6 * (Math.abs(x - allX) + Math.abs(y - allY));
      if (v > worth) { worth = v; best = { across, down, wide, tall, frames, sill, thick }; }
    }
  }
  return { plan: best, worth };
}

/** How each window is to be charted, in what colours, and where its middle is in the picture; with `less` room, in stitches, than there seems. */
function plans(all: Window[], W: number, sx: number, sy: number, labs: Lab[], fine: boolean, less = 0) {
  // The windows of one wall are all of the same glass and the same wood, and
  // those alike in the picture are alike in the chart, down to the sill.
  const near = (a: number, b: number) => apart(labs[a], labs[b]) < SHADES, area = (w: Window) => (w.x1 - w.x0) * (w.y1 - w.y0);
  const alike = (a: Window, b: Window) => a.across === b.across && a.down === b.down && near(a.wall, b.wall) && Math.abs(a.x1 - a.x0 - b.x1 + b.x0) < 0.12 * (a.x1 - a.x0) + 2 && Math.abs(a.y1 - a.y0 - b.y1 + b.y0) < 0.12 * (a.y1 - a.y0) + 2;
  const usual = (of: Window[], what: (v: Window) => number) => { const n = new Map<number, number>(); for (const v of of) n.set(what(v), (n.get(what(v)) ?? 0) + area(v)); return [...n].sort((a, b) => b[1] - a[1])[0][0]; };
  const inks = all.map((w) => { const of = all.filter((v) => near(v.wall, w.wall) && near(v.glass, w.glass)); return { glass: usual(of, (v) => v.glass), bar: usual(of, (v) => v.bar), frame: usual(of, (v) => v.frame), outer: usual(of, (v) => v.outer), wall: usual(of, (v) => v.wall), sill: usual(of.some((v) => v.sill >= 0) ? of.filter((v) => v.sill >= 0) : of, (v) => v.sill) }; });
  const sets = all.map((w) => all.map((_, j) => j).filter((j) => alike(all[j], w)));
  const same = all.map((w, i): Window => ({ ...w, frames: Math.min(near(inks[i].outer, inks[i].frame) ? 1 : 2, Math.max(...sets[i].map((j) => all[j].frames))), sill: sets[i].some((j) => all[j].sill >= 0) ? inks[i].sill : -1, trim: new Set(sets[i].flatMap((j) => [...all[j].trim])),
    reach: w.reach.map((r, q) => Math.min(r + Math.round(2 * W * FINE), Math.max(...sets[i].map((j) => all[j].reach[q])))) as Window["reach"] }));
  const outer: Rect[] = same.map((w) => ({ x0: w.x0 - w.reach[0], y0: w.y0 - w.reach[1], x1: w.x1 + w.reach[2], y1: w.y1 + w.reach[3] }));
  const room = same.map((w, i) => { const o = outer[i], grow = (side: number, s: number) => Math.max(0, Math.min(GROW / 2, w.clear[side] / s - CLEAR)); 
    // To the nearest stitch it may go anyway, if that leaves it most of a stitch clear.
    const size = (n: number, a: number, b: number, s: number) => Math.max(n + grow(a, s) + grow(b, s), Math.min(w.clear[a], w.clear[b]) / s > SNUG ? Math.round(n) : 0);
    // But never so large that it would meet the next one.
    const next = (n: number, a: "x0" | "y0", b: "x1" | "y1", c: "x0" | "y0", d: "x1" | "y1", s: number) => outer.reduce((m, v) => {
      const way = Math.abs(v[a] + v[b] - o[a] - o[b]) / 2 / s, more = (o[b] - o[a] - v[b] + v[a]) / 2 / s;
      return Math.min(v[d], o[d]) > Math.max(v[c], o[c]) && Math.max(v[a] - o[b], o[a] - v[b]) > 0 ? Math.min(m, way + more - CLEAR / 4) : m;
    }, n);
    return [next(size((o.x1 - o.x0) / sx, 0, 2, sx), "x0", "x1", "y0", "y1", sx), next(size((o.y1 - o.y0) / sy, 1, 3, sy), "y0", "y1", "x0", "x1", sy)]; });
  // Lines are as thick as they are in the picture, the same on all of a wall, and never less than a stitch.
  const thick = all.map((w): Thick => {
    const of = all.filter((v) => near(v.wall, w.wall)), mean = (what: (t: Thick) => number) => { const v = of.map((o) => what(o.thick)).filter((n) => n > 0); return fine || !v.length ? 1 : Math.max(1, Math.round(v.reduce((a, b) => a + b, 0) / v.length / sx)); };
    // Two frames of one colour are one, as thick as both.
    const one = near(inks[all.indexOf(w)].outer, inks[all.indexOf(w)].frame);
    return { bar: mean((t) => t.bar), frame: mean((t) => t.frame + (one ? t.outer : 0)), outer: mean((t) => t.outer), sill: mean((t) => t.sill) };
  });
  // All of a wall have as many frames as each other, whatever does best for them
  // together; only where there is hardly room for any does a large one keep its own.
  const framed = (i: number, frames: number) => plan(same[sets[i][0]], Math.min(...sets[i].map((j) => room[j][0])) - less, Math.min(...sets[i].map((j) => room[j][1])) - less, sx, sy, Math.min(same[i].frames, frames || +((outer[i].x1 - outer[i].x0) / sx > SPARE)), thick[i]);
  const plan_ = same.map((w, i) => {
    let most = framed(i, 0), worth = -Infinity;
    for (const frames of [0, 1, 2]) { let sum = 0; same.forEach((v, j) => { if (near(v.wall, w.wall)) sum += framed(j, frames).worth; }); if (sum > worth) { worth = sum; most = framed(i, frames); } }
    return most.plan;
  });
  // Windows over one another, or side by side, are kept in line.
  const line = (at: number[], s: number) => at.map((v) => { const of = at.filter((u) => Math.abs(u - v) < 0.6 * s); return of.reduce((a, b) => a + b, 0) / of.length; });
  const midX = line(outer.map((o) => (o.x0 + o.x1) / 2), sx), midY = line(outer.map((o, i) => (o.y0 + o.y1 - plan_[i].sill * sy) / 2), sy);
  return { same, outer, inks, sets, plan: plan_, midX, midY, near };
}

/** The rectangles of a window, one on another, in stitches from its corner; and its size without the sill. */
function rectangles(p: Plan, ink: { glass: number; bar: number; frame: number; outer: number; sill: number }, near: (a: number, b: number) => boolean): { of: Array<Rect & { k: number }>; wide: number; tall: number } {
  const t = p.thick, f = edges(p.frames, t), wide = p.across * (p.wide + t.bar) - t.bar + 2 * f, tall = p.down * (p.tall + t.bar) - t.bar + 2 * f, d = p.frames > 1 ? t.outer : 0, of: Array<Rect & { k: number }> = [];
  const add = (x0: number, y0: number, x1: number, y1: number, k: number) => { of.push({ x0, y0, x1, y1, k }); };
  if (p.sill) add(0, tall, wide, tall + p.sill, ink.sill);
  if (p.frames > 1) add(0, 0, wide, tall, ink.outer);
  add(d, d, wide - d, tall - d, f ? ink.frame : ink.bar);
  if (f && !near(ink.frame, ink.bar)) add(f, f, wide - f, tall - f, ink.bar);
  for (let a = 0; a < p.across; a++) for (let b = 0; b < p.down; b++) add(f + a * (p.wide + t.bar), f + b * (p.tall + t.bar), f + a * (p.wide + t.bar) + p.wide, f + b * (p.tall + t.bar) + p.tall, ink.glass);
  return { of, wide, tall };
}

/**
 * Draws a shaded picture's windows again with whole stitches: every pane alike,
 * every bar as thick as the next, and no more lines than there is room for. The
 * picture and its map are changed where they stand; the rectangles of the new
 * windows are returned, for the fitting to keep whole.
 */
export function drawSmallWindows(rgb: Uint8Array, map: Uint8Array, W: number, H: number, sx: number, sy: number, labs: Lab[], rgbs: Array<[number, number, number]>): Box[] {
  const all = findWindows(map, W, H, labs), out: Box[] = [];
  if (!all.length) return out;
  const { same, outer, inks, plan: least, midX, midY, near } = plans(all, W, sx, sy, labs, false);
  const paint = (x0: number, y0: number, x1: number, y1: number, k: number) => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(H, Math.round(y1)); y++) for (let x = Math.max(0, Math.round(x0)); x < Math.min(W, Math.round(x1)); x++) { const j = y * W + x; map[j] = k; for (let q = 0; q < 3; q++) rgb[j * 3 + q] = rgbs[k][q]; }
  };
  const rim = Math.round(3 * W * FINE);
  // The old window goes, and so does what is close round it and does not carry
  // on past it: the edge of its surround, the ends and the shadow of its sill.
  same.forEach((_, i) => { const o = outer[i]; paint(o.x0, o.y0, o.x1, o.y1, inks[i].wall); });
  same.forEach((_, i) => {
    const o = outer[i], k = inks[i].wall, x0 = Math.max(0, o.x0 - rim), y0 = Math.max(0, o.y0 - rim), x1 = Math.min(W, o.x1 + rim), y1 = Math.min(H, o.y1 + rim), wide = x1 - x0, tall = y1 - y0;
    const other = (j: number) => !near(map[j], k) || [0, 1, 2].some((q) => Math.abs(rgb[j * 3 + q] - rgbs[k][q]) > PLAIN), past = new Uint8Array(wide * tall), todo: number[] = [];
    const go = (x: number, y: number) => { const c = (y - y0) * wide + x - x0; if (x >= x0 && y >= y0 && x < x1 && y < y1 && !past[c] && other(y * W + x)) { past[c] = 1; todo.push(c); } };
    for (let x = x0; x < x1; x++) { go(x, y0); go(x, y1 - 1); }
    for (let y = y0; y < y1; y++) { go(x0, y); go(x1 - 1, y); }
    for (let q = 0; q < todo.length; q++) { const y = y0 + ((todo[q] / wide) | 0), x = x0 + (todo[q] % wide); go(x - 1, y); go(x + 1, y); go(x, y - 1); go(x, y + 1); }
    for (let c = 0; c < past.length; c++) if (!past[c]) { const j = (y0 + ((c / wide) | 0)) * W + x0 + (c % wide); map[j] = k; for (let q = 0; q < 3; q++) rgb[j * 3 + q] = rgbs[k][q]; }
  });
  same.forEach((_, i) => {
    const { of, wide, tall } = rectangles(least[i], inks[i], near), x0 = midX[i] - (wide * sx) / 2, y0 = midY[i] - (tall * sy) / 2;
    for (const r of of) { const b = { x0: Math.round(x0 + r.x0 * sx), y0: Math.round(y0 + r.y0 * sy), x1: Math.round(x0 + r.x1 * sx), y1: Math.round(y0 + r.y1 * sy), k: r.k, set: i }; paint(b.x0, b.y0, b.x1, b.y1, b.k); out.push(b); }
  });
  return out;
}

/** A wall's own colour is within this much of the usual one, in red, green or blue. */
const PLAIN = 12;

/** Panes this many stitches across and more are left as they were charted. */
const ROOMY = 4;

/**
 * Looks at each window of flat artwork once it is charted, and draws again any
 * whose panes did not come out alike or whose frame has a gap in it. `map` is
 * the picture as it was read; `grid` the chart, in the same colours, with
 * `inner` for the ground's colour inside the motif; `by` how far the motif was
 * moved, in pixels; `axis` the stitch its middle is on, if it is mirrored.
 */
export function mendWindows(grid: Int16Array, gridW: number, gridH: number, map: Uint8Array, W: number, H: number, labs: Lab[], inner: number, by: [number, number], axis: number | null): number {
  const sx = W / gridW, sy = H / gridH, all = findWindows(map, W, H, labs).filter((w) => Math.max((w.x1 - w.x0) / sx / w.across, (w.y1 - w.y0) / sy / w.down) < ROOMY);
  if (!all.length) return 0;
  const { same, outer, inks, sets, near } = plans(all, W, sx, sy, labs, true);
  const k = (c: number) => (grid[c] === inner ? 0 : grid[c]), as = (v: number) => v || inner;
  const inside = (r: Rect, more: number) => ({ x0: Math.max(0, Math.round((r.x0 + by[0]) / sx) - more), y0: Math.max(0, Math.round((r.y0 + by[1]) / sy) - more), x1: Math.min(gridW, Math.round((r.x1 + by[0]) / sx) + more), y1: Math.min(gridH, Math.round((r.y1 + by[1]) / sy) + more) });
  const even = (i: number): boolean => {
    const w = same[i], r = inside(w, 1), seen = new Set<number>(), panes: Rect[] = [], glass = (x: number, y: number) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1 && grid[y * gridW + x] >= 0 && near(k(y * gridW + x), w.glass);
    for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) {
      if (seen.has(y * gridW + x) || !glass(x, y)) continue;
      const b = { x0: x, y0: y, x1: x, y1: y };
      while (glass(b.x1, y)) b.x1++;
      while (glass(x, b.y1)) b.y1++;
      for (let v = b.y0; v < b.y1; v++) for (let u = b.x0; u < b.x1; u++) { if (!glass(u, v)) return false; seen.add(v * gridW + u); }
      panes.push(b);
    }
    if (panes.length !== w.across * w.down || panes.some((b) => b.x1 - b.x0 !== panes[0].x1 - panes[0].x0 || b.y1 - b.y0 !== panes[0].y1 - panes[0].y0)) return false;
    // What is beside the panes: one colour within the window, and one round it.
    const x0 = Math.min(...panes.map((b) => b.x0)), x1 = Math.max(...panes.map((b) => b.x1)), y0 = Math.min(...panes.map((b) => b.y0)), y1 = Math.max(...panes.map((b) => b.y1));
    if (new Set(panes.map((b) => b.x0)).size !== w.across || new Set(panes.map((b) => b.y0)).size !== w.down || x0 < 1 || y0 < 1 || x1 >= gridW || y1 >= gridH) return false;
    const bars = new Set<number>(), round = new Set<number>();
    for (const b of panes) {
      for (let x = b.x0; x < b.x1; x++) { (b.y0 === y0 ? round : bars).add(grid[(b.y0 - 1) * gridW + x]); (b.y1 === y1 ? round : bars).add(grid[b.y1 * gridW + x]); }
      for (let y = b.y0; y < b.y1; y++) { (b.x0 === x0 ? round : bars).add(grid[y * gridW + b.x0 - 1]); (b.x1 === x1 ? round : bars).add(grid[y * gridW + b.x1]); }
    }
    for (const c of [(y0 - 1) * gridW + x0 - 1, (y0 - 1) * gridW + x1, y1 * gridW + x0 - 1, y1 * gridW + x1]) if (w.frames) round.add(grid[c]);
    return bars.size <= 1 && round.size <= 1;
  };
  const good = same.map((_, i) => even(i)), again = same.map((_, i) => i).filter((i) => !sets[i].every((j) => good[j]));
  if (!again.length) return 0;
  const within = (q: Rect, x: number, y: number) => x >= q.x0 && x < q.x1 && y >= q.y0 && y < q.y1, wall = (i: number, c: number) => grid[c] >= 0 && near(k(c), same[i].wall);
  for (const i of again) {
    // The old one goes, but not what runs on past it (the line of the wall, the door).
    const o = inside(outer[i], 0), r = inside(outer[i], 2), kept = new Set<number>(), todo: number[] = [], w = same[i];
    for (let y = r.y0 - 1; y <= r.y1; y++) for (let x = r.x0 - 1; x <= r.x1; x++) if (x >= 0 && y >= 0 && x < gridW && y < gridH && !within(r, x, y) && !wall(i, y * gridW + x)) todo.push(y * gridW + x);
    for (let q = 0; q < todo.length; q++) for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = (todo[q] % gridW) + u, y = ((todo[q] / gridW) | 0) + v, c = y * gridW + x;
      if (x < 0 || y < 0 || x >= gridW || y >= gridH || kept.has(c) || !within(r, x, y) || within(o, x, y) || wall(i, c) || grid[c] !== grid[todo[q]]) continue;
      kept.add(c); todo.push(c);
    }
    for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) { const c = y * gridW + x; if (!kept.has(c) && (within(o, x, y) || (grid[c] >= 0 && (w.trim.has(k(c)) || near(k(c), w.glass))))) grid[c] = as(inks[i].wall); }
  }
  // Its middle on the middle of a stitch, or between two; the two sides of a mirrored motif alike.
  const put = (mid: number, size: number, about: number | null) => { const a = about === null ? 0 : about + 0.5, d = mid - a, half = (about === null ? size / 2 : size / 2 - 0.5) % 1, at = Math.sign(d) * (Math.round(Math.abs(d) - half) + half); return Math.round(a + at - size / 2); };
  const laid = (less: number) => { const p = plans(all, W, sx, sy, labs, true, less); return again.map((i) => { const { of, wide, tall } = rectangles(p.plan[i], inks[i], near), x0 = put((p.midX[i] + by[0]) / sx, wide, axis), y0 = put((p.midY[i] + by[1]) / sy, tall, null); return { of, x0, y0, x1: x0 + wide, y1: y0 + tall + p.plan[i].sill }; }); };
  // With wall all round it, or if it cannot be, as large as there was room for.
  const clear = (all_: ReturnType<typeof laid>) => all_.every((r, q) => { for (let y = r.y0 - 1; y <= r.y1; y++) for (let x = r.x0 - 1; x <= r.x1; x++) if (x < 0 || y < 0 || x >= gridW || y >= gridH || !wall(again[q], y * gridW + x)) return false; return true; });
  const rows = [0, 1, 2].map(laid).find(clear) ?? laid(0);
  for (const r of rows) for (const q of r.of) for (let y = Math.max(0, r.y0 + q.y0); y < Math.min(gridH, r.y0 + q.y1); y++) for (let x = Math.max(0, r.x0 + q.x0); x < Math.min(gridW, r.x0 + q.x1); x++) grid[y * gridW + x] = as(q.k);
  return again.length;
}

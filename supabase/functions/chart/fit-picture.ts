// Fits the straight lines of a shaded picture to the grid before it is charted
// (Delaney, 30 Dec 2026: a Heritage house with broken windows).
//
// shade.ts gives each stitch the colour most of its patch of the picture is. A
// glazing bar half a stitch wide is then a whole stitch in one window, two
// halves in the next and nothing in a third. So the picture is stretched first,
// by about a stitch at most, until its straight lines lie on the stitches
// (straight-shaded.ts), and is charted as before. A picture with no straight lines to
// speak of (an animal, a flower) is left exactly as it is.
import { edgesOnly, fitStraights, inksOf, onlyEdge, SHADES, squareStacks, uprights, type Box, type Side } from "./straight-shaded.ts";
import { readColours, within } from "./redraw.ts";
import { drawSmallWindows } from "./small-windows.ts";
import { findSlopes, type Slope } from "./slopes.ts";
import { rgbToLab } from "./colour-match.ts";

/** The colours the picture is read in to find its lines. */
const COLOURS = 20;
/** A strip between two unlike colours that shows less than this (straight-shaded.ts) is only their edge. */
const FAINT = 15;
/** Within this of the colour it was read as, a part is that colour: a frame is one thread all the way round. */
const PLAIN = 9;
/** The rim of a part, in stitches, where what is beside it washes in. */
const RIM = 0.25;
/** Share of a stitch that must be one thing for the stitch to be that and nothing else. */
const MOST = 0.5;
/** A patch of a near shade no bigger than this, in stitches, is left out by the straight lines... */
const GLINT = 3;
/** ...nor a strip a stitch thick no longer than this. */
const STRIP = 12;
/** How much nearer its own colour than its neighbour's a small patch must be. */
const GRAIN = 8;
/** Share of its straight sides that must have a twin for the picture to be the same on both sides. */
const MIRRORED = 0.7;

/**
 * `part` is which part of the picture each stitch is, or -1 where it is on the
 * edge of two; `plain` marks the stitches that are all one colour, that of
 * their part; `colours` are the parts' colours; `drawn` marks the pixels of
 * drawn lines; `slopes` are the straight slopes in `map`, the picture as it was
 * read, whose middle is on the stitch `axis`, and `now` is that fitted to the grid.
 */
export type Fit = { rgb: Uint8Array; part: Int16Array; plain: Uint8Array; colours: Array<[number, number, number]>; drawn: Uint8Array; sides: number; slopes: Slope[]; map: Uint8Array; now: Uint8Array; labs: Array<[number, number, number]>; axis: number | null };

/** The straight lines of a picture that was read in flat colours, on the stitches. `now` is `map` fitted; `shift` is how far across `map` was moved; `redone` marks what was drawn again, whose old lines are gone. */
export type Straights = { map: Uint8Array; now: Uint8Array; near: Uint8Array; fit: (mask: Uint8Array) => Uint8Array; sides: number; slopes: Slope[]; faint: number[]; cell: number | null; shift: number; redone: Uint8Array | null; windows: Box[] };

/**
 * Fits them, for both engines: the shaded one below, and the flat one
 * (redraw.ts), which draws the curves itself. `colour`, and `rgb` with it, has
 * its small windows and its chimneys drawn even first. `mid` is the stitch the
 * picture's middle is on, where that is known already, and `line` the drawn
 * lines of flat artwork. One that is `outlined` has its windows drawn in lines
 * too.
 */
export function straights(rgb: Uint8Array, colour: Uint8Array, W: number, H: number, gridW: number, gridH: number, labs: Array<[number, number, number]>, rgbs: Array<[number, number, number]>, faint: (map: Uint8Array) => number[], line: Uint8Array | null = null, mid: number | null = null, outlined = false): Straights | null {
  const was = line && colour.slice();
  const sx = W / gridW, sy = H / gridH, windows = drawSmallWindows(rgb, colour, W, H, sx, sy, labs, rgbs, !!line, outlined), dim = faint(colour);
  // Whatever was round a window that was drawn again went with it.
  const redone = was && windows.length ? was.map((k, i) => +(k !== colour[i])) : null;
  if (redone) for (const b of windows) for (let y = Math.max(0, b.y0); y < Math.min(H, b.y1); y++) redone.fill(1, y * W + Math.max(0, b.x0), y * W + Math.min(W, b.x1));
  const clear = redone && within(redone, W, H, 0.6 * sx);
  squareStacks(rgb, colour, W, H, sx, sy, labs, rgbs, line ? inksOf(colour, W, H, sx, sy, labs, FAINT) : dim, line);
  // The middle of a picture that is the same on both sides goes on the middle of a stitch.
  const at = mid === null ? middle(uprights(edgesOnly(colour, W, H, sx, labs, dim), W, H, sx), sx, labs) : null;
  let shift = 0, cell = mid;
  if (at !== null) { cell = Math.round(at / sx - 0.5); shift = Math.round((cell + 0.5) * sx - at); }
  const map = across(colour, W, H, shift), known = windows.map((b) => ({ ...b, x0: b.x0 + shift, x1: b.x1 + shift }));
  // What was drawn again has no lines but those it was drawn with.
  const redrawn = was && was.map((k, i) => +(k !== colour[i] || !!clear?.[i])), kept = line && redrawn && line.map((v, i) => (redrawn[i] ? 0 : v));
  const f = fitStraights(map, kept ? across(kept, W, H, shift) : strips(map, W, H, sx, labs, dim, false), W, H, sx, sy, labs, cell, null, dim, known, !!line);
  return f && { map, now: f.map, near: f.near, fit: f.fit, sides: f.sides, slopes: findSlopes(edgesOnly(map, W, H, sx, labs, dim), W, H, sx, sy, labs, !!line), faint: dim, cell, shift, redone: redrawn && across(redrawn, W, H, shift), windows: known };
}

/** A picture moved across by whole pixels; what comes in from beyond its side is what is at that side. */
export function across(m: Uint8Array, W: number, H: number, by: number): Uint8Array {
  if (!by) return m;
  const out = new Uint8Array(m.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = m[y * W + Math.max(0, Math.min(W - 1, x - by))];
  return out;
}

export function fitPicture(picture: Uint8Array, W: number, H: number, gridW: number, gridH: number): Fit | null {
  const read = readColours(picture, W, H, COLOURS, true), rgb = picture.slice();
  if (typeof read === "string") return null;
  const { colour, labs, rgbs } = read, sx = W / gridW, sy = H / gridH, N = W * H;
  const fit = straights(rgb, colour, W, H, gridW, gridH, labs, rgbs, (m) => inksOf(m, W, H, sx, sy, labs, FAINT));
  if (!fit) return null;
  const { now, faint, map } = fit;
  const out = new Uint8Array(rgb.length), one = new Uint8Array(N);
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < N; i++) one[i] = rgb[i * 3 + k];
    const f = fit.fit(across(one, W, H, fit.shift));
    for (let i = 0; i < N; i++) out[i * 3 + k] = f[i];
  }
  // By the straight lines each stitch is all of what most of it is: hairlines
  // and soft rims are gone, and a frame is one thread all the way round.
  const n = new Int32Array(labs.length), rim = rims(now, W, H, Math.max(2, Math.round(RIM * sx)));
  const edging = strips(now, W, H, sx, labs, faint, true), lines = strips(now, W, H, sx, labs, faint, false);
  const part = new Int16Array(gridW * gridH).fill(-1), plain = new Uint8Array(gridW * gridH), seen = new Float32Array(gridW * gridH * 3);
  for (let gy = 0; gy < gridH; gy++) for (let gx = 0; gx < gridW; gx++) {
    const x0 = Math.ceil(gx * sx - 0.5), x1 = Math.min(W, Math.ceil((gx + 1) * sx - 0.5)), y0 = Math.ceil(gy * sy - 0.5), y1 = Math.min(H, Math.ceil((gy + 1) * sy - 0.5));
    const c = gy * gridW + gx, all = (x1 - x0) * (y1 - y0), straight = fit.near[((y0 + y1) >> 1) * W + ((x0 + x1) >> 1)];
    n.fill(0);
    let b = 0, shaded = 0;
    // The edge between two things is given to neither.
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x, k = now[i]; if (!(straight && edging[i]) && ++n[k] > n[b]) b = k; for (let q = 0; q < 3; q++) seen[c * 3 + q] += out[i * 3 + q] / all; }
    if (straight) { // shades of one thing count as one, and the stitch is the shade nearest the whole of it
      let most = 0, bd = Infinity, at = b;
      const mean = rgbToLab(seen[c * 3] + 1e-4, seen[c * 3 + 1], seen[c * 3 + 2]);
      for (let k = 0; k < n.length; k++) if (n[k] && akin(labs, k, b)) { most += n[k]; const d = Math.hypot(mean[0] - labs[k][0], mean[1] - labs[k][1], mean[2] - labs[k][2]); if (n[k] > 0.2 * all && d < bd) { bd = d; at = k; } }
      // An edge goes with the only thing that shares the stitch with it, if that is about its colour (the top of a door frame, read in two shades).
      let rest = 0;
      for (let k = 0; k < n.length; k++) rest += n[k];
      if (most < MOST * all && !(most > 0.25 * all && rest - most < 0.1 * all && bd < SHADES)) continue;
      b = at;
    } else if (n[b] < 0.7 * all) continue;
    // What does not lie on the stitches (a sloping wall) is left as it is, for shade.ts to follow.
    if (straight && n[b] < 0.8 * all) {
      let other = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; if (now[i] !== b && !edging[i] && !akin(labs, now[i], b)) other++; }
      if (other > 0.25 * all) continue;
    }
    part[c] = b;
    if (!straight) { // a slope or a curve keeps its edges, but a part is one colour there too, away from drawn lines
      const X0 = Math.max(0, Math.round(x0 - sx)), X1 = Math.min(W, Math.round(x1 + sx)), Y1 = Math.min(H, Math.round(y1 + sy));
      let clear = true;
      for (let y = Math.max(0, Math.round(y0 - sy)); y < Y1 && clear; y += 2) for (let x = X0; x < X1; x += 2) if (lines[y * W + x]) { clear = false; break; }
      for (let y = y0; y < y1 && clear; y++) for (let x = x0; x < x1; x++) if (now[y * W + x] !== b || near(out, y * W + x, rgbs[b]) >= PLAIN) shaded++;
      if (clear && shaded < 0.1 * all) plain[c] = 1;
      continue;
    }
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * W + x;
      if (akin(labs, now[i], b) && !rim[i] && near(out, i, rgbs[b]) >= PLAIN) { shaded++; continue; }
      for (let k = 0; k < 3; k++) out[i * 3 + k] = rgbs[b][k];
    }
    if (shaded < 0.1 * all) plain[c] = 1;
  }
  joinGlints(part, plain, gridW, gridH, labs, Array.from({ length: gridW * gridH }, (_, c) => rgbToLab(seen[c * 3] + 1e-4, seen[c * 3 + 1], seen[c * 3 + 2])));
  return { rgb: out, part, plain, colours: rgbs, drawn: lines, sides: fit.sides, slopes: fit.slopes, map, now, labs, axis: fit.cell };
}

/**
 * A patch of a stitch or three goes over to what it lies on when it is a shade
 * of that (the glare across a small pane), or when the picture there is about
 * as near the one as the other (the grain of a painted sill). So does a strip
 * a stitch thick in a shade of the frame it runs along.
 */
function joinGlints(part: Int16Array, plain: Uint8Array, w: number, h: number, labs: ArrayLike<number>[], seen: ArrayLike<number>[]) {
  const far = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (let size = 1; size <= STRIP; size++) {
    const done = new Uint8Array(w * h);
    for (let s = 0; s < w * h; s++) {
      if (done[s] || part[s] < 0) continue;
      const own = [s], k = part[s], beside = new Map<number, number>(); done[s] = 1;
      let all = true, x0 = w, x1 = 0, y0 = h, y1 = 0;
      for (let i = 0; i < own.length; i++) {
        const c = own[i], x = c % w, y = (c / w) | 0;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        if (!plain[c]) all = false;
        for (const d of [x ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) {
          if (d < 0 || d >= w * h || part[d] < 0) continue;
          if (part[d] !== k) beside.set(part[d], (beside.get(part[d]) ?? 0) + 1);
          else if (!done[d]) { done[d] = 1; own.push(d); }
        }
      }
      if (own.length !== size) continue;
      const strip = x0 === x1 || y0 === y1;
      if (!all) { // part of a line that is as near what the rest of the line is (a shadow that shows at one end of a step)
        if (size < 2 || !strip) continue;
        const on = y0 === y1 ? 1 : w, first = y0 * w + x0, last = y1 * w + x1;
        const long = (c: number, step: number) => { const p = part[c]; let n = 0; for (; n <= size && c >= 0 && c < w * h && (part[c] === p || part[c] < 0) && (on === w || ((c / w) | 0) === y0); c += step) if (part[c] === p) n++; return p >= 0 && n > size; };
        const beyond = (c: number, step: number) => (part[c] < 0 ? c + step : c); // over a stitch that is half of each
        const ends = [(on === 1 ? x0 : y0) > 1 ? [beyond(first - on, -on), -on] : null, (on === 1 ? x1 < w - 2 : y1 < h - 2) ? [beyond(last + on, on), on] : null].filter((v): v is number[] => v !== null && long(v[0], v[1])).map((v) => v[0]);
        const mean = [0, 1, 2].map((q) => own.reduce((t, c) => t + seen[c][q], 0) / size), to = ends.find((c) => far(mean, labs[part[c]]) < far(mean, labs[k]) + GRAIN / 2);
        if (to !== undefined) { const p = part[to]; for (const c of own) { part[c] = p; plain[c] = 1; } }
        continue;
      }
      // A piece of a longer strip, with a stitch that is half of each between them (a door frame beside its handle), is no glint.
      if (own.some((c) => { const x = c % w; return [[x > 1, -1], [x < w - 2, 1], [c >= 2 * w, -w], [c < (h - 2) * w, w]].some(([ok, d]) => ok && part[c + (d as number)] < 0 && part[c + 2 * (d as number)] === k); })) continue;
      const mean = [0, 1, 2].map((q) => own.reduce((t, c) => t + seen[c][q], 0) / size);
      const to = [...beside].filter(([p]) => (size <= GLINT && (akin(labs, p, k) || far(mean, labs[p]) < far(mean, labs[k]) + GRAIN)) || (strip && akin(labs, p, k))).sort((a, b) => b[1] - a[1])[0];
      if (to) for (const c of own) part[c] = to[0];
    }
  }
}

const akin = (labs: ArrayLike<number>[], a: number, b: number) => a === b || Math.hypot(labs[a][0] - labs[b][0], labs[a][1] - labs[b][1], labs[a][2] - labs[b][2]) < SHADES;

/**
 * The thin strips of a map, across or down: those that are only the edge
 * between two things (straight-shaded.ts), or those that are drawn lines, which have
 * the same on both sides or are darker than either.
 */
function strips(map: Uint8Array, W: number, H: number, s: number, labs: ArrayLike<number>[], faint: number[], edge: boolean): Uint8Array {
  const out = new Uint8Array(W * H), wide = (edge ? 0.8 : 1.2) * s;
  const apart = labs.map((a) => labs.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])));
  for (const [n, m, line, on] of [[H, W, W, 1], [W, H, 1, W]]) for (let a = 0; a < n; a++) for (let b = 1; b < m; ) {
    let e = b;
    const k = map[a * line + b * on];
    while (e < m && map[a * line + e * on] === k) e++;
    const l = map[a * line + (b - 1) * on], r = e < m ? map[a * line + e * on] : l;
    if (l !== k && e - b <= wide && onlyEdge((e - b) / s, apart[k][l], apart[k][r], apart[l][r], faint[k]) === edge && (edge || (Math.min(apart[k][l], apart[k][r]) > SHADES && (apart[l][r] < SHADES || Math.min(labs[l][0], labs[r][0]) - labs[k][0] > SHADES)))) for (let q = b; q < e; q++) out[a * line + q * on] = 1;
    b = e;
  }
  if (edge) evenOut(out, map, W, H, 0.8 * s, faint, apart, s);
  return out;
}

/** An edge that is a little wider here and there is still all edge: each run beside one of the same colour that is, is too. */
function evenOut(out: Uint8Array, map: Uint8Array, W: number, H: number, wide: number, faint: number[], apart: number[][], s: number) {
  const step = Math.round(1.5 * s);
  const maybe = new Uint8Array(W * H);
  for (const [n, m, line, on] of [[H, W, W, 1], [W, H, 1, W]]) for (let a = 0; a < n; a++) for (let b = 1; b < m; ) {
    let e = b;
    const k = map[a * line + b * on];
    while (e < m && map[a * line + e * on] === k) e++;
    const l = map[a * line + (b - 1) * on], r = e < m ? map[a * line + e * on] : l;
    if (l !== k && e - b <= wide && apart[l][r] > SHADES && 0.4 * Math.min(apart[k][l], apart[k][r]) < faint[k] && Math.min(apart[k][l], apart[k][r]) < 20) for (let q = b; q < e; q++) maybe[a * line + q * on] = 1;
    b = e;
  }
  const was = out.slice();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!maybe[i] || was[i]) continue;
    let near = 0;
    for (let d = 2; d <= step; d += 2) for (const j of [x >= d ? i - d : -1, x + d < W ? i + d : -1, y >= d ? i - d * W : -1, y + d < H ? i + d * W : -1]) if (j >= 0 && was[j] && map[j] === map[i]) near++;
    if (near >= step / 4) out[i] = 1;
  }
}

/** Every pixel this near a change of colour. */
function rims(map: Uint8Array, W: number, H: number, r: number): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (x + 1 < W && map[i] !== map[i + 1]) for (let u = Math.max(0, x - r + 1); u <= Math.min(W - 1, x + r); u++) out[y * W + u] = 1;
    if (y + 1 < H && map[i] !== map[i + W]) for (let v = Math.max(0, y - r + 1); v <= Math.min(H - 1, y + r); v++) out[v * W + x] = 1;
  }
  return out;
}

/** Roughly how far a pixel is from a colour, in CIELAB steps. */
function near(rgb: Uint8Array, i: number, c: [number, number, number]): number {
  const r = rgb[i * 3] - c[0], g = rgb[i * 3 + 1] - c[1], b = rgb[i * 3 + 2] - c[2];
  return Math.sqrt(0.3 * r * r + 0.59 * g * g + 0.11 * b * b) / 2;
}

/** Where the picture's middle is, in pixels, if most of its upright sides have a twin across it. */
function middle(sides: Side[], s: number, labs: ArrayLike<number>[]): number | null {
  const long = (u: Side) => u.b - u.a + 1, all = sides.reduce((t, u) => t + long(u), 0);
  const twins: Array<{ at: number; i: number; j: number }> = [];
  for (let i = 0; i < sides.length; i++) for (let j = 0; j < sides.length; j++) {
    const p = sides[i], q = sides[j], both = Math.min(p.b, q.b) - Math.max(p.a, q.a);
    if (p.x < q.x && both > 0.7 * Math.max(long(p), long(q)) && akin(labs, p.left, q.right) && akin(labs, p.right, q.left)) twins.push({ at: (p.x + q.x) / 2, i, j });
  }
  let best: number | null = null, share = MIRRORED;
  for (const t of twins) {
    const has = new Set<number>();
    let sum = 0, n = 0;
    for (const u of twins) if (Math.abs(u.at - t.at) < 0.25 * s) { has.add(u.i); has.add(u.j); const w = long(sides[u.i]); sum += u.at * w; n += w; }
    let got = 0;
    for (const i of has) got += long(sides[i]);
    if (got > share * all) { share = got / all; best = sum / n; }
  }
  return best;
}

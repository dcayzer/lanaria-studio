// soft-fringe.ts: no pale outline round a flat motif that the picture does
// not draw.
//
// A flat picture's shapes have a soft edge a few pixels wide where the
// shape's colour fades into the background. A stitch that straddles that
// edge averages to an in-between colour (pale yellow between a yellow duck
// and the white ground), and several steps can give that colour a thread of
// its own, so the motif came out ringed in a pale outline the picture does
// not have, reading as grey on the chart (Delaney, 29 Dec 2026: a yellow
// duck ringed in Bright Yellow 551, 218 stitches).
//
// A stitch is given back to the shape or the background beside it (whichever
// covers more of it in the picture) only when all of these hold:
//  - its thread lies mostly along the background's edge (a ring, not a part
//    of the motif with an inside of its own), and the picture, its soft
//    edges decided, has hardly any of that colour (a stripe or border drawn
//    in it is a part of the design);
//  - it touches both the background and another of the motif's colours, and
//    its thread is a blend of those two (between them, not darker, lighter
//    or of another hue: a drawn outline is none of those);
//  - in the picture the stitch is the two sides and the ramp between them,
//    with no band of one in-between colour: the colour exists only because
//    the stitch averages two sides. A drawn line or a pale part of the
//    motif is a band of its own colour in the picture and stays;
//  - no other step placed it on purpose for a reason this test cannot see
//    (eyes).

import { unblendSoftEdges } from "./soft-edges.ts";

type Rgb = [number, number, number];

function lab(r: number, g: number, b: number): Rgb {
  const f = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
}

/** Share of a thread's stitches that must lie along the background for it to
 *  be treated as a ring round the motif. */
const RING_SHARE = 0.6;
/** Most of a stitch's picture area that may be one in-between colour (a
 *  band the picture draws) for the stitch to count as an averaged edge. */
const BAND_SHARE_MAX = 0.15;
/** Share of a thread's stitches' area that the picture must show in that
 *  colour (soft edges decided) for the thread to be a part of the design. */
const REAL_SHARE_MIN = 0.25;
/** The two sides must differ at least this much (CIELAB) for a blend to be
 *  told from a shade. */
const MIN_SIDE_GAP = 15;

export interface FringeReport { threads: number[]; toShape: number; toGround: number; stitches: number }

/** How far off the straight line from the ground to the other side (in the
 *  picture's own RGB, where a stitch's colour is the average of its pixels)
 *  a colour may lie and still be a blend of the two: a thread is the nearest
 *  one to the blend, not the blend itself. */
const maxOffFor = (gap: number) => Math.max(18, 0.12 * gap);

/** Is thread `t` a blend of the ground `g` and side `a`: on the line between
 *  them in RGB, clearly inside it, and no darker or lighter than both. A
 *  deeper shade of the side (a gold shadow on a yellow body) is not. */
function isBlend(t: Rgb, g: Rgb, a: Rgb, tl: Rgb, gl: Rgb, al: Rgb): boolean {
  if (Math.hypot(al[0] - gl[0], al[1] - gl[1], al[2] - gl[2]) < MIN_SIDE_GAP) return false;
  if (tl[0] < Math.min(gl[0], al[0]) - 3 || tl[0] > Math.max(gl[0], al[0]) + 3) return false;
  const d0 = a[0] - g[0], d1 = a[1] - g[1], d2 = a[2] - g[2];
  const dd = d0 * d0 + d1 * d1 + d2 * d2;
  const s = ((t[0] - g[0]) * d0 + (t[1] - g[1]) * d1 + (t[2] - g[2]) * d2) / dd;
  if (s < 0.1 || s > 0.85) return false;
  const r0 = t[0] - g[0] - s * d0, r1 = t[1] - g[1] - s * d1, r2 = t[2] - g[2] - s * d2;
  return Math.sqrt(r0 * r0 + r1 * r1 + r2 * r2) <= maxOffFor(Math.sqrt(dd));
}

export function clearSoftFringe(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, W: number, H: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: (Rgb | null)[],
  ground: number,
  usage: Record<string, number>,
  keep: Uint8Array,
): FringeReport {
  const report: FringeReport = { threads: [], toShape: 0, toGround: 0, stitches: 0 };
  if (!paletteRgb[ground]) return report;
  const N = W * H;
  const labs = paletteRgb.map((c) => (c ? lab(c[0], c[1], c[2]) : null));

  // Threads that lie mostly along the background: within two stitches of it.
  const nearGround = (c: number, r: number) => {
    const cx = c % W, cy = (c / W) | 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (!dx && !dy) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if (grid[y * W + x] === ground) return true;
    }
    return false;
  };
  const all = new Map<number, number>(), along = new Map<number, number>();
  for (let c = 0; c < N; c++) {
    const v = grid[c];
    if (v === ground || !labs[v]) continue;
    all.set(v, (all.get(v) ?? 0) + 1);
    if (nearGround(c, 2)) along.set(v, (along.get(v) ?? 0) + 1);
  }
  const ring = new Set<number>();
  for (const [v, n] of all) {
    if (n < 3 || (along.get(v) ?? 0) < n * RING_SHARE) continue;
    // A ring thread is a blend of the ground and some colour of the motif.
    let blend = false;
    for (const [a] of all) if (a !== v && labs[a] && isBlend(paletteRgb[v]!, paletteRgb[ground]!, paletteRgb[a]!, labs[v]!, labs[ground]!, labs[a]!)) { blend = true; break; }
    if (blend) ring.add(v);
  }
  if (!ring.size) return report;

  // A ring thread whose colour the picture really has (a stripe, a border, a
  // pale band) is a part of the design, not an edge: with the picture's soft
  // edges decided, count the pixels nearest to each thread. An edge colour
  // all but vanishes; a drawn colour covers much of its stitches.
  {
    const rgb = unblendSoftEdges(src instanceof Uint8Array ? src : Uint8Array.from(src), srcW, srcH);
    const threads = [...all.keys(), ground].filter((v) => labs[v]);
    const cache = new Map<number, number>();
    const real = new Map<number, number>();
    for (let p = 0; p < srcW * srcH; p++) {
      const r = rgb[p * 3], g = rgb[p * 3 + 1], b = rgb[p * 3 + 2];
      const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
      let t = cache.get(key);
      if (t === undefined) {
        const l = lab(r, g, b);
        let best = -1, bd = Infinity;
        for (const i of threads) {
          const m = labs[i]!;
          const d = (l[0] - m[0]) ** 2 + (l[1] - m[1]) ** 2 + (l[2] - m[2]) ** 2;
          if (d < bd) { bd = d; best = i; }
        }
        t = best;
        cache.set(key, t);
      }
      if (ring.has(t)) real.set(t, (real.get(t) ?? 0) + 1);
    }
    const perStitch = (srcW / rw) * (srcH / rh);
    for (const v of [...ring]) if ((real.get(v) ?? 0) >= (all.get(v) ?? 0) * perStitch * REAL_SHARE_MIN) ring.delete(v);
    if (!ring.size) return report;
  }

  // How the picture covers a stitch, read against one side `a`: each pixel
  // placed along the line from the ground to `a` (0 ground, 1 `a`), or off
  // it (another colour). A soft edge is a ramp, its in-between pixels spread
  // along the line; a line the picture draws is a band of one colour, its
  // pixels bunched at one place on it.
  const sx = srcW / rw, sy = srcH / rh;
  const readCell = (c: number, a: number) => {
    const out = { ground: 0, side: 0, other: 0, band: 0, n: 0 };
    const gx = (c % W) - ox, gy = ((c / W) | 0) - oy;
    if (gx < 0 || gy < 0 || gx >= rw || gy >= rh) return out;
    const G = paletteRgb[ground]!, A = paletteRgb[a]!;
    const d0 = A[0] - G[0], d1 = A[1] - G[1], d2 = A[2] - G[2];
    const dd = d0 * d0 + d1 * d1 + d2 * d2;
    const maxOff = maxOffFor(Math.sqrt(dd));
    const bins = new Array(10).fill(0);
    const x0 = Math.floor(gx * sx), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * sx));
    const y0 = Math.floor(gy * sy), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * sy));
    for (let y = y0; y < Math.min(y1, srcH); y++) for (let x = x0; x < Math.min(x1, srcW); x++) {
      const p = (y * srcW + x) * 3;
      const q0 = src[p] - G[0], q1 = src[p + 1] - G[1], q2 = src[p + 2] - G[2];
      out.n++;
      const t = Math.min(1, Math.max(0, (q0 * d0 + q1 * d1 + q2 * d2) / dd));
      const r0 = q0 - t * d0, r1 = q1 - t * d1, r2 = q2 - t * d2;
      // Pixels near either side count as that side even off the line a
      // little (a shade of the motif, a speck of grain).
      if (r0 * r0 + r1 * r1 + r2 * r2 > maxOff * maxOff * 4) { out.other++; continue; }
      if (t < 0.5) out.ground++; else out.side++;
      if (t > 0.1 && t < 0.9) bins[Math.min(9, Math.floor(t * 10))]++;
    }
    out.band = Math.max(...bins);
    return out;
  };

  // Two passes, so a fringe two stitches deep is cleared from the outside in.
  const touched = new Set<number>();
  for (let pass = 0; pass < 2; pass++) {
    const moves: [number, number][] = [];
    for (let c = 0; c < N; c++) {
      const v = grid[c];
      if (!ring.has(v) || keep[c]) continue;
      const cx = c % W, cy = (c / W) | 0;
      let touchesGround = false;
      const beside = new Map<number, number>();
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const u = grid[y * W + x];
        if (u === ground) touchesGround = true;
        else if (u !== v && labs[u]) beside.set(u, (beside.get(u) ?? 0) + 1);
      }
      if (!touchesGround || !beside.size) continue;
      // The motif colours beside it of which this thread is a blend with the ground.
      const sides = [...beside.keys()].filter((a) => isBlend(paletteRgb[v]!, paletteRgb[ground]!, paletteRgb[a]!, labs[v]!, labs[ground]!, labs[a]!));
      if (!sides.length) continue;
      // The side that, with the ground, makes up most of the stitch.
      let best: ReturnType<typeof readCell> | null = null, side = -1;
      for (const a of sides) {
        const r = readCell(c, a);
        if (!best || r.ground + r.side > best.ground + best.side) { best = r; side = a; }
      }
      if (!best || !best.n) continue;
      // Something else is there (an eye, a beak, a drawn line of another
      // colour), or the picture has a band of the in-between colour itself.
      if (best.other > best.n * 0.5 || best.band > best.n * BAND_SHARE_MAX) continue;
      const to = best.side > best.ground ? side : ground;
      moves.push([c, to]);
    }
    if (!moves.length) break;
    for (const [c, to] of moves) {
      const from = grid[c];
      grid[c] = to;
      usage[String(from)] = Math.max(0, (usage[String(from)] ?? 0) - 1);
      usage[String(to)] = (usage[String(to)] ?? 0) + 1;
      touched.add(from);
      if (to === ground) report.toGround++; else report.toShape++;
    }
  }
  report.threads = [...touched];
  report.stitches = report.toGround + report.toShape;
  return report;
}

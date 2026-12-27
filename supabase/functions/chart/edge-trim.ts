// edge-trim.ts: the chart's shapes trimmed back to the picture's own size.
//
// Several earlier steps give a stitch to any shape that touches it (so that
// a stroke thinner than a stitch is not lost), and together they grew every
// shape by up to a stitch all round: stems ran into leaves, the gap between
// two bells closed and a motif read as a blob (Delaney, 27 Dec 2026). This
// runs last, looks at the whole picture again, and gives a shape's edge
// stitch back to the background where the picture there is mostly
// background, unless that stitch carries something thin.
//
// A stitch is returned to the background only when all of these hold:
//  - under a third of its picture area is its own colour, and at least half
//    is background (judged on the picture with its soft edges decided, so a
//    blended edge pixel counts for the nearer side: soft-edges.ts);
//  - the picture's patch of that colour there belongs to something at least
//    a stitch wide (the edge of a body), not a stroke thinner than a stitch:
//    those are the lines the earlier steps exist to keep;
//  - it touches the background, and taking it away does not break its
//    shape in two (outlines and stems stay whole);
//  - no other step placed it on purpose (mirrored and evened shapes, drawn
//    lines, copied parts, lettering, eyes).

import { unblendSoftEdges } from "./soft-edges.ts";

type Rgb = [number, number, number];

function lab(r: number, g: number, b: number): Rgb {
  const f = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
}

export interface TrimReport { trimmed: number; passes: number }

export function trimToPicture(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, W: number, H: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: (Rgb | null)[],
  ground: number,
  usage: Record<string, number>,
  keep: Uint8Array,
): TrimReport {
  const report: TrimReport = { trimmed: 0, passes: 0 };
  const P = srcW * srcH;
  const sx = srcW / rw, sy = srcH / rh, stitch = Math.min(sx, sy);
  const rgb = unblendSoftEdges(src instanceof Uint8Array ? src : Uint8Array.from(src), srcW, srcH);

  // Each picture pixel as the nearest thread on the chart.
  const threads = paletteRgb.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  const labs = paletteRgb.map((c) => (c ? lab(c[0], c[1], c[2]) : null));
  const cache = new Map<number, number>();
  const label = new Int16Array(P);
  for (let p = 0; p < P; p++) {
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
    label[p] = t;
  }

  // How wide the patch of its own colour is through each pixel: the shorter
  // of the runs across and down.
  const width = new Uint16Array(P);
  {
    const vr = new Uint16Array(P);
    for (let y = 0; y < srcH; y++) {
      let s = 0;
      for (let x = 1; x <= srcW; x++) {
        if (x === srcW || label[y * srcW + x] !== label[y * srcW + s]) { for (let k = s; k < x; k++) width[y * srcW + k] = Math.min(65535, x - s); s = x; }
      }
    }
    for (let x = 0; x < srcW; x++) {
      let s = 0;
      for (let y = 1; y <= srcH; y++) {
        if (y === srcH || label[y * srcW + x] !== label[s * srcW + x]) { for (let k = s; k < y; k++) vr[k * srcW + x] = Math.min(65535, y - s); s = y; }
      }
    }
    for (let p = 0; p < P; p++) if (vr[p] < width[p]) width[p] = vr[p];
  }

  // A stitch's picture area, as the engine reads it.
  const area = (c: number) => {
    const gx = (c % W) - ox, gy = Math.floor(c / W) - oy;
    if (gx < 0 || gy < 0 || gx >= rw || gy >= rh) return null;
    return { x0: Math.floor(gx * sx), x1: Math.max(Math.floor(gx * sx) + 1, Math.floor((gx + 1) * sx)), y0: Math.floor(gy * sy), y1: Math.max(Math.floor(gy * sy) + 1, Math.floor((gy + 1) * sy)) };
  };
  // Own share, ground share, and whether its own colour there is a body
  // (at least a stitch wide) rather than a thin stroke.
  const look = (c: number, colour: number) => {
    const a = area(c);
    if (!a) return null;
    let n = 0, own = 0, grd = 0;
    const widths: number[] = [];
    for (let y = a.y0; y < Math.min(a.y1, srcH); y++) for (let x = a.x0; x < Math.min(a.x1, srcW); x++) {
      const p = y * srcW + x;
      n++;
      if (label[p] === colour) { own++; widths.push(width[p]); }
      else if (label[p] === ground) grd++;
    }
    if (!n) return null;
    widths.sort((u, v) => u - v);
    const mid = widths.length ? widths[widths.length >> 1] : Infinity;
    return { own: own / n, ground: grd / n, body: mid >= stitch };
  };
  // A stroke thinner than a stitch close by: its stitches may sit beside
  // the picture's own pixels, so its neighbours keep theirs too.
  const thinNear = (c: number, colour: number) => {
    const cx = c % W, cy = Math.floor(c / W);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const l = look(y * W + x, colour);
      if (l && l.own > 0 && !l.body) return true;
    }
    return false;
  };
  const RING: [number, number][] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  // Taking c away leaves its colour round it in one piece: the neighbours of
  // that colour, joined where they touch (side by side round the ring, and
  // two side neighbours through their shared corner), form one group.
  const simple = (c: number, colour: number) => {
    const cx = c % W, cy = Math.floor(c / W);
    const on = RING.map(([dx, dy]) => { const x = cx + dx, y = cy + dy; return x >= 0 && y >= 0 && x < W && y < H && grid[y * W + x] === colour; });
    const seen = new Array(8).fill(false);
    let groups = 0;
    for (let i = 0; i < 8; i++) {
      if (!on[i] || seen[i]) continue;
      groups++;
      const stack = [i];
      seen[i] = true;
      while (stack.length) {
        const k = stack.pop()!;
        const next = [(k + 1) % 8, (k + 7) % 8];
        if (k % 2 === 1) next.push((k + 2) % 8, (k + 6) % 8);
        for (const j of next) if (on[j] && !seen[j]) { seen[j] = true; stack.push(j); }
      }
    }
    return groups <= 1;
  };

  // A shape charted symmetrically stays symmetrical: its stitch and the
  // stitch mirroring it go together or not at all (a house's two walls).
  const partners = new Map<number, number[]>();
  {
    const seen = new Uint8Array(W * H);
    for (let start = 0; start < W * H; start++) {
      const colour = grid[start];
      if (seen[start] || colour === ground || !paletteRgb[colour]) continue;
      const cells = [start];
      seen[start] = 1;
      for (let k = 0; k < cells.length; k++) {
        const c = cells[k], cx = c % W, cy = Math.floor(c / W);
        for (const [dx, dy] of RING) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const n = y * W + x;
          if (!seen[n] && grid[n] === colour) { seen[n] = 1; cells.push(n); }
        }
      }
      if (cells.length < 8) continue;
      let x0 = W, x1 = -1, y0 = H, y1 = -1;
      for (const c of cells) { const x = c % W, y = Math.floor(c / W); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const flips: ((c: number) => number)[] = [
        (c) => Math.floor(c / W) * W + (x0 + x1 - (c % W)),
        (c) => (y0 + y1 - Math.floor(c / W)) * W + (c % W),
      ];
      for (const flip of flips) {
        let match = 0;
        for (const c of cells) if (grid[flip(c)] === colour) match++;
        if (match < 0.97 * cells.length) continue;
        for (const c of cells) {
          const m = flip(c);
          if (m === c) continue;
          const list = partners.get(c) ?? [];
          list.push(m);
          partners.set(c, list);
        }
      }
    }
  }

  for (let pass = 0; pass < 4; pass++) {
    report.passes++;
    const take: number[] = [];
    for (let c = 0; c < W * H; c++) {
      const colour = grid[c];
      if (colour === ground || keep[c] || !paletteRgb[colour]) continue;
      const cx = c % W, cy = Math.floor(c / W);
      let byGround = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= H || grid[y * W + x] === ground) { byGround = true; break; }
      }
      if (!byGround) continue;
      const l = look(c, colour);
      if (!l || l.own >= 1 / 3 || l.ground < 0.5) continue;
      if (l.own > 0 && !l.body) continue;
      if (thinNear(c, colour)) continue;
      if (!simple(c, colour)) continue;
      take.push(c);
    }
    // One at a time against the grid as it stands, so two neighbours never
    // both go when only one may; a stitch with a mirror partner goes only
    // with it.
    const wanted = new Set(take);
    let n = 0;
    for (const c of take) {
      const colour = grid[c];
      if (colour === ground || !simple(c, colour)) continue;
      const group = [c, ...(partners.get(c) ?? [])];
      if (!group.every((g) => g === c || (wanted.has(g) && grid[g] === colour))) continue;
      const done: number[] = [];
      let ok = true;
      for (const g of group) {
        if (grid[g] !== colour) continue;
        if (!simple(g, colour)) { ok = false; break; }
        grid[g] = ground;
        done.push(g);
      }
      if (!ok) { for (const g of done) grid[g] = colour; continue; }
      for (const g of done) {
        usage[String(colour)] = Math.max(0, (usage[String(colour)] ?? 0) - 1);
        usage[String(ground)] = (usage[String(ground)] ?? 0) + 1;
        n++;
      }
    }
    report.trimmed += n;
    if (!n) break;
  }
  return report;
}

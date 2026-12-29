// Thin lines charted one stitch wide (Delaney, 29 Dec 2026: a small cat's
// outline overwhelmed it, and its whiskers, single lines on the diagonal in
// the picture, came out in blocks of two and three stitches).
//
// A line narrower than a stitch in the picture often lands across two
// stitches, above all on a diagonal, and both are charted dark: a step of two
// by two where a needlepoint line steps one stitch at a time. So on a small
// flat motif whose lines are thinner than a stitch, the chart's line stitches
// are redrawn as a canvas designer would draw them:
//
//   - the stitches the thin lines took go back to the colour of the picture
//     either side of the line (the fill, not the line's dark);
//   - each line is drawn again along its own centre in the picture, one stitch
//     wide, stepping corner to corner on a diagonal;
//   - solid dark shapes (a pupil, a dark nose) are not lines and are left as
//     charted, as are eyes.
//
// Lines thick enough for a stitch, and pictures charted large, are untouched.

export type ThinReport = {
  applied: boolean;
  pxPerStitch: number;
  lineWidthPx?: number;
  lineStitches?: number;
  cleared?: number;
  drawn?: number;
};

const SMALL_PPS = 10;     // pixels a stitch from which a motif is small (as small-features.ts)
const DARK_Y = 60;        // luminance (0-255) below which a picture pixel is ink: line or shape dark
const THIN_MAX = 1.0;     // lines narrower than this many stitches are redrawn
const DARK_L = 35;        // CIELAB lightness below which a chart colour is an ink thread
const SOLID_SHARE = 0.15; // a stitch this much covered by a solid dark shape belongs to the shape
const PATH_PX = 2;        // a line's centre must cross a stitch by this many pixels to draw it
const LINE_MIN_STITCHES = 40; // the lines must run at least this far, in stitches, in all
const FILL_DE = 16;       // CIELAB: a picture pixel this close to a chart colour votes for it

type Lab = [number, number, number];
function labOf(r: number, g: number, b: number): Lab {
  const f1 = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = f1(r), G = f1(g), B = f1(b);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const hexLab = (hex: string): Lab => labOf(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));

// Running max / min of a 0/1 mask over a square of side 2r+1.
function morph(src: Uint8Array, W: number, H: number, r: number, max: boolean): Uint8Array {
  const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    // sliding count of ones over the window
    let n = 0;
    for (let x = 0; x <= Math.min(W - 1, r); x++) n += src[row + x];
    for (let x = 0; x < W; x++) {
      const len = Math.min(W - 1, x + r) - Math.max(0, x - r) + 1;
      tmp[row + x] = max ? (n > 0 ? 1 : 0) : (n === len ? 1 : 0);
      const add = x + r + 1, sub = x - r;
      if (add < W) n += src[row + add];
      if (sub >= 0) n -= src[row + sub];
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = 0; y <= Math.min(H - 1, r); y++) n += tmp[y * W + x];
    for (let y = 0; y < H; y++) {
      const len = Math.min(H - 1, y + r) - Math.max(0, y - r) + 1;
      out[y * W + x] = max ? (n > 0 ? 1 : 0) : (n === len ? 1 : 0);
      const add = y + r + 1, sub = y - r;
      if (add < H) n += tmp[add * W + x];
      if (sub >= 0) n -= tmp[sub * W + x];
    }
  }
  return out;
}

export function thinChartedLines(
  src: Uint8Array, srcW: number, srcH: number,
  grid: Uint16Array, gridW: number, gridH: number,
  rw: number, rh: number, ox: number, oy: number,
  palette: Array<{ hex: string; id?: string } | null | undefined>,
  usage: Record<string, number>,
  keep?: Uint8Array,
  placed?: Uint8Array,
): ThinReport {
  const sxs = srcW / rw, sys = srcH / rh, pps = Math.min(sxs, sys);
  const report: ThinReport = { applied: false, pxPerStitch: Math.round(pps * 10) / 10 };
  if (pps < SMALL_PPS) return report;

  // Dark in the picture: lines and solid dark shapes.
  const N = srcW * srcH;
  const dark = new Uint8Array(N);
  let darkN = 0;
  for (let i = 0; i < N; i++) {
    if (0.299 * src[i * 3] + 0.587 * src[i * 3 + 1] + 0.114 * src[i * 3 + 2] < DARK_Y) { dark[i] = 1; darkN++; }
  }
  if (!darkN) return report;

  // Line width: the commonest run of dark across a row or a column.
  const runs: number[] = [];
  for (let y = 0; y < srcH; y++) { let n = 0; for (let x = 0; x <= srcW; x++) { if (x < srcW && dark[y * srcW + x]) n++; else if (n) { runs.push(n); n = 0; } } }
  for (let x = 0; x < srcW; x++) { let n = 0; for (let y = 0; y <= srcH; y++) { if (y < srcH && dark[y * srcW + x]) n++; else if (n) { runs.push(n); n = 0; } } }
  runs.sort((a, b) => a - b);
  const w = Math.max(1, runs[Math.floor(runs.length * 0.4)] ?? 1);
  report.lineWidthPx = w;
  if (w >= THIN_MAX * pps) return report;

  // Solid dark shapes: what an opening wider than the line leaves. Lines: the
  // rest of the dark.
  const rO = Math.ceil(w / 2) + 1;
  const solid = morph(morph(dark, srcW, srcH, rO, false), srcW, srcH, rO, true);
  const solidNear = morph(solid, srcW, srcH, 2, true);
  const line = new Uint8Array(N);
  let lx0 = srcW, lx1 = -1, ly0 = srcH, ly1 = -1;
  for (let i = 0; i < N; i++) if (dark[i] && !solidNear[i]) {
    line[i] = 1;
    const x = i % srcW, y = (i / srcW) | 0;
    if (x < lx0) lx0 = x; if (x > lx1) lx1 = x; if (y < ly0) ly0 = y; if (y > ly1) ly1 = y;
  }
  if (lx1 < 0) return report;
  report.applied = true;

  // The line's ink: the darkest colour on the chart (not the background).
  const labs = palette.map((p) => (p && /^#[0-9a-f]{6}$/i.test(p.hex) ? hexLab(p.hex) : null));
  const isDark = labs.map((l, i) => !!l && palette[i]?.id !== "BG" && l[0] < DARK_L);
  let ink = -1;
  for (let i = 0; i < labs.length; i++) {
    if (!isDark[i] || !(usage[String(i)] > 0)) continue;
    if (ink < 0 || labs[i]![0] < labs[ink]![0]) ink = i;
  }
  if (ink < 0) { report.applied = false; return report; }

  // Per stitch: how much solid shape, line and line centre its part of the
  // picture holds.
  const skel = line.slice();
  zhangSuen(skel, srcW, srcH, lx0, lx1, ly0, ly1);
  const cellOf = (x: number, y: number) => {
    const gx = Math.min(rw - 1, Math.floor(x / sxs)), gy = Math.min(rh - 1, Math.floor(y / sys));
    return (oy + gy) * gridW + ox + gx;
  };
  const G = gridW * gridH;
  const solidCount = new Float64Array(G), lineCount = new Float64Array(G), skelCount = new Float64Array(G), area = new Float64Array(G);
  for (let y = 0; y < srcH; y++) for (let x = 0; x < srcW; x++) {
    const c = cellOf(x, y);
    if (c < 0 || c >= G) continue;
    const i = y * srcW + x;
    area[c]++;
    if (solid[i]) solidCount[c]++;
    if (line[i]) lineCount[c]++;
    if (skel[i]) skelCount[c]++;
  }
  const isShape = (c: number) => solidCount[c] >= area[c] * SOLID_SHARE;

  // The line's path on the grid: each line's centre in the picture, traced
  // end to end and drawn stitch to stitch as a straight run between points
  // a stitch apart, so a diagonal steps corner to corner, one stitch wide.
  const path = new Uint8Array(G);
  const lines = traceSkeleton(skel, srcW, srcH, lx0, lx1, ly0, ly1, Math.max(w, 0.5 * pps));
  let runPx = 0;
  for (const run of lines) runPx += run.length;
  report.lineStitches = Math.round(runPx / pps);
  // Only a picture drawn in lines: a dark eye or a few dark marks are not.
  if (runPx < LINE_MIN_STITCHES * pps) { report.applied = false; return report; }
  for (const run of lines) {
    const step = Math.max(1, Math.round(0.8 * pps));
    const pts: number[] = [];
    for (let k = 0; k < run.length; k += step) pts.push(run[k]);
    if (pts[pts.length - 1] !== run[run.length - 1]) pts.push(run[run.length - 1]);
    const cellXY = (i: number): [number, number] => [Math.min(rw - 1, Math.floor((i % srcW) / sxs)), Math.min(rh - 1, Math.floor(((i / srcW) | 0) / sys))];
    let [px, py] = cellXY(pts[0]);
    const mark = (x: number, y: number) => {
      const c = (oy + y) * gridW + ox + x;
      if (c >= 0 && c < G && !isShape(c)) path[c] = 1;
    };
    mark(px, py);
    for (let k = 1; k < pts.length; k++) {
      const [qx, qy] = cellXY(pts[k]);
      // Bresenham, eight-connected
      let x = px, y = py;
      const dx = Math.abs(qx - x), dy = -Math.abs(qy - y), sx = x < qx ? 1 : -1, sy = y < qy ? 1 : -1;
      let err = dx + dy;
      while (x !== qx || y !== qy) {
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x += sx; }
        if (e2 <= dx) { err += dx; y += sy; }
        mark(x, y);
      }
      px = qx; py = qy;
    }
  }
  stairs(path, gridW, gridH);

  // Stitches the thin lines took, off the path: back to the picture's own
  // colour there, leaving the line out (each pixel that is not line votes for
  // the chart colour it matches).
  const clear: number[] = [];
  for (let c = 0; c < G; c++) {
    if (path[c] || keep?.[c] || isShape(c) || !isDark[grid[c]]) continue;
    if (lineCount[c] > 0) clear.push(c);
  }
  const fillLabs = labs.map((l, i) => (l && !isDark[i] ? l : null));
  // The background is matched first, so a gap in a line on the ground is
  // ground, not a near-white thread of its own.
  const bgIdx = palette.findIndex((p) => p?.id === "BG");
  const votes = new Map<number, Map<number, number>>();
  for (const c of clear) votes.set(c, new Map());
  const memo = new Map<number, number>();
  for (let y = 0; y < srcH; y++) for (let x = 0; x < srcW; x++) {
    const c = cellOf(x, y);
    const v = votes.get(c);
    if (!v) continue;
    const i = y * srcW + x;
    if (dark[i]) continue;
    const key = ((src[i * 3] >> 2) << 12) | ((src[i * 3 + 1] >> 2) << 6) | (src[i * 3 + 2] >> 2);
    let best = memo.get(key);
    if (best === undefined) {
      const L = labOf(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]);
      let bd = FILL_DE; best = -1;
      const bgL = bgIdx >= 0 ? fillLabs[bgIdx] : null;
      if (bgL && Math.hypot(L[0] - bgL[0], L[1] - bgL[1], L[2] - bgL[2]) < FILL_DE) best = bgIdx;
      else for (let k = 0; k < fillLabs.length; k++) {
        const f = fillLabs[k];
        if (!f) continue;
        const d = Math.hypot(L[0] - f[0], L[1] - f[1], L[2] - f[2]);
        if (d < bd) { bd = d; best = k; }
      }
      memo.set(key, best);
    }
    if (best >= 0) v.set(best, (v.get(best) ?? 0) + 1);
  }
  const set = (c: number, to: number) => {
    const from = grid[c];
    if (from === to) return;
    usage[String(from)] = Math.max(0, (usage[String(from)] ?? 0) - 1);
    usage[String(to)] = (usage[String(to)] ?? 0) + 1;
    grid[c] = to;
  };
  const left: number[] = [];
  let cleared = 0;
  for (const c of clear) {
    let to = -1, best = 0;
    for (const [k, n] of votes.get(c)!) if (n > best) { best = n; to = k; }
    if (to < 0) { left.push(c); continue; }
    set(c, to); cleared++;
  }
  // A stitch with no fill of its own to show takes the colour beside it.
  for (const c of left) {
    const x = c % gridW, y = (c / gridW) | 0;
    const tally = new Map<number, number>();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Yy = y + dy;
      if ((!dx && !dy) || X < 0 || Yy < 0 || X >= gridW || Yy >= gridH) continue;
      const v = grid[Yy * gridW + X];
      if (isDark[v]) continue;
      tally.set(v, (tally.get(v) ?? 0) + (dx && dy ? 1 : 2));
    }
    let to = -1, best = 0;
    for (const [k, n] of tally) if (n > best) { best = n; to = k; }
    if (to >= 0) { set(c, to); cleared++; }
  }
  report.cleared = cleared;

  // The lines drawn again, one stitch wide, and kept by later tidying.
  let drawn = 0;
  for (let c = 0; c < G; c++) {
    if (!path[c] || keep?.[c]) continue;
    if (grid[c] !== ink) { set(c, ink); drawn++; }
    if (placed) placed[c] = 1;
  }
  report.drawn = drawn;
  return report;
}

// Zhang-Suen thinning of a binary mask in place, within a box.
function zhangSuen(m: Uint8Array, W: number, H: number, x0: number, x1: number, y0: number, y1: number) {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : m[y * W + x]);
  for (let changed = true, pass = 0; changed && pass < 200; pass++) {
    changed = false;
    for (const step of [0, 1]) {
      const remove: number[] = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        if (!m[i]) continue;
        const p = [at(x, y - 1), at(x + 1, y - 1), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1), at(x - 1, y), at(x - 1, y - 1)];
        const B = p[0] + p[1] + p[2] + p[3] + p[4] + p[5] + p[6] + p[7];
        if (B < 2 || B > 6) continue;
        let A = 0;
        for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) A++;
        if (A !== 1) continue;
        if (step === 0 ? (p[0] * p[2] * p[4] || p[2] * p[4] * p[6]) : (p[0] * p[2] * p[6] || p[0] * p[4] * p[6])) continue;
        remove.push(i);
      }
      for (const i of remove) m[i] = 0;
      if (remove.length) changed = true;
    }
  }
}

// A corner on a one-stitch staircase (its two neighbours side by side to it,
// and touching each other corner to corner) is not needed for the line.
function stairs(m: Uint8Array, W: number, H: number) {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : m[y * W + x]);
  const ring = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!m[y * W + x]) continue;
    const n8 = ring.filter(([dx, dy]) => at(x + dx, y + dy));
    if (n8.length !== 2) continue;
    const [a, b] = n8;
    const orth = (d: number[]) => d[0] === 0 || d[1] === 0;
    if (orth(a) && orth(b) && Math.abs(a[0] - b[0]) === 1 && Math.abs(a[1] - b[1]) === 1) m[y * W + x] = 0;
  }
}

// The centre lines of a thinned mask as runs of pixels, end to end: from each
// end or join to the next, and round each closed loop. A short spur from a
// join (a bump on the line, not a line of its own) is left out.
function traceSkeleton(m: Uint8Array, W: number, H: number, x0: number, x1: number, y0: number, y1: number, minSpur: number): number[][] {
  const nb = (i: number): number[] => {
    const x = i % W, y = (i / W) | 0, out: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      if (m[Y * W + X]) out.push(Y * W + X);
    }
    return out;
  };
  const crossings = (i: number): number => {
    const x = i % W, y = (i / W) | 0;
    const at = (X: number, Y: number) => (X < 0 || Y < 0 || X >= W || Y >= H ? 0 : m[Y * W + X]);
    const p = [at(x, y - 1), at(x + 1, y - 1), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1), at(x - 1, y), at(x - 1, y - 1)];
    let A = 0;
    for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) A++;
    return A;
  };
  const seen = new Set<number>();
  const runs: number[][] = [];
  const nodes: number[] = [];
  const isNode = new Set<number>();
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x;
    if (m[i] && crossings(i) !== 2) { nodes.push(i); isNode.add(i); }
  }
  const adj = (a: number, b: number) => Math.abs((a % W) - (b % W)) <= 1 && Math.abs(((a / W) | 0) - ((b / W) | 0)) <= 1;
  const walk = (start: number, next: number): number[] => {
    const run = [start], inRun = new Set<number>([start]);
    let prev = start, cur = next;
    while (true) {
      run.push(cur); inRun.add(cur);
      if (isNode.has(cur)) break;
      seen.add(cur);
      const cand = nb(cur).filter((j) => j !== prev && (!inRun.has(j) || (j === start && run.length > 3)));
      if (!cand.length) break;
      // Move on along the line: a node first, else a pixel not beside the
      // one just left (the corner of a staircase is passed over).
      const go = cand.find((j) => isNode.has(j)) ?? cand.find((j) => !adj(j, prev)) ?? cand[0];
      if (go === start) { run.push(go); break; }
      if (seen.has(go) && !isNode.has(go)) break;
      prev = cur; cur = go;
    }
    return run;
  };
  const edgeDone = new Set<string>();
  for (const s of nodes) {
    for (const n of nb(s)) {
      if (seen.has(n)) continue;
      if (isNode.has(n)) {
        const key = s < n ? `${s}-${n}` : `${n}-${s}`;
        if (edgeDone.has(key)) continue;
        edgeDone.add(key);
        runs.push([s, n]);
        continue;
      }
      const run = walk(s, n);
      const end = run[run.length - 1];
      // A short run with a loose end is a spur (or a speck), not a line.
      const loose = crossings(s) === 1 || (isNode.has(end) && crossings(end) === 1);
      if (!(loose && run.length < minSpur)) runs.push(run);
    }
  }
  // Closed loops with no end or join.
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x;
    if (!m[i] || seen.has(i) || isNode.has(i)) continue;
    seen.add(i);
    const n = nb(i);
    if (!n.length) continue;
    const run = walk(i, n[0]);
    if (run.length >= minSpur) runs.push(run);
  }
  return runs;
}

// Calm grounds: a scene's sky, water and fields charted as plain areas, not
// as stripes.
//
// A picture's sky often fades smoothly from one colour to another. Charted
// stitch by stitch, each stitch takes the thread nearest its patch of the
// fade, so the fade comes out as parallel bands of thread following the
// contour of the fade: stripes across the sky that the picture does not have
// ("bad WordArt from 2003", Delaney, 31 Dec 2026). A hand-painted canvas
// paints such an area as one calm colour, or two at most, and keeps the
// shading for the subjects.
//
// So, before a scene is charted, every large area of the picture that is
// calm (no edge, line or texture anywhere in it, only a slow fade) is painted
// in one colour, or in two when the fade is too wide for one and the shading
// asked for allows it, split once along the middle of the fade. Everything
// with an edge or texture in it (trees, animals, clouds with a drawn edge,
// stars) is left exactly as it is, and the stitches round them keep their
// own pixels except where those pixels are the calm area's colour.
//
// Only large areas change: a fade inside a subject (a round body shading from
// light to dark) is small and enclosed, and stays shaded.
import { rgbToLab } from "./colour-match.ts";

type Lab = [number, number, number];

/** Two neighbouring stitches this far apart (CIELAB) are not calm between them. */
const STEP = 3.2;
/** A stitch whose own pixels spread this much has texture or an edge in it. */
const GRAIN = 3.5;
/** An area must hold this share of the design's stitches... */
const MIN_SHARE = 0.03;
/** ...and run at least this many stitches each way. */
const MIN_SPAN = 10;
/** A fade narrower than this is already one colour to the eye. */
const FLAT = 6;
/** A fade wider than this gets two colours where the shading allows it. */
const WIDE = 24;
/** Around an area, a pixel this near the area's own colour there is part of it. */
const NEAR = 9;
/** How far (stitches) round an area its pixels are looked for. */
const REACH = 2;

export type Shading = "none" | "light" | "medium" | "heavy";

export interface CalmReport { areas: number; stitches: number; tones: number[]; ranges: number[] }

/**
 * Paints the calm areas of `rgb` (W x H, 3 bytes a pixel) in place, judged on
 * the stitch grid gridW x gridH. Heavy shading asks for fine gradients, so it
 * is left alone.
 */
export function calmGrounds(
  rgb: Uint8Array, W: number, H: number, gridW: number, gridH: number, shading: Shading,
): CalmReport {
  const report: CalmReport = { areas: 0, stitches: 0, tones: [], ranges: [] };
  if (shading === "heavy" || gridW < MIN_SPAN || gridH < MIN_SPAN) return report;
  const N = gridW * gridH;
  const x0 = (gx: number) => Math.floor((gx * W) / gridW), y0 = (gy: number) => Math.floor((gy * H) / gridH);

  // Each pixel's colour in CIELAB, and each stitch's mean and spread.
  const pl = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const [L, A, B] = rgbToLab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    pl[i * 3] = L; pl[i * 3 + 1] = A; pl[i * 3 + 2] = B;
  }
  const mean = new Float32Array(N * 3), spread = new Float32Array(N), white = new Uint8Array(N);
  for (let gy = 0; gy < gridH; gy++) for (let gx = 0; gx < gridW; gx++) {
    const c = gy * gridW + gx;
    let n = 0, s0 = 0, s1 = 0, s2 = 0, q = 0, wh = 0;
    for (let y = y0(gy); y < Math.max(y0(gy) + 1, y0(gy + 1)); y++) for (let x = x0(gx); x < Math.max(x0(gx) + 1, x0(gx + 1)); x++) {
      const i = (y * W + x) * 3;
      s0 += pl[i]; s1 += pl[i + 1]; s2 += pl[i + 2]; n++;
      if (rgb[i] > 247 && rgb[i + 1] > 247 && rgb[i + 2] > 247) wh++;
    }
    mean[c * 3] = s0 / n; mean[c * 3 + 1] = s1 / n; mean[c * 3 + 2] = s2 / n;
    for (let y = y0(gy); y < Math.max(y0(gy) + 1, y0(gy + 1)); y++) for (let x = x0(gx); x < Math.max(x0(gx) + 1, x0(gx + 1)); x++) {
      const i = (y * W + x) * 3;
      q += (pl[i] - mean[c * 3]) ** 2 + (pl[i + 1] - mean[c * 3 + 1]) ** 2 + (pl[i + 2] - mean[c * 3 + 2]) ** 2;
    }
    spread[c] = Math.sqrt(q / n);
    // Blank canvas (the margin round a shape, a stocking's cuff) is not a
    // part of the picture.
    white[c] = wh > n * 0.9 ? 1 : 0;
  }
  const gap = (a: number, b: number) => Math.hypot(mean[a * 3] - mean[b * 3], mean[a * 3 + 1] - mean[b * 3 + 1], mean[a * 3 + 2] - mean[b * 3 + 2]);
  const design = N - white.reduce((s, v) => s + v, 0);

  // Calm stitches: no texture of their own and no edge to any neighbour.
  const calm = new Uint8Array(N);
  for (let gy = 0; gy < gridH; gy++) for (let gx = 0; gx < gridW; gx++) {
    const c = gy * gridW + gx;
    if (white[c] || spread[c] > GRAIN) continue;
    let ok = true;
    for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = gx + u, y = gy + v;
      if (x < 0 || y < 0 || x >= gridW || y >= gridH) continue;
      const d = y * gridW + x;
      if (!white[d] && gap(c, d) > STEP) { ok = false; break; }
    }
    if (ok) calm[c] = 1;
  }

  // Areas: calm stitches joined to calm neighbours.
  const area = new Int32Array(N).fill(-1);
  const seen = new Uint8Array(N);
  const tone = new Float32Array(N * 3);
  let next = 0;
  for (let s = 0; s < N; s++) {
    if (!calm[s] || seen[s]) continue;
    const cells = [s]; area[s] = next; seen[s] = 1;
    let minX = gridW, maxX = 0, minY = gridH, maxY = 0;
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k], gx = c % gridW, gy = (c / gridW) | 0;
      minX = Math.min(minX, gx); maxX = Math.max(maxX, gx); minY = Math.min(minY, gy); maxY = Math.max(maxY, gy);
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = gx + u, y = gy + v;
        if (x < 0 || y < 0 || x >= gridW || y >= gridH) continue;
        const d = y * gridW + x;
        if (calm[d] && !seen[d] && gap(c, d) <= STEP) { area[d] = next; seen[d] = 1; cells.push(d); }
      }
    }
    const big = cells.length >= MIN_SHARE * design && maxX - minX + 1 >= MIN_SPAN && maxY - minY + 1 >= MIN_SPAN;
    if (!big) { for (const c of cells) area[c] = -2; next++; continue; }

    // How wide the fade is: the spread between its lightest and darkest
    // tenths, along the line through its colours.
    const col = cells.map((c) => [mean[c * 3], mean[c * 3 + 1], mean[c * 3 + 2]] as Lab);
    const m: Lab = [0, 0, 0];
    for (const v of col) for (let k = 0; k < 3; k++) m[k] += v[k] / col.length;
    // Direction of the fade: the axis the colours spread along most.
    let dir: Lab = [1, 0, 0];
    for (let it = 0; it < 6; it++) {
      const nd: Lab = [0, 0, 0];
      for (const v of col) {
        const p = (v[0] - m[0]) * dir[0] + (v[1] - m[1]) * dir[1] + (v[2] - m[2]) * dir[2];
        for (let k = 0; k < 3; k++) nd[k] += p * (v[k] - m[k]);
      }
      const len = Math.hypot(nd[0], nd[1], nd[2]) || 1;
      dir = [nd[0] / len, nd[1] / len, nd[2] / len];
    }
    const proj = col.map((v) => (v[0] - m[0]) * dir[0] + (v[1] - m[1]) * dir[1] + (v[2] - m[2]) * dir[2]);
    const sorted = [...proj].sort((a, b) => a - b);
    const q = (f: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))];
    const range = q(0.9) - q(0.1);
    if (range < FLAT) { for (const c of cells) area[c] = -2; next++; continue; }

    // One colour, or two split at the middle of the fade.
    const two = range > WIDE && shading === "medium";
    const mid = q(0.5);
    const avg = (pick: (p: number) => boolean): Lab => {
      const t: Lab = [0, 0, 0]; let n = 0;
      col.forEach((v, i) => { if (pick(proj[i])) { for (let k = 0; k < 3; k++) t[k] += v[k]; n++; } });
      return n ? [t[0] / n, t[1] / n, t[2] / n] : m;
    };
    // The middle half of each side, so the colour is the side's own and not
    // pulled by its far end or by the split.
    const lo = two ? avg((p) => p >= q(0.1) && p < mid) : avg((p) => p >= q(0.25) && p <= q(0.75));
    const hi = two ? avg((p) => p >= mid && p <= q(0.9)) : lo;
    // The split follows the fade's own contour, smoothed so it is one clean
    // line and not a wobble.
    const side = new Map<number, number>();
    if (two) {
      cells.forEach((c, i) => side.set(c, proj[i] >= mid ? 1 : 0));
      for (let pass = 0; pass < 3; pass++) {
        const flip: number[] = [];
        for (const c of cells) {
          const gx = c % gridW, gy = (c / gridW) | 0;
          let same = 0, all = 0;
          for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
            if (!u && !v) continue;
            const d = (gy + v) * gridW + gx + u;
            if (gx + u < 0 || gy + v < 0 || gx + u >= gridW || gy + v >= gridH || area[d] !== next) continue;
            all++; if (side.get(d) === side.get(c)) same++;
          }
          if (all >= 4 && same * 2 < all) flip.push(c);
        }
        for (const c of flip) side.set(c, 1 - side.get(c)!);
      }
    }
    for (const c of cells) {
      const t = side.get(c) === 1 ? hi : lo;
      tone[c * 3] = t[0]; tone[c * 3 + 1] = t[1]; tone[c * 3 + 2] = t[2];
    }
    report.areas++; report.stitches += cells.length; report.tones.push(two ? 2 : 1); report.ranges.push(Math.round(range));
    next++;
  }
  if (!report.areas) return report;

  // Each stitch near an area takes the nearest area stitch's place: its own
  // colour in the picture there, and the tone it is painted.
  const from = new Int32Array(N).fill(-1);
  let front: number[] = [];
  for (let c = 0; c < N; c++) if (area[c] >= 0) { from[c] = c; front.push(c); }
  for (let step = 0; step < REACH; step++) {
    const nf: number[] = [];
    for (const c of front) {
      const gx = c % gridW, gy = (c / gridW) | 0;
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = gx + u, y = gy + v;
        if (x < 0 || y < 0 || x >= gridW || y >= gridH) continue;
        const d = y * gridW + x;
        if (from[d] < 0 && !white[d] && area[d] !== -2) { from[d] = from[c]; nf.push(d); }
      }
    }
    front = nf;
  }

  // Paint: an area's stitches wholly; round them, only the pixels that are
  // the area's own colour, so a star, a branch or an outline keeps its own.
  const toRgb = labToRgb;
  for (let gy = 0; gy < gridH; gy++) for (let gx = 0; gx < gridW; gx++) {
    const c = gy * gridW + gx, f = from[c];
    if (f < 0) continue;
    const own: Lab = [mean[f * 3], mean[f * 3 + 1], mean[f * 3 + 2]];
    const t: Lab = [tone[f * 3], tone[f * 3 + 1], tone[f * 3 + 2]];
    const [r, g, b] = toRgb(t);
    const whole = area[c] >= 0;
    for (let y = y0(gy); y < Math.max(y0(gy) + 1, y0(gy + 1)); y++) for (let x = x0(gx); x < Math.max(x0(gx) + 1, x0(gx + 1)); x++) {
      const i = y * W + x;
      if (!whole && Math.hypot(pl[i * 3] - own[0], pl[i * 3 + 1] - own[1], pl[i * 3 + 2] - own[2]) > NEAR) continue;
      rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
    }
  }
  return report;
}

/** CIELAB (D65) to sRGB bytes. */
export function labToRgb([L, A, B]: Lab): [number, number, number] {
  const fy = (L + 16) / 116, fx = fy + A / 500, fz = fy - B / 200;
  const inv = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883;
  const lin = [
    3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
    -0.969266 * X + 1.8760108 * Y + 0.041556 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
  ];
  return lin.map((v) => {
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(c * 255)));
  }) as [number, number, number];
}

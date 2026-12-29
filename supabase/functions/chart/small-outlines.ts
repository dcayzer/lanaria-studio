// Outlines at a small size (Delaney, 28 Dec 2026: Graphic motifs on a small
// canvas were overwhelmed by their outlines).
//
// A line that is hairline-thin in the picture still takes a whole stitch on
// the canvas. On a 3 inch motif at 13 mesh (39 stitches) a rabbit's outline,
// about 1% of the picture's width, is charted two or three times too thick,
// and a leg two stitches wide with an outline down each side is all outline.
//
// So, when the lines would take too large a share of the motif, the picture
// is eased before it is charted, as a canvas designer would draw it small:
//
//   - a line between two colours goes: the colour change already shows the
//     edge, so each side's colour is carried to the middle of the line;
//   - a line drawn inside one colour (a leg against the body, a mouth) goes
//     too: a tone between line and colour came out as heavy bars of a new
//     thread and pulled the colour itself off (Delaney, 29 Dec 2026, a cat);
//   - the outline round the motif stays only where the motif's colour is
//     close to the background's (a cream rabbit on white needs it) and goes
//     where the motif stands out on its own;
//   - a small dark dot (an eye, a spot, a nostril) is never touched.
//
// Lines thick enough for a stitch, and pictures charted large enough that the
// lines take a modest share of the motif, are left exactly as they are.

export type EaseReport = {
  applied: boolean;
  pxPerStitch: number;
  lineWidthPx: number;
  share: number;
  erased?: number;
  keptOutline?: number;
  keptDots?: number;
};

const LINE_STEP = 25;        // a line pixel is this much darker (0-255 luminance) than what a closing leaves
const SMALL_PPS = 10;        // pixels a stitch from which a motif is small (as small-features.ts)
const THIN = 1.0;            // lines narrower than a stitch are "too thin for a stitch"
const SHARE_LIMIT = 0.35;    // ease only when one-stitch lines would take more than this share of the motif
const BG_NEAR = 8;           // CIELAB: a pixel this close to the background is background
const LOW_CONTRAST = 22;     // CIELAB: a fill this close to the background needs its outline
const OUTLINE_SOFTEN = 0.35; // a kept outline moves this far towards the fill beside it
const OUTLINE_CLEAR = 30;    // CIELAB: but stays at least this far from the background
const FEATURE_DARK = 90;     // luminance below which a solid shape is drawn in dark (a pupil)
const FEATURE_MAX = 3.5;     // a dark feature is at most this many stitches across

function lab(r: number, g: number, b: number): [number, number, number] {
  const f1 = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = f1(r), G = f1(g), B = f1(b);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dE = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Running max / min over a window of 2r+1, along rows then columns.
function morph(src: Uint8Array, W: number, H: number, r: number, max: boolean): Uint8Array {
  const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  const pick = max ? Math.max : Math.min;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let v = src[y * W + x];
      for (let d = Math.max(0, x - r); d <= Math.min(W - 1, x + r); d++) v = pick(v, src[y * W + d]);
      tmp[y * W + x] = v;
    }
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      let v = tmp[y * W + x];
      for (let d = Math.max(0, y - r); d <= Math.min(H - 1, y + r); d++) v = pick(v, tmp[d * W + x]);
      out[y * W + x] = v;
    }
  }
  return out;
}

// Sum over a (2r+1)^2 box, from an integral image.
function boxSums(src: Float64Array, W: number, H: number, r: number): Float64Array {
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { row += src[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; }
  }
  const out = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    out[y * W + x] = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
  }
  return out;
}

/**
 * Eases the picture's lines in place when they would overwhelm a small motif.
 * `rgb` is the picture (3 bytes a pixel, W x H); `stitchesAcross` is how many
 * stitches the picture's width becomes.
 */
export function easeSmallOutlines(rgb: Uint8Array, W: number, H: number, stitchesAcross: number): EaseReport {
  const N = W * H;
  const pps = W / Math.max(1, stitchesAcross);
  const report: EaseReport = { applied: false, pxPerStitch: Math.round(pps * 10) / 10, lineWidthPx: 0, share: 0 };
  // A small motif only: when a stitch covers fewer pixels than this, the chart
  // is large enough for its lines, and dense line work (a racket's strings)
  // came out ragged when eased.
  if (pps < SMALL_PPS) return report;

  // Background: the commonest colour round the edge.
  const edge = new Map<number, number>();
  const tallyAt = (i: number) => { const k = ((rgb[i * 3] >> 3) << 10) | ((rgb[i * 3 + 1] >> 3) << 5) | (rgb[i * 3 + 2] >> 3); edge.set(k, (edge.get(k) ?? 0) + 1); };
  for (let x = 0; x < W; x++) { tallyAt(x); tallyAt((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { tallyAt(y * W); tallyAt(y * W + W - 1); }
  const bk = [...edge].sort((a, b) => b[1] - a[1])[0][0];
  const bgLab = lab(((bk >> 10) & 31) * 8 + 4, ((bk >> 5) & 31) * 8 + 4, (bk & 31) * 8 + 4);

  // Lines: pixels well darker than a closing of the picture leaves, with the
  // closing just wide enough to remove a line too thin for a stitch.
  const r = Math.max(1, Math.round((THIN * pps) / 2));
  const Y = new Uint8Array(N);
  for (let i = 0; i < N; i++) Y[i] = Math.round(0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]);
  const closed = morph(morph(Y, W, H, r, true), W, H, r, false);
  const line = new Uint8Array(N);
  let linePx = 0;
  for (let i = 0; i < N; i++) if (closed[i] - Y[i] > LINE_STEP) { line[i] = 1; linePx++; }
  if (!linePx) return report;

  // Line width: the commonest run of line pixels across a row or a column.
  const runs: number[] = [];
  for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x <= W; x++) { if (x < W && line[y * W + x]) n++; else if (n) { runs.push(n); n = 0; } } }
  for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y <= H; y++) { if (y < H && line[y * W + x]) n++; else if (n) { runs.push(n); n = 0; } } }
  runs.sort((a, b) => a - b);
  const w = Math.max(1, runs[Math.floor(runs.length * 0.4)] ?? 1);
  report.lineWidthPx = w;

  // The motif: everything that is not background.
  const isBg = new Uint8Array(N);
  let motifPx = 0;
  for (let i = 0; i < N; i++) {
    if (dE(lab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]), bgLab) < BG_NEAR) isBg[i] = 1; else motifPx++;
  }
  if (!motifPx) return report;
  // Share of the motif's stitches the lines take once charted. A line takes
  // at least a stitch, and one most of a stitch wide often lands across two:
  // on average about its width plus half a stitch.
  const charted = Math.max(1, w / pps + 0.5);
  const share = (linePx / w) * pps * charted / motifPx;
  report.share = Math.round(share * 100) / 100;
  if (w >= THIN * pps || share <= SHARE_LIMIT) return report;
  report.applied = true;

  // Small dark dots (eyes, spots) are kept: line pieces that fit in about a
  // stitch and a half each way.
  const comp = new Int32Array(N).fill(-1);
  const keep = new Uint8Array(N);
  let keptDots = 0;
  const dotMax = Math.max(3, Math.round(1.5 * pps));
  for (let s = 0; s < N; s++) {
    if (!line[s] || comp[s] >= 0) continue;
    const cells = [s]; comp[s] = s;
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k], x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Yy = y + dy;
        if (X < 0 || Yy < 0 || X >= W || Yy >= H) continue;
        const j = Yy * W + X;
        if (line[j] && comp[j] < 0) { comp[j] = s; cells.push(j); }
      }
    }
    if (x1 - x0 < dotMax && y1 - y0 < dotMax) { for (const i of cells) keep[i] = 1; keptDots++; }
  }
  report.keptDots = keptDots;

  // A feature drawn in dark (a pupil, a dark nose) is bigger than a dot: the
  // lines round it (the rim of an eye) belong to it and are kept, so an eye
  // still reads as an eye.
  const dark = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (!line[i] && Y[i] < FEATURE_DARK) dark[i] = 1;
  const fseen = new Uint8Array(N), feature = new Uint8Array(N);
  let features = 0;
  for (let s0 = 0; s0 < N; s0++) {
    if (!dark[s0] || fseen[s0]) continue;
    const cells = [s0]; fseen[s0] = 1;
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k], x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Yy = y + dy;
        if (X < 0 || Yy < 0 || X >= W || Yy >= H) continue;
        const j = Yy * W + X;
        if (dark[j] && !fseen[j]) { fseen[j] = 1; cells.push(j); }
      }
    }
    const span = Math.max(x1 - x0, y1 - y0) + 1;
    if (span <= FEATURE_MAX * pps && cells.length >= 0.25 * pps * pps) { for (const i of cells) feature[i] = 1; features++; }
  }
  if (features) {
    const zone = morph(feature, W, H, Math.max(2, Math.round(0.6 * pps)), true);
    for (let i = 0; i < N; i++) if (line[i] && zone[i]) keep[i] = 1;
  }

  // What is right beside each line pixel. The pale fringe a line leaves on
  // either side (anti-aliasing) is not counted as a fill.
  const halo = morph(line, W, H, 2, true);
  const rb = w + 3;                  // background within a line's width: an outline round the motif
  const rf = w + 4;                  // the fills either side of the line
  const bgF = new Float64Array(N), lowF = new Float64Array(N), fillF = new Float64Array(N);
  const sR = new Float64Array(N), sG = new Float64Array(N), sB = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    if (line[i]) continue;
    if (isBg[i]) { bgF[i] = 1; continue; }
    if (halo[i]) continue;
    const L = lab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    if (dE(L, bgLab) < LOW_CONTRAST) lowF[i] = 1;
    fillF[i] = 1;
    sR[i] = rgb[i * 3]; sG[i] = rgb[i * 3 + 1]; sB[i] = rgb[i * 3 + 2];
  }
  const nBg = boxSums(bgF, W, H, rb), nLow = boxSums(lowF, W, H, rf), nFill = boxSums(fillF, W, H, rf);
  const SR = boxSums(sR, W, H, rf), SG = boxSums(sG, W, H, rf), SB = boxSums(sB, W, H, rf);

  // Decide each line pixel: keep (an outline needed, a dot, or the rim of a
  // dark feature), or erase (carried over from the colours either side).
  const erase = new Uint8Array(N);
  let keptOutline = 0, erased = 0;
  for (let i = 0; i < N; i++) {
    if (!line[i] || keep[i]) continue;
    const n = nFill[i];
    if (nBg[i] > 0) {
      // On the motif's edge: kept where the motif beside it is pale like the
      // background (or there is no fill beside it to tell), else erased.
      if (n === 0 || nLow[i] >= n * 0.4) {
        keep[i] = 1; keptOutline++;
        // A kept outline is drawn softer, part way to the fill beside it, as
        // long as it still stands clear of the background.
        if (n > 0) {
          const t = OUTLINE_SOFTEN;
          const r2 = Math.round(rgb[i * 3] * (1 - t) + (SR[i] / n) * t);
          const g2 = Math.round(rgb[i * 3 + 1] * (1 - t) + (SG[i] / n) * t);
          const b2 = Math.round(rgb[i * 3 + 2] * (1 - t) + (SB[i] / n) * t);
          if (dE(lab(r2, g2, b2), bgLab) >= OUTLINE_CLEAR) { rgb[i * 3] = r2; rgb[i * 3 + 1] = g2; rgb[i * 3 + 2] = b2; }
        }
        continue;
      }
      erase[i] = 1; erased++;
      continue;
    }
    erase[i] = 1; erased++;
  }

  // The pale fringe either side of an erased line goes with it, or it would
  // be charted as a faint outline of its own.
  const near = morph(erase, W, H, 2, true);
  for (let i = 0; i < N; i++) if (near[i] && halo[i] && !line[i] && !isBg[i]) { erase[i] = 1; line[i] = 1; }

  // Erased pixels take the colour of the nearest pixel that is not a line,
  // so each side's colour reaches the middle of the line.
  const from = new Int32Array(N).fill(-1);
  let q: number[] = [];
  for (let i = 0; i < N; i++) if (erase[i]) {
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Yy = y + dy;
      if (X < 0 || Yy < 0 || X >= W || Yy >= H) continue;
      const j = Yy * W + X;
      if (!line[j]) { from[i] = j; q.push(i); break; }
    }
  }
  while (q.length) {
    const next: number[] = [];
    for (const i of q) {
      const x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Yy = y + dy;
        if (X < 0 || Yy < 0 || X >= W || Yy >= H) continue;
        const j = Yy * W + X;
        if (erase[j] && from[j] < 0) { from[j] = from[i]; next.push(j); }
      }
    }
    q = next;
  }
  for (let i = 0; i < N; i++) if (erase[i] && from[i] >= 0) {
    const j = from[i];
    rgb[i * 3] = rgb[j * 3]; rgb[i * 3 + 1] = rgb[j * 3 + 1]; rgb[i * 3 + 2] = rgb[j * 3 + 2];
  }
  Object.assign(report, { erased, keptOutline });
  return report;
}

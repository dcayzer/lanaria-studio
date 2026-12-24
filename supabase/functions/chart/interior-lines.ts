// Interior line work (Delaney, 8 Dec 2026: a dog lost its ear and eye lines).
// Dark drawn lines inside a shape - an ear's edge, a leg's edge, a mouth - are
// often thinner than a stitch, so the colour vote lets the fill win and the
// line disappears. A stitch becomes line colour only when:
//  - a dark line crosses it, but it is not a solid dark area (that is charted
//    already);
//  - it is light fill with the same fill all round (so lettering and small
//    light details on a dark ground are left alone);
//  - the line continues through neighbouring stitches.
// The thread is the existing dark thread nearest the line's own colour.

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

export function traceInteriorLines(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, gridW: number, gridH: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: ([number, number, number] | null)[],
  // Stitches not to draw on: round shapes evened by mirror-parts.ts, so the
  // picture's uneven edge is not drawn back.
  locked?: Uint8Array,
  // Where each stitch's picture now comes from: a shape stood up straight by
  // mirror-parts.ts moved its stitches, and its lines are read from where
  // the stitches were.
  sourceOf?: Int32Array,
): number {
  const N = gridW * gridH;
  let frac = new Float32Array(N), sum = new Float32Array(N * 3);
  const sx = srcW / rw, sy = srcH / rh;
  for (let gy = 0; gy < rh; gy++) for (let gx = 0; gx < rw; gx++) {
    const x0 = Math.floor(gx * sx), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * sx));
    const y0 = Math.floor(gy * sy), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * sy));
    let dark = 0, all = 0;
    const c = (gy + oy) * gridW + gx + ox;
    for (let y = y0; y < y1 && y < srcH; y++) for (let x = x0; x < x1 && x < srcW; x++) {
      const o = (y * srcW + x) * 3;
      all++;
      if (lum(src[o], src[o + 1], src[o + 2]) < 55) { dark++; sum[c * 3] += src[o]; sum[c * 3 + 1] += src[o + 1]; sum[c * 3 + 2] += src[o + 2]; }
    }
    frac[c] = all ? dark / all : 0;
  }
  if (sourceOf) {
    const f2 = new Float32Array(N), s2 = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const j = sourceOf[i];
      f2[i] = frac[j];
      s2[i * 3] = sum[j * 3]; s2[i * 3 + 1] = sum[j * 3 + 1]; s2[i * 3 + 2] = sum[j * 3 + 2];
    }
    frac = f2; sum = s2;
  }
  const darkIdx: number[] = [];
  paletteRgb.forEach((p, i) => { if (p && lum(...p) < 60) darkIdx.push(i); });
  if (!darkIdx.length) return 0;
  const cand = new Uint8Array(N);
  for (let y = 1; y < gridH - 1; y++) for (let x = 1; x < gridW - 1; x++) {
    const i = y * gridW + x, p = paletteRgb[grid[i]];
    if (locked?.[i]) continue;
    if (!p || darkIdx.includes(grid[i]) || lum(...p) < 70 || frac[i] < 0.2 || frac[i] > 0.75) continue;
    // Not a light detail on a darker ground (lettering, highlights): the
    // stitches round it must be about as light as it, or lighter.
    let nl = 0, nn = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const q = paletteRgb[grid[(y + dy) * gridW + x + dx]];
      if (q && frac[(y + dy) * gridW + x + dx] < 0.2) { nl += lum(...q); nn++; }
    }
    if (nn < 3 || nl / nn < lum(...p) - 30) continue;
    // The edge of a dark area (a thicker outline, a frame), not a line: a
    // dark stitch on one side and plain fill on the other.
    let edge = false;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const a1 = (y + dy) * gridW + x + dx, a2 = (y - dy) * gridW + x - dx;
      if (darkIdx.includes(grid[a1]) && !darkIdx.includes(grid[a2]) && frac[a2] < 0.2) edge = true;
    }
    if (edge) continue;
    cand[i] = 1;
  }
  const seen = new Uint8Array(N);
  let changed = 0;
  for (let s = 0; s < N; s++) {
    if (!cand[s] || seen[s]) continue;
    const comp: number[] = [], st = [s];
    seen[s] = 1;
    let touchesDark = false;
    while (st.length) {
      const i = st.pop()!, x = i % gridW, y = (i / gridW) | 0;
      comp.push(i);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= gridW || ny >= gridH) continue;
        const j = ny * gridW + nx;
        if (darkIdx.includes(grid[j])) touchesDark = true;
        if (cand[j] && !seen[j]) { seen[j] = 1; st.push(j); }
      }
    }
    if (comp.length < 2 && !touchesDark) continue;
    let r = 0, g = 0, b = 0, w = 0;
    for (const i of comp) { const k = frac[i]; r += sum[i * 3]; g += sum[i * 3 + 1]; b += sum[i * 3 + 2]; w += k > 0 ? 1 : 0; }
    let px = 0;
    for (const i of comp) { const x0 = sum[i * 3] + sum[i * 3 + 1] + sum[i * 3 + 2]; if (x0) px++; }
    // Mean colour of the line's dark pixels.
    let n = 0;
    for (const i of comp) n += frac[i];
    const totalDark = comp.reduce((a, i) => a + (sum[i * 3] + sum[i * 3 + 1] + sum[i * 3 + 2] > 0 ? 1 : 0), 0);
    void w; void px; void n; void totalDark;
    const cnt = comp.length;
    const mean: [number, number, number] = [r, g, b];
    let pxCount = 0;
    // count dark pixels via ratio: recompute from sums with lum weighting is
    // unnecessary; normalise by the sum of channels instead.
    const tot = r + g + b || 1;
    const shape = [r / tot, g / tot, b / tot];
    let best = darkIdx[0], bd = Infinity;
    for (const k of darkIdx) {
      const p = paletteRgb[k]!;
      const pt = p[0] + p[1] + p[2] || 1;
      const d = Math.hypot(p[0] / pt - shape[0], p[1] / pt - shape[1], p[2] / pt - shape[2]) * 3 + lum(...p) / 255;
      if (d < bd) { bd = d; best = k; }
    }
    void mean; void pxCount; void cnt;
    for (const i of comp) { grid[i] = best; changed++; }
  }
  return changed;
}

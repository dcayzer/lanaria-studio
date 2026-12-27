// The picture for freehand canvas painters (chart-pdf.ts prints it at actual
// size) has to show the design as it is now, with every change made on the
// chart, not only the picture it was charted from (Delaney, 27 Dec 2026).
// The changed stitches are drawn into the picture in their thread colours,
// with smooth edges so they sit in the picture rather than as blocks.

type Rgb = [number, number, number];

/** How far each stitch's colour reaches into its neighbours when edges are
 *  smoothed, in stitches. Small enough to keep a one-stitch line whole. */
const SOFT = 0.45;

/**
 * Draws stitches into an RGBA picture covering the whole chart. `colourOf`
 * gives the colour to draw for stitch i, or null to keep the picture there.
 * Each pixel near a drawn stitch takes whichever of its neighbouring stitches
 * (drawn colours, or "the picture") weighs most at that point, so drawn
 * patches have rounded, picture-like edges.
 */
export function drawStitches(
  rgba: Uint8ClampedArray,
  pw: number,
  ph: number,
  chartW: number,
  chartH: number,
  colourOf: (i: number) => Rgb | null,
): number {
  const sx = pw / chartW, sy = ph / chartH;
  const drawn: (Rgb | null)[] = new Array(chartW * chartH);
  for (let i = 0; i < drawn.length; i++) drawn[i] = colourOf(i);
  // The weights split across and down, worked out once per column and row.
  const two = 2 * SOFT * SOFT;
  const colCell = new Int32Array(pw), rowCell = new Int32Array(ph);
  const colW = new Float64Array(pw * 3), rowW = new Float64Array(ph * 3);
  for (let px = 0; px < pw; px++) {
    const c = Math.min(chartW - 1, Math.max(0, Math.floor((px + 0.5) / sx)));
    const f = (px + 0.5) / sx - 0.5;
    colCell[px] = c;
    for (let d = -1; d <= 1; d++) colW[px * 3 + d + 1] = Math.exp(-((f - (c + d)) ** 2) / two);
  }
  for (let py = 0; py < ph; py++) {
    const c = Math.min(chartH - 1, Math.max(0, Math.floor((py + 0.5) / sy)));
    const f = (py + 0.5) / sy - 0.5;
    rowCell[py] = c;
    for (let d = -1; d <= 1; d++) rowW[py * 3 + d + 1] = Math.exp(-((f - (c + d)) ** 2) / two);
  }
  const keys: (Rgb | null)[] = new Array(9);
  const sums = new Float64Array(9);
  const nb: (Rgb | null)[] = new Array(9);
  let painted = 0;
  for (let py = 0; py < ph; py++) {
    const cy = rowCell[py];
    for (let px = 0; px < pw; px++) {
      const cx = colCell[px];
      let any = false, uniform = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = Math.min(chartW - 1, Math.max(0, cx + dx)), y = Math.min(chartH - 1, Math.max(0, cy + dy));
        const k = drawn[y * chartW + x];
        nb[(dy + 1) * 3 + dx + 1] = k;
        if (k) any = true;
      }
      if (!any) continue;
      for (let j = 1; j < 9; j++) if (nb[j] !== nb[0]) { uniform = false; break; }
      let best: Rgb | null;
      if (uniform) best = nb[0];
      else {
        let n = 0;
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
          const k = nb[dy * 3 + dx], w = rowW[py * 3 + dy] * colW[px * 3 + dx];
          let j = 0;
          while (j < n && keys[j] !== k) j++;
          if (j === n) { keys[n] = k; sums[n] = 0; n++; }
          sums[j] += w;
        }
        let bj = 0;
        for (let j = 1; j < n; j++) if (sums[j] > sums[bj]) bj = j;
        best = keys[bj];
      }
      if (!best) continue;
      const o = (py * pw + px) * 4;
      rgba[o] = best[0]; rgba[o + 1] = best[1]; rgba[o + 2] = best[2]; rgba[o + 3] = 255;
      painted++;
    }
  }
  return painted;
}

const hexRgb = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/**
 * Which stitches to draw, as colours: those whose thread differs from the
 * chart as first made (`base`), or every stitch when there is no picture to
 * keep (a pattern, a blank canvas) or no first chart to compare with.
 * Stitches that are not stitched (outside a shaped canvas) are never drawn.
 */
export function changedColours(
  current: { width: number; height: number; palette: { hex: string; id?: string }[]; cells: ArrayLike<number> },
  base: { width: number; height: number; palette: { hex: string }[]; cells: ArrayLike<number> } | null,
  notStitchable: (paletteIndex: number) => boolean,
): (i: number) => Rgb | null {
  const rgbs = current.palette.map((p) => (p?.hex ? hexRgb(p.hex) : null));
  const same = !!base && base.width === current.width && base.height === current.height;
  return (i: number) => {
    const c = current.cells[i];
    if (notStitchable(c)) return null;
    if (same && base!.palette[base!.cells[i]]?.hex?.toUpperCase() === current.palette[c]?.hex?.toUpperCase()) return null;
    return rgbs[c];
  };
}

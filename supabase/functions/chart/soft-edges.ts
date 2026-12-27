// soft-edges.ts: a picture's soft edges decided before stitches are voted.
//
// A flat picture's shapes are drawn with a soft, blended edge a pixel or
// three wide. Voted as colours of their own, those blends charted as an
// in-between edging round every shape, and the rules that hid the edging
// (any stitch touched by a dark shape became that shape) grew every shape
// by up to a stitch: stems ran into leaves and gaps between parts closed
// (Delaney, 27 Dec 2026, a bluebell motif). Here each blended pixel counts
// towards whichever of the two colours either side of it it is closer to,
// so a stitch is voted on what the picture really covers.

/** A copy of `rgb` (3 bytes a pixel) with each soft-edge pixel replaced by
 *  the nearer of the two colours either side of it. A pixel is a soft edge
 *  when, across or down, the pixels `k` away on each side differ clearly
 *  (at least `minContrast` in RGB distance) and it lies on the straight
 *  line between them (within `maxOff`). A thin line, darker or lighter than
 *  both sides, is not on that line and is left alone; so is gentle shading,
 *  whose two sides barely differ. */
export function unblendSoftEdges(
  rgb: Uint8Array,
  W: number,
  H: number,
  minContrast = 60,
  maxOff = 22,
): Uint8Array {
  const out = Uint8Array.from(rgb);
  const minSq = minContrast * minContrast;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 3;
      let best = -1, bestDd = minSq, bestFrom = 0;
      for (const k of [2, 3]) {
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const x1 = x - dx * k, y1 = y - dy * k, x2 = x + dx * k, y2 = y + dy * k;
          if (x1 < 0 || y1 < 0 || x2 >= W || y2 >= H) continue;
          const a = (y1 * W + x1) * 3, b = (y2 * W + x2) * 3;
          const d0 = rgb[a] - rgb[b], d1 = rgb[a + 1] - rgb[b + 1], d2 = rgb[a + 2] - rgb[b + 2];
          const dd = d0 * d0 + d1 * d1 + d2 * d2;
          if (dd < bestDd) continue;
          const t = ((rgb[p] - rgb[b]) * d0 + (rgb[p + 1] - rgb[b + 1]) * d1 + (rgb[p + 2] - rgb[b + 2]) * d2) / dd;
          if (t <= 0.02 || t >= 0.98) continue;
          const r0 = rgb[p] - (rgb[b] + t * d0), r1 = rgb[p + 1] - (rgb[b + 1] + t * d1), r2 = rgb[p + 2] - (rgb[b + 2] + t * d2);
          if (r0 * r0 + r1 * r1 + r2 * r2 > maxOff * maxOff) continue;
          bestDd = dd; best = t >= 0.5 ? a : b; bestFrom = 1;
        }
      }
      if (bestFrom) { out[p] = rgb[best]; out[p + 1] = rgb[best + 1]; out[p + 2] = rgb[best + 2]; }
    }
  }
  return out;
}

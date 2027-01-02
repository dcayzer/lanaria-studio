// Scores a chart of a shaded picture against the picture, knowing nothing of
// how it was made. Both are looked at from the far side of the room (blurred
// by about a stitch), which is how a finished canvas is seen.
//
//   colour   how far the chart's colours are from the picture's, on average
//   shape    how much of the picture's light and dark the chart does not follow, %
//   strays   patches of one or two stitches the picture does not call for, per 1,000 stitches
//   changes  changes of thread between neighbours, per 100 stitches
//   colours  threads used
//
// The total is what the scorecard holds the engine to. Lower is better.
import { ciede2000 } from "./chartability.ts";
import { rgbToLab } from "./colour-match.ts";

export type ShadeScore = { colour: number; shape: number; strays: number; changes: number; colours: number; total: number };
type Lab = [number, number, number];
const U = 4;

function blur(c: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 2.6), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))), t = k.reduce((a, b) => a + b, 0);
  const mid = new Float32Array(c.length), out = new Float32Array(c.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * c[y * w + Math.max(0, Math.min(w - 1, x + i))]; mid[y * w + x] = v / t; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * mid[Math.max(0, Math.min(h - 1, y + i)) * w + x]; out[y * w + x] = v / t; }
  return out;
}

export function scoreShaded(rgb: Uint8Array, W: number, H: number, cells: number[], gw: number, gh: number, hexes: string[], ground: number): ShadeScore {
  const w = gw * U, h = gh * U, pic = [0, 1, 2].map(() => new Float32Array(w * h)), art = [0, 1, 2].map(() => new Float32Array(w * h));
  const pal = hexes.map((x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor((x * W) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * W) / w)), y0 = Math.floor((y * H) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * H) / h)), o = y * w + x, p = pal[cells[((y / U) | 0) * gw + ((x / U) | 0)]];
    for (let k = 0; k < 3; k++) {
      let t = 0;
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) t += rgb[(v * W + u) * 3 + k];
      pic[k][o] = t / ((x1 - x0) * (y1 - y0)); art[k][o] = p[k];
    }
  }
  // A small design may be charted up to a stitch to the right and down of where
  // it lies in the picture (shade.ts), which nobody could see. The picture is
  // moved by as much before the two are compared.
  let away = [0, 0], least = Infinity;
  for (let dy = 0; dy < U; dy++) for (let dx = 0; dx < U; dx++) {
    let t = 0;
    for (let y = U; y < h; y++) for (let x = U; x < w; x++) { const a = (y - dy) * w + x - dx, b = y * w + x; t += Math.abs(pic[0][a] - art[0][b]) + Math.abs(pic[1][a] - art[1][b]) + Math.abs(pic[2][a] - art[2][b]); }
    if (t < least) { least = t; away = [dx, dy]; }
  }
  if (away[0] || away[1]) for (let k = 0; k < 3; k++) { const was = pic[k]; pic[k] = Float32Array.from(was, (_, i) => was[Math.max(0, ((i / w) | 0) - away[1]) * w + Math.max(0, i % w - away[0])]); }
  // The design: everything charted, and everything the picture does not leave as ground.
  const cell: Lab[] = Array.from({ length: gw * gh }, (_, c) => { const s = [0, 0, 0]; for (let v = 0; v < U; v++) for (let u = 0; u < U; u++) for (let k = 0; k < 3; k++) s[k] += pic[k][(((c / gw) | 0) * U + v) * w + (c % gw) * U + u]; return rgbToLab(s[0] / 16 + 1e-4, s[1] / 16, s[2] / 16); });
  const rim: number[] = [];
  for (let x = 0; x < gw; x++) rim.push(x, (gh - 1) * gw + x);
  for (let y = 0; y < gh; y++) rim.push(y * gw, y * gw + gw - 1);
  const med = (k: number) => rim.map((c) => cell[c][k]).sort((a, b) => a - b)[rim.length >> 1], g: Lab = [med(0), med(1), med(2)];
  const plain = rim.filter((c) => ciede2000(cell[c], g) < 6).length > 0.85 * rim.length;
  const design = cells.map((v, c) => v !== ground || !plain || ciede2000(cell[c], g) > 4);
  const size = design.filter(Boolean).length || 1;

  const far = (c: Float32Array[]) => c.map((v) => blur(v, w, h, 0.9 * U)), near = (c: Float32Array[]) => c.map((v) => blur(v, w, h, 0.45 * U));
  const pf = far(pic), af = far(art), pn = near(pic), an = near(art), light = (c: Float32Array[]) => Float32Array.from(c[0], (_, i) => rgbToLab(c[0][i] + 1e-4, c[1][i], c[2][i])[0]);
  const x = light(pn), y = light(an), s = 1.1 * U, times = (a: Float32Array, b: Float32Array) => Float32Array.from(a, (v, i) => v * b[i]);
  const mx = blur(x, w, h, s), my = blur(y, w, h, s), xx = blur(times(x, x), w, h, s), yy = blur(times(y, y), w, h, s), xy = blur(times(x, y), w, h, s);
  let colour = 0, follow = 0, n = 0;
  for (let i = 0; i < w * h; i++) {
    if (!design[(((i / w) | 0) / U | 0) * gw + (((i % w) / U) | 0)]) continue;
    n++;
    if (i % 3 === 0) colour += 3 * ciede2000(rgbToLab(pf[0][i] + 1e-4, pf[1][i], pf[2][i]), rgbToLab(af[0][i] + 1e-4, af[1][i], af[2][i]));
    follow += (2 * (xy[i] - mx[i] * my[i]) + 9) / (xx[i] - mx[i] ** 2 + yy[i] - my[i] ** 2 + 9);
  }
  colour /= n; follow /= n;

  let changes = 0, strays = 0;
  const seen = new Uint8Array(cells.length);
  for (let c = 0; c < cells.length; c++) {
    if (design[c] && c % gw && cells[c] !== cells[c - 1]) changes++;
    if (design[c] && c >= gw && cells[c] !== cells[c - gw]) changes++;
    if (seen[c]) continue;
    const p = [c], round: number[] = []; seen[c] = 1;
    for (let i = 0; i < p.length; i++) for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) {
      const X = p[i] % gw + u, Y = ((p[i] / gw) | 0) + v, d = Y * gw + X;
      if (X < 0 || Y < 0 || X >= gw || Y >= gh) continue;
      if (cells[d] !== cells[c]) round.push(d); else if (!seen[d]) { seen[d] = 1; p.push(d); }
    }
    if (p.length > 2 || !design[c]) continue;
    const mid = [0, 1, 2].map((k) => round.map((d) => cell[d][k]).sort((a, b) => a - b)[round.length >> 1]), own = [0, 1, 2].map((k) => p.reduce((t, d) => t + cell[d][k], 0) / p.length);
    if (Math.hypot(mid[0] - own[0], mid[1] - own[1], mid[2] - own[2]) < 14) strays++;
  }
  const colours = new Set(cells.filter((_, c) => design[c])).size, r = (v: number) => Math.round(v * 10) / 10;
  const out = { colour, shape: 100 * (1 - follow), strays: (1000 * strays) / size, changes: (100 * changes) / size, colours };
  return { colour: r(out.colour), shape: r(out.shape), strays: r(out.strays), changes: r(out.changes), colours, total: r(10 * (out.colour + 0.15 * out.shape + 0.3 * out.strays + 0.04 * out.changes + 0.08 * colours)) };
}

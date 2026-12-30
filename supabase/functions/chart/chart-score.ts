// Scores a chart against its picture, so an engine change can be judged over
// hundreds of charts without anyone looking at each one (Delaney, 29 Dec 2026:
// "I can't test every possible motif prior to launch").
//
// Every fault is counted in stitches:
//   lost    parts of the picture with nothing like them within a stitch
//   wrong   stitches in a colour the picture does not have there
//   heavy   lines and outlines charted thicker than they are drawn
//   gaps    breaks in an outline
//   ragged  stitches out of line along a side that is straight in the picture
//   uneven  stitches that differ between the two sides of a matching motif
//   strays  lone stitches the picture does not ask for
// Knows nothing of how the chart was made, so it judges every route alike.

import { uprights } from "./straight.ts";

export type ChartScore = { lost: number; wrong: number; heavy: number; gaps: number; ragged: number; uneven: number; strays: number; total: number; stitches: number };
type Lab = [number, number, number];

function labOf(r: number, g: number, b: number): Lab {
  const f1 = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = f1(r), G = f1(g), B = f1(b), f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const T = 8;           // samples across a stitch
const FAR = 28;        // CIELAB: threads never match a picture exactly
const INK_L = 38;

/** `cells` holds a palette index per stitch; `ground` is the background's index (-1: none). */
export function scoreChart(rgb: Uint8Array, W: number, H: number, cells: ArrayLike<number>, gw: number, gh: number, hexes: string[], ground: number): ChartScore {
  const pal = hexes.map((h) => labOf(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)));
  const w = gw * T, h = gh * T, src = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor((x * W) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * W) / w)), y0 = Math.floor((y * H) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * H) / h));
    let r = 0, g = 0, b = 0, n = 0;
    for (let Y = y0; Y < y1; Y++) for (let X = x0; X < x1; X++) { const i = (Y * W + X) * 3; r += rgb[i]; g += rgb[i + 1]; b += rgb[i + 2]; n++; }
    src.set(labOf(r / n, g / n, b / n), (y * w + x) * 3);
  }
  const at = (i: number): Lab => [src[i * 3], src[i * 3 + 1], src[i * 3 + 2]];
  const de = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const mid = (c: number) => { const v: number[] = []; for (let x = 0; x < w; x++) v.push(src[x * 3 + c], src[((h - 1) * w + x) * 3 + c]); v.sort((a, b) => a - b); return v[v.length >> 1]; };
  const paper: Lab = [mid(0), mid(1), mid(2)];
  const motif = new Uint8Array(w * h), flat = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) motif[i] = de(at(i), paper) > 10 ? 1 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let ok = 1; const a = at(y * w + x);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && de(a, at(Y * w + X)) > 18) ok = 0; }
    flat[y * w + x] = ok;
  }
  const lab = (c: number) => pal[cells[c]], G = gw * gh;
  const stitches = Array.from({ length: G }, (_, c) => c).filter((c) => cells[c] !== ground).length;

  let lost = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!motif[i] || !flat[i]) continue;
    const a = at(i), cx = (x / T) | 0, cy = (y / T) | 0; let ok = false;
    for (let Y = Math.max(0, cy - 1); Y <= Math.min(gh - 1, cy + 1) && !ok; Y++) for (let X = Math.max(0, cx - 1); X <= Math.min(gw - 1, cx + 1); X++) if (de(a, lab(Y * gw + X)) < FAR) { ok = true; break; }
    if (!ok) lost++;
  }
  lost /= T * T;

  const support = (c: number, reach: number): number => {
    const x = c % gw, y = (c / gw) | 0, l = lab(c); let n = 0, m = 0;
    for (let Y = Math.max(0, (y - reach) * T); Y < Math.min(h, (y + 1 + reach) * T); Y++) for (let X = Math.max(0, (x - reach) * T); X < Math.min(w, (x + 1 + reach) * T); X++) { m++; if (de(at(Y * w + X), l) < FAR) n++; }
    return n / m;
  };
  let wrong = 0, strays = 0;
  for (let c = 0; c < G; c++) {
    if (cells[c] === ground) continue;
    if (support(c, 1) === 0) { wrong++; continue; }
    const x = c % gw, y = (c / gw) | 0; let alone = true;
    for (let dy = -1; dy <= 1 && alone; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if ((dx || dy) && X >= 0 && Y >= 0 && X < gw && Y < gh && cells[Y * gw + X] === cells[c]) { alone = false; break; } }
    if (alone && support(c, 0) < 0.12) strays++;
  }

  // Share of each stitch the picture shows as dark, or as the thread's own colour.
  const darkShare = new Float64Array(G);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = ((y / T) | 0) * gw + ((x / T) | 0), i = y * w + x; if (src[i * 3] < INK_L || de(at(i), lab(c)) < FAR) darkShare[c] += 1 / (T * T); }
  let heavy = 0;
  for (let y = 0; y + 1 < gh; y++) for (let x = 0; x + 1 < gw; x++) {
    const q = [y * gw + x, y * gw + x + 1, (y + 1) * gw + x, (y + 1) * gw + x + 1];
    if (q.every((c) => cells[c] !== ground && lab(c)[0] < INK_L) && q.reduce((a, c) => a + darkShare[c], 0) / 4 < 0.75) heavy++;
  }

  // Outline: what colour the picture's own edge is, stitch by stitch round the rim.
  let gaps = 0;
  {
    const rim: Array<{ c: number; ok: boolean }> = [];
    const edge: number[] = [];
    // Past any soft fringe: the first full colour in from the ground.
    for (let y = 4; y < h - 4; y++) for (let x = 4; x < w - 4; x++) {
      const i = y * w + x;
      if (motif[i] && flat[i] && [3, 4].some((d) => !motif[i - d] || !motif[i + d] || !motif[i - d * w] || !motif[i + d * w])) edge.push(i);
    }
    const byCell = new Map<number, number[]>();
    for (const i of edge) { const c = (((i / w) | 0) / T | 0) * gw + ((i % w) / T | 0); (byCell.get(c) ?? byCell.set(c, []).get(c)!).push(i); }
    for (let c = 0; c < G; c++) {
      if (cells[c] === ground) continue;
      const x = c % gw, y = (c / gw) | 0;
      if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const X = x + dx, Y = y + dy; return X >= 0 && Y >= 0 && X < gw && Y < gh && cells[Y * gw + X] === ground; })) continue;
      const near: number[] = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < gw && Y < gh) near.push(...(byCell.get(Y * gw + X) ?? [])); }
      if (!near.length) continue;
      const l = lab(c); rim.push({ c, ok: near.some((i) => de(at(i), l) < FAR) });
    }
    const bad = rim.filter((r) => !r.ok).length;
    if (bad < rim.length / 2) gaps = bad;
    // Holes: ground showing through well inside the motif.
    const cover = new Float64Array(G);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (motif[y * w + x]) cover[((y / T) | 0) * gw + ((x / T) | 0)] += 1 / (T * T);
    for (let c = 0; c < G && ground >= 0; c++) {
      if (cells[c] !== ground || cover[c] < 0.95) continue;
      const x = c % gw, y = (c / gw) | 0;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => { const X = x + dx, Y = y + dy; return X >= 0 && Y >= 0 && X < gw && Y < gh && cover[Y * gw + X] > 0.9; }).length >= 3) gaps++;
    }
  }

  // Straight sides: a window's edge should not step in and out.
  let ragged = 0;
  {
    const map = new Uint8Array(w * h), queue: number[] = [], known = new Uint8Array(w * h);
    const nearest = (i: number) => { let b = 0, bd = Infinity; for (let k = 0; k < pal.length; k++) { const d = de(at(i), pal[k]); if (d < bd) { bd = d; b = k; } } return b; };
    for (let i = 0; i < w * h; i++) if (flat[i]) { map[i] = nearest(i); known[i] = 1; queue.push(i); }
    for (let q = 0; q < queue.length; q++) { const i = queue[q], x = i % w; for (const [d, ok] of [[1, x + 1 < w], [-1, x > 0], [w, i + w < w * h], [-w, i >= w]] as Array<[number, boolean]>) if (ok && !known[i + d]) { map[i + d] = map[i]; known[i + d] = 1; queue.push(i + d); } }
    for (const down of [false, true]) {
      const mw = down ? h : w, mh = down ? w : h, m = down ? new Uint8Array(w * h) : map;
      if (down) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[x * h + y] = map[y * w + x];
      const cell = (x: number, y: number) => (down ? y : x) < 0 || (down ? y : x) >= gw || (down ? x : y) < 0 || (down ? x : y) >= gh ? null : pal[cells[down ? x * gw + y : y * gw + x]];
      for (const u of uprights(m, mw, mh, T)) {
        const y0 = Math.ceil(u.a / T + 0.3), y1 = Math.floor((u.b + 1) / T - 0.3), at0 = Math.round(u.x / T);
        if (y1 - y0 < 2 || de(pal[u.left], pal[u.right]) < 30) continue;
        // Both colours have some width to them: the soft edge of a line is neither.
        const X = Math.round(u.x), far = Math.round(T * 0.45);
        let real = 0;
        for (let y = u.a; y <= u.b; y++) if (X > far && X + far < mw && m[y * mw + X - far] === u.left && m[y * mw + X + far - 1] === u.right) real++;
        if (real < 0.7 * (u.b - u.a + 1)) continue;
        const inLine = [0, 0, 0];
        for (let y = y0; y < y1; y++) for (let k = 0; k < 3; k++) { const a = cell(at0 + k - 2, y), b = cell(at0 + k - 1, y); if (a && b && de(a, pal[u.left]) < 20 && de(b, pal[u.right]) < 20) inLine[k]++; }
        ragged += y1 - y0 - Math.max(...inLine);
      }
    }
  }

  let uneven = 0;
  {
    let x0 = w, x1 = -1;
    for (let i = 0; i < w * h; i++) if (motif[i]) { const x = i % w; if (x < x0) x0 = x; if (x > x1) x1 = x; }
    let same = 0, n = 0;
    for (let y = 0; y < h; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x, j = y * w + x0 + x1 - x; if (!motif[i] && !motif[j]) continue; n++; if (de(at(i), at(j)) < 20) same++; }
    if (n && same / n > 0.92) {
      // Shading that falls on one side in the picture may differ in the chart.
      const twin = new Uint8Array(G);
      for (let c = 0; c < G; c++) {
        let alike2 = 0;
        for (let y = ((c / gw) | 0) * T; y < (((c / gw) | 0) + 1) * T; y++) for (let x = (c % gw) * T; x < (c % gw + 1) * T; x++) { const X = x0 + x1 - x; if (X >= 0 && X < w && de(at(y * w + x), at(y * w + X)) < 8) alike2++; }
        twin[c] = alike2 > 0.7 * T * T ? 1 : 0;
      }
      const m = Math.round((x0 + x1 + 1) / T - 1); let best = Infinity;
      for (let k = m - 2; k <= m + 2; k++) {
        let d = 0;
        for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const X = k - x; if (X <= x) break; if (X >= gw || !twin[y * gw + x]) continue; if (de(lab(y * gw + x), lab(y * gw + X)) > 15 || (cells[y * gw + x] === ground) !== (cells[y * gw + X] === ground)) d++; }
        best = Math.min(best, d);
      }
      uneven = best;
    }
  }
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return { lost: r1(lost), wrong, heavy, gaps, ragged, uneven, strays, total: r1(lost + wrong + heavy + gaps + ragged + uneven + strays), stitches };
}

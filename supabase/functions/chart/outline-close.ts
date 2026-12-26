// Complete outlines (Delaney, 25 Dec 2026: "outlines are complete and not
// missing stitches or have holes unless they are intentional").
//
// When the picture draws a dark outline round a shape, the outline is thinner
// than a stitch and charts in pieces: some edge stitches pick it up, others
// take the fill or the background, so the chart's outline is jagged and full
// of gaps. Here each shape on the background is checked: if most of its edge
// has the picture's outline under it, every edge stitch of the shape becomes
// outline, so the outline runs unbroken all the way round. A shape whose
// picture has no outline is left alone, and so are parts only one or two
// stitches wide (a stalk, a leg, a thin tip), which keep their own colour.

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
function lab(r: number, g: number, b: number): [number, number, number] {
  const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [f(r), f(g), f(b)];
  const t = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = t((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = t(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = t((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dE = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const MIN_SHAPE = 30;      // shapes smaller than this are left alone
const RIM_DROP = 30;       // an outline pixel is this much darker (0-255) than the shape's fill
const RIM_SHARE = 0.12;    // an edge stitch has the outline under it with this share of outline pixels
const MIN_COVER = 0.6;     // a shape is outlined in the picture when this share of its edge is,
const MIN_DRAWN = 0.2;     // or when this share of its edge was drawn back as line
const MIN_PART = 0.4;      // and this share has the outline under it
const NEUTRAL = 10;        // CIELAB chroma below which a thread is a neutral
const LINE_HUE = 35;       // degrees: the outline's thread keeps to its hue, or is a neutral

export function closeOutlines(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, gridW: number, gridH: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: ([number, number, number] | null)[],
  ground: number,
  brandRgb: [number, number, number][],
  indexFor: (brandIdx: number) => number,
  usage: Record<string, number>,
  locked?: Set<number>,
  // Shapes already found outlined (a mark on any of their stitches): only
  // these are drawn, without asking the picture again, so an outline is put
  // back whole after the shape's edge has moved (silhouette-steps.ts).
  redraw?: Uint8Array,
): { shapes: number; stitches: number; outlined: Uint8Array } {
  const out = { shapes: 0, stitches: 0, outlined: new Uint8Array(gridW * gridH) };
  const N = gridW * gridH;
  const sx = srcW / rw, sy = srcH / rh;
  const n4 = (i: number) => {
    const x = i % gridW;
    return [x > 0 ? i - 1 : -1, x < gridW - 1 ? i + 1 : -1, i >= gridW ? i - gridW : -1, i + gridW < N ? i + gridW : -1].filter((j) => j >= 0);
  };
  const tl = (t: number) => { const p = paletteRgb[t]; return p ? lum(...p) : 255; };
  // Each stitch's darker pixels: share and colour.
  const cellDark = (i: number, below: number) => {
    const gx = (i % gridW) - ox, gy = ((i / gridW) | 0) - oy;
    if (gx < 0 || gy < 0 || gx >= rw || gy >= rh) return { share: 0, rgb: [0, 0, 0] as [number, number, number], n: 0 };
    const x0 = Math.floor(gx * sx), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * sx));
    const y0 = Math.floor(gy * sy), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * sy));
    let n = 0, all = 0; const m = [0, 0, 0];
    for (let y = y0; y < y1 && y < srcH; y++) for (let x = x0; x < x1 && x < srcW; x++) {
      const o = (y * srcW + x) * 3;
      all++;
      if (lum(src[o], src[o + 1], src[o + 2]) <= below) { n++; m[0] += src[o]; m[1] += src[o + 1]; m[2] += src[o + 2]; }
    }
    return { share: all ? n / all : 0, rgb: [m[0], m[1], m[2]] as [number, number, number], n };
  };

  const seen = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    if (seen[s] || grid[s] === ground) continue;
    // A shape: stitches off the background, joined corner to corner.
    const shape = [s];
    seen[s] = 1;
    for (let k = 0; k < shape.length; k++) {
      const i = shape[k], x = i % gridW, y = (i / gridW) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= gridW || Y >= gridH) continue;
        const j = Y * gridW + X;
        if (!seen[j] && grid[j] !== ground) { seen[j] = 1; shape.push(j); }
      }
    }
    if (shape.length < MIN_SHAPE) continue;
    if (redraw && !shape.some((i) => redraw[i])) continue;
    const inShape = new Set(shape);
    const edge = shape.filter((i) => n4(i).length < 4 || n4(i).some((j) => grid[j] === ground));
    if (edge.length < 8) continue;
    const edgeSet = new Set(edge);
    // The fill: the commonest colour inside the shape, off the edge.
    const tally = new Map<number, number>();
    for (const i of shape) if (!edgeSet.has(i)) tally.set(grid[i], (tally.get(grid[i]) ?? 0) + 1);
    let fill = -1, fillN = 0;
    for (const [c, n] of tally) if (n > fillN) { fill = c; fillN = n; }
    if (fill < 0) continue;
    // Is the shape outlined in the picture? Its edge stitches carry pixels
    // well darker than the stitch inside them.
    let covered = 0;
    const m = [0, 0, 0];
    let mn = 0;
    for (const i of edge) {
      // Against the shape's main thread, as charted: a deep shadow the
      // thread list cannot match still reads as the shape's dark edge.
      const inner = n4(i).find((j) => inShape.has(j) && !edgeSet.has(j));
      const ref = Math.max(tl(fill), inner !== undefined ? tl(grid[inner]) : 0);
      const d = cellDark(i, ref - RIM_DROP);
      if (d.share >= RIM_SHARE) {
        covered++;
        m[0] += d.rgb[0]; m[1] += d.rgb[1]; m[2] += d.rgb[2]; mn += d.n;
      }
    }
    // Edge stitches already in a line colour (drawn back by drawn-lines.ts).
    const drawnEdge = edge.filter((i) => tl(grid[i]) <= tl(fill) - 25).length;
    const outlined = !!redraw || covered >= edge.length * MIN_COVER ||
      (drawnEdge >= edge.length * MIN_DRAWN && Math.max(covered, drawnEdge) >= edge.length * MIN_PART);
    if (!outlined || (!mn && !redraw)) continue;
    let rgb: [number, number, number];
    if (mn) rgb = [m[0] / mn, m[1] / mn, m[2] / mn];
    else {
      // Redrawing with nothing dark under the edge: go by the edge's own
      // commonest thread darker than the fill (the outline already there).
      const t = new Map<number, number>();
      for (const i of edge) if (tl(grid[i]) <= tl(fill) - 25) t.set(grid[i], (t.get(grid[i]) ?? 0) + 1);
      const top = [...t.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const p = top !== undefined ? paletteRgb[top] : null;
      if (!p) continue;
      rgb = [p[0], p[1], p[2]];
    }
    const want = lab(...rgb);
    // The outline's thread: one already on this edge darker than the fill if
    // there is one (a line put back by drawn-lines.ts), else the nearest dark
    // enough thread of the outline's hue, or a dark neutral.
    const maxLum = Math.min(lum(...rgb) + 18, tl(fill) - 25);
    const chroma = (l: [number, number, number]) => Math.hypot(l[1], l[2]);
    const hue = (l: [number, number, number]) => (Math.atan2(l[2], l[1]) * 180) / Math.PI;
    const fits = (c: [number, number, number]) => {
      if (lum(...c) > maxLum) return false;
      const l = lab(...c);
      if (chroma(l) < NEUTRAL) return true;
      if (chroma(want) < NEUTRAL) return false;
      const d = Math.abs(hue(l) - hue(want)) % 360;
      return (d > 180 ? 360 - d : d) <= LINE_HUE;
    };
    const onEdge = new Map<number, number>();
    for (const i of edge) { const p = paletteRgb[grid[i]]; if (p && fits(p)) onEdge.set(grid[i], (onEdge.get(grid[i]) ?? 0) + 1); }
    let thread = -1, best = 0;
    for (const [t, n] of onEdge) if (n > best) { best = n; thread = t; }
    if (thread < 0) {
      let bi = -1, bd = Infinity, darkest = 0, dl = Infinity;
      brandRgb.forEach((c, i) => {
        const l = lum(...c);
        if (chroma(lab(...c)) < NEUTRAL && l < dl) { dl = l; darkest = i; }
        if (!fits(c)) return;
        const d = dE(lab(...c), want);
        if (d < bd) { bd = d; bi = i; }
      });
      thread = indexFor(bi >= 0 ? bi : darkest);
    }
    if (thread < 0) continue;
    const tLab = lab(...(paletteRgb[thread] ?? brandRgb[0]));
    const neutralThread = chroma(tLab) < NEUTRAL;
    const threadHue = hue(tLab);
    // One-stitch notches in the shape's edge are filled first, so the
    // outline runs smooth: a background stitch with the shape on five or
    // more of its eight sides joins the shape as outline.
    if (neutralThread) {
      const snap = grid.slice();
      const add: number[] = [];
      for (const i of edge) {
        const x = i % gridW, y = (i / gridW) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if ((!dx && !dy) || X < 1 || Y < 1 || X >= gridW - 1 || Y >= gridH - 1) continue;
          const j = Y * gridW + X;
          if (snap[j] !== ground || locked?.has(j) || add.includes(j)) continue;
          let around = 0, sides = 0;
          for (let ey = -1; ey <= 1; ey++) for (let ex = -1; ex <= 1; ex++) {
            if (!ex && !ey) continue;
            const k = (Y + ey) * gridW + X + ex;
            if (inShape.has(k)) { around++; if (!ex || !ey) sides++; }
          }
          if (around >= 5 && sides >= 2) add.push(j);
        }
      }
      for (const j of add) {
        usage[String(grid[j])] = Math.max(0, (usage[String(grid[j])] ?? 0) - 1);
        usage[String(thread)] = (usage[String(thread)] ?? 0) + 1;
        grid[j] = thread;
        out.stitches++;
        inShape.add(j);
        shape.push(j);
      }
      // The edge, again, now the notches are filled.
      edge.length = 0;
      for (const i of shape) if (n4(i).length < 4 || n4(i).some((j) => grid[j] === ground)) edge.push(i);
      edgeSet.clear();
      for (const i of edge) edgeSet.add(i);
    }
    // Every edge stitch becomes outline, except in parts only one or two
    // stitches wide: no stitch two or more in from the edge touches it,
    // even corner to corner (so a staircase edge is outlined at every step).
    const depth = new Map<number, number>();
    let front = edge.slice();
    for (const i of edge) depth.set(i, 1);
    for (let d = 2; front.length && d <= 2; d++) {
      const next: number[] = [];
      for (const i of front) for (const j of n4(i)) if (inShape.has(j) && !depth.has(j)) { depth.set(j, d); next.push(j); }
      front = next;
    }
    const deep = (i: number) => (depth.get(i) ?? 3) >= 2;
    let changed = 0;
    for (const i of edge) {
      if (grid[i] === thread || locked?.has(i)) continue;
      const x = i % gridW, y = (i / gridW) | 0;
      let hasInside = false;
      for (let dy = -1; dy <= 1 && !hasInside; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= gridW || Y >= gridH) continue;
        const j = Y * gridW + X;
        if (inShape.has(j) && deep(j)) { hasInside = true; break; }
      }
      if (!hasInside) continue;
      // A coloured outline (a darker red round a berry) stays on the part of
      // the shape it belongs to, not round the green leaves above it.
      if (!neutralThread) {
        const inner = n4(i).find((j) => inShape.has(j) && !edgeSet.has(j)) ?? i;
        const p = paletteRgb[grid[inner]];
        if (!p) continue;
        const l = lab(...p);
        if (chroma(l) < NEUTRAL) continue;
        const d = Math.abs(hue(l) - threadHue) % 360;
        if ((d > 180 ? 360 - d : d) > LINE_HUE) continue;
      }
      usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
      usage[String(thread)] = (usage[String(thread)] ?? 0) + 1;
      grid[i] = thread;
      changed++;
    }
    if (changed) { out.shapes++; out.stitches += changed; }
    for (const i of shape) out.outlined[i] = 1;
  }
  return out;
}

// Drawn lines in a painted (Heritage) picture (Delaney, 25 Dec 2026: a pair
// of wellies charted as one green blob, without the outlines that separate
// the boots, the cuffs, the toe caps and the soles).
//
// A painted motif is held together by its drawn lines, and at canvas size
// those lines are thinner than a stitch: averaged into the stitches they
// cross, they vanish and the shapes run together. Here the picture's pixels
// are searched for strokes (pixels clearly darker than the picture on both
// sides of them within a few pixels: a line, not the edge of a dark area),
// and a stitch with a fair share of stroke pixels becomes line colour when:
//  - the stroke runs on through the stitches round it (a line, not a speck);
//  - the stitch is not already in a colour as dark as the line.
// Each line takes the thread nearest its own colour (the darker middle of the
// stroke) that is still clearly darker than the stitches it crosses, so it
// reads, and that keeps to the line's hue or is a dark neutral (a dark green
// line never becomes navy or brown): one already in the chart when close,
// otherwise from the brand, shared by every line of about the same colour.
// One-stitch gaps in a line are closed.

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

const REACH = 0.6;         // a stroke is narrower than this share of a stitch on each side
const CONTRAST = 28;       // ...and darker than the picture either side of it by at least this (0-255)
const MIN_SHARE = 0.16;    // a stitch needs this share of stroke pixels
const MIN_RUN = 5;         // a line runs through at least this many stitches
const DARKER = 18;         // the line must be this much darker (0-255) than the stitch it replaces
const SAME_INK = 25;       // CIELAB: lines this close in colour share a thread
const LINE_HUE = 35;       // degrees: a line's thread keeps to the line's own hue...
const NEUTRAL = 10;        // ...or is a neutral (chroma below this): never a blue line on a green boot
const REUSE = 12;          // CIELAB: a thread already in the chart this close to the line is used
const LINE_CONTRAST = 25;  // a line's thread is at least this much darker (0-255) than the stitches it crosses

export function traceDrawnLines(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, gridW: number, gridH: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: ([number, number, number] | null)[],
  // The brand's threads, and the chart index for one of them (added to the
  // chart's palette if need be).
  brandRgb: [number, number, number][],
  indexFor: (brandIdx: number) => number,
  usage: Record<string, number>,
  locked?: Set<number>,
): { lines: number; stitches: number; threads: number } {
  const out = { lines: 0, stitches: 0, threads: 0 };
  const N = gridW * gridH;
  const P = srcW * srcH;
  const L = new Float32Array(P);
  for (let i = 0; i < P; i++) L[i] = lum(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]);
  const sx = srcW / rw, sy = srcH / rh;
  const R = Math.max(3, Math.round(Math.min(sx, sy) * REACH));

  // Stroke pixels: lighter picture on both sides within R pixels, across or down.
  const stroke = new Uint8Array(P);
  for (let y = 0; y < srcH; y++) for (let x = 0; x < srcW; x++) {
    const i = y * srcW + x, v = L[i] + CONTRAST;
    let a = false, b = false;
    for (let k = 1; k <= R && !a; k++) if (x - k >= 0 && L[i - k] >= v) a = true;
    for (let k = 1; k <= R && !b; k++) if (x + k < srcW && L[i + k] >= v) b = true;
    if (a && b) { stroke[i] = 1; continue; }
    a = false; b = false;
    for (let k = 1; k <= R && !a; k++) if (y - k >= 0 && L[i - k * srcW] >= v) a = true;
    for (let k = 1; k <= R && !b; k++) if (y + k < srcH && L[i + k * srcW] >= v) b = true;
    if (a && b) stroke[i] = 1;
  }

  const share = new Float32Array(N), coreN = new Float32Array(N), coreSum = new Float32Array(N * 3), lineLum = new Float32Array(N);
  for (let gy = 0; gy < rh; gy++) for (let gx = 0; gx < rw; gx++) {
    const x0 = Math.floor(gx * sx), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * sx));
    const y0 = Math.floor(gy * sy), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * sy));
    const c = (gy + oy) * gridW + gx + ox;
    if (c < 0 || c >= N) continue;
    let n = 0, all = 0, lsum = 0;
    for (let y = y0; y < y1 && y < srcH; y++) for (let x = x0; x < x1 && x < srcW; x++) {
      const i = y * srcW + x;
      all++;
      if (!stroke[i]) continue;
      n++; lsum += L[i];
      coreSum[c * 3] += src[i * 3]; coreSum[c * 3 + 1] += src[i * 3 + 1]; coreSum[c * 3 + 2] += src[i * 3 + 2];
    }
    share[c] = all ? n / all : 0;
    coreN[c] = n;
    lineLum[c] = n ? lsum / n : 255;
  }

  const cand = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (share[i] < MIN_SHARE || locked?.has(i)) continue;
    const p = paletteRgb[grid[i]];
    if (!p || lum(...p) < lineLum[i] + DARKER) continue;
    cand[i] = 1;
  }

  // Runs, traced corner to corner.
  const seen = new Uint8Array(N);
  const inks: Array<{ lab: [number, number, number]; thread: number }> = [];
  const used = new Set<number>(grid);
  for (let s = 0; s < N; s++) {
    if (!cand[s] || seen[s]) continue;
    const run = [s];
    seen[s] = 1;
    for (let k = 0; k < run.length; k++) {
      const i = run[k], x = i % gridW, y = (i / gridW) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= gridW || Y >= gridH) continue;
        const j = Y * gridW + X;
        if (cand[j] && !seen[j]) { seen[j] = 1; run.push(j); }
      }
    }
    if (run.length < MIN_RUN) continue;
    const m = [0, 0, 0];
    let n = 0, fill = 0;
    for (const i of run) {
      for (let k = 0; k < 3; k++) m[k] += coreSum[i * 3 + k];
      n += coreN[i];
      fill += lum(...(paletteRgb[grid[i]] ?? [255, 255, 255]));
    }
    fill /= run.length;
    const rgb: [number, number, number] = [m[0] / n, m[1] / n, m[2] / n];
    const want = lab(...rgb);
    // A line must read against what it crosses: its thread is clearly darker
    // than the stitches under it, as near the line's own colour as allows.
    const maxLum = Math.min(lum(...rgb) + DARKER, fill - LINE_CONTRAST);
    const chroma = (l: [number, number, number]) => Math.hypot(l[1], l[2]);
    const hue = (l: [number, number, number]) => (Math.atan2(l[2], l[1]) * 180) / Math.PI;
    const wantNeutral = chroma(want) < NEUTRAL;
    const fits = (c: [number, number, number]) => {
      if (lum(...c) > maxLum) return false;
      const l = lab(...c);
      if (chroma(l) < NEUTRAL) return true;
      if (wantNeutral) return false;
      const d = Math.abs(hue(l) - hue(want)) % 360;
      return (d > 180 ? 360 - d : d) <= LINE_HUE;
    };
    // One thread per ink: a line of about the same colour as one already
    // drawn shares its thread; otherwise a close thread in the chart, or the
    // nearest dark enough thread in the brand.
    let thread = -1;
    for (const ink of inks) {
      const p = paletteRgb[ink.thread];
      if (p && fits(p) && dE(ink.lab, want) < SAME_INK) { thread = ink.thread; break; }
    }
    if (thread < 0) {
      let best = REUSE;
      for (const t of used) {
        const p = paletteRgb[t];
        if (!p || !fits(p)) continue;
        const d = dE(lab(...p), want);
        if (d < best) { best = d; thread = t; }
      }
      if (thread < 0) {
        let bi = -1, bd = Infinity, darkest = 0, dl = Infinity;
        brandRgb.forEach((c, i) => {
          const l = lum(...c);
          // Fallback: the darkest neutral.
          if (chroma(lab(...c)) < NEUTRAL && l < dl) { dl = l; darkest = i; }
          if (!fits(c)) return;
          const d = dE(lab(...c), want);
          if (d < bd) { bd = d; bi = i; }
        });
        thread = indexFor(bi >= 0 ? bi : darkest);
        out.threads++;
      }
      if (thread < 0) continue;
      inks.push({ lab: want, thread });
      used.add(thread);
    }
    for (const i of run) {
      if (grid[i] === thread) continue;
      usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
      usage[String(thread)] = (usage[String(thread)] ?? 0) + 1;
      grid[i] = thread;
      out.stitches++;
    }
    out.lines++;
  }

  // One-stitch gaps in a drawn line are closed: a stitch with the same line
  // thread on two opposite sides (across, down or corner to corner) that has
  // some stroke of its own.
  const lineThreads = new Set(inks.map((k) => k.thread));
  if (lineThreads.size) {
    const snap = grid.slice();
    const opposite = [[-1, 0, 1, 0], [0, -1, 0, 1], [-1, -1, 1, 1], [1, -1, -1, 1], [-1, 0, 1, 1], [-1, 0, 1, -1], [0, -1, 1, 1], [0, -1, -1, 1]];
    for (let y = 1; y < gridH - 1; y++) for (let x = 1; x < gridW - 1; x++) {
      const i = y * gridW + x;
      if (lineThreads.has(snap[i]) || locked?.has(i) || share[i] < MIN_SHARE / 3) continue;
      for (const [ax, ay, bx, by] of opposite) {
        const a = (y + ay) * gridW + x + ax, b = (y + by) * gridW + x + bx;
        if (snap[a] === snap[b] && lineThreads.has(snap[a])) {
          usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
          usage[String(snap[a])] = (usage[String(snap[a])] ?? 0) + 1;
          grid[i] = snap[a];
          out.stitches++;
          break;
        }
      }
    }
  }
  return out;
}

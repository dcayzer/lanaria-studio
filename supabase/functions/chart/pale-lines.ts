// Soft drawn lines on a pale picture (Delaney, 25 Dec 2026: a cream goose on
// an ivory ground charted as background, with only its ribbon, beak and feet
// showing).
//
// A pale subject on a pale ground is told apart by its drawn outline, and a
// painted outline in a soft colour (tan on cream) is usually thinner than a
// stitch: averaged into the stitch it all but vanishes, and the subject goes
// with it. interior-lines.ts brings back dark lines only. Here a stitch that
// is charted pale, but has a clear share of line pixels running through it
// (pixels well darker than the ground), becomes line colour when:
//  - the line carries on through the stitches round it (a run, not a speck);
//  - it lies between pale areas, not beside a coloured shape (whose own edge
//    is already charted);
//  - the stitch is not a solid area of the line colour (that is charted).
// The soft lines of a picture are one ink, so they share one thread: one
// already in the chart when close enough, otherwise the nearest in the brand.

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

const PALE_GROUND = 200;   // the ground must be at least this light
const LINE_DROP = 22;      // a line pixel is at least this much darker than the ground
const PALE_STITCH = 22;    // a stitch counts as pale when within this of the ground's lightness
const MIN_SHARE = 0.1;     // a stitch needs this share of line pixels...
const MAX_SHARE = 0.8;     // ...and no more (a solid area is charted already)
const MIN_RUN = 5;         // a line runs through at least this many stitches
const REUSE = 12;          // CIELAB: a thread already in the chart this close to the line is used

export function traceSoftLines(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, gridW: number, gridH: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: ([number, number, number] | null)[],
  ground: number,
  // The thread for a line colour: an index in the chart's palette (adding the
  // nearest brand thread if need be).
  threadFor: (rgb: [number, number, number]) => number,
  usage: Record<string, number>,
  locked?: Set<number>,
): { lines: number; stitches: number } {
  const out = { lines: 0, stitches: 0 };
  const g = paletteRgb[ground];
  if (!g || lum(...g) < PALE_GROUND) return out;
  const groundLum = lum(...g);
  const N = gridW * gridH;
  const share = new Float32Array(N), count = new Float32Array(N), sum = new Float32Array(N * 3);
  // The core of the line (its darker middle, without the soft edge it fades
  // out with) gives its colour.
  const coreN = new Float32Array(N), coreSum = new Float32Array(N * 3);
  const sx = srcW / rw, sy = srcH / rh;
  for (let gy = 0; gy < rh; gy++) for (let gx = 0; gx < rw; gx++) {
    const x0 = Math.floor(gx * sx), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * sx));
    const y0 = Math.floor(gy * sy), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * sy));
    const c = (gy + oy) * gridW + gx + ox;
    if (c < 0 || c >= N) continue;
    let line = 0, all = 0;
    for (let y = y0; y < y1 && y < srcH; y++) for (let x = x0; x < x1 && x < srcW; x++) {
      const o = (y * srcW + x) * 3;
      all++;
      const l = lum(src[o], src[o + 1], src[o + 2]);
      if (l < groundLum - LINE_DROP) {
        line++; sum[c * 3] += src[o]; sum[c * 3 + 1] += src[o + 1]; sum[c * 3 + 2] += src[o + 2];
        if (l < groundLum - 2 * LINE_DROP) { coreN[c]++; coreSum[c * 3] += src[o]; coreSum[c * 3 + 1] += src[o + 1]; coreSum[c * 3 + 2] += src[o + 2]; }
      }
    }
    share[c] = all ? line / all : 0;
    count[c] = line;
  }
  const pale = (idx: number) => { const p = paletteRgb[idx]; return !!p && lum(...p) >= groundLum - PALE_STITCH; };

  const cand = new Uint8Array(N);
  for (let y = 1; y < gridH - 1; y++) for (let x = 1; x < gridW - 1; x++) {
    const i = y * gridW + x;
    if (locked?.has(i) || !pale(grid[i]) || share[i] < MIN_SHARE || share[i] > MAX_SHARE) continue;
    // Only between pale areas (the subject and the ground, or within the
    // subject): beside a coloured shape, the shape's own edge does the work.
    let besideColour = false;
    for (const j of [i - 1, i + 1, i - gridW, i + gridW]) if (!pale(grid[j])) { besideColour = true; break; }
    if (!besideColour) cand[i] = 1;
  }

  // Runs, traced corner to corner.
  const seen = new Uint8Array(N), drawn = new Uint8Array(N);
  const runs: number[][] = [];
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
    if (run.length >= MIN_RUN) runs.push(run);
  }
  if (!runs.length) return out;
  // The soft lines of one picture are one ink: one thread for all of them,
  // nearest their line pixels taken together.
  const m = [0, 0, 0], core = [0, 0, 0];
  let w = 0, cn = 0, ln = 0;
  for (const run of runs) for (const i of run) {
    for (let k = 0; k < 3; k++) { m[k] += sum[i * 3 + k]; core[k] += coreSum[i * 3 + k]; }
    ln += count[i]; cn += coreN[i];
  }
  w = cn >= ln * 0.25 ? cn : ln;
  const pick = cn >= ln * 0.25 ? core : m;
  const rgb: [number, number, number] = [pick[0] / w, pick[1] / w, pick[2] / w];
  const want = lab(...rgb);
  let thread = -1, best = REUSE;
  for (const t of new Set<number>(grid)) {
    const p = paletteRgb[t];
    if (!p || pale(t)) continue;
    const d = dE(lab(...p), want);
    if (d < best) { best = d; thread = t; }
  }
  if (thread < 0) thread = threadFor(rgb);
  if (thread < 0 || pale(thread)) return out;
  for (const run of runs) {
    for (const i of run) {
      usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
      usage[String(thread)] = (usage[String(thread)] ?? 0) + 1;
      grid[i] = thread;
      drawn[i] = 1;
    }
    out.lines++;
    out.stitches += run.length;
  }

  // One-stitch gaps in a drawn line are closed: a pale stitch with line on
  // two opposite sides (across, down or corner to corner) that has some line
  // pixels of its own.
  const snap = grid.slice();
  const opposite = [[-1, 0, 1, 0], [0, -1, 0, 1], [-1, -1, 1, 1], [1, -1, -1, 1], [-1, 0, 1, 1], [-1, 0, 1, -1], [0, -1, 1, 1], [0, -1, -1, 1]];
  for (let y = 1; y < gridH - 1; y++) for (let x = 1; x < gridW - 1; x++) {
    const i = y * gridW + x;
    if (drawn[i] || locked?.has(i) || !pale(snap[i]) || share[i] < MIN_SHARE / 3) continue;
    for (const [ax, ay, bx, by] of opposite) {
      const a = (y + ay) * gridW + x + ax, b = (y + by) * gridW + x + bx;
      if (drawn[a] && drawn[b] && snap[a] === snap[b]) {
        usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
        usage[String(snap[a])] = (usage[String(snap[a])] ?? 0) + 1;
        grid[i] = snap[a];
        out.stitches++;
        break;
      }
    }
  }
  return out;
}

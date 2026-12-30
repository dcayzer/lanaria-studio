// Is this canvas large enough for this picture? Checked before a chart is made.
//
// The chart engine keeps a line one stitch wide however thin it is drawn, and
// gives an eye or a nose its own stitches, so fine detail alone is no reason to
// warn. Two things still need more stitches than they are given:
//
//   crowding   the picture changes colour more often than there are stitches to
//              show it (the strings of a racket, a crowd of leaves). Something
//              has to be left out.
//   lettering  words whose capitals are too few stitches tall to read.
//
// Checked over the 184 pictures of the chart scorecard on 30 Dec 2026. The
// checks before these warned of small lettering in nineteen of its twenty
// paintings and photographs, two of which have any (Delaney: "Yes go through
// the warnings").
//
// Only the number of stitches matters, not mesh and size separately: 18 mesh at
// 6 inches and 12 mesh at 9 inches are both 108 stitches. So both a larger
// canvas and a finer mesh are offered.
//
// Pure functions on pixels, so they can be tested outside the browser.

export type Pixels = { data: ArrayLike<number>; w: number; h: number };

/** Share of the motif that may be crowded before it is worth saying. */
export const CROWDED_LIMIT = 0.1;
/** Capitals shorter than this, in stitches, lose parts of letters (five typefaces charted at 5 to 12 stitches). */
export const MIN_LETTERING_STITCHES = 9;

// ------------------------------------------------------------------ crowding

const CHANGE = 22; // CIELAB: a change of colour this large is part of the drawing, not its shading
const VIEW = 300; // pixels
const WINDOW = 3; // stitches: more changes than stitches across this many is crowded

function labOf(r: number, g: number, b: number): [number, number, number] {
  const f1 = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const R = f1(r), G = f1(g), B = f1(b);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

type Seen = { lab: Float32Array[]; motif: Uint8Array; w: number; h: number };

/**
 * The picture as the eye takes it in: at most VIEW pixels a side, so that paper
 * grain and single hairs, which nobody would miss, are not counted.
 */
function look(px: Pixels): Seen {
  const k = Math.min(1, VIEW / Math.max(px.w, px.h)), w = Math.max(1, Math.round(px.w * k)), h = Math.max(1, Math.round(px.h * k));
  const lab = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)];
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * px.h) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * px.h) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * px.w) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * px.w) / w));
      let r = 0, g = 0, b = 0, n = 0;
      for (let Y = y0; Y < y1; Y++) for (let X = x0; X < x1; X++) { const i = (Y * px.w + X) * 4; r += px.data[i]; g += px.data[i + 1]; b += px.data[i + 2]; n++; }
      const l = labOf(r / n, g / n, b / n);
      for (let c = 0; c < 3; c++) lab[c][y * w + x] = l[c];
    }
  }
  // The motif is whatever is not the paper round the edge.
  const paper = lab.map((v) => { const e: number[] = []; for (let x = 0; x < w; x++) e.push(v[x], v[(h - 1) * w + x]); for (let y = 0; y < h; y++) e.push(v[y * w], v[y * w + w - 1]); e.sort((a, b) => a - b); return e[e.length >> 1]; });
  const motif = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (Math.hypot(lab[0][i] - paper[0], lab[1][i] - paper[1], lab[2][i] - paper[2]) > 10) motif[i] = 1;
  return { lab, motif, w, h };
}

/** Share of the motif where the picture has more changes of colour than the canvas has stitches. */
export function crowding(picture: Pixels, gridW: number, gridH: number): number {
  return crowded(look(picture), gridW, gridH);
}

function crowded({ lab, motif, w, h }: Seen, gridW: number, gridH: number): number {
  const over = new Uint8Array(w * h);
  // Along a row or column, every rise or fall counts once however soft its
  // edge; `size` is a stitch in pixels.
  const scan = (length: number, size: number, start: number, step: number) => {
    const half = (WINDOW * size) / 2;
    for (const v of lab) {
      const changes: number[] = [];
      let lo = v[start], hi = lo, loAt = 0, hiAt = 0, way = 0;
      for (let k = 1; k < length; k++) {
        const now = v[start + k * step];
        if (way >= 0 && now > hi) { hi = now; hiAt = k; }
        if (way <= 0 && now < lo) { lo = now; loAt = k; }
        if (way >= 0 && hi - now > CHANGE) { if (way) changes.push((loAt + hiAt) / 2); way = -1; lo = now; loAt = k; }
        else if (way <= 0 && now - lo > CHANGE) { if (way) changes.push((loAt + hiAt) / 2); way = 1; hi = now; hiAt = k; }
      }
      if (way) changes.push((loAt + hiAt) / 2);
      // Wherever a window of three stitches holds more than three changes.
      for (let q = 0; q + WINDOW < changes.length; q++) {
        const first = changes[q], last = changes[q + WINDOW];
        for (let k = Math.max(0, Math.ceil(last - half)); k <= Math.min(length - 1, first + half); k++) over[start + k * step] = 1;
      }
    }
  };
  for (let y = 0; y < h; y++) scan(w, w / gridW, y * w, 1);
  for (let x = 0; x < w; x++) scan(h, h / gridH, x, w);
  let all = 0, tight = 0;
  for (let i = 0; i < w * h; i++) if (motif[i]) { all++; tight += over[i]; }
  return all ? tight / all : 0;
}

// ----------------------------------------------------------------- lettering

const LUMA_CONTRAST = 45, HUE_CONTRAST = 70, BACKGROUND_RADIUS = 80;
const FEWEST_LETTERS = 5;

type Mark = { top: number; bottom: number; left: number; right: number; n: number; stroke: number; open: boolean; rgb: [number, number, number] };
const high = (m: Mark) => m.bottom - m.top + 1, wide = (m: Mark) => m.right - m.left + 1;
const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };

/** Mean of a square window around every pixel. */
function localMean(v: Float32Array, w: number, h: number, r: number): Float32Array {
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += v[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      out[y * w + x] = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/** The separate marks in a mask that are the size of letters. */
function marksOf(ink: Uint8Array, px: Pixels): Mark[] {
  const { data, w, h } = px, out: Mark[] = [], stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (ink[start] !== 1) continue;
    ink[start] = 2; stack.push(start);
    let top = h, bottom = 0, left = w, right = 0, n = 0, edge = 0, r = 0, g = 0, b = 0;
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p / w) | 0;
      n++; r += data[p * 4]; g += data[p * 4 + 1]; b += data[p * 4 + 2];
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !ink[p - 1] || !ink[p + 1] || !ink[p - w] || !ink[p + w]) edge++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (ink[q] === 1) { ink[q] = 2; stack.push(q); }
      }
    }
    const bw = right - left + 1, bh = bottom - top + 1;
    if (bh < 5 || n < 8 || bw > 0.4 * w || bh > 0.4 * h) continue;
    out.push({ top, bottom, left, right, n, stroke: (2 * n) / Math.max(1, edge), open: n / (bw * bh) < 0.72, rgb: [r / n, g / n, b / n] });
  }
  return out;
}

/** Height of the capitals in a row: most of its tallest marks, not one stray. */
const capitals = (row: Mark[]) => { const v = row.map(high).sort((a, b) => a - b); return v[Math.floor(0.8 * (v.length - 1))]; };

/** Rows of marks that sit, and are drawn, as letters are. */
function rowsOf(marks: Mark[]): Mark[][] {
  const byLeft = [...marks].sort((a, b) => a.left - b.left), used = new Set<Mark>(), rows: Mark[][] = [];
  for (const first of byLeft) {
    if (used.has(first)) continue;
    const row = [first];
    for (let last = first; ;) {
      const H = Math.max(...row.slice(-4).map(high));
      const next = byLeft.find((m) => {
        if (m.left < last.left || used.has(m) || row.includes(m)) return false;
        const gap = m.left - last.right;
        if (gap > 0.95 * H || gap < -0.35 * H) return false;
        const shared = Math.min(m.bottom, last.bottom) - Math.max(m.top, last.top) + 1, lo = Math.min(high(m), high(last)), hi = Math.max(high(m), high(last));
        return shared >= 0.5 * lo && hi <= 2.4 * lo
          && Math.max(m.stroke, last.stroke) <= 1.7 * Math.min(m.stroke, last.stroke)
          && Math.hypot(m.rgb[0] - last.rgb[0], m.rgb[1] - last.rgb[1], m.rgb[2] - last.rgb[2]) <= 45;
      });
      if (!next) break;
      row.push(next); last = next;
    }
    if (row.length < 4) continue;
    const H = capitals(row);
    // Most of them stand on one line, level or a little on the slope.
    const centre = (m: Mark) => (m.left + m.right) / 2, slopes: number[] = [];
    for (let i = 0; i < row.length; i++) for (let j = i + 1; j < row.length; j++) slopes.push((row[j].bottom - row[i].bottom) / Math.max(1, centre(row[j]) - centre(row[i])));
    const slope = middle(slopes), base = middle(row.map((m) => m.bottom - slope * centre(m)));
    if (Math.abs(slope) > 0.35 || row.filter((m) => Math.abs(m.bottom - slope * centre(m) - base) <= Math.max(1, 0.1 * H)).length < 0.7 * row.length) continue;
    if (row.filter((m) => m.open).length < 0.5 * row.length || row.filter((m) => wide(m) < 1.7 * H).length < 0.8 * row.length) continue;
    // Marks all alike are a pattern (a fence, a row of dots), not words.
    const spread = (v: number[]) => { const mean = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) / mean; };
    if ((spread(row.map(wide)) < 0.08 && spread(row.map((m) => m.n)) < 0.05) || middle(row.map((m) => m.stroke)) > 0.45 * H) continue;
    for (const m of row) used.add(m);
    rows.push(row);
  }
  return rows;
}

export interface Lettering {
  /** Height of the capitals, as a share of the picture's width. */
  height: number;
  letters: number;
}

/**
 * Words in a picture, of any colour. Not text recognition: rows of small marks
 * of one colour and one weight of line, standing on a line, with clear space
 * round them. Joined-up handwriting is not found.
 */
export function findLettering(px: Pixels): Lettering | null {
  const { data, w, h } = px, n = w * h, R = BACKGROUND_RADIUS;
  const luma = new Float32Array(n), rg = new Float32Array(n), by = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    luma[i] = 0.299 * r + 0.587 * g + 0.114 * b; rg[i] = r - g; by[i] = (r + g) / 2 - b;
  }
  const ml = localMean(luma, w, h, R), mrg = localMean(rg, w, h, R), mby = localMean(by, w, h, R);
  const darker = new Uint8Array(n), lighter = new Uint8Array(n), hue = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const dl = luma[i] - ml[i];
    if (dl < -LUMA_CONTRAST) darker[i] = 1;
    else if (dl > LUMA_CONTRAST) lighter[i] = 1;
    if (Math.hypot(rg[i] - mrg[i], by[i] - mby[i]) > HUE_CONTRAST) hue[i] = 1;
  }
  // Each kind of contrast is judged on its own, so that no word is counted twice.
  let best: number[] = [];
  for (const mask of [darker, lighter, hue]) {
    const marks = marksOf(mask, px), all = rowsOf(marks), inRow = new Set(all.flat());
    // Rows among as many marks that are in none (leaves, a basket) are texture.
    const rows = all.filter((r) => {
      const H = Math.max(...r.map(high)), x0 = Math.min(...r.map((m) => m.left)) - H, x1 = Math.max(...r.map((m) => m.right)) + H, y0 = Math.min(...r.map((m) => m.top)) - H, y1 = Math.max(...r.map((m) => m.bottom)) + H;
      return marks.filter((m) => !inRow.has(m) && m.right > x0 && m.left < x1 && m.bottom > y0 && m.top < y1).length <= 0.5 * r.length;
    });
    const heights = rows.flatMap((r) => r.map(() => capitals(r)));
    if (heights.length >= FEWEST_LETTERS && heights.length > best.length) best = heights;
  }
  // Marks under a fortieth of the width are specks, or print too fine to matter.
  return best.length && middle(best) >= w / 40 ? { height: middle(best) / w, letters: best.length } : null;
}

// ------------------------------------------------------------------- advice

export interface CanvasAdvice {
  mesh: number;
  widthIn: number;
  heightIn: number;
}

export interface FitWarning {
  /** Share of the motif that is crowded, when that is worth saying. */
  crowded: number | null;
  /** Height of the capitals in stitches, when they are too short to read. */
  letteringStitches: number | null;
  /** The same shape of canvas, large enough, on the same mesh. */
  larger: CanvasAdvice | null;
  /** The same size of canvas on a finer mesh, if that is enough. */
  finer: CanvasAdvice | null;
}

/**
 * What to tell the stitcher before charting `px` (the picture as it lies on the
 * canvas), or null when the canvas is large enough.
 */
export function checkCanvasFit(px: Pixels, canvas: CanvasAdvice, meshes: readonly number[], maxSideIn = 24): FitWarning | null {
  const grid = (scale: number, mesh = canvas.mesh): [number, number] => [Math.max(1, Math.round(canvas.widthIn * scale * mesh)), Math.max(1, Math.round(canvas.heightIn * scale * mesh))];
  const [gridW, gridH] = grid(1);
  const lettering = findLettering(px), tall = lettering ? lettering.height * gridW : Infinity, small = tall < MIN_LETTERING_STITCHES;
  const seen = look(px), tight = crowded(seen, gridW, gridH), busy = tight > CROWDED_LIMIT;
  if (!small && !busy) return null;
  const holds = (w: number, h: number) => (!lettering || lettering.height * w >= MIN_LETTERING_STITCHES) && crowded(seen, w, h) <= CROWDED_LIMIT;
  const finer = [...meshes].sort((a, b) => a - b).find((m) => m > canvas.mesh && holds(...grid(1, m)));
  // The next half inch up that is enough, in steps of about an eighth.
  let larger: CanvasAdvice | null = null;
  const long = Math.max(canvas.widthIn, canvas.heightIn);
  for (let side = Math.floor(long * 2) / 2 + 0.5; side <= maxSideIn; side = Math.max(side + 0.5, Math.round(side * 1.12 * 2) / 2)) {
    if (!holds(...grid(side / long))) continue;
    const half = (v: number) => Math.round(((v * side) / long) * 2) / 2;
    larger = { mesh: canvas.mesh, widthIn: half(canvas.widthIn), heightIn: half(canvas.heightIn) };
    break;
  }
  return { crowded: busy ? tight : null, letteringStitches: small ? tall : null, larger, finer: finer ? { ...canvas, mesh: finer } : null };
}

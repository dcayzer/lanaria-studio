// Charts a shaded picture: a painting, a scan, a photograph.
//
// The main route averages the picture under each stitch, groups the averages
// into colours, and then runs some forty repair passes over the result. Each
// pass was written for one picture and knows nothing of the others. Measured
// over 118 pictures, the finished chart was further from the picture than the
// chart it started from.
//
// This route has no repair passes. It writes down once what a good chart is,
// as a cost, and looks for the cheapest chart:
//
//   likeness   each stitch should be the colour most of its patch of the
//              picture is. Parts that stand out from what is round them (an
//              eye, a drawn line) count for more than their size.
//   smoothness two neighbouring stitches of different colours cost something,
//              and next to nothing where the picture itself has an edge.
//   strays     one or two stitches on their own cost extra.
//   threads    every thread costs something, so a shade is only used where it
//              earns its place.
//
// Threads are chosen from the brand's own card from the start, so nothing is
// matched, merged, folded or culled afterwards.
import { ciede2000 } from "./chartability.ts";
import { rgbToLab } from "./colour-match.ts";
import { fitPicture, type Fit } from "./fit-picture.ts";
import { laySlopes } from "./slopes.ts";

export const GROUND = -1;
type RGB = [number, number, number];
type Lab = [number, number, number];

/** Samples across one stitch: 4, or fewer on a very large canvas, where the picture has no more to give. */
let S = 4;
/** Paper grain, brush hairs and printing dots finer than this many stitches are blended, as the eye blends them. */
const GRAIN = 0.32;
/** Cost of a pair of unlike neighbours where the picture has no edge. */
const SMOOTH = 2.6;
/** Contrast between two stitches at which the picture has an edge of its own. */
const EDGE = 6;
const STRAY = [0, 14, 7];
/** A colour difference of this much is felt at half its size. */
const UNSEEN = 4;
/** A few stitches of a colour nothing else comes near (an orange foot) outweigh many of a near shade: a stitch this far out counts double. */
const ACCENT = 8;
/** Cost of a thread, times the square root of the stitches in the design. */
const THREAD = 8.5;
/** How much more a part that stands out counts. */
const STANDOUT = 2.2;
/** A thread is tried when it would save this much of its cost on a full canvas... */
const POOL = 0.5;
/** ...and less on a design of fewer stitches than this, where a few stitches of a colour (the green of a frog's head) are much of what there is to see. */
const SPARSE = 1300;
/** The picture this far from its plain ground is the design. */
const APART = 3;
/** A design of no more stitches than this is tried at every quarter stitch. */
const NUDGE = 2500;
/** How far off a thread may be that is tried in place of another, and how many times round. */
const SWAP_REACH = 18;
const SWAPS = 3;
/** An eye up to this many stitches in size is given one to itself. */
const ONE_EYE = 1.3;
/** ...in a thread already in use, where there is one this near. */
const EYE_NEAR = 12;
/** What stands out wins its stitch by its full weight, but speaks for it with only part of it (0 all, 1 none). */
const EASE = 0.5;
/** ...less so where everything round it is busy too (fur, leaves). */
const BUSY = 1.6;
/** How strongly a line much thinner than a stitch is charted: 1 as faint as it looks from afar, 0 in its full colour. */
const FAINT = 0.6;
/** Light and dark make the shape, so a wrong depth counts extra as well (a highlight must not be darker than what is round it). */
const DEPTH = 0.3;
/** A thread brighter than the picture jars more than one duller (a mauve eye on a fox). */
const VIVID = 0.4;
/** ...and a colour that has gone grey is a loss too (the green of a duck's neck). */
const DULL = 0.4;
/** What a stitch pays for a colour that is nowhere in its patch of the picture: half red and half green is not grey. */
const ABSENT = 0.6;
/** A line is this much darker than both its sides, is no wider than this and no shorter, in stitches. */
const LINE_SET = 5;
const LINE_WIDE = 1.2;
const LINE_LONG = 3;
/** How much a line's row of stitches is the line, and how much what lies either side. */
const LINE_SHARE = 0.75;
const LINE_FULL = 1.6;
/** A line this wide, in stitches, and this near the colour of a fitted one is in the same ink. */
const SAME_INK_WIDE = 0.35;
const SAME_INK = 14;
/** How far out from its middle, in stitches, a spot has ended. */
const SPOT = 0.8;
/** How much extra a wrong hue counts. */
const HUE = 1;
/** A picture has a plain ground when this much of its rim is one colour. */
const RIM_PLAIN = 0.8;
const GROUND_DE = 5;

/** The grid holds places in `threads`, or GROUND; `ground` is the thread nearest the plain ground, if there is one. */
export type Shaded = { grid: Int16Array; threads: number[]; ground: number | null };
export type ShadeReport = { sides: number; slopes: number; ground: boolean; lit: boolean; lines: number; candidates: number; threads: number; dropped: number; moved: number; swapped: number };

/** Differences too small to see count for little; large ones count in full. */
const felt = (d: number) => (d * d) / (d + UNSEEN);

function blur(src: Float32Array, W: number, H: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigma * 2.6)), k = new Float32Array(2 * r + 1);
  let t = 0;
  for (let i = -r; i <= r; i++) t += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= t;
  const mid = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let i = -r; i <= r; i++) { const u = x + i; v += k[i + r] * src[y * W + (u < 0 ? 0 : u >= W ? W - 1 : u)]; }
    mid[y * W + x] = v;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let i = -r; i <= r; i++) { const u = y + i; v += k[i + r] * mid[(u < 0 ? 0 : u >= H ? H - 1 : u) * W + x]; }
    out[y * W + x] = v;
  }
  return out;
}

/** The picture brought to S samples a stitch, by area. */
function sample(rgb: Uint8Array, W: number, H: number, w: number, h: number): Float32Array[] {
  const out = [0, 1, 2].map(() => new Float32Array(w * h));
  for (let y = 0; y < h; y++) {
    const y0 = (y * H) / h, y1 = ((y + 1) * H) / h;
    for (let x = 0; x < w; x++) {
      const x0 = (x * W) / w, x1 = ((x + 1) * W) / w;
      let r = 0, g = 0, b = 0, t = 0;
      for (let v = Math.floor(y0); v < y1; v++) for (let u = Math.floor(x0); u < x1; u++) {
        const a = (Math.min(v + 1, y1) - Math.max(v, y0)) * (Math.min(u + 1, x1) - Math.max(u, x0)), i = (v * W + u) * 3;
        r += rgb[i] * a; g += rgb[i + 1] * a; b += rgb[i + 2] * a; t += a;
      }
      const o = y * w + x;
      out[0][o] = r / t; out[1][o] = g / t; out[2][o] = b / t;
    }
  }
  return out;
}

/**
 * A page photographed by hand is darker on one side. When the rim is one pale,
 * plain paper under a smooth fall of light, the light is taken out, so that the
 * paper is one colour and not three.
 */
function evenLight(c: Float32Array[], w: number, h: number): boolean {
  const pts: number[] = [], rim: boolean[] = [];
  const step = Math.max(2, Math.round(Math.max(w, h) / 90)), edge = Math.max(S, Math.round(Math.min(w, h) * 0.05));
  for (let y = 1; y < h; y += step) for (let x = 1; x < w; x += step) { pts.push(y * w + x); rim.push(x < edge || y < edge || x >= w - edge || y >= h - edge); }
  const rims = rim.filter(Boolean).length;
  const basis = (i: number) => { const x = (i % w) / w - 0.5, y = ((i / w) | 0) / h - 0.5; return [1, x, y, x * x, x * y, y * y]; };
  const lum = (i: number) => Math.log(Math.max(4, 0.3 * c[0][i] + 0.59 * c[1][i] + 0.11 * c[2][i]));
  let on = pts.map((_, q) => rim[q]), fit: number[] | null = null;
  for (const slack of [0.16, 0.1, 0.07, 0.05, 0.05]) {
    fit = leastSquares(pts.filter((_, q) => on[q]).map((i) => [basis(i), lum(i)]));
    if (!fit) return false;
    on = pts.map((i) => Math.abs(lum(i) - basis(i).reduce((t, b, k) => t + b * fit![k], 0)) < slack);
    if (on.filter(Boolean).length < 40) return false;
  }
  const paper = pts.filter((_, q) => on[q]);
  if (on.filter((v, q) => v && rim[q]).length < 0.75 * rims || paper.length < 0.2 * pts.length) return false;
  const light = (i: number) => Math.exp(basis(i).reduce((t, b, k) => t + b * fit![k], 0));
  const all = paper.map(light).sort((a, b) => a - b), hi = all[Math.floor(all.length * 0.98)];
  const seen = pts.filter((_, q) => on[q] && rim[q]).map(lum).sort((a, b) => a - b), fall = seen[Math.floor(seen.length * 0.95)] - seen[Math.floor(seen.length * 0.05)];
  const m = [0, 1, 2].map((k) => paper.reduce((t, i) => t + c[k][i], 0) / paper.length), l = rgbToLab(m[0] + 1e-4, m[1], m[2]);
  if (fall < 0.08 || l[0] < 55 || l[2] < -4 || Math.hypot(l[1], l[2]) > 34) return false;
  for (let i = 0; i < w * h; i++) { const g = Math.min(1.6, hi / light(i)); for (let k = 0; k < 3; k++) c[k][i] = Math.min(255, c[k][i] * g); }
  return true;
}

function leastSquares(rows: [number[], number][]): number[] | null {
  const n = 6, M = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  for (const [b, v] of rows) for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i][j] += b[i] * b[j]; M[i][n] += b[i] * v; }
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-9) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let j = i; j <= n; j++) M[r][j] -= f * M[i][j]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

function labs(c: Float32Array[], n: number): Float32Array[] {
  const out = [0, 1, 2].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) { const l = rgbToLab(c[0][i] + 1e-4, c[1][i], c[2][i]); out[0][i] = l[0]; out[1][i] = l[1]; out[2][i] = l[2]; }
  return out;
}

/**
 * The eyes the vision model pointed to (eyes.ts). It is good at knowing an eye
 * and poor at placing it, so the darkest spot near each mark is the eye, and
 * it counts as much as anything in the picture can.
 */
function markEyes(eyes: { x: number; y: number }[], R: Float32Array[], small: Line[], L: Float32Array, mean: Float32Array, stand: Float32Array, round: Float32Array, weight: Float32Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (const e of eyes) {
    const x0 = e.x * w, y0 = e.y * h, r = Math.max(1.5 * S, 0.02 * Math.max(w, h));
    let b = -1, bv = 5;
    for (let y = Math.max(0, Math.ceil(y0 - r)); y <= Math.min(h - 1, y0 + r); y++) for (let x = Math.max(0, Math.ceil(x0 - r)); x <= Math.min(w - 1, x0 + r); x++) {
      const i = y * w + x, v = (mean[i] - L[i]) * (1 - 0.5 * Math.hypot(x - x0, y - y0) / r);
      if (v > bv) { bv = v; b = i; }
    }
    if (b < 0) continue;
    const bx = b % w, by = (b / w) | 0, deep = mean[b] - L[b], q = Math.ceil(0.75 * S);
    // An eye no bigger than a stitch gets one of its own, wherever it falls: a
    // half each to two would leave both a mixture and neither an eye.
    let core = b;
    for (const d of [1, -1, w, -w, w + 1, w - 1, 1 - w, -1 - w]) if (b + d >= 0 && b + d < w * h && R[0][b + d] < R[0][core]) core = b + d;
    const part = [core], seen = new Set(part);
    for (let j = 0; j < part.length && part.length <= ONE_EYE * S * S; j++) for (const d of [1, -1, w, -w]) {
      const i = part[j] + d;
      if (i < 0 || i >= w * h || seen.has(i) || mean[b] - R[0][i] < 0.6 * (mean[b] - R[0][core])) continue;
      seen.add(i); part.push(i);
    }
    if (part.length <= ONE_EYE * S * S) {
      let x = 0, y = 0, ink = part[0];
      for (const i of part) { x += i % w; y += (i / w) | 0; if (R[0][i] < R[0][ink]) ink = i; }
      const own: Lab = [R[0][ink], R[1][ink], R[2][ink]];
      small.push({ points: [[(x / part.length + 0.5) / S, (y / part.length + 0.5) / S]], width: 1, ink: own, colour: own });
      continue;
    }
    for (let y = Math.max(0, by - q); y <= Math.min(h - 1, by + q); y++) for (let x = Math.max(0, bx - q); x <= Math.min(w - 1, bx + q); x++) {
      const i = y * w + x;
      if (Math.hypot(x - bx, y - by) > 0.75 * S || mean[b] - L[i] < 0.4 * deep) continue;
      out[i] = 1; stand[i] = 1; round[i] = 1; weight[i] = 1 + 2 * STANDOUT;
    }
  }
  return out;
}

/** 1 at the middle of a spot (an eye), 0 along a line or on a slope. */
function roundness(L: Float32Array, A: Float32Array, B: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h), q = SPOT * S | 0;
  for (let y = q; y < h - q; y++) for (let x = q; x < w - q; x++) {
    const i = y * w + x;
    let top = 0;
    for (const c of [L, A, B]) {
      // how far the middle is from each of the four pairs of opposite points
      let low = Infinity, high = 0;
      for (const d of [q, q * w, q * w + q, q * w - q]) {
        const a = c[i] - c[i - d], b = c[i] - c[i + d], v = a * b <= 0 ? 0 : Math.min(Math.abs(a), Math.abs(b));
        if (v < low) low = v;
        if (v > high) high = v;
      }
      if (high > 8) top = Math.max(top, Math.min(1, Math.max(0, low / high - 0.25) * 2));
    }
    out[i] = top;
  }
  return out;
}

/**
 * Blending the grain also fades whatever is small. A part that stands out
 * gets its own colour back: all of it when it nearly fills a stitch, part of
 * it when it is a hairline, so a fine line stays a fine line. Then a sample on
 * the blurred rim of a shape goes over to the side it is nearest, so that no
 * stitch is charted in a colour that is only the mixture of two.
 */
function sharpen(R: Float32Array[], P: Float32Array[], mean: Float32Array[], con: Float32Array, stand: Float32Array, round: Float32Array, w: number, h: number): Float32Array[] {
  const n = w * h, V = P.map((c) => Float32Array.from(c));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (stand[i] <= 0) continue;
    const d0 = P[0][i] - mean[0][i], d1 = P[1][i] - mean[1][i], d2 = P[2][i] - mean[2][i], c = con[i];
    let far = c, at = -1;
    for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
      const j = v * w + u, p = ((R[0][j] - mean[0][i]) * d0 + (R[1][j] - mean[1][i]) * d1 + (R[2][j] - mean[2][i]) * d2) / c;
      if (p > far) { far = p; at = j; }
    }
    if (at < 0) continue;
    const g = Math.pow(c / far, FAINT * (1 - round[i]));
    for (let k = 0; k < 3; k++) { const full = mean[k][i] + (R[k][at] - mean[k][i]) * g; V[k][i] = P[k][i] + stand[i] * (full - P[k][i]); }
  }
  const slope = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, l = x ? i - 1 : i, r = x < w - 1 ? i + 1 : i, u = y ? i - w : i, d = y < h - 1 ? i + w : i;
    let t = 0;
    for (let k = 0; k < 3; k++) t += (P[k][l] - P[k][r]) ** 2 + (P[k][u] - P[k][d]) ** 2;
    slope[i] = Math.sqrt(t);
  }
  const out = V.map((c) => Float32Array.from(c));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (slope[i] < 6) continue;
    let b = i;
    for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) { const j = v * w + u; if (slope[j] < slope[b] * 0.8) b = j; }
    if (b !== i) for (let k = 0; k < 3; k++) out[k][i] = V[k][b];
  }
  return out;
}

export function shadePicture(
  rgb: Uint8Array, W: number, H: number, gridW: number, gridH: number,
  threads: RGB[], maxColours?: number, eyes: { x: number; y: number }[] = [],
): { shaded: Shaded; report: ShadeReport } {
  S = Math.max(2, Math.min(4, Math.floor(900 / Math.max(gridW, gridH))));
  const w = gridW * S, h = gridH * S, n = w * h, N = gridW * gridH;
  const fitted = fitPicture(rgb, W, H, gridW, gridH);
  const raw = sample(fitted ? fitted.rgb : rgb, W, H, w, h), lit = evenLight(raw, w, h), ch = raw.map((c) => blur(c, w, h, GRAIN * S));
  // A stitch that was fitted is one colour, and nothing beside it washes in.
  if (fitted) for (let i = 0; i < n; i++) { const c = ((i / w / S) | 0) * gridW + (((i % w) / S) | 0); if (fitted.plain[c]) for (let k = 0; k < 3; k++) raw[k][i] = ch[k][i] = fitted.colours[fitted.part[c]][k]; }
  const R = labs(raw, n), P = labs(ch, n);

  // ---- what stands out: contrast with the surroundings, judged against how busy they are
  const mean = P.map((c) => blur(c, w, h, 1.3 * S));
  const con = new Float32Array(n);
  for (let i = 0; i < n; i++) con[i] = Math.hypot(P[0][i] - mean[0][i], P[1][i] - mean[1][i], P[2][i] - mean[2][i]);
  const round = roundness(P[0], P[1], P[2], w, h);
  const busy = blur(con, w, h, 3 * S), stand = new Float32Array(n), weight = new Float32Array(n);
  for (let i = 0; i < n; i++) { stand[i] = Math.min(1, Math.max(0, con[i] - 3) / (6 + BUSY * busy[i])); weight[i] = 1 + STANDOUT * stand[i] * (1 + round[i]); }
  const smallEyes: Line[] = [], eye = markEyes(eyes, R, smallEyes, P[0], mean[0], stand, round, weight, w, h);
  const [L, A, B] = sharpen(R, P, mean, con, stand, round, w, h);

  // ---- the picture's colours, in bins too fine to see, and how each thread stands to each
  const binOf = new Int32Array(n), bins = new Map<number, number>(), sum: number[][] = [];
  for (let i = 0; i < n; i++) {
    const key = (Math.round(L[i] / 3) + 8) * 1000000 + (Math.round(A[i] / 4) + 100) * 1000 + Math.round(B[i] / 4) + 100;
    let b = bins.get(key);
    if (b === undefined) { b = sum.length; bins.set(key, b); sum.push([0, 0, 0, 0, 0]); }
    binOf[i] = b;
    const s = sum[b]; s[0] += L[i]; s[1] += A[i]; s[2] += B[i]; s[3]++; s[4] += weight[i];
  }
  const F = sum.length, binLab = sum.map((s) => [s[0] / s[3], s[1] / s[3], s[2] / s[3]] as Lab);

  // ---- the ground: one plain colour round the rim
  const ground = findGround(L, A, B, ch, w, h);
  const thrLab = threads.map((t) => rgbToLab(t[0], t[1], t[2])), T = threads.length;
  const far = (a: Lab, b: Lab) => {
    const ca = Math.hypot(a[1], a[2]), cb = Math.hypot(b[1], b[2]);
    const turn = HUE * Math.sqrt(Math.max(0, 2 * (ca * cb - a[1] * b[1] - a[2] * b[2])));
    return felt(Math.hypot(ciede2000(a, b), turn, DEPTH * (a[0] - b[0])) + VIVID * Math.max(0, cb - ca - 4) + DULL * Math.max(0, ca - cb - 5));
  };
  const table = new Float32Array(F * T);
  for (let f = 0; f < F; f++) for (let t = 0; t < T; t++) table[f * T + t] = far(binLab[f], thrLab[t]);
  const toGround = ground ? Float32Array.from(binLab, (l) => far(l, ground.lab)) : null;

  // ---- candidates: the threads that between them serve the whole picture best
  const best = new Float32Array(F).fill(toGround ? 0 : 60);
  if (toGround) best.set(toGround);
  const cand: number[] = [];
  const per = 1 / (S * S);
  // The stitches the design takes up: what is not the plain ground round it.
  let drawn = 0;
  for (let f = 0; f < F; f++) if (!toGround || toGround[f] > APART) drawn += sum[f][3] * per;
  const worth = THREAD * Math.min(POOL * Math.sqrt(N), Math.sqrt(drawn) * drawn / SPARSE);
  while (cand.length < 48) {
    let pick = -1, gain = 0;
    for (let t = 0; t < T; t++) {
      let g = 0;
      for (let f = 0; f < F; f++) { const d = best[f] - table[f * T + t]; if (d > 0) g += d * sum[f][4]; }
      if (g > gain) { gain = g; pick = t; }
    }
    if (pick < 0 || gain * per < worth) break;
    cand.push(pick);
    for (let f = 0; f < F; f++) best[f] = Math.min(best[f], table[f * T + pick]);
  }

  // An eye is too few stitches to call for a thread, but not to have one.
  for (const e of smallEyes) { let t = 0; for (let k = 1; k < T; k++) if (far(e.ink, thrLab[k]) < far(e.ink, thrLab[t])) t = k; if (!cand.some((k) => far(e.ink, thrLab[k]) < EYE_NEAR)) cand.push(t); }

  // ---- drawn lines: each has its own row of stitches, and no part in any other stitch
  const lines = [...smallEyes, ...drawnSpots(R, P, mean, con, stand, round, w, h), ...sameInk(drawnLines(R, P, busy, w, h, fitted && ((x, y) => fitted.drawn[Math.floor(((y + 0.5) * H) / h) * W + Math.floor(((x + 0.5) * W) / w)] === 1)), fitted)];
  const onLine = new Uint8Array(n);
  lines.forEach((l) => {
    const r = (l.width / 2 + 0.2) * S;
    for (const [px, py] of l.points) for (let y = Math.max(0, Math.ceil(py * S - 0.5 - r)); y <= Math.min(h - 1, py * S - 0.5 + r); y++) for (let x = Math.max(0, Math.ceil(px * S - 0.5 - r)); x <= Math.min(w - 1, px * S - 0.5 + r); x++) if (!eye[y * w + x] && Math.hypot(x + 0.5 - px * S, y + 0.5 - py * S) <= r) onLine[y * w + x] = 1;
  });
  const inkCost = lines.map((l) => { const v = new Float32Array(cand.length + 1); cand.forEach((t, k) => v[k] = far(l.colour, thrLab[t])); if (ground) v[cand.length] = far(l.colour, ground.lab); return v; });

  // ---- likeness cost of every candidate at every stitch; the ground is the last column
  const K = cand.length + (ground ? 1 : 0), G = ground ? K - 1 : -1;
  // The chart with the picture moved right and down by so many samples, less than a stitch.
  const lay = (sx: number, sy: number) => {
    const rows = lines.map((l) => rowOf(sx || sy ? l.points.map(([x, y]) => [x + sx / S, y + sy / S] as [number, number]) : l.points, gridW, gridH));
    const inkOf = new Int32Array(N).fill(-1);
    rows.forEach((row, q) => { for (const c of row) if (inkOf[c] < 0) inkOf[c] = q; });
    for (let i = 0; i < n; i++) if (eye[i]) { const x = (((i % w) + sx) / S) | 0, y = ((((i / w) | 0) + sy) / S) | 0; if (x < gridW && y < gridH) inkOf[y * gridW + x] = -1; }
    const sampleAt = (x: number, y: number) => Math.max(0, y - sy) * w + Math.max(0, x - sx);
    const like = new Float32Array(N * K), cell = new Float32Array(N * 3), seen = new Float32Array(K);
    for (let gy = 0; gy < gridH; gy++) for (let gx = 0; gx < gridW; gx++) {
      const c = gy * gridW + gx;
      let heed = 0, spot = 0;
      seen.fill(Infinity);
      for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) {
        const i = sampleAt(gx * S + u, gy * S + v), f = binOf[i], a = weight[i] * per * (onLine[i] ? 0.05 : 1);
        for (let k = 0; k < K; k++) { const d = k === G ? toGround![f] : table[f * T + cand[k]]; like[c * K + k] += a * d; if (d < seen[k]) seen[k] = d; }
        heed += a; if (round[i] * stand[i] > spot) spot = round[i] * stand[i];
        cell[c * 3] += L[i] * per; cell[c * 3 + 1] += A[i] * per; cell[c * 3 + 2] += B[i] * per;
      }
      const ease = inkOf[c] < 0 ? Math.pow(heed, -EASE * (1 - 0.6 * spot)) : (1 - LINE_SHARE) / heed;
      for (let k = 0; k < K; k++) like[c * K + k] = like[c * K + k] * ease + (inkOf[c] < 0 ? ABSENT * Math.max(0, seen[k] - 5) : 0);
      if (inkOf[c] >= 0) for (let k = 0; k < K; k++) like[c * K + k] += LINE_FULL * LINE_SHARE * inkCost[inkOf[c]][k];
    }
    // ---- cost of unlike neighbours: right, down, and the two diagonals
    const DIR: [number, number, number][] = [[1, 0, 1], [0, 1, 1], [1, 1, 0.5], [-1, 1, 0.5]];
    const pair = DIR.map(() => new Float32Array(N));
    const stir = new Float32Array(N);
    for (let c = 0; c < N; c++) { const gx = c % gridW, gy = (c / gridW) | 0; stir[c] = busy[sampleAt(gx * S + (S >> 1), gy * S + (S >> 1))]; }
    DIR.forEach(([dx, dy, s], q) => {
      for (let y = 0; y + dy < gridH; y++) for (let x = Math.max(0, -dx); x < Math.min(gridW, gridW - dx); x++) {
        const c = y * gridW + x, d = c + dy * gridW + dx;
        const e = Math.hypot(cell[c * 3] - cell[d * 3], cell[c * 3 + 1] - cell[d * 3 + 1], cell[c * 3 + 2] - cell[d * 3 + 2]);
        const at = EDGE + 0.8 * stir[c];
        pair[q][c] = SMOOTH * s * (0.12 + 0.88 * Math.exp(-(e * e) / (at * at)));
      }
    });

    // Where the picture was fitted to the grid its parts are known: the edge
    // between two of them is an edge, and each holds together.
    if (fitted) {
      const part = fitted.part;
      DIR.forEach(([dx, dy, s], q) => { for (let y = 0; y + dy < gridH; y++) for (let x = Math.max(0, -dx); x < Math.min(gridW, gridW - dx); x++) { const c = y * gridW + x, d = c + dy * gridW + dx; if (part[c] < 0 || part[d] < 0) continue; pair[q][c] = part[c] === part[d] ? Math.max(pair[q][c], SMOOTH * s) : 0.1 * SMOOTH * s; } });
    }

    // A line is an edge along its sides, and holds together along its length.
    DIR.forEach(([dx, dy, s], q) => { for (let y = 0; y + dy < gridH; y++) for (let x = Math.max(0, -dx); x < Math.min(gridW, gridW - dx); x++) { const c = y * gridW + x, d = c + dy * gridW + dx; if (inkOf[c] !== inkOf[d]) pair[q][c] *= 0.3; } });
    for (const row of rows) for (let i = 1; i < row.length; i++) {
      const c = Math.min(row[i], row[i - 1]), d = Math.max(row[i], row[i - 1]);
      DIR.forEach(([dx, dy], q) => { if (c + dy * gridW + dx === d && Math.abs(d % gridW - c % gridW) <= 1) pair[q][c] = 2 * SMOOTH; });
    }

    const board = new Board(gridW, gridH, K, like, DIR, pair);
    board.start();
    board.settle();
    const price = THREAD * Math.sqrt(board.design(G));
    let dropped = 0;
    const settle = (most?: number) => { for (let r = 0; r < 3; r++) { dropped += board.dropThreads(price, G, most); board.settle(); } };
    settle(maxColours);
    // How much each stitch heeds each of its samples, and what its own likeness comes to.
    const heedOf = (c: number) => {
      const gx = c % gridW, gy = (c / gridW) | 0, at = new Int32Array(S * S), by = new Float32Array(S * S);
      let heed = 0, spot = 0;
      for (let q = 0; q < S * S; q++) { const i = sampleAt(gx * S + q % S, gy * S + ((q / S) | 0)); at[q] = binOf[i]; by[q] = weight[i] * per * (onLine[i] ? 0.05 : 1); heed += by[q]; if (round[i] * stand[i] > spot) spot = round[i] * stand[i]; }
      const ease = inkOf[c] < 0 ? Math.pow(heed, -EASE * (1 - 0.6 * spot)) : (1 - LINE_SHARE) / heed;
      for (let q = 0; q < S * S; q++) by[q] *= ease;
      return { at, by };
    };
    return { board, settle, total: board.total(), threads: new Set([...board.at].filter((k) => k !== G)).size, like, inkOf, heedOf, gone: () => dropped };
  };
  let chosen = lay(0, 0), moved = 0;
  // On a small design it matters where the stitches fall: half a stitch up or
  // along is the difference between a frog's two eyes and a flat cap. So it is
  // charted at every quarter of a stitch and the likest chart is kept, of those
  // with as many threads: no colour is given up or taken on for it.
  if (!fitted && ground && drawn <= NUDGE) for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
    if (!sx && !sy) continue;
    const next = lay(sx, sy);
    if (next.threads === chosen.threads && next.total < chosen.total) { chosen = next; moved = sy * S + sx; }
  }
  const { board, settle, like, inkOf, heedOf, gone } = chosen;
  let swapped = 0;
  // A thread picked to serve many parts of the picture may be left serving few.
  // Each is changed for whichever on the card suits the stitches it has best.
  for (let turn = 0; turn < SWAPS; turn++) {
    let any = false;
    for (let k = 0; k < cand.length; k++) {
      const share = new Float32Array(F), inked = new Float32Array(lines.length);
      let some = false;
      for (let c = 0; c < N; c++) if (board.at[c] === k) {
        const { at, by } = heedOf(c);
        for (let q = 0; q < at.length; q++) share[at[q]] += by[q];
        if (inkOf[c] >= 0) inked[inkOf[c]] += LINE_FULL * LINE_SHARE;
        some = true;
      }
      if (!some) continue;
      const sumIn = (t: number) => { let v = 0; for (let f = 0; f < F; f++) if (share[f]) v += share[f] * table[f * T + t]; for (let q = 0; q < lines.length; q++) if (inked[q]) v += inked[q] * far(lines[q].colour, thrLab[t]); return v; };
      let to = cand[k], low = sumIn(to) * 0.98;
      for (let t = 0; t < T; t++) {
        if (ciede2000(thrLab[t], thrLab[cand[k]]) > SWAP_REACH || cand.some((u, j) => u === t && board.open[j])) continue;
        const v = sumIn(t);
        if (v < low) { low = v; to = t; }
      }
      if (to === cand[k]) continue;
      cand[k] = to; swapped++; any = true;
      const ink = lines.map((l) => far(l.colour, thrLab[to]));
      for (let c = 0; c < N; c++) {
        const { at, by } = heedOf(c);
        let v = 0, least = Infinity;
        for (let q = 0; q < at.length; q++) { const d = table[at[q] * T + to]; v += by[q] * d; if (d < least) least = d; }
        like[c * K + k] = v + (inkOf[c] < 0 ? ABSENT * Math.max(0, least - 5) : LINE_FULL * LINE_SHARE * ink[inkOf[c]]);
      }
      board.settle();
    }
    if (!any) break;
  }

  // The ground is what reaches the edge of the canvas. The same colour shut in
  // by the design (a white apron) is stitched like any other.
  let groundThread: number | null = null;
  if (ground) { const d = thrLab.map((l) => far(ground.lab, l)); groundThread = d.indexOf(Math.min(...d)); }
  const write = () => {
    const grid = new Int16Array(N), used = new Map<number, number>(), out: number[] = [], outside = new Uint8Array(N);
    const entry = (t: number) => { let e = used.get(t); if (e === undefined) { e = out.length; used.set(t, e); out.push(t); } return e; };
    const todo: number[] = [];
    const reach = (c: number) => { if (board.at[c] === G && !outside[c]) { outside[c] = 1; todo.push(c); } };
    if (ground) {
      for (let x = 0; x < gridW; x++) { reach(x); reach(N - 1 - x); }
      for (let y = 0; y < gridH; y++) { reach(y * gridW); reach(y * gridW + gridW - 1); }
    }
    while (todo.length) {
      const c = todo.pop()!, x = c % gridW;
      if (x) reach(c - 1);
      if (x < gridW - 1) reach(c + 1);
      if (c >= gridW) reach(c - gridW);
      if (c < N - gridW) reach(c + gridW);
    }
    for (let c = 0; c < N; c++) grid[c] = outside[c] ? GROUND : entry(board.at[c] === G ? groundThread! : cand[board.at[c]]);
    return { grid, out };
  };
  let { grid, out } = write();
  // The white shut in by the design is one of the colours asked for too.
  if (maxColours && maxColours > 1 && out.length > maxColours) { settle(maxColours - 1); ({ grid, out } = write()); }
  // The slopes of a roof are whole lines too.
  const slopes = fitted ? laySlopes(grid, gridW, gridH, fitted.map, W, H, fitted.labs, fitted.slopes, out.map((t) => thrLab[t]), GROUND, ground ? ground.lab : null, fitted.axis, fitted.now, fitted.drawn) : 0;
  return { shaded: { grid, threads: out, ground: groundThread }, report: { slopes, sides: fitted ? fitted.sides : 0, ground: !!ground, lit, candidates: cand.length, lines: lines.length, threads: out.length, dropped: gone(), moved, swapped } };
}

/** A sloping line in the ink of the upright ones, which were fitted to the grid in their full colour, is that colour too. */
function sameInk(lines: Line[], fitted: Fit | null): Line[] {
  if (!fitted) return lines;
  const used = new Set<number>();
  fitted.plain.forEach((v, c) => { if (v) used.add(fitted.part[c]); });
  const inks = [...used].map((k) => rgbToLab(...fitted.colours[k]));
  for (const l of lines) if (l.width >= SAME_INK_WIDE) {
    let b = -1, bd = SAME_INK;
    inks.forEach((v, k) => { const d = Math.hypot(v[0] - l.ink[0], v[1] - l.ink[1], v[2] - l.ink[2]); if (d < bd) { bd = d; b = k; } });
    if (b >= 0) l.colour = inks[b];
  }
  return lines;
}

/** `colour` is as it looks from afar, `ink` its own. */
type Line = { points: [number, number][]; width: number; colour: Lab; ink: Lab };

/**
 * The lines the picture draws: thin, and set off from both sides. A drawn line
 * that falls between two rows of stitches darkens both or neither, and one
 * read stitch by stitch comes out as dashes, so each is followed from end to
 * end here and charted as one row of stitches in one colour. `known` says where
 * the picture was already read as a line.
 */
function drawnLines(R: Float32Array[], P: Float32Array[], busy: Float32Array, w: number, h: number, known: ((x: number, y: number) => boolean) | null): Line[] {
  const n = w * h, L = P[0], off = 0.75 * S, set = new Float32Array(n), nx = new Float32Array(n), ny = new Float32Array(n);
  const get = (c: Float32Array, x: number, y: number) => {
    x = Math.max(0, Math.min(w - 1.001, x)); y = Math.max(0, Math.min(h - 1.001, y));
    const u = x | 0, v = y | 0, a = x - u, b = y - v, i = v * w + u;
    return (c[i] * (1 - a) + c[i + 1] * a) * (1 - b) + (c[i + w] * (1 - a) + c[i + w + 1] * a) * b;
  };
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, xx = L[i + 1] + L[i - 1] - 2 * L[i], yy = L[i + w] + L[i - w] - 2 * L[i], xy = (L[i + w + 1] + L[i - w - 1] - L[i + w - 1] - L[i - w + 1]) / 4;
    const m = (xx + yy) / 2, d = Math.hypot((xx - yy) / 2, xy), k1 = m >= 0 ? m + d : m - d, k2 = m >= 0 ? m - d : m + d;
    if (Math.abs(k1) < 0.5 || Math.abs(k2) > 0.6 * Math.abs(k1)) continue;
    const t = 0.5 * Math.atan2(2 * xy, xx - yy) + (m >= 0 ? 0 : Math.PI / 2), ux = Math.cos(t), uy = Math.sin(t), way = Math.sign(k1);
    if (way * (get(L, x + ux, y + uy) - L[i]) < 0 || way * (get(L, x - ux, y - uy) - L[i]) < 0) continue;
    const c = Math.min(way * (get(L, x + ux * off, y + uy * off) - L[i]), way * (get(L, x - ux * off, y - uy * off) - L[i]));
    // A pale line is more often the gap between two things than a line.
    const want = known?.(x, y) ? LINE_SET : (way > 0 ? LINE_SET : 2 * LINE_SET) + 0.5 * busy[i];
    if (c < want * 0.55) continue;
    set[i] = way * c / want; nx[i] = ux; ny[i] = uy;
  }
  const order: number[] = [];
  for (let i = 0; i < n; i++) if (Math.abs(set[i]) >= 1) order.push(i);
  order.sort((a, b) => Math.abs(set[b]) - Math.abs(set[a]) || a - b);
  const seen = new Uint8Array(n), lines: Line[] = [];
  for (const s of order) {
    if (seen[s]) continue;
    const half = (side: number): number[] => {
      const out: number[] = [];
      let at = s, dx = -ny[s] * side, dy = nx[s] * side;
      while (true) {
        const x = at % w, y = (at / w) | 0;
        let b = -1, bv = 0.55;
        for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
          if (!u && !v) continue;
          const X = x + u, Y = y + v, j = Y * w + X;
          if (X < 0 || Y < 0 || X >= w || Y >= h || seen[j] || set[j] * set[s] <= 0) continue;
          const len = Math.hypot(u, v), on = (u * dx + v * dy) / len, along = Math.abs(-ny[j] * dx + nx[j] * dy);
          const score = on * along - 0.12 * (len - 1);
          if (score > bv) { bv = score; b = j; }
        }
        if (b < 0) return out;
        const X = b % w, Y = (b / w) | 0;
        for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const a = X + u, e = Y + v; if (a >= 0 && e >= 0 && a < w && e < h) seen[e * w + a] = 1; }
        const sx = -ny[b], sy = nx[b], sg = sx * dx + sy * dy >= 0 ? 1 : -1;
        dx = 0.5 * dx + 0.5 * sg * sx; dy = 0.5 * dy + 0.5 * sg * sy;
        const m = Math.hypot(dx, dy); dx /= m; dy /= m;
        out.push(b); at = b;
      }
    };
    seen[s] = 1;
    const chain = [...half(-1).reverse(), s, ...half(1)];
    let far = 0;
    for (let i = 1; i < chain.length; i++) far += Math.hypot(chain[i] % w - chain[i - 1] % w, ((chain[i] / w) | 0) - ((chain[i - 1] / w) | 0));
    if (far < LINE_LONG * S) continue;
    // its width where it is half as deep as at the middle, and its own colour
    const ink: number[][] = [[], [], []], side: number[][] = [[], [], []], wide: number[] = [];
    for (const i of chain) {
      const x = i % w, y = (i / w) | 0;
      let deep = 0, dx = 0, dy = 0;
      for (let q = -1.5; q <= 1.5; q += 0.5) { const v = Math.sign(set[s]) * (L[i] - get(R[0], x + nx[i] * q, y + ny[i] * q)); if (q === -1.5 || v > deep) { deep = v; dx = x + nx[i] * q; dy = y + ny[i] * q; } }
      const a = [0, 1, 2].map((k) => (get(P[k], x + nx[i] * S, y + ny[i] * S) + get(P[k], x - nx[i] * S, y - ny[i] * S)) / 2);
      const top = get(R[0], dx, dy), mid = (top + a[0]) / 2;
      let ww = 0.5;
      for (const d of [-1, 1]) for (let q = 0.5; q < 1.5 * S; q += 0.5) { if ((get(R[0], dx + d * nx[i] * q, dy + d * ny[i] * q) - mid) * (top - mid) <= 0) break; ww += 0.5; }
      wide.push(ww);
      for (let k = 0; k < 3; k++) { ink[k].push(get(R[k], dx, dy)); side[k].push(a[k]); }
    }
    const med = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1], width = med(wide) / S;
    if (width > LINE_WIDE) continue;
    const g = Math.pow(Math.min(1, width), FAINT);
    lines.push({ points: chain.map((i) => [(i % w + 0.5) / S, (((i / w) | 0) + 0.5) / S]), width, ink: [0, 1, 2].map((k) => med(ink[k])) as Lab, colour: [0, 1, 2].map((k) => { const a = med(side[k]); return a + (med(ink[k]) - a) * g; }) as Lab });
  }
  return lines;
}

/**
 * Spots smaller than a stitch or so (an eye, a seed). One that falls on the
 * corner of four stitches is a quarter in each and would be lost from all of
 * them, so each is given the one stitch its middle is in.
 */
function drawnSpots(R: Float32Array[], P: Float32Array[], mean: Float32Array[], con: Float32Array, stand: Float32Array, round: Float32Array, w: number, h: number): Line[] {
  const found: number[] = [], out: Line[] = [], taken = new Uint8Array(w * h), reach = Math.ceil(0.9 * S);
  for (let i = 0; i < w * h; i++) if (round[i] > 0.5 && stand[i] > 0.5) found.push(i);
  found.sort((a, b) => con[b] - con[a] || a - b);
  for (const s of found) {
    if (taken[s]) continue;
    const d = [0, 1, 2].map((k) => P[k][s] - mean[k][s]), c = con[s], sx = s % w, sy = (s / w) | 0;
    // Everything round the middle that is at least half as strong as it.
    const part = [s], seen = new Set(part);
    let far = 0, x = 0, y = 0, open = false;
    let best = s, deep = 0;
    for (let q = 0; q < part.length; q++) {
      const i = part[q], ix = i % w, iy = (i / w) | 0;
      far = Math.max(far, Math.hypot(ix - sx, iy - sy)); x += ix; y += iy; taken[i] = 1;
      const v = ((R[0][i] - mean[0][s]) * d[0] + (R[1][i] - mean[1][s]) * d[1] + (R[2][i] - mean[2][s]) * d[2]) / c;
      if (v > deep) { deep = v; best = i; }
      if (far > reach) { open = true; break; }
      for (const [u, e] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = ix + u, Y = iy + e, j = Y * w + X;
        if (X < 0 || Y < 0 || X >= w || Y >= h || seen.has(j)) continue;
        if (((P[0][j] - mean[0][s]) * d[0] + (P[1][j] - mean[1][s]) * d[1] + (P[2][j] - mean[2][s]) * d[2]) / c > 0.5 * c) { seen.add(j); part.push(j); }
      }
    }
    if (open) continue;
    // Its true size: how far the blending has thinned it out.
    const area = Math.min(1, (part.length / (S * S)) * (c / Math.max(c, deep))), g = Math.pow(area, FAINT);
    if (area < 0.12) continue;
    out.push({ points: [[(x / part.length + 0.5) / S, (y / part.length + 0.5) / S]], width: Math.sqrt(part.length) / S, ink: [R[0][best], R[1][best], R[2][best]], colour: [0, 1, 2].map((k) => mean[k][s] + (R[k][best] - mean[k][s]) * Math.min(1, 1.25 * g)) as Lab });
  }
  return out;
}

/** The row of stitches a line runs through, corner to corner, with no doubled steps. */
function rowOf(points: [number, number][], W: number, H: number): number[] {
  const keep = new Set([0, points.length - 1]);
  const split = (a: number, b: number) => {
    const [ax, ay] = points[a], [bx, by] = points[b], l = Math.hypot(bx - ax, by - ay);
    let m = -1, mv = 0.35;
    for (let i = a + 1; i < b; i++) { const d = l < 0.5 ? Math.hypot(points[i][0] - ax, points[i][1] - ay) : Math.abs((points[i][0] - ax) * (by - ay) - (points[i][1] - ay) * (bx - ax)) / l; if (d > mv) { mv = d; m = i; } }
    if (m > 0) { keep.add(m); split(a, m); split(m, b); }
  };
  split(0, points.length - 1);
  const at = [...keep].sort((a, b) => a - b).map((i) => points[i].map((v) => Math.floor(v)) as [number, number]), out: number[] = [];
  const add = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < W && y < H && out[out.length - 1] !== y * W + x) out.push(y * W + x); };
  for (let i = 0; i + 1 < at.length || i === 0; i++) {
    const [ax, ay] = at[i], [bx, by] = at[i + 1] ?? at[i], n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    for (let q = 0; q <= n; q++) add(n ? Math.round(ax + (bx - ax) * q / n) : ax, n ? Math.round(ay + (by - ay) * q / n) : ay);
  }
  for (let i = 1; i + 1 < out.length;) {
    const a = out[i - 1], b = out[i + 1];
    if (Math.abs(a % W - b % W) <= 1 && Math.abs(((a / W) | 0) - ((b / W) | 0)) <= 1) out.splice(i, 1); else i++;
  }
  return out;
}

function findGround(L: Float32Array, A: Float32Array, B: Float32Array, ch: Float32Array[], w: number, h: number): { lab: Lab; rgb: RGB } | null {
  const rim: number[] = [];
  for (let x = 0; x < w; x++) for (let y = 0; y < S; y++) rim.push(y * w + x, (h - 1 - y) * w + x);
  for (let y = 0; y < h; y++) for (let x = 0; x < S; x++) rim.push(y * w + x, y * w + w - 1 - x);
  const med = (c: Float32Array, at: number[]) => { const v = at.map((i) => c[i]).sort((a, b) => a - b); return v[v.length >> 1]; };
  let lab: Lab = [med(L, rim), med(A, rim), med(B, rim)];
  const near = rim.filter((i) => ciede2000([L[i], A[i], B[i]], lab) < GROUND_DE);
  if (near.length < RIM_PLAIN * rim.length) return null;
  lab = [med(L, near), med(A, near), med(B, near)];
  return { lab, rgb: [med(ch[0], near), med(ch[1], near), med(ch[2], near)].map((v) => Math.round(v)) as RGB };
}

/** The chart being worked out, and the moves that make it cheaper. */
class Board {
  at: Int16Array;
  private N: number;
  constructor(private W: number, private H: number, private K: number, private like: Float32Array, private dir: [number, number, number][], private pair: Float32Array[]) {
    this.N = W * H;
    this.at = new Int16Array(this.N);
  }
  open: boolean[] = [];

  start() {
    this.open = new Array(this.K).fill(true);
    for (let c = 0; c < this.N; c++) this.at[c] = this.cheapest(c);
  }
  private cheapest(c: number): number {
    let b = 0, v = Infinity;
    for (let k = 0; k < this.K; k++) if (this.open[k] && this.like[c * this.K + k] < v) { v = this.like[c * this.K + k]; b = k; }
    return b;
  }
  /** What the chart costs as it stands, its threads apart. */
  total(): number {
    let v = 0;
    for (let c = 0; c < this.N; c++) {
      v += this.like[c * this.K + this.at[c]];
      const x = c % this.W, y = (c / this.W) | 0;
      for (let q = 0; q < 4; q++) { const [dx, dy] = this.dir[q]; if (x + dx >= 0 && x + dx < this.W && y + dy < this.H && this.at[c + dy * this.W + dx] !== this.at[c]) v += this.pair[q][c]; }
    }
    return v;
  }
  design(ground: number): number { let n = 0; for (const k of this.at) if (k !== ground) n++; return n; }

  /** Each neighbour of a stitch with what it costs to differ from it. */
  private round(c: number, f: (d: number, cost: number) => void) {
    const x = c % this.W, y = (c / this.W) | 0;
    for (let q = 0; q < 4; q++) {
      const [dx, dy] = this.dir[q];
      if (x + dx >= 0 && x + dx < this.W && y + dy < this.H) f(c + dy * this.W + dx, this.pair[q][c]);
      if (x - dx >= 0 && x - dx < this.W && y - dy >= 0) { const d = c - dy * this.W - dx; f(d, this.pair[q][d]); }
    }
  }

  settle() {
    for (let i = 0; i < 6; i++) if (!this.stitches() & !this.patches()) break;
  }

  /** Every stitch takes whichever colour is cheapest given its neighbours; then only those beside a change look again. */
  private stitches(): boolean {
    const { N, K, like, open } = this, cost = new Float32Array(K), due = new Uint8Array(N).fill(1);
    let any = false;
    for (let pass = 0; pass < 8; pass++) {
      let moved = 0;
      for (let j = 0; j < N; j++) {
        const c = pass & 1 ? N - 1 - j : j;
        if (!due[c]) continue;
        due[c] = 0;
        for (let k = 0, o = c * K; k < K; k++) cost[k] = open[k] ? like[o + k] : Infinity;
        this.round(c, (d, v) => { cost[this.at[d]] -= v; });
        let b = this.at[c];
        for (let k = 0; k < K; k++) if (cost[k] < cost[b] - 1e-4) b = k;
        if (b !== this.at[c]) { this.at[c] = b; moved++; this.round(c, (d) => { due[d] = 1; }); }
      }
      if (moved) any = true; else break;
    }
    return any;
  }

  /** Every patch, smallest first, may go over whole to a colour it touches. */
  private patches(): boolean {
    const parts = this.parts();
    const order = parts.map((_, i) => i).sort((a, b) => parts[a].length - parts[b].length);
    let any = false;
    for (const p of order) {
      const cells = parts[p];
      if (cells.length > 60) break;
      const from = this.at[cells[0]];
      if (cells.some((c) => this.at[c] !== from)) continue;
      let keep = STRAY[cells.length] ?? 0;
      const go = new Map<number, number>(), inside = new Set(cells);
      let alone = true;
      for (const c of cells) this.round(c, (d, v) => {
        if (inside.has(d)) return;
        const k = this.at[d];
        if (k === from) { alone = false; return; }
        keep += v; go.set(k, (go.get(k) ?? 0) - v);
      });
      if (!alone) continue; // grown into its neighbour since
      let base = 0, b = -1, bv = Infinity, edge = keep - (STRAY[cells.length] ?? 0);
      for (const c of cells) base += this.like[c * this.K + from];
      for (const [k, saved] of go) {
        let v = edge + saved;
        for (const c of cells) v += this.like[c * this.K + k];
        if (v < bv) { bv = v; b = k; }
      }
      if (b >= 0 && bv < base + keep - 1e-4) { for (const c of cells) this.at[c] = b; any = true; }
    }
    return any;
  }

  private parts(): number[][] {
    const of = new Int32Array(this.N).fill(-1), parts: number[][] = [];
    for (let s = 0; s < this.N; s++) {
      if (of[s] >= 0) continue;
      const p = [s], k = this.at[s]; of[s] = parts.length;
      for (let i = 0; i < p.length; i++) {
        const x = p[i] % this.W, y = (p[i] / this.W) | 0;
        for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) {
          const nx = x + u, ny = y + v, d = ny * this.W + nx;
          if (nx >= 0 && ny >= 0 && nx < this.W && ny < this.H && of[d] < 0 && this.at[d] === k) { of[d] = of[s]; p.push(d); }
        }
      }
      parts.push(p);
    }
    return parts;
  }

  /** A thread goes when the chart without it is hardly worse. */
  dropThreads(price: number, ground: number, most = Infinity): number {
    const { N, K, like, open } = this, next = new Int16Array(N), count = new Int32Array(K);
    for (const k of this.at) count[k]++;
    for (let k = 0; k < K; k++) if (k !== ground && !count[k]) open[k] = false;
    const second = (c: number) => {
      let b = -1, v = Infinity;
      for (let k = 0, o = c * K, own = this.at[c]; k < K; k++) if (k !== own && open[k] && like[o + k] < v) { v = like[o + k]; b = k; }
      return b;
    };
    for (let c = 0; c < N; c++) next[c] = second(c);
    for (let gone = 0;; gone++) {
      const loss = new Float64Array(K);
      let live = 0, b = -1;
      for (let c = 0; c < N; c++) {
        const k = this.at[c];
        if (k === ground) continue;
        const v = next[c] < 0 ? 1e6 : like[c * K + next[c]] - like[c * K + k];
        loss[k] += v * (1 + Math.max(0, v) / ACCENT);
      }
      for (let k = 0; k < K; k++) if (k !== ground && open[k]) { live++; if (b < 0 || loss[k] < loss[b]) b = k; }
      if (b < 0 || live <= 1 || (loss[b] >= price && live <= most)) return gone;
      open[b] = false;
      for (let c = 0; c < N; c++) if (this.at[c] === b) { this.at[c] = this.cheapest(c); next[c] = second(c); } else if (next[c] === b) next[c] = second(c);
    }
  }
}

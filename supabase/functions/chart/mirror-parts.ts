// Mirrored parts: the sides of a shape that is meant to be symmetrical step
// in and out at exactly the same places.
//
// A carrot's two sides should narrow towards the point in the same steps, a
// bottle's shoulders should match, a tree's tiers should reach equally far on
// each side. Quantising a picture never gives that exactly: one side steps a
// row earlier than the other, a stitch sticks out here and there.
//
// What this does, for each separate shape on the chart:
//   1. Looks for a mirror line the shape agrees with: upright, level, or one
//      of the two 45° diagonals (the only lines a stitch grid can mirror
//      exactly). Every cross-section across that line is compared with its
//      own mirror image.
//   2. Takes only the stretch of cross-sections that agree to within
//      MAX_MISMATCH stitches, so the symmetrical part of a subject is evened
//      up even when the rest is not: a carrot's body but not its leaves, a
//      pear but not its stem. A stretch has to be a real part of the shape
//      (MIN_PART_SHARE of it), so a subject that is not meant to be
//      symmetrical is left alone.
//   3. Gives each cross-section one half-width, used for both sides, and
//      evens the steps: the half-widths along the part are refitted so a
//      straight side steps evenly and a curved side's runs grow or shrink
//      steadily, never by more than one stitch from the averaged edge.
//   4. Redraws the edge: stitches outside the new edge go to the background,
//      new ones inside take the colour beside them, and an outline is redrawn
//      along the new edge at its own thickness. Interior detail (stripes,
//      markings, a label) is not touched.

import { pava, regularizeEdge } from "./curve-regularization.ts";

const MIN_CELLS = 40;           // smaller shapes are left as drawn
const MAX_MISMATCH = 2;         // stitches a cross-section may be off its mirror
const MIN_PART_SHARE = 0.3;     // share of the shape a symmetrical part must hold
const MIN_PART_CELLS = 36;
const MIN_SLICES = 8;           // cross-sections in a part (upright or level)
const MIN_WIDTH = 3;            // median width of a part, in stitches
const MAX_MOVE = 3;             // no edge stitch moves further than this
const NEAR_BACKGROUND = 34;     // RGB distance that still counts as paper
const DARK_LUMA = 110;
const OUTLINED = 0.7;           // share of edge stitches in one dark thread

type Orientation = "upright" | "level" | "diagonal" | "antidiagonal";
export type MirrorReport = {
  parts: Array<{ orientation: Orientation; axis: number; from: number; to: number; moved: number }>;
  /** The stitches of every shape that had a part evened. */
  evened: Uint8Array;
  /** The stitches of every shape that was stood up straight (sections moved). */
  straightened: Uint8Array;
  /** For each stitch, the stitch its contents came from (itself unless moved). */
  sourceOf: Int32Array;
  /**
   * Background just outside the stitches this pass changed (within
   * LOCK_REACH): later passes that read the picture must not draw there, or
   * the picture's own uneven or leaning edge comes back.
   */
  outsideEvened: Uint8Array;
};
const LOCK_REACH = 3;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luma = (hex: string) => { const [r, g, b] = rgb(hex); return 0.299 * r + 0.587 * g + 0.114 * b; };
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** Cross-sections: s numbers the section, p the position along it. */
type Lattice = {
  orientation: Orientation;
  step: number; // p advances by this between neighbouring stitches in a section
  toSP: (x: number, y: number) => [number, number];
  toXY: (s: number, p: number) => [number, number];
};
const LATTICES: Lattice[] = [
  { orientation: "upright", step: 1, toSP: (x, y) => [y, x], toXY: (s, p) => [p, s] },
  { orientation: "level", step: 1, toSP: (x, y) => [x, y], toXY: (s, p) => [s, p] },
  { orientation: "diagonal", step: 2, toSP: (x, y) => [x + y, x - y], toXY: (s, p) => [(s + p) / 2, (s - p) / 2] },
  { orientation: "antidiagonal", step: 2, toSP: (x, y) => [x - y, x + y], toXY: (s, p) => [(p + s) / 2, (p - s) / 2] },
];

type Section = { s: number; runs: Array<[number, number]>; cells: number };

function sections(cells: number[], W: number, lat: Lattice): Map<number, Section> {
  const bySlice = new Map<number, number[]>();
  for (const i of cells) {
    const [s, p] = lat.toSP(i % W, (i / W) | 0);
    (bySlice.get(s) ?? bySlice.set(s, []).get(s)!).push(p);
  }
  const out = new Map<number, Section>();
  for (const [s, ps] of bySlice) {
    ps.sort((a, b) => a - b);
    const runs: Array<[number, number]> = [];
    for (const p of ps) {
      const last = runs[runs.length - 1];
      if (last && p - last[1] === lat.step) last[1] = p;
      else runs.push([p, p]);
    }
    out.set(s, { s, runs, cells: ps.length });
  }
  return out;
}

type Part = {
  lat: Lattice;
  c: number;
  slices: Section[];       // runs already moved by `shift`
  kept: boolean[];         // sections left as drawn (a knob) or, when stood up, completed (a slanted base)
  tilted: boolean;
  shift: number[];         // how far each section moves to stand straight (p units)
  cells: number;
  centred: number;         // share of its sections on the line
  score: number;
};

const CENTRED = 0.5;            // a section this close to the line is on it (quantising alone)
const MIN_CENTRED_SHARE = 0.75; // share of a part's sections that must be on the line
const DRIFT_WINDOW = 7;         // sections averaged when looking for a drifting centre
const MAX_DRIFT = 0.6;
const MAX_TILT = 0.0875;        // a shape leaning up to about 5° is stood up straight...
const MAX_SHIFT = 4;            // ...moving no section more than this many stitches
const MAX_GAP = 2;              // sections in a row that may break a part and be kept as drawn

function findPart(cells: number[], W: number, lat: Lattice): Part | null {
  const secs = sections(cells, W, lat);
  const keys = [...secs.keys()].sort((a, b) => a - b);
  const st = lat.step;
  const centreOf = (sec: Section) => (sec.runs[0][0] + sec.runs[sec.runs.length - 1][1]) / 2;

  // Candidate mirror lines, p = c0 + slope * s. Level ones where the
  // cross-sections are centred, and leaning ones fitted to the centres of the
  // sections that agree with each other (the leaves of a carrot drop out).
  const lines: Array<{ c0: number; slope: number }> = [];
  {
    const votes = new Map<number, number>();
    for (const s of keys) {
      const sec = secs.get(s)!;
      if (sec.cells < 2) continue;
      const c = st === 1 ? Math.round(centreOf(sec) * 2) / 2 : Math.round(centreOf(sec));
      votes.set(c, (votes.get(c) ?? 0) + sec.cells);
    }
    const half = st === 1 ? 0.5 : 1;
    const seen = new Set<number>();
    for (const [c] of [...votes].sort((a, b) => b[1] - a[1]).slice(0, 3)) for (const d of [-half, 0, half]) {
      if (!seen.has(c + d)) { seen.add(c + d); lines.push({ c0: c + d, slope: 0 }); }
    }
    let use = keys.filter((s) => secs.get(s)!.cells >= MIN_WIDTH);
    for (let iter = 0; iter < 6 && use.length >= MIN_SLICES * st; iter++) {
      let sw = 0, ss = 0, sp = 0, sss = 0, ssp = 0;
      for (const s of use) {
        const w = secs.get(s)!.cells, m = centreOf(secs.get(s)!);
        sw += w; ss += w * s; sp += w * m; sss += w * s * s; ssp += w * s * m;
      }
      const den = sw * sss - ss * ss;
      if (!den) break;
      const slope = (sw * ssp - ss * sp) / den, c0 = (sp - slope * ss) / sw;
      const res = use.map((s) => Math.abs(centreOf(secs.get(s)!) - (c0 + slope * s)) / st);
      const limit = Math.max(1, median(res) * 3);
      const kept = use.filter((_, n) => res[n] <= limit);
      if (iter >= 2 && kept.length === use.length) {
        if (Math.abs(slope) <= MAX_TILT && Math.abs(slope) > 1e-6) lines.push({ c0, slope });
        break;
      }
      use = kept;
    }
  }

  let best: Part | null = null;
  const minSlices = MIN_SLICES * st;
  for (const { c0, slope } of lines) {
    // Off the line, in stitches (signed for a single run).
    const off = keys.map((s) => {
      const sec = secs.get(s)!;
      const c = c0 + slope * s;
      if (sec.runs.length === 1) return (centreOf(sec) - c) / st;
      const m = sec.runs.map(([a, b]) => [2 * c - b, 2 * c - a] as [number, number]).reverse();
      let worst = 0;
      for (let k = 0; k < m.length; k++) worst = Math.max(worst, Math.abs(m[k][0] - sec.runs[k][0]), Math.abs(m[k][1] - sec.runs[k][1]));
      return worst / st / 2;
    });
    // A section belongs to a symmetrical part when it is within a stitch of
    // its mirror and the centres round it are not drifting off the line (a
    // gently curving band, such as a banana's back, is not symmetrical).
    const good = off.map((d, n) => {
      if (!(Math.abs(d) <= 1)) return false;
      let sum = 0, cnt = 0;
      for (let k = Math.max(0, n - (DRIFT_WINDOW >> 1)); k <= Math.min(off.length - 1, n + (DRIFT_WINDOW >> 1)); k++) {
        if (Number.isFinite(off[k]) && Math.abs(off[k]) <= 1.5) { sum += off[k]; cnt++; }
      }
      return Math.abs(sum / cnt) <= MAX_DRIFT;
    });
    // A short break (a tier's edge drawn on a slant) between good stretches
    // stays inside the part, its sections kept as drawn.
    const gap = off.map((d, n) => !good[n] && Number.isFinite(d) && Math.abs(d) <= 3);
    let n = 0;
    while (n < keys.length) {
      if (!good[n]) { n++; continue; }
      let m = n;
      for (;;) {
        if (m + 1 < keys.length && good[m + 1] && keys[m + 1] === keys[m] + 1) { m++; continue; }
        let g = 0;
        while (g < MAX_GAP && m + 1 + g < keys.length && gap[m + 1 + g] && keys[m + 1 + g] === keys[m] + 1 + g) g++;
        const after = m + 1 + g;
        if (g > 0 && after < keys.length && good[after] && keys[after] === keys[m] + 1 + g) { m = after; continue; }
        break;
      }
      // Ends leaning the same way as the shape beyond are the start of an
      // asymmetrical feature (a slanted tip), not part of the symmetry.
      let lo = n, hi = m;
      const leans = (q: number, beyond: number) =>
        Math.abs(off[q]) >= CENTRED && beyond >= 0 && beyond < keys.length && Math.abs(keys[beyond] - keys[q]) === 1 &&
        Math.sign(off[beyond]) === Math.sign(off[q]);
      while (lo < hi && leans(lo, lo - 1)) lo++;
      while (hi > lo && leans(hi, hi + 1)) hi--;
      n = m + 1;
      {
        const core = keys.slice(lo, hi + 1).map((s) => secs.get(s)!);
        const total = core.reduce((t, r) => t + r.cells, 0);
        if (core.length < minSlices || total < MIN_PART_CELLS || total < cells.length * MIN_PART_SHARE || median(core.map((r) => r.cells)) < MIN_WIDTH) continue;
      }
      const centredShare = off.slice(lo, hi + 1).filter((d) => Math.abs(d) <= CENTRED).length / (hi - lo + 1);
      if (centredShare < MIN_CENTRED_SHARE) continue;

      // A leaning shape's flat ends (a bottle's base) lean too: up to `ends`
      // sections at a free end are taken in and squared up with the rest.
      const ends = slope === 0 ? 0 : Math.ceil(Math.abs(slope) * Math.max(...keys.slice(lo, hi + 1).map((s) => secs.get(s)!.cells)));
      const contiguous = (from: number, dir: number) => {
        let q = from;
        while (q + dir >= 0 && q + dir < keys.length && keys[q + dir] === keys[q] + dir) q += dir;
        return Math.abs(q - from);
      };
      const beyondLo = contiguous(lo, -1), beyondHi = contiguous(hi, 1);
      if (ends && beyondLo > 0 && beyondLo <= ends && keys.slice(lo - beyondLo, lo).every((s) => secs.get(s)!.runs.length === 1)) lo -= beyondLo;
      if (ends && beyondHi > 0 && beyondHi <= ends && keys.slice(hi + 1, hi + 1 + beyondHi).every((s) => secs.get(s)!.runs.length === 1)) hi += beyondHi;
      const band = keys.slice(lo, hi + 1);
      const run = band.map((s) => secs.get(s)!);
      // Joined at either end to more of the shape (a carrot to its leaves)?
      const joinedLo = lo > 0 && keys[lo - 1] === keys[lo] - 1;
      const joinedHi = hi < keys.length - 1 && keys[hi + 1] === keys[hi] + 1;
      // The mirror line and how far each section moves to stand on it. A
      // section moves by whole stitches only, as far as its own centre is
      // off the line, and the moves only ever grow one way along the part
      // (so noise never makes it zigzag); the line is the one that needs the
      // least moving and trimming. A level line moves nothing.
      let c = st === 1 ? Math.round((c0 + slope * band[0]) * 2) / 2 : Math.round(c0 + slope * band[0]);
      let shift = band.map(() => 0);
      if (slope !== 0) {
        // Only a body is stood up, never a stroke or band (a stem, a
        // banana): it must be broad for its length.
        const broad = median(run.map((r) => r.cells));
        if (broad < Math.max(6, 0.15 * run.length / st)) continue;
        const centres = run.map((sec) => centreOf(sec));
        const weights = run.map((sec) => sec.cells);
        const options = new Set(centres.map((m) => (st === 1 ? Math.round(m * 2) / 2 : Math.round(m))));
        let bestCost = Infinity;
        for (const cc of options) {
          const e = centres.map((m) => (m - cc) / st);
          const f = slope > 0 ? pava(e) : pava(e.map((v) => -v)).map((v) => -v);
          const sh = f.map((v) => st * (Math.sign(v) * Math.floor(Math.abs(v) + 0.5 - 1e-9)));
          // Where the part meets more of the shape it may move a stitch at most.
          if ((joinedLo && Math.abs(sh[0]) > st) || (joinedHi && Math.abs(sh[sh.length - 1]) > st)) continue;
          const cost = e.reduce((t, v, q) => t + weights[q] * (Math.abs(v - sh[q] / st) + 0.05 * Math.abs(sh[q] / st)), 0);
          if (cost < bestCost) { bestCost = cost; c = cc; shift = sh; }
        }
      }
      const most = Math.max(...shift.map((v) => Math.abs(v))) / st;
      if (most > MAX_SHIFT || (slope !== 0 && !Number.isFinite(c))) continue;
      const moved = run.map((sec, q) => ({ ...sec, runs: sec.runs.map(([a, b]) => [a - shift[q], b - shift[q]] as [number, number]) }));
      const kept = band.map((_, q) => !good[lo + q]);
      const total = run.reduce((t, r) => t + r.cells, 0);
      // The line the part sits on best: stitches weighted by how centred
      // they are once stood up (a level line is preferred when it is as good).
      const score = moved.reduce((t, sec, q) => {
        const d = sec.runs.length === 1 ? Math.abs((sec.runs[0][0] + sec.runs[0][1]) / 2 - c) / st : Math.min(1, Math.abs(off[lo + q]));
        return t + sec.cells * (1 - Math.min(1, d));
      }, 0) * (slope === 0 ? 1.1 : 1);
      if (!best || score > best.score) best = { lat, c, slices: moved, kept, tilted: slope !== 0, shift, cells: total, centred: centredShare, score };
    }
  }
  return best;
}

/** One half-width per section, the steps evened along the part. Null where a section is left as it is. */
function targetRuns(part: Part): Array<Array<[number, number]> | null> {
  const { lat, c, slices } = part;
  const st = lat.step;
  // Half-widths of single-run sections, as a whole number k: H = st*k + o(s).
  const offset = (s: number) => (st === 1 ? c - Math.floor(c) : (((s - c) % 2) + 2) % 2);
  // Exact half-widths (as k); a section exactly between two whole widths
  // follows its neighbours, so one stray row does not change a straight side.
  // A small feature on one side (a knob, the start of a spout) shows as
  // two or more sections in a row a whole stitch off the line the same way.
  // Those sections are left exactly as drawn.
  const lean = slices.map((sec) => (sec.runs.length === 1 ? ((sec.runs[0][0] + sec.runs[0][1]) / 2 - c) / st : 0));
  const keep = lean.map((d, n) => {
    if (part.kept[n]) return true;
    if (Math.abs(d) < 1) return false;
    const same = (q: number) => q >= 0 && q < lean.length && Math.abs(lean[q]) >= 1 && Math.sign(lean[q]) === Math.sign(d);
    return same(n - 1) || same(n + 1);
  });
  const exact: Array<number | null> = slices.map((sec, n) => {
    if (sec.runs.length !== 1 || keep[n]) return null;
    const [a, b] = sec.runs[0];
    return Math.max(0, ((b - a) / 2 - offset(sec.s)) / st);
  });
  const isTie = (v: number) => Math.abs(v - Math.floor(v) - 0.5) < 1e-9;
  const ks: Array<number | null> = exact.map((v) => (v === null || isTie(v) ? v : Math.round(v)));
  exact.forEach((v, n) => {
    if (v === null || !isTie(v)) return;
    for (let d = 1; d < exact.length; d++) {
      for (const q of [n - d, n + d]) {
        const w = exact[q];
        if (w === undefined || w === null || isTie(w)) continue;
        ks[n] = Math.abs(Math.floor(v) - w) <= Math.abs(Math.ceil(v) - w) ? Math.floor(v) : Math.ceil(v);
        return;
      }
    }
    ks[n] = Math.ceil(v);
  });
  // Even the steps along each stretch of single-run sections.
  let i = 0;
  while (i < ks.length) {
    if (ks[i] === null) { i++; continue; }
    let j = i;
    while (j < ks.length && ks[j] !== null) j++;
    const seg = ks.slice(i, j) as number[];
    const even = evenRuns(seg);
    for (let k = 0; k < even.length; k++) ks[i + k] = even[k];
    i = j;
  }
  // A stood-up shape's slanted flat edges are squared: a section that
  // reaches further on one side is filled out to match (if it is mostly
  // there) or trimmed back; of two such sections leaning opposite ways (a
  // tier's slanted lower edge) one is filled out and the other trimmed.
  const square: Array<"fill" | "trim" | null> = slices.map(() => null);
  if (part.tilted) {
    for (let n = 0; n < slices.length; n++) {
      if (!part.kept[n] || slices[n].runs.length !== 1 || square[n]) continue;
      const [a, b] = slices[n].runs[0];
      const wide = Math.max(c - a, b - c);
      const pair = n + 1 < slices.length && part.kept[n + 1] && slices[n + 1].runs.length === 1 && !square[n + 1] && Math.sign(lean[n]) === -Math.sign(lean[n + 1]) && lean[n] !== 0;
      if (pair) {
        const [a2, b2] = slices[n + 1].runs[0];
        const wide2 = Math.max(c - a2, b2 - c);
        square[n] = wide >= wide2 ? "fill" : "trim";
        square[n + 1] = wide >= wide2 ? "trim" : "fill";
        n++;
      } else {
        square[n] = (b - a + st) >= (2 * wide + st) * 0.5 ? "fill" : "trim";
      }
    }
  }
  return slices.map((sec, n) => {
    if (square[n]) {
      const [a, b] = sec.runs[0];
      const o = offset(sec.s);
      const H = square[n] === "fill" ? st * Math.ceil((Math.max(c - a, b - c) - o) / st - 1e-9) + o : st * Math.floor((Math.min(c - a, b - c) - o) / st + 1e-9) + o;
      if (H < 0) return [];
      if (Math.abs(c - H - a) > MAX_MOVE * st || Math.abs(c + H - b) > MAX_MOVE * st) return null;
      return [[c - H, c + H]];
    }
    if (keep[n]) return null;
    const k = ks[n];
    if (k !== null) {
      const H = st * k + offset(sec.s);
      const target: [number, number] = [c - H, c + H];
      const [a, b] = sec.runs[0];
      if (Math.abs(target[0] - a) > MAX_MOVE * st || Math.abs(target[1] - b) > MAX_MOVE * st) return null;
      return [target];
    }
    // Several runs (legs, prongs): each run's left end is averaged with its
    // mirror partner's right end, and the partner takes the mirror of it.
    const R = sec.runs.length;
    const snap = (v: number, toward: number) => {
      // Nearest position a stitch of this section can sit on.
      const f = Math.floor(v);
      const lo = st === 1 || (((f - sec.s) % 2) + 2) % 2 === 0 ? f : f - 1;
      const hi = lo + st;
      return Math.abs(v - lo) < Math.abs(v - hi) || (Math.abs(v - lo) === Math.abs(v - hi) && Math.abs(lo - toward) <= Math.abs(hi - toward)) ? lo : hi;
    };
    const lefts = sec.runs.map(([a], k) => snap((a + (2 * c - sec.runs[R - 1 - k][1])) / 2, a));
    const runs = sec.runs.map((_, k) => [lefts[k], 2 * c - lefts[R - 1 - k]] as [number, number]);
    if (runs.some(([a2, b2], k) => b2 < a2 || Math.abs(a2 - sec.runs[k][0]) > MAX_MOVE * st || Math.abs(b2 - sec.runs[k][1]) > MAX_MOVE * st)) return null;
    return runs;
  });
}

/**
 * Even the steps of one stretch of half-widths: a straight side gets an even
 * staircase, a curved one runs that lengthen or shorten steadily.
 */
export function evenRuns(k: number[]): number[] {
  if (k.length < 3) return k.slice();
  // A lone section sticking out or in is noise.
  const out = k.slice();
  for (let i = 1; i < out.length - 1; i++) {
    if (out[i - 1] === out[i + 1] && Math.abs(out[i] - out[i - 1]) === 1) out[i] = out[i - 1];
  }
  // Monotone stretches, each refitted.
  const res = out.slice();
  let start = 0;
  while (start < out.length - 1) {
    let dir = 0, end = start;
    while (end + 1 < out.length) {
      const d = Math.sign(out[end + 1] - out[end]);
      if (d !== 0 && dir !== 0 && d !== dir) break;
      if (d !== 0) dir = d;
      end++;
    }
    // The flat runs at either end (a straight side, a shoulder) stay; only
    // the stepping in between is evened, and only where it is a slope (three
    // or more steps). A single step is a corner, not a staircase.
    let a = start, b = end;
    while (a < b && out[a + 1] === out[start]) a++;
    while (b > a && out[b - 1] === out[end]) b--;
    let changes = 0;
    for (let q = a + 1; q <= b; q++) if (out[q] !== out[q - 1]) changes++;
    if (changes >= 3) {
      const seg = out.slice(a, b + 1);
      // Single steps already moving one way only need their runs steadied;
      // jumps (a shallow side) or back-and-forth go through the full refit.
      const rough = seg.some((v, q) => q > 0 && Math.abs(v - seg[q - 1]) > 1);
      const fitted = steadyRuns(rough ? regularizeEdge(seg, { tol: 1, minLen: 4 }) : seg);
      for (let n = 0; n < fitted.length; n++) res[a + n] = fitted[n];
    }
    start = end;
  }
  return res;
}

/**
 * Where the half-width changes by one stitch at a time, make the lengths of
 * the runs between changes grow or shrink steadily (10, 5, 5, 4, 3 rather
 * than 6, 9, 3, 6, 4), keeping the number of changes and both ends.
 */
export function steadyRuns(k: number[]): number[] {
  const n = k.length;
  if (n < 4) return k;
  const span = k[n - 1] - k[0];
  if (span === 0) return k;
  for (let i = 1; i < n; i++) if (Math.abs(k[i] - k[i - 1]) > 1 || Math.sign(k[i] - k[i - 1]) === -Math.sign(span)) return k;
  // Run lengths: sections at each value.
  const runs: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i && k[i] !== k[i - 1]) runs.push(0);
    if (!runs.length) runs.push(0);
    runs[runs.length - 1]++;
  }
  if (runs.length < 3) return k;
  // The first and last runs meet other parts of the outline; keep them.
  const inner = runs.slice(1, -1);
  const fit = (decreasing: boolean) => {
    const v = decreasing ? inner.map((r) => -r) : inner;
    const blocks: Array<{ sum: number; len: number }> = [];
    for (const x of v) {
      let b = { sum: x, len: 1 };
      while (blocks.length && blocks[blocks.length - 1].sum / blocks[blocks.length - 1].len > b.sum / b.len) {
        const p = blocks.pop()!;
        b = { sum: p.sum + b.sum, len: p.len + b.len };
      }
      blocks.push(b);
    }
    const f = blocks.flatMap((b) => Array(b.len).fill(b.sum / b.len)).map((x) => (decreasing ? -x : x));
    const err = f.reduce((t, x, i) => t + (x - inner[i]) ** 2, 0);
    return { f, err };
  };
  const up = fit(false), down = fit(true);
  const f = (up.err <= down.err ? up : down).f;
  // Round keeping the total, largest remainders first.
  const total = inner.reduce((a, b) => a + b, 0);
  const base = f.map((x) => Math.max(1, Math.floor(x)));
  let left = total - base.reduce((a, b) => a + b, 0);
  const order = f.map((x, i) => [x - Math.floor(x), i] as [number, number]).sort((a, b) => b[0] - a[0]);
  for (let q = 0; left > 0 && q < order.length * 2; q++) { base[order[q % order.length][1]]++; left--; }
  if (left !== 0) return k;
  const lengths = [runs[0], ...base, runs[runs.length - 1]];
  const out: number[] = [];
  lengths.forEach((len, r) => { for (let q = 0; q < len; q++) out.push(k[0] + Math.sign(span) * r); });
  // Never more than one stitch from the edge it came from.
  for (let i = 0; i < n; i++) if (Math.abs(out[i] - k[i]) > 1) return k;
  return out;
}

export function mirrorSymmetricParts(
  grid: Uint16Array,
  W: number,
  H: number,
  palette: Array<{ hex: string }>,
  usage: Record<string, number>,
): MirrorReport {
  const report: MirrorReport = { parts: [], evened: new Uint8Array(W * H), straightened: new Uint8Array(W * H), sourceOf: Int32Array.from({ length: W * H }, (_, i) => i), outsideEvened: new Uint8Array(W * H) };
  const N = W * H;
  const edge: number[] = [];
  for (let x = 0; x < W; x++) edge.push(x, (H - 1) * W + x);
  for (let y = 1; y < H - 1; y++) edge.push(y * W, y * W + W - 1);
  const tally = new Map<number, number>();
  for (const i of edge) tally.set(grid[i], (tally.get(grid[i]) ?? 0) + 1);
  const [bg, bgCount] = [...tally].sort((a, b) => b[1] - a[1])[0];
  if (bgCount < edge.length * 0.8) return report; // the picture runs off the canvas
  const bgRgb = rgb(palette[bg].hex);
  const paper = palette.map((p) => Math.hypot(...rgb(p.hex).map((v, c) => v - bgRgb[c])) <= NEAR_BACKGROUND);
  const dark = palette.map((p) => luma(p.hex) < DARK_LUMA);

  const n4 = (i: number): number[] => {
    const x = i % W, y = (i / W) | 0, r: number[] = [];
    if (x > 0) r.push(i - 1);
    if (x < W - 1) r.push(i + 1);
    if (y > 0) r.push(i - W);
    if (y < H - 1) r.push(i + W);
    return r;
  };
  const n8 = (i: number): number[] => {
    const x = i % W, y = (i / W) | 0, r: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) r.push(i + dy * W + dx);
    }
    return r;
  };

  const computeOutside = () => {
    const out = new Uint8Array(N);
    const q = edge.filter((i) => paper[grid[i]]);
    for (const i of q) out[i] = 1;
    for (let k = 0; k < q.length; k++) for (const n of n4(q[k])) if (!out[n] && paper[grid[n]]) { out[n] = 1; q.push(n); }
    return out;
  };
  const shapes = () => {
    const outside = computeOutside();
    const seen = new Uint8Array(N);
    const list: number[][] = [];
    for (let f = 0; f < N; f++) {
      if (outside[f] || seen[f]) continue;
      const cells = [f];
      seen[f] = 1;
      for (let k = 0; k < cells.length; k++) for (const n of n4(cells[k])) if (!outside[n] && !seen[n]) { seen[n] = 1; cells.push(n); }
      if (cells.length >= MIN_CELLS) list.push(cells);
    }
    return { outside, list };
  };

  const touched = new Uint8Array(N);
  const put = (i: number, colour: number) => {
    if (grid[i] === colour) return false;
    touched[i] = 1;
    usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
    usage[String(colour)] = (usage[String(colour)] ?? 0) + 1;
    grid[i] = colour;
    return true;
  };

  // Upright first, then level; a diagonal only for a shape that has neither.
  const { list } = shapes();
  for (const cells0 of list) {
    let cells = cells0;
    let applied = 0, stood = false;
    for (const lat of LATTICES) {
      if (lat.step === 2 && applied) break;
      const part = findPart(cells, W, lat);
      if (!part) continue;
      // A second mirror line only for a shape that is plainly symmetrical
      // both ways (a lemon, a star), never for part of one.
      if (applied && (part.cells < cells.length * 0.8 || part.centred < 0.9)) continue;
      // Most symmetrical subjects are mirrored side to side. A level or
      // diagonal mirror line is only taken along a long shape (a carrot lying
      // down or held at 45°); a round one mirrored top to bottom would lose
      // a knob, a stem or a dimple.
      if (lat.orientation !== "upright") {
        const along = part.slices.length / lat.step;
        const across = median(part.slices.map((sec) => sec.cells));
        if (along < across * 1.4) continue;
      }
      const moved = redraw(part, cells);
      if (moved < 0) continue;
      applied++;
      if (part.shift.some((v) => v !== 0)) stood = true;
      const s0 = part.slices[0].s, s1 = part.slices[part.slices.length - 1].s;
      report.parts.push({ orientation: lat.orientation, axis: part.c, from: s0, to: s1, moved });
      // The shape's stitches after the change, for the next mirror line.
      const member = new Set(cells);
      const outside = computeOutside();
      const grown: number[] = [];
      const q = [...member].filter((i) => !outside[i]);
      const seen = new Set(q);
      for (let k = 0; k < q.length; k++) {
        grown.push(q[k]);
        for (const n of n4(q[k])) if (!outside[n] && !seen.has(n)) { seen.add(n); q.push(n); }
      }
      cells = grown;
    }
    if (applied) for (const i of cells) { report.evened[i] = 1; if (stood) report.straightened[i] = 1; }
  }
  if (report.parts.length) {
    const outside = computeOutside();
    for (let i = 0; i < N; i++) {
      if (!touched[i]) continue;
      const x = i % W, y = (i / W) | 0;
      for (let dy = -LOCK_REACH; dy <= LOCK_REACH; dy++) for (let dx = -LOCK_REACH; dx <= LOCK_REACH; dx++) {
        const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < W && Y < H && outside[Y * W + X]) report.outsideEvened[Y * W + X] = 1;
      }
    }
  }
  return report;

  /** Redraws one part's edge. Returns the stitches changed, or -1 if nothing was done. */
  function redraw(part: Part, cells: number[]): number {
    const { lat } = part;
    const targets = targetRuns(part);
    const member = new Uint8Array(N);
    for (const i of cells) member[i] = 1;
    // Only the shape's own box (and a margin) can change.
    let bx0 = W, by0 = H, bx1 = 0, by1 = 0;
    for (const i of cells) { const x = i % W, y = (i / W) | 0; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    const margin = MAX_MOVE * 2 + 3;
    bx0 = Math.max(0, bx0 - margin); by0 = Math.max(0, by0 - margin); bx1 = Math.min(W - 1, bx1 + margin); by1 = Math.min(H - 1, by1 + margin);
    const box: number[] = [];
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) box.push(y * W + x);
    const at = (s: number, p: number): number => {
      const [x, y] = lat.toXY(s, p);
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= W || y >= H) return -1;
      return y * W + x;
    };
    const depth = (mask: Uint8Array, eight: boolean, limit: number) => {
      const d = new Uint8Array(N);
      let frontier: number[] = [];
      for (const i of box) {
        if (!mask[i]) continue;
        const nb = eight ? n8(i) : n4(i);
        if (nb.length < (eight ? 8 : 4) || nb.some((j) => !mask[j])) { d[i] = 1; frontier.push(i); }
      }
      for (let level = 2; level <= limit && frontier.length; level++) {
        const nxt: number[] = [];
        for (const i of frontier) for (const j of eight ? n8(i) : n4(i)) if (mask[j] && !d[j]) { d[j] = level; nxt.push(j); }
        frontier = nxt;
      }
      return d;
    };

    // How the edge is drawn, read from the shape as it was: an outline thread
    // or not, one or two stitches thick, turning corners with a stitch
    // (4-connected) or cutting them (8-connected).
    const partOld: number[] = [];
    part.slices.forEach((sec, n) => {
      const d = part.shift[n];
      for (const [a, b] of sec.runs) for (let p = a + d; p <= b + d; p += lat.step) { const i = at(sec.s, p); if (i >= 0 && member[i]) partOld.push(i); }
    });
    let eight = false, thick = 1;
    {
      const d4 = depth(member, false, 3), d8 = depth(member, true, 3);
      const edgeTally = new Map<number, number>();
      let edges = 0;
      for (const i of partOld) if (d8[i] === 1) { edges++; edgeTally.set(grid[i], (edgeTally.get(grid[i]) ?? 0) + 1); }
      const [ink, inkCount] = [...edgeTally].sort((p, q) => q[1] - p[1])[0] ?? [-1, 0];
      if (ink >= 0 && dark[ink] && inkCount >= edges * OUTLINED) {
        const jaccard = (d: Uint8Array) => {
          let both = 0, either = 0;
          for (const i of partOld) {
            const e = d[i] === 1, k = grid[i] === ink && d8[i] > 0 && d8[i] <= 2;
            if (e && k) both++;
            if (e || k) either++;
          }
          return either ? both / either : 0;
        };
        eight = jaccard(d8) > jaccard(d4);
        const d = eight ? d8 : d4;
        let two = 0, twoInk = 0;
        for (const i of partOld) if (d[i] === 2) { two++; if (grid[i] === ink) twoInk++; }
        thick = two && twoInk >= two * 0.6 ? 2 : 1;
      }
    }
    // Each stitch's place in the edge as drawn; it travels with the stitch
    // when its section moves, so a stitch that was inside stays "inside".
    const dOld = depth(member, eight, thick + 1);

    // A leaning part is stood up first: each section moves along itself,
    // with everything in it (stripes, markings), by its shift.
    let shifted = 0;
    part.slices.forEach((sec, n) => {
      const d = part.shift[n];
      if (!d) return;
      const from: Array<[number, number, number, number]> = [];
      for (const [a, b] of sec.runs) for (let p = a + d; p <= b + d; p += lat.step) {
        const i = at(sec.s, p);
        if (i >= 0 && member[i]) from.push([p, grid[i], dOld[i], report.sourceOf[i]]);
      }
      for (const [p] of from) { const i = at(sec.s, p); if (put(i, bg)) shifted++; member[i] = 0; dOld[i] = 0; report.sourceOf[i] = i; }
      for (const [p, colour, dep, source] of from) {
        const i = at(sec.s, p - d);
        if (i < 0 || (!paper[grid[i]] && !member[i])) continue;
        if (put(i, colour)) shifted++;
        member[i] = 1;
        dOld[i] = dep;
        report.sourceOf[i] = source;
      }
    });
    const next = member.slice();
    part.slices.forEach((sec, n) => {
      const t = targets[n];
      if (!t) return;
      for (const [a, b] of sec.runs) for (let p = a; p <= b; p += lat.step) { const i = at(sec.s, p); if (i >= 0) next[i] = 0; }
      for (const [a, b] of t) {
        for (let p = a; p <= b; p += lat.step) {
          const i = at(sec.s, p);
          if (i < 0) continue;
          // Never run into another shape.
          if (!member[i] && !paper[grid[i]]) continue;
          next[i] = 1;
        }
      }
    });
    const changed: number[] = [];
    for (const i of box) if (next[i] !== member[i]) changed.push(i);
    // Where the sections moved, the edge is redrawn too.
    if (shifted) for (let n = 0; n < part.slices.length; n++) {
      if (!part.shift[n]) continue;
      for (const [a, b] of part.slices[n].runs) for (const p of [a, b]) { const i = at(part.slices[n].s, p); if (i >= 0) changed.push(i); }
    }
    if (!changed.length) return shifted;
    const dNew = depth(next, eight, thick + 1);
    const isEdge = (d: Uint8Array, i: number) => d[i] > 0 && d[i] <= thick;

    // Only stitches near a change can change.
    const near = new Uint8Array(N);
    for (const i of changed) { near[i] = 1; for (const j of n8(i)) near[j] = 1; for (const j of n8(i)) for (const k of n8(j)) near[k] = 1; }
    const nearestColour = (i: number, want: (j: number) => boolean): number | null => {
      for (const ring of [n8(i), [...new Set(n8(i).flatMap((j) => n8(j)))]]) {
        const votes = new Map<number, number>();
        for (const j of ring) if (j !== i && want(j)) votes.set(grid[j], (votes.get(grid[j]) ?? 0) + 1);
        const top = [...votes].sort((p, q) => q[1] - p[1])[0];
        if (top) return top[0];
      }
      return null;
    };
    const updates = new Map<number, number>();
    for (const i of box) {
      if (!near[i] || !(member[i] || next[i])) continue;
      if (member[i] && !next[i]) { updates.set(i, bg); continue; }
      const edgeNow = isEdge(dNew, i);
      if (member[i] && edgeNow === isEdge(dOld, i)) continue;
      // A new edge stitch takes the edge thread beside it; a new inside
      // stitch the inside colour beside it.
      const c = edgeNow
        ? nearestColour(i, (j) => member[j] === 1 && isEdge(dOld, j) && isEdge(dNew, j))
          ?? nearestColour(i, (j) => member[j] === 1 && isEdge(dOld, j))
        : nearestColour(i, (j) => member[j] === 1 && !isEdge(dOld, j) && next[j] === 1 && !isEdge(dNew, j))
          ?? nearestColour(i, (j) => member[j] === 1 && !isEdge(dOld, j));
      if (c !== null) updates.set(i, c);
    }
    let moved = shifted;
    for (const [i, c] of updates) if (put(i, c)) moved++;
    return moved;
  }
}

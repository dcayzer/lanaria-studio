// Evens up the edges of shapes that are meant to be symmetrical (a bottle, a
// vase, a roundel). Deliberately narrow: a shape that is not already very close
// to its own mirror image is never touched, and interior detail never is.

import { regularizeEdge } from "./curve-regularization.ts";

const MIN_CELLS = 150;
const MIN_ROWS = 12;
const MIN_MEDIAN_WIDTH = 8;
const MAX_CENTRE_DRIFT = 1;          // cells a row's centre may sit from the axis
const MIN_ROWS_ON_AXIS = 0.94;
const MAX_MIRROR_MISMATCH = 0.05;
const MAX_EDGE_MOVE = 2;             // never move an edge further than this
const NEAR_BACKGROUND = 34;          // RGB distance that still counts as paper
const DARK_LUMA = 100;
const OUTLINE_WINDOW = 24;           // rows either side that vote on a colour
const OUTLINE_MAJORITY = 0.4;
const BODY_WIDTH = 0.95;             // share of full width where the straight body starts
const HALO_REACH = 3;

export type SymmetryReport = { shapes: Array<{ axis: number; rows: number; moved: number; recoloured: number }> };

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luma = (hex: string) => { const [r, g, b] = rgb(hex); return 0.299 * r + 0.587 * g + 0.114 * b; };
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** Smooth a half-width profile one monotone run at a time (never by more than 1). */
function evenSteps(profile: number[]): number[] {
  const out = profile.slice();
  // A single row sticking out or in is noise, not shape.
  for (let i = 1; i < out.length - 1; i++) {
    if (out[i - 1] === out[i + 1] && Math.abs(out[i] - out[i - 1]) === 1) out[i] = out[i - 1];
  }
  let start = 0, dir = 0;
  for (let i = 1; i <= out.length; i++) {
    const d = i < out.length ? Math.sign(out[i] - out[i - 1]) : 0;
    if (i < out.length && (d === 0 || dir === 0 || d === dir)) { dir = dir || d; continue; }
    const run = regularizeEdge(out.slice(start, i));
    for (let k = 0; k < run.length; k++) out[start + k] = run[k];
    start = i;
    dir = 0;
  }
  return out;
}

export function regularizeSymmetricShapes(
  grid: Uint16Array,
  gridW: number,
  gridH: number,
  palette: Array<{ hex: string }>,
  usage: Record<string, number>,
  // Stitches whose edges mirror-parts.ts has already evened: their edges are
  // left as they are (the outline colour and halo are still tidied here).
  evened?: Uint8Array,
): SymmetryReport {
  const report: SymmetryReport = { shapes: [] };
  const N = gridW * gridH;

  // Background: the commonest colour on the grid's outer edge.
  const edgeTally = new Map<number, number>();
  const border: number[] = [];
  for (let x = 0; x < gridW; x++) border.push(x, (gridH - 1) * gridW + x);
  for (let y = 0; y < gridH; y++) border.push(y * gridW, y * gridW + gridW - 1);
  for (const i of border) edgeTally.set(grid[i], (edgeTally.get(grid[i]) ?? 0) + 1);
  const [bg, bgCount] = [...edgeTally].sort((a, b) => b[1] - a[1])[0];
  if (bgCount < border.length * 0.8) return report; // artwork runs off the canvas
  const bgRgb = rgb(palette[bg].hex);
  const paper = palette.map((p) => Math.hypot(...rgb(p.hex).map((v, c) => v - bgRgb[c])) <= NEAR_BACKGROUND);

  const neighbours = (i: number): number[] => {
    const x = i % gridW, y = (i / gridW) | 0, n: number[] = [];
    if (x > 0) n.push(i - 1);
    if (x < gridW - 1) n.push(i + 1);
    if (y > 0) n.push(i - gridW);
    if (y < gridH - 1) n.push(i + gridW);
    return n;
  };

  // Outside = paper reachable from the edge; a white highlight inside a shape
  // is enclosed, so it stays part of the shape.
  const outside = new Uint8Array(N);
  const queue = border.filter((i) => paper[grid[i]]);
  for (const i of queue) outside[i] = 1;
  for (let k = 0; k < queue.length; k++) {
    for (const n of neighbours(queue[k])) if (!outside[n] && paper[grid[n]]) { outside[n] = 1; queue.push(n); }
  }

  const seen = new Uint8Array(N);
  for (let first = 0; first < N; first++) {
    if (outside[first] || seen[first]) continue;
    const cells = [first];
    seen[first] = 1;
    for (let k = 0; k < cells.length; k++) {
      for (const n of neighbours(cells[k])) if (!outside[n] && !seen[n]) { seen[n] = 1; cells.push(n); }
    }
    if (cells.length < MIN_CELLS) continue;
    const member = new Set(cells);

    const rows = new Map<number, { l: number; r: number }>();
    for (const i of cells) {
      const x = i % gridW, y = (i / gridW) | 0;
      const e = rows.get(y);
      if (!e) rows.set(y, { l: x, r: x });
      else { e.l = Math.min(e.l, x); e.r = Math.max(e.r, x); }
    }
    const ys = [...rows.keys()].sort((a, b) => a - b);
    if (ys.length < MIN_ROWS || median(ys.map((y) => rows.get(y)!.r - rows.get(y)!.l + 1)) < MIN_MEDIAN_WIDTH) continue;

    // ---- Is it symmetrical? -------------------------------------------------
    const axis = Math.round(median(ys.map((y) => rows.get(y)!.l + rows.get(y)!.r))) / 2;
    const onAxis = ys.filter((y) => Math.abs((rows.get(y)!.l + rows.get(y)!.r) / 2 - axis) <= MAX_CENTRE_DRIFT).length;
    if (onAxis < ys.length * MIN_ROWS_ON_AXIS) continue;
    let mismatch = 0;
    for (const i of cells) {
      const x = i % gridW, mx = Math.round(2 * axis - x);
      if (mx < 0 || mx >= gridW || !member.has(i - x + mx)) mismatch++;
    }
    if (mismatch > cells.length * MAX_MIRROR_MISMATCH) continue;

    // ---- One half-width per row, used for both sides ------------------------
    const parity = Math.round(2 * axis) % 2 === 0 ? 0 : 1;
    let previous = 0;
    const raw = ys.map((y) => {
      const { l, r } = rows.get(y)!;
      const exact = (r - l - parity) / 2;
      const k = Number.isInteger(exact) ? exact : (previous > exact ? Math.ceil(exact) : Math.floor(exact));
      previous = k;
      return k;
    });
    const half = evenSteps(raw);

    let moved = 0;
    const put = (i: number, colour: number) => {
      if (grid[i] === colour) return;
      usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
      usage[String(colour)] = (usage[String(colour)] ?? 0) + 1;
      grid[i] = colour;
      moved++;
    };
    const alreadyEven = !!evened && cells.filter((i) => evened[i]).length >= cells.length * 0.5;
    ys.forEach((y, n) => {
      if (alreadyEven) return;
      const { l, r } = rows.get(y)!;
      const nl = Math.round(axis - parity / 2 - half[n]), nr = Math.round(axis + parity / 2 + half[n]);
      if (nl < 0 || nr >= gridW || nr <= nl) return;
      const base = y * gridW;
      for (const [from, to, step] of [[l, nl, 1], [r, nr, -1]]) {
        if (from === to || Math.abs(from - to) > MAX_EDGE_MOVE) continue;
        const edge = grid[base + from];
        if ((to - from) * step < 0) {           // grow outwards
          for (let x = to; x !== from; x += step) { put(base + x, edge); member.add(base + x); }
        } else {                                // trim inwards, keeping the edge colour
          for (let x = from; x !== to; x += step) { put(base + x, bg); member.delete(base + x); }
          put(base + to, edge);
        }
      }
    });

    // Faint off-paper stitches around the shape are resize halo, and they sit
    // unevenly on the two sides.
    const xs = ys.flatMap((y) => [rows.get(y)!.l, rows.get(y)!.r]);
    const x0 = Math.max(0, Math.min(...xs) - HALO_REACH), x1 = Math.min(gridW - 1, Math.max(...xs) + HALO_REACH);
    for (let y = Math.max(0, ys[0] - HALO_REACH); y <= Math.min(gridH - 1, ys[ys.length - 1] + HALO_REACH); y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * gridW + x;
        if (outside[i] && !member.has(i) && grid[i] !== bg && paper[grid[i]]) put(i, bg);
      }
    }

    // ---- A continuous dark outline takes one thread -------------------------
    // The outermost stitches decide the colour. One step in, only scattered
    // stitches follow, so a solid band or fill beside the outline is kept.
    const isDark = (i: number) => luma(palette[grid[i]].hex) < DARK_LUMA;
    const rim = [...member].filter((i) => neighbours(i).some((n) => !member.has(n)));
    const onRim = new Set(rim);
    const inner = new Set<number>();
    for (const i of rim) for (const n of neighbours(i)) if (member.has(n) && !onRim.has(n)) inner.add(n);
    const scattered = (i: number) => {
      const x = i % gridW, y = (i / gridW) | 0;
      let same = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx || dy) && x + dx >= 0 && x + dx < gridW && y + dy >= 0 && y + dy < gridH && grid[i + dy * gridW + dx] === grid[i]) same++;
        }
      }
      return same <= 2;
    };
    const byRow = new Map<number, number[]>();
    for (const i of rim.filter(isDark)) {
      const y = (i / gridW) | 0;
      (byRow.get(y) ?? byRow.set(y, []).get(y)!).push(grid[i]);
    }
    // Only a shape that has a dark outline most of the way round: on a shape
    // without one (a brick house), the dark stitches on its edge are separate
    // things (corner bricks, a hedge) and must keep their own threads.
    const hasOutline = rim.filter(isDark).length >= rim.length * 0.6;
    const dark = hasOutline ? [...rim.filter(isDark), ...[...inner].filter((i) => isDark(i) && scattered(i))] : [];
    // From where the shape reaches full width down to its base, one thread.
    // Above that (neck, shoulders) the colour is voted on locally.
    const widest = Math.max(...half);
    const bodyTop = ys[half.findIndex((h) => h >= widest * BODY_WIDTH)];
    const changes: Array<[number, number]> = [];
    for (const i of dark) {
      const y = (i / gridW) | 0;
      const votes = new Map<number, number>();
      let total = 0;
      const body = y >= bodyTop;
      const from = body ? bodyTop : y - OUTLINE_WINDOW;
      const to = body ? ys[ys.length - 1] : Math.min(y + OUTLINE_WINDOW, bodyTop - 1);
      for (let row = from; row <= to; row++) {
        for (const c of byRow.get(row) ?? []) { votes.set(c, (votes.get(c) ?? 0) + 1); total++; }
      }
      if (!total) continue;
      const [winner, count] = [...votes].sort((a, b) => b[1] - a[1])[0];
      if (winner !== grid[i] && count >= total * OUTLINE_MAJORITY) changes.push([i, winner]);
    }
    const before = moved;
    for (const [i, c] of changes) put(i, c);

    report.shapes.push({ axis, rows: ys.length, moved: before, recoloured: moved - before });
  }
  return report;
}

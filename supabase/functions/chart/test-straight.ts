// Straight lines are fitted to the grid together: windows come out even.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GROUND, redrawMotif } from "./redraw.ts";
import { fitStraights } from "./straight.ts";

const SIDE = 1024;
type Rgb = [number, number, number];
const INK: Rgb = [20, 20, 24], GLASS: Rgb = [8, 118, 170], WALL: Rgb = [238, 222, 186], ROOF: Rgb = [150, 60, 50];

/** Boxes drawn one over another on white, edges softened as a generated picture's are. */
function picture(boxes: Array<{ x: number; y: number; w: number; h: number; c: Rgb }>): Uint8Array {
  const px = new Float32Array(SIDE * SIDE * 3).fill(255);
  for (const b of boxes) for (let y = Math.floor(b.y); y <= b.y + b.h; y++) for (let x = Math.floor(b.x); x <= b.x + b.w; x++) {
    const on = Math.max(0, Math.min(1, x + 1 - b.x, b.x + b.w - x)) * Math.max(0, Math.min(1, y + 1 - b.y, b.y + b.h - y)), i = (y * SIDE + x) * 3;
    if (x >= 0 && y >= 0 && x < SIDE && y < SIDE) for (let c = 0; c < 3; c++) px[i + c] += (b.c[c] - px[i + c]) * on;
  }
  return Uint8Array.from(px, Math.round);
}

/** A house with two windows of four panes, each pane outlined, everything `t` pixels thick. */
function house(at: number, scale: number, t = 11, gap = 8) {
  const box = (x: number, y: number, w: number, h: number, c: Rgb) => ({ x: at + x * scale, y: at + y * scale, w: w * scale, h: h * scale, c });
  const out = [box(120, 150, 720, 160, INK), box(120 + t, 150 + t, 720 - 2 * t, 160 - 2 * t, ROOF), box(170, 300, 620, 520, INK), box(170 + t, 300 + t, 620 - 2 * t, 520 - 2 * t, WALL)];
  for (const wx of [250, 710 - 2 * 74 - gap]) for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const x = wx + i * (74 + gap), y = 420 + j * (74 + gap);
    out.push(box(x, y, 74, 74, INK), box(x + t, y + t, 74 - 2 * t, 74 - 2 * t, GLASS));
  }
  return picture(out);
}

/** Every pane of glass in a chart, and whether a line runs unbroken all round it. */
function panes(rgb: Uint8Array, n: number) {
  const { drawn } = redrawMotif(rgb, SIDE, SIDE, n, n);
  assert(drawn);
  const like = (c: number, k: Rgb) => { const v = drawn.grid[c]; if (v === GROUND) return false; const [r, g, b] = drawn.colours[v]; return Math.hypot(r - k[0], g - k[1], b - k[2]) < 60; };
  const seen = new Set<number>(), out: Array<{ w: number; h: number; square: boolean; ringed: boolean }> = [];
  for (let s = 0; s < n * n; s++) {
    if (seen.has(s) || !like(s, GLASS)) continue;
    const cells = [s]; seen.add(s);
    for (let k = 0; k < cells.length; k++) for (const d of [1, -1, n, -n]) { const c = cells[k] + d; if (!seen.has(c) && like(c, GLASS)) { seen.add(c); cells.push(c); } }
    const xs = cells.map((c) => c % n), ys = cells.map((c) => Math.floor(c / n)), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let ringed = true;
    for (let x = x0 - 1; x <= x1 + 1; x++) for (const y of [y0 - 1, y1 + 1]) if (!like(y * n + x, INK)) ringed = false;
    for (let y = y0 - 1; y <= y1 + 1; y++) for (const x of [x0 - 1, x1 + 1]) if (!like(y * n + x, INK)) ringed = false;
    out.push({ w: x1 - x0 + 1, h: y1 - y0 + 1, square: cells.length === (x1 - x0 + 1) * (y1 - y0 + 1), ringed });
  }
  return out;
}

Deno.test("panes close together keep their own outlines, wherever the grid falls", () => {
  for (const [at, scale, n] of [[0, 1, 84], [5, 1, 84], [3, 0.98, 84], [9, 0.96, 84], [0, 1, 56], [3, 0.98, 140]]) {
    const all = panes(house(at, scale), n);
    assertEquals(all.length, 8, `eight panes at ${at}, ${scale}, ${n} stitches`);
    for (const p of all) { assert(p.square, "a pane is a clean rectangle"); assert(p.ringed, "and its outline is whole"); }
    assertEquals(new Set(all.map((p) => `${p.w}x${p.h}`)).size, 1, `all the same size: ${JSON.stringify(all)}`);
  }
});

Deno.test("panes with no outline are clean rectangles too, at any size", () => {
  for (const [at, scale, n] of [[0, 1, 56], [7, 1, 56], [3, 0.98, 84], [9, 0.96, 112]]) {
    const all = panes(house(at, scale, 0, 14), n);
    assertEquals(all.length, 8, `eight panes at ${n} stitches`);
    for (const p of all) assert(p.square, `a clean rectangle at ${n} stitches: ${JSON.stringify(all)}`);
  }
});

Deno.test("a curved shape is left to be a curve", () => {
  const map = new Uint8Array(600 * 600), line = new Uint8Array(600 * 600);
  for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) if (Math.hypot(x - 300, y - 300) < 200) map[y * 600 + x] = 1;
  assertEquals(fitStraights(map, line, 600, 600, 12, 12, [100, 40], null, null), null);
});

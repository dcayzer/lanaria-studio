import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { redrawMotif, GROUND } from "./redraw.ts";
import { shadePicture } from "./shade.ts";
import { findWindows } from "./small-windows.ts";
import { readColours } from "./redraw.ts";
import { APPLETONS_PALETTE } from "./palettes.ts";
import { hexToRgb } from "./colour-match.ts";

type Rgb = [number, number, number];
const SIDE = 1024, WHITE: Rgb = [255, 255, 255], WALL: Rgb = [243, 228, 187], WOOD: Rgb = [146, 93, 56], TAN: Rgb = [190, 142, 92], GLASS: Rgb = [106, 151, 166], ROOF: Rgb = [98, 60, 34], INK: Rgb = [21, 22, 26];
const THREADS = APPLETONS_PALETTE.map((t) => hexToRgb(t.hex));
const far = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A cream house with two windows of six panes, each in two frames; `flat` in one ink, without the second. */
function house(flat: boolean): Uint8Array {
  const px = new Uint8Array(SIDE * SIDE * 3).fill(255);
  const box = (x: number, y: number, w: number, h: number, c: Rgb) => { for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) px.set(c, (v * SIDE + u) * 3); };
  for (let y = 120; y < 400; y++) { const half = ((y - 120) * 420) / 280; box(Math.round(512 - half), y, Math.round(2 * half), 1, ROOF); }
  box(170, 400, 684, 500, WALL); box(170, 860, 684, 40, ROOF); box(440, 590, 144, 270, WOOD);
  for (const x of [240, 670]) {
    if (!flat) box(x - 11, 509, 136, 192, TAN);
    box(x, 520, 114, 170, flat ? INK : WOOD);
    for (let a = 0; a < 2; a++) for (let b = 0; b < 3; b++) box(x + 14 + a * 48, 534 + b * 49, 38, 39, GLASS);
  }
  return px;
}

/** The panes in one half of a chart, as rectangles. */
function panes(is: (x: number, y: number) => boolean, x0: number, x1: number, n: number): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [], seen = new Set<number>();
  for (let y = 0; y < n; y++) for (let x = x0; x < x1; x++) {
    if (seen.has(y * n + x) || !is(x, y)) continue;
    let w = 1, h = 1;
    while (x + w < x1 && is(x + w, y)) w++;
    while (y + h < n && is(x, y + h)) h++;
    for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) { assert(is(u, v), `a whole pane at ${x}, ${y} of ${n}`); seen.add(v * n + u); }
    out.push([x, y, w, h]);
  }
  return out;
}

function even(is: (x: number, y: number) => boolean, n: number) {
  const thick = Math.max(1, Math.round((10 * n) / SIDE)); // drawn 10 pixels wide, and never less than a stitch
  const left = panes(is, 0, n >> 1, n), right = panes(is, n >> 1, n, n);
  assertEquals(left.length, right.length, `both windows alike at ${n} stitches`);
  assert(left.length >= 4, `a bar each way at ${n} stitches: ${left.length} panes`);
  for (const [, , w, h] of [...left, ...right]) assertEquals([w, h], [left[0][2], left[0][3]], `every pane one size at ${n} stitches`);
  for (const w of [left, right]) {
    const xs = [...new Set(w.map((p) => p[0]))], ys = [...new Set(w.map((p) => p[1]))].sort((a, b) => a - b);
    assertEquals(xs.length * ys.length, w.length, `panes in rows and columns at ${n} stitches`);
    for (let i = 1; i < xs.length; i++) assertEquals(xs[i] - xs[i - 1] - w[0][2], thick, `bars as wide as they are drawn at ${n} stitches`);
    for (let i = 1; i < ys.length; i++) assertEquals(ys[i] - ys[i - 1] - w[0][3], thick, `bars as deep as they are drawn at ${n} stitches`);
  }
}

Deno.test("a window of six panes in two frames is even however small, in a shaded picture", () => {
  // Delaney, 30 Dec 2026: "a window could be 3 x 3 and still have even glazing bars".
  for (const n of [28, 32, 35, 42, 49, 56, 63, 84, 112, 168]) {
    const { shaded } = shadePicture(house(false), SIDE, SIDE, n, n, THREADS);
    even((x, y) => { const k = shaded.grid[y * n + x]; if (k < 0) return false; const c = THREADS[shaded.threads[k]]; return c[2] > c[0] + 10; }, n);
  }
});

Deno.test("and in flat artwork", () => {
  for (const n of [28, 32, 35, 42, 49, 56]) {
    const { drawn } = redrawMotif(house(true), SIDE, SIDE, n, n);
    assert(drawn);
    even((x, y) => { const k = drawn.grid[y * n + x]; return k !== GROUND && far(drawn.colours[k], GLASS) < 30; }, n);
  }
});

Deno.test("a window is glass with thin bars, and not a pair of eyes or a row of buttons", () => {
  const px = new Uint8Array(SIDE * SIDE * 3).fill(255);
  const disc = (cx: number, cy: number, r: number, c: Rgb) => { for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) <= r) px.set(c, (y * SIDE + x) * 3); };
  disc(512, 512, 400, TAN); disc(400, 420, 40, INK); disc(624, 420, 40, INK);
  for (const y of [560, 660, 760]) disc(512, y, 30, GLASS);
  const read = readColours(px, SIDE, SIDE, 20, true);
  assert(typeof read !== "string");
  assertEquals(findWindows(read.colour, SIDE, SIDE, read.labs).length, 0);
});

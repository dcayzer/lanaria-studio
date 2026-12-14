import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { tidyShading } from "./shade-tidy.ts";

// 0 mid grey, 1 a close shade, 2 near black, 3 a pale highlight, 4 a close darker shade
const palette = [{ hex: "#808080" }, { hex: "#8E8E8E" }, { hex: "#101010" }, { hex: "#B4B4B4" }, { hex: "#6E6E6E" }];
const S = 9;
function run(cells: Array<[number, number, number]>, protectedCells?: Set<number>, base = 0) {
  const grid = new Uint16Array(S * S).fill(base);
  for (const [x, y, c] of cells) grid[y * S + x] = c;
  const usage: Record<string, number> = {};
  for (const c of grid) usage[String(c)] = (usage[String(c)] ?? 0) + 1;
  const res = tidyShading(grid, S, S, palette, usage, protectedCells);
  return { grid, usage, res, at: (x: number, y: number) => grid[y * S + x] };
}

Deno.test("a small island of a close shade joins the shade round it", () => {
  const { at, usage } = run([[4, 4, 1], [5, 4, 1], [4, 5, 1]]);
  assertEquals([at(4, 4), at(5, 4), at(4, 5)], [0, 0, 0]);
  assertEquals(usage["0"], S * S);
});

Deno.test("a dark spot (an eye) is kept", () => {
  const { at } = run([[4, 4, 2], [5, 4, 2]]);
  assertEquals([at(4, 4), at(5, 4)], [2, 2]);
});

Deno.test("a pale fleck in a mid shade is folded", () => {
  const { at } = run([[4, 4, 3]]);
  assertEquals(at(4, 4), 0);
});

Deno.test("a chequered dither of two close shades becomes one shade", () => {
  const cells: Array<[number, number, number]> = [];
  for (let y = 2; y < 7; y++) for (let x = 2; x < 7; x++) if ((x + y) % 2) cells.push([x, y, 1]);
  const { grid } = run(cells);
  assertEquals(grid.filter((c) => c === 1).length, 0);
});

Deno.test("a thin diagonal line of a close shade is kept", () => {
  const line: Array<[number, number, number]> = [[1, 1, 4], [2, 2, 4], [3, 3, 4], [4, 4, 4], [5, 5, 4], [6, 6, 4]];
  const { at } = run(line);
  assertEquals(line.map(([x, y]) => at(x, y)), line.map(() => 4));
});

Deno.test("the soft edge of a dark feature is kept", () => {
  // a dark bar with a close-shade stitch on its edge
  const cells: Array<[number, number, number]> = [];
  for (let x = 1; x < 8; x++) cells.push([x, 4, 2]);
  cells.push([4, 3, 4]);
  const { at } = run(cells);
  assertEquals(at(4, 3), 4);
});

Deno.test("protected stitches are never changed", () => {
  const { at } = run([[4, 4, 1]], new Set([4 * S + 4]));
  assertEquals(at(4, 4), 1);
});

Deno.test("a one-stitch notch on an edge between two close shades is smoothed", () => {
  // left half 0, right half 1, with one stitch of 1 poking into the 0 side
  const cells: Array<[number, number, number]> = [];
  for (let y = 0; y < S; y++) for (let x = 5; x < S; x++) cells.push([x, y, 1]);
  cells.push([4, 4, 1]);
  const { at } = run(cells);
  assertEquals(at(4, 4), 0);
});

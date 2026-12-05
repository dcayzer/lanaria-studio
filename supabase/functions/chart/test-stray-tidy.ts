import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { tidyStrayStitches } from "./stray-tidy.ts";

const palette = [{ hex: "#808080" }, { hex: "#8A8A8A" }, { hex: "#101010" }];

function run(cells: Array<[number, number, number]>, protectedCells?: Set<number>) {
  const grid = new Uint16Array(49);
  for (const [x, y, c] of cells) grid[y * 7 + x] = c;
  const usage: Record<string, number> = {};
  for (const c of grid) usage[String(c)] = (usage[String(c)] ?? 0) + 1;
  const changed = tidyStrayStitches(grid, 7, 7, palette, usage, protectedCells);
  return { grid, usage, changed };
}

Deno.test("a lone near-shade stitch joins its surroundings", () => {
  const { grid, usage, changed } = run([[3, 3, 1]]);
  assertEquals(changed, 1);
  assertEquals(grid[24], 0);
  assertEquals(usage["0"], 49);
});

Deno.test("a lone high-contrast stitch (eye, glint) is kept", () => {
  assertEquals(run([[3, 3, 2]]).changed, 0);
});

Deno.test("a diagonal near-shade line is kept", () => {
  assertEquals(run([[2, 2, 1], [3, 3, 1], [4, 4, 1]]).changed, 0);
});

Deno.test("a protected stitch is kept", () => {
  assertEquals(run([[3, 3, 1]], new Set([24])).changed, 0);
});

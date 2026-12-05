import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { foldRareShades } from "./rare-shades.ts";

const palette = [{ hex: "#A6BED0" }, { hex: "#AAC0CB" }, { hex: "#101010" }, { hex: "#FCFCFC" }, { hex: "#EBEBE9" }];

function run(counts: number[]) {
  const grid = Uint16Array.from(counts.flatMap((n, c) => Array(n).fill(c)));
  const usage = Object.fromEntries(counts.map((n, c) => [String(c), n]));
  return { folded: foldRareShades(grid, palette, usage), grid, usage };
}

Deno.test("a barely used close shade is folded in", () => {
  const { folded, usage } = run([500, 10]);
  assertEquals(folded.length, 1);
  assertEquals(usage["0"], 510);
  assertEquals(usage["1"], 0);
});

Deno.test("a well used close shade is kept", () => {
  assertEquals(run([500, 200]).folded, []);
});

Deno.test("a rare contrasting colour is kept", () => {
  assertEquals(run([500, 0, 4]).folded, []);
});

Deno.test("rare whites and highlights are kept", () => {
  assertEquals(run([100, 0, 0, 500, 8]).folded, []);
});

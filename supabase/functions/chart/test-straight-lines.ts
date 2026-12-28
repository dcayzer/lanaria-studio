// Deno test — thin straight lines kept straight and whole (straight-lines.ts).
// Run: deno test --allow-read supabase/functions/chart/test-straight-lines.ts

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { straightenThinLines } from "./straight-lines.ts";

function grid(rows: string[]): { g: Uint16Array; W: number; H: number } {
  const H = rows.length, W = rows[0].length;
  const g = new Uint16Array(W * H);
  rows.forEach((r, y) => [...r].forEach((c, x) => { g[y * W + x] = Number(c); }));
  return { g, W, H };
}
const rowOf = (g: Uint16Array, W: number, y: number) => [...g.slice(y * W, y * W + W)].join("");

Deno.test("breaks in a thin eave line take the line's colour", () => {
  // Thatch (5), a dark eave line two stitches thick (2) wavering into the
  // tan underline (3), then the wall (1).
  const { g, W } = grid([
    "555555555555555555555555555555",
    "222222222222222222222222222222",
    "222333222222222222222222222222",
    "333333311333333333333333333333",
    "111111111111111111111111111111",
    "111111111111111111111111111111",
  ]);
  const r = straightenThinLines(g, W, 6, {});
  assertEquals(rowOf(g, W, 2), "222222222222222222222222222222");
  assertEquals(rowOf(g, W, 3), "333333333333333333333333333333");
  assert(r.stitches === 5);
});

Deno.test("a stem crossing a line, the background, a thick area and stitches placed on purpose are left", () => {
  const { g, W } = grid([
    "000000400000000000",
    "222222422222022222",
    "000000400000000000",
    "111111111111111111",
    "111111611111111111",
    "111111111111111111",
  ]);
  const keep = new Uint8Array(g.length);
  const before = g.slice();
  straightenThinLines(g, W, 6, {}, keep, 0);
  assertEquals([...g], [...before]);
});

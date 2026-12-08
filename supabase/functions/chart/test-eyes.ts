// Run: deno test --allow-read supabase/functions/chart/test-eyes.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { placeEyes } from "./eyes.ts";

// A mid-grey face with a small near-black pupil (smaller than one stitch),
// charted 10 px per stitch so the pupil has been averaged away.
function scene(pupil: boolean) {
  const W = 100, H = 100, src = new Uint8Array(W * H * 3).fill(140);
  if (pupil) for (let y = 46; y < 52; y++) for (let x = 46; x < 52; x++) src.set([20, 20, 22], (y * W + x) * 3);
  const grid = new Uint16Array(100).fill(1); // 10x10 stitches, all face grey
  const palette = [{ hex: "#FFFFFF", id: "w" }, { hex: "#8C8C8C", id: "grey" }, { hex: "#1A1A1A", id: "black" }];
  return { W, H, src, grid, palette };
}

Deno.test("eyes: a sub-stitch pupil becomes one dark stitch at the mark", () => {
  const s = scene(true);
  s.grid[0] = 2; // black already in the chart somewhere
  const placed = placeEyes([{ x: 0.49, y: 0.49 }], s.src, s.W, s.H, s.grid, 10, 10, 10, 10, 0, 0, s.palette, {}, new Set(), () => -1);
  assertEquals(placed.length, 1);
  assertEquals(s.grid[4 * 10 + 4], 2);
  assertEquals([...s.grid].filter((v) => v === 2).length, 2, "only one stitch changed");
});

Deno.test("eyes: a mark with no dark pupil under it changes nothing", () => {
  const s = scene(false);
  const before = s.grid.slice();
  const placed = placeEyes([{ x: 0.49, y: 0.49 }], s.src, s.W, s.H, s.grid, 10, 10, 10, 10, 0, 0, s.palette, {}, new Set(), () => 2);
  assertEquals(placed.length, 0);
  assertEquals([...s.grid], [...before]);
});

Deno.test("eyes: adds a thread only when the chart has nothing dark enough", () => {
  const s = scene(true);
  let asked = 0;
  const placed = placeEyes([{ x: 0.49, y: 0.49 }], s.src, s.W, s.H, s.grid, 10, 10, 10, 10, 0, 0, s.palette, {}, new Set(), () => { asked++; return 2; });
  assertEquals(asked, 1);
  assert(placed.length === 1 && s.grid[44] === 2);
});

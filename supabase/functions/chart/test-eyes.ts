// Run: deno test --allow-read supabase/functions/chart/test-eyes.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { motifBox, placeEyes } from "./eyes.ts";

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

Deno.test("eyes: the finder is shown the motif, not the wide canvas round it", () => {
  const W = 200, H = 200, px = new Uint8Array(W * H * 4).fill(255);
  for (let y = 60; y < 140; y++) for (let x = 80; x < 120; x++) px.set([90, 110, 40, 255], (y * W + x) * 4);
  px.set([0, 0, 0, 255], (5 * W + 5) * 4); // dust
  const b = motifBox(px, W, H)!;
  assert(b.x >= 70 && b.x <= 80 && b.y >= 50 && b.y <= 60, JSON.stringify(b));
  assert(b.x + b.w >= 120 && b.x + b.w <= 130 && b.y + b.h >= 140 && b.y + b.h <= 150, JSON.stringify(b));
});

Deno.test("eyes: a picture with no plain ground, or that fills its canvas, is shown whole", () => {
  const W = 60, H = 60, busy = Uint8Array.from({ length: W * H * 4 }, (_, i) => (i * 97) % 255);
  assertEquals(motifBox(busy, W, H), null);
  const full = new Uint8Array(W * H * 4).fill(255);
  for (let y = 2; y < 58; y++) for (let x = 2; x < 58; x++) full.set([90, 110, 40, 255], (y * W + x) * 4);
  assertEquals(motifBox(full, W, H), null);
});

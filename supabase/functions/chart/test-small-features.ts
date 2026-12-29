// Deno test — eyes, spots and small parts on a small motif (small-features.ts).
// Run: deno test --allow-read supabase/functions/chart/test-small-features.ts

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { rescueSmallFeatures } from "./small-features.ts";

type RGB = [number, number, number];
const WHITE: RGB = [255, 255, 255], OLIVE: RGB = [120, 120, 60], PINK: RGB = [225, 145, 150], BLACK: RGB = [25, 25, 25];
const S = 21; // pixels a stitch

// A 20 x 20 stitch picture: an olive body with a black eye and a black spot,
// a small pink fin hanging below it, and a thin olive point poking into the
// background (a beak's tip).
function scene() {
  const rw = 20, rh = 20, W = rw * S, H = rh * S;
  const src = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = WHITE;
    if (x >= 3 * S && x < 17 * S && y >= 6 * S && y < 12 * S) c = OLIVE;
    if (Math.hypot(x - 5.5 * S, y - 8 * S) < 5) c = BLACK;            // the eye, half a stitch across
    if (Math.hypot(x - 12.5 * S, y - 9.5 * S) < 4) c = BLACK;         // a spot
    const fy = y - 12 * S, fx = x - 9 * S;                             // the fin: a triangle under the body
    if (fy >= 0 && fy < 2 * S && fx >= fy * 0.5 && fx < 2 * S - fy * 0.5) c = PINK;
    if (y >= 7 * S && y < 7 * S + 6 && x >= 17 * S && x < 18 * S + 10) c = OLIVE; // a thin point into the white
    const o = (y * W + x) * 3; src[o] = c[0]; src[o + 1] = c[1]; src[o + 2] = c[2];
  }
  // Each stitch takes the colour covering most of it, as averaging would leave it.
  const prgb: Array<RGB | null> = [WHITE, OLIVE, PINK];
  const grid = new Uint16Array(rw * rh);
  for (let gy = 0; gy < rh; gy++) for (let gx = 0; gx < rw; gx++) {
    const n = [0, 0, 0];
    for (let y = gy * S; y < (gy + 1) * S; y++) for (let x = gx * S; x < (gx + 1) * S; x++) {
      const o = (y * W + x) * 3;
      const k = src[o] === 255 ? 0 : src[o] === 225 ? 2 : 1;
      n[k]++;
    }
    grid[gy * rw + gx] = n.indexOf(Math.max(...n));
  }
  return { src, W, H, rw, rh, grid, prgb };
}

Deno.test("on a small motif the eye and a spot get a dark stitch each; the fin gets its stitches; a thin point is no dot", () => {
  const { src, W, H, rw, rh, grid, prgb } = scene();
  const finBefore = grid.filter((v) => v === 2).length;
  const usage: Record<string, number> = {};
  const placed = new Uint8Array(rw * rh), eyes = new Uint8Array(rw * rh);
  const added: RGB[] = [];
  const r = rescueSmallFeatures(src, W, H, grid, rw, rh, rw, rh, 0, 0, prgb, 0, (rgb) => { added.push(rgb); prgb.push(rgb); return prgb.length - 1; }, usage, placed, eyes);
  assert(r.applied);
  assertEquals(added.length, 1, "one dark thread, shared by the eye and the spot");
  const dark = prgb.length - 1;
  assertEquals(grid[8 * rw + 5], dark, "the eye");
  assertEquals(grid[9 * rw + 12], dark, "the spot");
  assertEquals(eyes[8 * rw + 5], 1);
  // The point into the background stays olive or background: never dark.
  for (let gx = 16; gx < 20; gx++) assert(grid[7 * rw + gx] !== dark, `no dot at the point ${gx}`);
  // The fin, worth about two stitches, gets at least three.
  const finAfter = grid.filter((v) => v === 2).length;
  assert(finAfter >= 3 && finAfter > finBefore, `fin ${finBefore} -> ${finAfter}`);
});

Deno.test("a motif charted large is left as it is", () => {
  const { src, W, H, grid, prgb } = scene();
  // The same picture as 60 stitches across: 7 pixels a stitch.
  const big = new Uint16Array(60 * 60);
  const before = big.slice();
  const r = rescueSmallFeatures(src, W, H, big, 60, 60, 60, 60, 0, 0, prgb, 0, () => 0, {}, new Uint8Array(3600));
  assertEquals(r.applied, false);
  assertEquals(big, before);
  assert(grid.length > 0);
});

// Run: deno test --allow-read supabase/functions/chart/test-rect-structures.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { rectStructures } from "./rect-structures.ts";

type Rgb = [number, number, number];
const W = 50, H = 50, S = 12; // 12 picture pixels a stitch
const WHITE: Rgb = [252, 252, 252], BRICK: Rgb = [170, 96, 66], CREAM: Rgb = [238, 230, 202],
  GREEN: Rgb = [58, 94, 70], NAVY: Rgb = [69, 74, 83], INK: Rgb = [30, 30, 30], BRICK2: Rgb = [183, 69, 28];
// The chart's threads: BRICK2 is the thread the chart uses for the brick.
const PAL: (Rgb | null)[] = [WHITE, BRICK2, CREAM, GREEN, NAVY, INK, BRICK];

function picture(paint: (put: (x0: number, y0: number, x1: number, y1: number, c: Rgb) => void) => void) {
  const src = new Uint8Array(W * S * H * S * 3);
  for (let p = 0; p < W * S * H * S; p++) src.set(WHITE, p * 3);
  paint((x0, y0, x1, y1, c) => {
    for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) src.set(c, (y * W * S + x) * 3);
  });
  return src;
}
// A brick wall with a door in a cream doorcase and a navy panel over it,
// set off the stitch grid.
const house = picture((put) => {
  put(60, 60, 540, 560, BRICK);
  put(203, 245, 397, 560, CREAM);       // doorcase
  put(230, 268, 370, 300, NAVY);        // panel over the door
  put(230, 310, 370, 560, GREEN);       // door
});
// The chart of it: each stitch the thread most of its patch is (brick as
// the chart's own brick thread), with the door's and panel's edges ragged.
function chartOf(src: Uint8Array, rag: boolean) {
  const g = new Uint16Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const n = new Array(PAL.length).fill(0);
    for (let y = cy * S; y < cy * S + S; y++) for (let x = cx * S; x < cx * S + S; x++) {
      const o = (y * W * S + x) * 3;
      let b = 0, bd = Infinity;
      PAL.forEach((p, i) => { if (i === 1) return; const d = (src[o] - p![0]) ** 2 + (src[o + 1] - p![1]) ** 2 + (src[o + 2] - p![2]) ** 2; if (d < bd) { bd = d; b = i; } });
      n[b]++;
    }
    let best = 0;
    for (let i = 1; i < n.length; i++) if (n[i] > n[best]) best = i;
    g[cy * W + cx] = best === 6 ? 1 : best;
  }
  if (rag) {
    // Ragged edges: every other row of the door's left edge and the panel's
    // right edge goes the wrong way, and a cream stitch turns brick.
    for (let y = 26; y < 46; y += 2) g[y * W + 19] = g[y * W + 19] === 3 ? 2 : 3;
    g[23 * W + 30] = g[23 * W + 30] === 4 ? 2 : 4;
    g[30 * W + 17] = 1;
  }
  return g;
}
const run = (src: Uint8Array, g: Uint16Array) => rectStructures(src, W * S, H * S, g, W, H, W, H, 0, 0, PAL, {});

Deno.test("a door, the panel over it and its doorcase come out as rectangles", () => {
  const clean = chartOf(house, false), g = chartOf(house, true);
  const rep = run(house, g);
  assert(rep.structures.length >= 1, "no rectangles found");
  // Every row of the door has the same left and right edge, in green.
  const edges = new Set<string>();
  for (let y = 27; y < 46; y++) {
    let l = -1, r = -1;
    for (let x = 0; x < W; x++) if (g[y * W + x] === 3) { if (l < 0) l = x; r = x; }
    edges.add(`${l}-${r}`);
  }
  assertEquals(edges.size, 1, `door edges vary: ${[...edges]}`);
  // The navy panel is one rectangle.
  const panel = new Set<string>();
  for (let y = 0; y < H; y++) {
    let l = -1, r = -1;
    for (let x = 0; x < W; x++) if (g[y * W + x] === 4) { if (l < 0) l = x; r = x; }
    if (l >= 0) panel.add(`${l}-${r}`);
  }
  assertEquals(panel.size, 1, `panel edges vary: ${[...panel]}`);
  // The doorcase stitch that turned brick is cream again, and the brick
  // stays the chart's own brick thread.
  assertEquals(g[30 * W + 17], 2);
  let brick6 = 0;
  for (const v of g) if (v === 6) brick6++;
  assertEquals(brick6, 0);
  void clean;
});

Deno.test("lettering on the plain background and a sloping band are left alone", () => {
  const src = picture((put) => {
    // An "L" and a "T" in ink on the background.
    put(60, 60, 96, 300, INK); put(60, 264, 200, 300, INK);
    put(260, 60, 440, 96, INK); put(332, 60, 368, 300, INK);
    // A green slope set into a brick wall.
    put(60, 340, 540, 580, BRICK);
    for (let y = 380; y < 540; y++) put(100 + (y - 380) * 1.6, y, 160 + (y - 380) * 1.6, y + 1, GREEN);
  });
  const g = chartOf(src, false), before = g.slice();
  const rep = run(src, g);
  assertEquals(rep.structures.length, 0);
  let changed = 0;
  for (let i = 0; i < g.length; i++) if (g[i] !== before[i]) changed++;
  assert(changed <= 2, `${changed} stitches changed`);
});

Deno.test("a corner brick at the wall's edge never sticks out past the wall", () => {
  // Dark corner bricks flush with the wall's left edge, set off the grid.
  const DARK: Rgb = [133, 54, 29];
  const pal: (Rgb | null)[] = [WHITE, BRICK2, CREAM, GREEN, NAVY, INK, BRICK, DARK];
  const src = picture((put) => {
    put(65, 60, 540, 560, BRICK);
    for (let y = 100; y < 520; y += 60) put(65, y, 103, y + 26, DARK);
  });
  const g = new Uint16Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const n = new Array(pal.length).fill(0);
    for (let y = cy * S; y < cy * S + S; y++) for (let x = cx * S; x < cx * S + S; x++) {
      const o = (y * W * S + x) * 3;
      let b = 0, bd = Infinity;
      pal.forEach((p, i) => { if (i === 1) return; const d = (src[o] - p![0]) ** 2 + (src[o + 1] - p![1]) ** 2 + (src[o + 2] - p![2]) ** 2; if (d < bd) { bd = d; b = i; } });
      n[b]++;
    }
    let best = 0;
    for (let i = 1; i < n.length; i++) if (n[i] > n[best]) best = i;
    g[cy * W + cx] = best === 6 ? 1 : best;
  }
  const edgeBefore = new Set<number>();
  for (let y = 6; y < 46; y++) { for (let x = 0; x < W; x++) if (g[y * W + x]) { edgeBefore.add(x); break; } }
  rectStructures(src, W * S, H * S, g, W, H, W, H, 0, 0, pal, {});
  for (let y = 6; y < 46; y++) {
    let l = -1;
    for (let x = 0; x < W; x++) if (g[y * W + x]) { l = x; break; }
    assert(l >= Math.min(...edgeBefore), `row ${y}: a stitch at ${l}, outside the wall`);
  }
});

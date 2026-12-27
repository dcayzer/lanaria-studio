// Run: deno test --allow-read supabase/functions/chart/test-edge-trim.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { trimToPicture } from "./edge-trim.ts";

type Rgb = [number, number, number];
const W = 40, H = 40, S = 12; // 12 picture pixels a stitch
const WHITE: Rgb = [255, 255, 255], GREEN: Rgb = [36, 111, 48], BLACK: Rgb = [20, 20, 20], RED: Rgb = [200, 40, 40];
const PAL: (Rgb | null)[] = [WHITE, GREEN, BLACK, RED];

function picture(paint: (put: (x: number, y: number, c: Rgb) => void) => void) {
  const src = new Uint8Array(W * S * H * S * 3).fill(255);
  paint((x, y, c) => { if (x >= 0 && y >= 0 && x < W * S && y < H * S) src.set(c, (Math.floor(y) * W * S + Math.floor(x)) * 3); });
  return src;
}
const rect = (put: (x: number, y: number, c: Rgb) => void, x0: number, y0: number, x1: number, y1: number, c: Rgb) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) put(x, y, c);
};
// Every stitch the picture touches at all, as the widening steps leave it.
function widened(src: Uint8Array) {
  const g = new Uint16Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const n = [0, 0, 0, 0];
    for (let y = cy * S; y < cy * S + S; y++) for (let x = cx * S; x < cx * S + S; x++) {
      const o = (y * W * S + x) * 3;
      let b = 0, bd = Infinity;
      PAL.forEach((p, i) => { const d = (src[o] - p![0]) ** 2 + (src[o + 1] - p![1]) ** 2 + (src[o + 2] - p![2]) ** 2; if (d < bd) { bd = d; b = i; } });
      n[b]++;
    }
    const ink = [1, 2, 3].filter((i) => n[i] > 0).sort((a, b) => n[b] - n[a])[0];
    g[cy * W + cx] = ink ?? 0;
  }
  return g;
}
const run = (src: Uint8Array, g: Uint16Array, keep = new Uint8Array(W * H)) =>
  trimToPicture(src, W * S, H * S, g, W, H, W, H, 0, 0, PAL, 0, {}, keep);
const count = (g: Uint16Array, c: number) => g.reduce((n, v) => n + (v === c ? 1 : 0), 0);

// Each stitch the thread most of its patch is.
function majority(src: Uint8Array) {
  const g = new Uint16Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const n = [0, 0, 0, 0];
    for (let y = cy * S; y < cy * S + S; y++) for (let x = cx * S; x < cx * S + S; x++) {
      const o = (y * W * S + x) * 3;
      let b = 0, bd = Infinity;
      PAL.forEach((p, i) => { const d = (src[o] - p![0]) ** 2 + (src[o + 1] - p![1]) ** 2 + (src[o + 2] - p![2]) ** 2; if (d < bd) { bd = d; b = i; } });
      n[b]++;
    }
    g[cy * W + cx] = n.indexOf(Math.max(...n));
  }
  return g;
}

Deno.test("a widened body goes back to its own size", () => {
  // An L of leaf green drawn a quarter of a stitch off the grid, so the
  // widening adds a stitch down one side and along the bottom.
  const src = picture((put) => {
    rect(put, 10 * S + 3, 10 * S + 3, 15 * S + 3, 25 * S + 3, GREEN);
    rect(put, 15 * S + 3, 20 * S + 3, 28 * S + 3, 25 * S + 3, GREEN);
  });
  const g = widened(src);
  const want = count(majority(src), 1);
  assert(count(g, 1) > want + 10);
  run(src, g);
  assertEquals(count(g, 1), want);
});

Deno.test("a stroke thinner than a stitch is left as charted", () => {
  // A quarter-stitch line across a stitch boundary: every stitch it touches
  // stays, so the line is still whole.
  const src = picture((put) => rect(put, 20 * S - 2, 5 * S, 20 * S + 1, 30 * S, BLACK));
  const g = widened(src);
  const before = count(g, 2);
  run(src, g);
  assertEquals(count(g, 2), before);
});

Deno.test("an outline round a fill stays closed", () => {
  // A red square with a black outline one and a half stitches wide.
  const src = picture((put) => {
    rect(put, 8 * S + 5, 8 * S + 5, 30 * S + 5, 30 * S + 5, BLACK);
    rect(put, 8 * S + 23, 8 * S + 23, 30 * S - 13, 30 * S - 13, RED);
  });
  const g = widened(src);
  run(src, g);
  // No red stitch touches the background.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g[y * W + x] !== 3) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert(g[(y + dy) * W + x + dx] !== 0, `red at ${x},${y} touches the background`);
  }
});

Deno.test("a symmetrical shape stays symmetrical", () => {
  // Drawn symmetrical in the picture but off the grid by a third of a
  // stitch, so the widened chart is symmetrical while one side is closer to
  // the picture's edge than the other.
  const src = picture((put) => rect(put, 10 * S + 4, 10 * S, 25 * S - 4, 20 * S, GREEN));
  const g = widened(src);
  const mirror = (gr: Uint16Array) => { for (let y = 0; y < H; y++) for (let x = 10; x <= 24; x++) if (gr[y * W + x] !== gr[y * W + (34 - x)]) return false; return true; };
  assert(mirror(g));
  run(src, g);
  assert(mirror(g), "still symmetrical");
});

Deno.test("stitches another step placed are kept", () => {
  const src = picture((put) => rect(put, 10 * S + 4, 10 * S + 4, 15 * S + 4, 20 * S + 4, GREEN));
  const g = widened(src);
  const keep = new Uint8Array(W * H).fill(1);
  const before = Uint16Array.from(g);
  run(src, g, keep);
  assertEquals(Array.from(g), Array.from(before));
});

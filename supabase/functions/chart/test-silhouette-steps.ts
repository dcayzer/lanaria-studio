// Run: deno test --allow-read supabase/functions/chart/test-silhouette-steps.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { fitSilhouettes } from "./silhouette-steps.ts";

const W = 30, H = 30, S = 10; // 10 picture pixels per stitch
const WHITE: [number, number, number] = [252, 252, 252], GREEN: [number, number, number] = [58, 94, 70], DARK: [number, number, number] = [47, 49, 54];
const PAL = [WHITE, GREEN, DARK];

// A picture of a green shape with a dark outline whose right side runs from
// `from` to `to` picture pixels between rows 5 and 24, curving by `bow`.
function picture(from: number, to: number, bow = 0, paint?: (src: Uint8Array) => void) {
  const src = new Uint8Array(W * S * H * S * 3).fill(252);
  const right = (py: number) => { const t = (py - 50) / 199; return from + (to - from) * t - bow * Math.sin(Math.PI * t); };
  for (let py = 50; py < 250; py++) for (let px = 50; px < W * S; px++) {
    const r = right(py);
    if (px >= r) continue;
    const c = px < 53 || r - px < 3 || py < 53 || py > 246 ? DARK : GREEN;
    src.set(c, (py * W * S + px) * 3);
  }
  paint?.(src);
  return { src, right };
}
// The stitch edge the picture asks for: the last column at least half covered.
const truth = (right: (py: number) => number, row: number) => {
  let sum = 0;
  for (let py = row * S; py < row * S + S; py++) sum += right(py);
  return Math.floor(sum / S / S - 0.5);
};
// A chart of it whose right edge wobbles a stitch either way.
function chart(right: (py: number) => number, wobble: number[]) {
  const g = new Uint16Array(W * H);
  for (let y = 5; y < 25; y++) {
    const e = truth(right, y) + wobble[y % wobble.length];
    for (let x = 5; x <= e; x++) g[y * W + x] = x === 5 || x === e || y === 5 || y === 24 ? 2 : 1;
  }
  return g;
}
const rightEdge = (g: Uint16Array, y: number) => { let r = -1; for (let x = 0; x < W; x++) if (g[y * W + x]) r = x; return r; };

Deno.test("silhouette: a wobbling side follows the picture's straight side in even steps", () => {
  const { src, right } = picture(205, 236);
  const g = chart(right, [0, 1, -1, 0, 1, 0, -1, -1, 1, 0]);
  const res = fitSilhouettes(src, W * S, H * S, g, W, H, W, H, 0, 0, PAL, 0, {});
  assert(res.added + res.removed > 0);
  for (let y = 6; y < 24; y++) assertEquals(rightEdge(g, y), truth(right, y), `row ${y}`);
  // Steps only ever go one way on a straight side.
  for (let y = 7; y < 24; y++) assert(rightEdge(g, y) >= rightEdge(g, y - 1));
});

Deno.test("silhouette: a curve in and back out is kept, not straightened", () => {
  const { src, right } = picture(230, 230, 25);
  const g = chart(right, [1, -1, 0, 1, 0, -1]);
  fitSilhouettes(src, W * S, H * S, g, W, H, W, H, 0, 0, PAL, 0, {});
  const edge = [...Array(18)].map((_, k) => rightEdge(g, 6 + k));
  assert(Math.min(...edge) <= edge[0] - 2, `edge: ${edge.join(",")}`);
  // Away from the corners, where the outline's top and bottom rows meet it.
  for (let y = 7; y < 23; y++) assertEquals(rightEdge(g, y), truth(right, y), `row ${y}`);
});

Deno.test("silhouette: the outline moves in with the edge and stays whole", () => {
  const { src, right } = picture(205, 236);
  const g = chart(right, [1]);
  fitSilhouettes(src, W * S, H * S, g, W, H, W, H, 0, 0, PAL, 0, {});
  for (let y = 6; y < 24; y++) assertEquals(g[y * W + rightEdge(g, y)], 2, `row ${y}`);
});

Deno.test("silhouette: a thin stalk keeps its stitches and two shapes are never joined", () => {
  const { src, right } = picture(200, 200, 0, (s) => {
    // A stalk four pixels wide above the shape, and a second shape just
    // beyond its right side, touching it in the picture.
    for (let py = 10; py < 50; py++) for (let px = 103; px < 107; px++) s.set(DARK, (py * W * S + px) * 3);
    for (let py = 100; py < 150; py++) for (let px = 200; px < 270; px++) s.set(DARK, (py * W * S + px) * 3);
  });
  const g = chart(right, [0]);
  for (let y = 1; y < 5; y++) g[y * W + 10] = 2;
  for (let y = 10; y < 15; y++) for (let x = 21; x < 27; x++) g[y * W + x] = 2;
  fitSilhouettes(src, W * S, H * S, g, W, H, W, H, 0, 0, PAL, 0, {});
  for (let y = 1; y < 5; y++) assertEquals(g[y * W + 10], 2, `stalk row ${y}`);
  for (let y = 10; y < 15; y++) assertEquals(g[y * W + 20], 0, `gap row ${y}`);
});

// A shape with no outline (a brick wall): its straight sides follow the
// picture too, and a pale fringe charted along them takes the wall's colour.
Deno.test("silhouette: a shape without an outline gets straight sides and loses its pale fringe", () => {
  const BRICK: [number, number, number] = [166, 95, 65], PALE: [number, number, number] = [217, 211, 200];
  const pal: [number, number, number][] = [WHITE, BRICK, PALE];
  const src = new Uint8Array(W * S * H * S * 3).fill(252);
  // A wall from x = 64 to 236 picture pixels, rows 50 to 250, with a sloping roof edge on top-left.
  for (let py = 50; py < 250; py++) for (let px = 64; px < 236; px++) src.set(BRICK, (py * W * S + px) * 3);
  const g = new Uint16Array(W * H);
  for (let y = 5; y < 25; y++) {
    // The charted left edge wobbles between columns 6 and 7, and is pale.
    const l = y % 3 === 0 ? 7 : 6, r = y % 4 === 0 ? 22 : 23;
    for (let x = l; x <= r; x++) g[y * W + x] = x === l || x === r ? 2 : 1;
  }
  const res = fitSilhouettes(src, W * S, H * S, g, W, H, W, H, 0, 0, pal, 0, {}, undefined, undefined, new Uint8Array(W * H));
  assert(res.added + res.removed > 0, "edges not fitted");
  const lefts = new Set<number>(), rights = new Set<number>();
  // (Within a couple of stitches of a corner the picture's edge is not one
  // straight line, so those rows are left as charted.)
  for (let y = 8; y < 22; y++) {
    let l = -1, r = -1;
    for (let x = 0; x < W; x++) if (g[y * W + x]) { if (l < 0) l = x; r = x; }
    lefts.add(l); rights.add(r);
    assertEquals(g[y * W + l], 1, `pale left edge left at row ${y}`);
  }
  assertEquals([...lefts], [6]);
  assertEquals([...rights], [23]);
});

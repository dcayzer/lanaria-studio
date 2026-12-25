// Run: deno test --allow-read supabase/functions/chart/test-outline-close.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { closeOutlines } from "./outline-close.ts";

type Rgb = [number, number, number];
const G = 40, PX = 10, S = G * PX;
const WHITE: Rgb = [255, 255, 255], GREEN: Rgb = [70, 110, 70], INK: Rgb = [25, 30, 28];
const BRAND: Rgb[] = [WHITE, GREEN, [47, 49, 54]];
const disc = (x: number, y: number, r: number) => Math.hypot(x - S / 2, y - S / 2) < r;

function run(outlined: boolean, holes: boolean) {
  // The picture: a green disc, with or without a dark ring 4 px wide at its edge.
  const src = new Uint8Array(S * S * 3);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - S / 2, y - S / 2);
    src.set(d < 120 ? (outlined && d >= 116 ? INK : GREEN) : WHITE, (y * S + x) * 3);
  }
  // The chart: the disc in green, with its outline charted only in places.
  const grid = new Uint16Array(G * G).fill(0);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (disc(x * PX + 5, y * PX + 5, 120)) grid[y * G + x] = 1;
  const pal: (Rgb | null)[] = [WHITE, GREEN, [47, 49, 54]];
  if (holes) {
    let k = 0;
    for (let i = 0; i < G * G; i++) {
      if (grid[i] !== 1) continue;
      const x = i % G, y = (i / G) | 0;
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => grid[(y + dy) * G + x + dx] === 0);
      if (edge && k++ % 3 === 0) grid[i] = 2; // every third edge stitch in outline
    }
  }
  const res = closeOutlines(src, S, S, grid, G, G, G, G, 0, 0, pal, 0, BRAND, (bi) => { pal.push(BRAND[bi]); return pal.length - 1; }, {});
  return { grid, res, pal };
}
function edgeStitches(grid: Uint16Array) {
  const out: number[] = [];
  for (let i = 0; i < G * G; i++) {
    if (grid[i] === 0) continue;
    const x = i % G, y = (i / G) | 0;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => grid[(y + dy) * G + x + dx] === 0)) out.push(i);
  }
  return out;
}

Deno.test("outlines: an outline charted in pieces is completed all the way round", () => {
  const { grid, res, pal } = run(true, true);
  assertEquals(res.shapes, 1);
  const edge = edgeStitches(grid);
  const dark = edge.filter((i) => pal[grid[i]]!.join(",") === "47,49,54").length;
  assertEquals(dark, edge.length, "every edge stitch is outline");
});

Deno.test("outlines: a shape the picture does not outline is left alone", () => {
  const { grid, res } = run(false, false);
  assertEquals(res.stitches, 0);
  assert([...grid].every((v) => v !== 2));
});

// Run: deno test --allow-read supabase/functions/chart/test-drawn-lines.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { traceDrawnLines } from "./drawn-lines.ts";

type Rgb = [number, number, number];
const G = 40, PX = 10, S = G * PX;
const WHITE: Rgb = [255, 255, 255], GREEN: Rgb = [70, 110, 70], INK: Rgb = [25, 35, 28];
const BRAND: Rgb[] = [WHITE, GREEN, [60, 95, 70], [47, 49, 54], [30, 30, 30]];

function canvas(paint: (x: number, y: number) => Rgb): Uint8Array {
  const src = new Uint8Array(S * S * 3);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) src.set(paint(x, y), (y * S + x) * 3);
  return src;
}
// A green square (stitches 8..31) charted green, on white.
function setup(src: Uint8Array) {
  const grid = new Uint16Array(G * G).fill(0);
  for (let y = 8; y < 32; y++) for (let x = 8; x < 32; x++) grid[y * G + x] = 1;
  const pal: (Rgb | null)[] = [WHITE, GREEN];
  const res = traceDrawnLines(src, S, S, grid, G, G, G, G, 0, 0, pal, BRAND, (bi) => { pal.push(BRAND[bi]); return pal.length - 1; }, {});
  return { grid, pal, res };
}
const inSquare = (x: number, y: number) => x >= 80 && x < 320 && y >= 80 && y < 320;

Deno.test("drawn lines: a thin dark line across a shape is put back, in a thread that reads", () => {
  const src = canvas((x, y) => (inSquare(x, y) ? (Math.abs(y - 200) <= 1 ? INK : GREEN) : WHITE));
  const { grid, pal, res } = setup(src);
  assertEquals(res.lines, 1);
  const lineThread = grid[20 * G + 20] === 1 ? grid[19 * G + 20] : grid[20 * G + 20];
  assert(lineThread >= 2, "the line has its own thread");
  const lum = (c: Rgb) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  assert(lum(pal[lineThread]!) <= lum(GREEN) - 25, "clearly darker than the fill");
  const across = [...grid.slice(19 * G + 8, 19 * G + 32), ...grid.slice(20 * G + 8, 20 * G + 32)].filter((v) => v === lineThread).length;
  assert(across >= 20, `line stitches: ${across}`);
});

Deno.test("drawn lines: the edge of a dark area is not a line", () => {
  // Bottom half of the square in deep shadow: an edge, not a stroke.
  const src = canvas((x, y) => (inSquare(x, y) ? (y >= 200 ? INK : GREEN) : WHITE));
  const { res } = setup(src);
  assertEquals(res.stitches, 0);
});

Deno.test("drawn lines: a short dash is not a line", () => {
  const src = canvas((x, y) => (inSquare(x, y) ? (Math.abs(y - 200) <= 1 && x >= 150 && x < 180 ? INK : GREEN) : WHITE));
  const { res } = setup(src);
  assertEquals(res.stitches, 0);
});

Deno.test("drawn lines: a plain picture is left alone", () => {
  const src = canvas((x, y) => (inSquare(x, y) ? GREEN : WHITE));
  const { grid, res } = setup(src);
  assertEquals(res.stitches, 0);
  assertEquals([...grid].filter((v) => v === 1).length, 24 * 24);
});

Deno.test("drawn lines: a dark green line never takes a blue or brown thread", () => {
  const src = canvas((x, y) => (inSquare(x, y) ? (Math.abs(y - 200) <= 1 ? INK : GREEN) : WHITE));
  const grid = new Uint16Array(G * G).fill(0);
  for (let y = 8; y < 32; y++) for (let x = 8; x < 32; x++) grid[y * G + x] = 1;
  const pal: (Rgb | null)[] = [WHITE, GREEN];
  // A brand with only a navy, a brown and a charcoal dark enough for the line.
  const brand: Rgb[] = [WHITE, GREEN, [22, 39, 89], [69, 41, 22], [47, 49, 54]];
  traceDrawnLines(src, S, S, grid, G, G, G, G, 0, 0, pal, brand, (bi) => { pal.push(brand[bi]); return pal.length - 1; }, {});
  const used = new Set([...grid].filter((v) => v >= 2).map((v) => pal[v]!.join(",")));
  assertEquals([...used], ["47,49,54"]);
});

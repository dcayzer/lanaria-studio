// Run: deno test --allow-read supabase/functions/chart/test-pale-lines.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { traceSoftLines } from "./pale-lines.ts";

const G = 40, PX = 10, S = G * PX;
type Rgb = [number, number, number];

// A picture S x S: ground colour, a disc of fill, and a ring `width` px wide.
function picture(ground: Rgb, fill: Rgb, ring: Rgb, width: number, r = 120): Uint8Array {
  const src = new Uint8Array(S * S * 3);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - S / 2, y - S / 2);
    const c = Math.abs(d - r) <= width / 2 ? ring : d < r ? fill : ground;
    src.set(c, (y * S + x) * 3);
  }
  return src;
}

function run(src: Uint8Array, gridFill: number, palette: (Rgb | null)[]) {
  const grid = new Uint16Array(G * G).fill(gridFill);
  const pal = palette.slice();
  const usage: Record<string, number> = { [String(gridFill)]: G * G };
  let added = 0;
  const res = traceSoftLines(src, S, S, grid, G, G, G, G, 0, 0, pal, 0, (rgb) => { pal.push(rgb); added++; return pal.length - 1; }, usage);
  return { grid, res, pal, added, usage };
}

const IVORY: Rgb = [251, 242, 233], CREAM: Rgb = [249, 237, 221], TAN: Rgb = [200, 170, 135];

Deno.test("soft lines: a cream shape on ivory gets its thin tan outline back", () => {
  const src = picture(IVORY, CREAM, TAN, 4);
  const { grid, res, added } = run(src, 0, [IVORY]);
  assertEquals(added, 1, "one thread for the outline");
  assertEquals(res.lines >= 1, true);
  const ring = [...grid].filter((v) => v === 1).length;
  // The ring's circumference is about 2 * pi * 12 = 75 stitches.
  assert(ring >= 55 && ring <= 130, `outline stitches: ${ring}`);
});

Deno.test("soft lines: a thread already in the chart close to the line is used", () => {
  const src = picture(IVORY, CREAM, TAN, 4);
  const grid = new Uint16Array(G * G).fill(0);
  for (let i = 0; i < 6; i++) grid[i] = 1; // the tan thread, used elsewhere in the chart
  const pal: (Rgb | null)[] = [IVORY, [198, 168, 132]];
  let added = 0;
  traceSoftLines(src, S, S, grid, G, G, G, G, 0, 0, pal, 0, (rgb) => { pal.push(rgb); added++; return pal.length - 1; }, {});
  assertEquals(added, 0);
  assert([...grid].filter((v) => v === 1).length > 50);
});

Deno.test("soft lines: nothing on a dark ground", () => {
  const src = picture([60, 40, 30], [70, 50, 40], [20, 10, 10], 4);
  const { res } = run(src, 0, [[60, 40, 30]]);
  assertEquals(res.stitches, 0);
});

Deno.test("soft lines: the soft edge of a coloured shape is left to the shape", () => {
  // A red disc already charted, with a darker soft edge in the picture.
  const src = picture(IVORY, [200, 60, 50], [140, 30, 25], 4);
  const grid = new Uint16Array(G * G).fill(0);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (Math.hypot(x + 0.5 - G / 2, y + 0.5 - G / 2) < 12) grid[y * G + x] = 1;
  const pal: (Rgb | null)[] = [IVORY, [200, 60, 50]];
  const res = traceSoftLines(src, S, S, grid, G, G, G, G, 0, 0, pal, 0, (rgb) => { pal.push(rgb); return pal.length - 1; }, {});
  assertEquals(res.stitches, 0);
});

Deno.test("soft lines: a short mark is not a line", () => {
  const src = new Uint8Array(S * S * 3);
  for (let i = 0; i < S * S; i++) src.set(IVORY, i * 3);
  for (let y = 200; y < 203; y++) for (let x = 200; x < 230; x++) src.set(TAN, (y * S + x) * 3); // three stitches long
  const { res } = run(src, 0, [IVORY]);
  assertEquals(res.stitches, 0);
});

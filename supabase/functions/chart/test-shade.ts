import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GROUND, shadePicture } from "./shade.ts";
import { shadeChart, strayShare } from "./redraw-chart.ts";
import { APPLETONS_PALETTE } from "./palettes.ts";
import { hexToRgb, rgbToLab } from "./colour-match.ts";

const W = 640, N = 64, S = W / N;
type C = [number, number, number];
const THREADS = APPLETONS_PALETTE.map((p: { hex: string }) => hexToRgb(p.hex)) as C[];
const paint = (f: (x: number, y: number) => C) => { const px = new Uint8Array(W * W * 3); for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) px.set(f(x, y), (y * W + x) * 3); return px; };
const inDisc = (x: number, y: number, cx: number, cy: number, r: number) => (x - cx) ** 2 + (y - cy) ** 2 < r * r;
const light = (t: number) => rgbToLab(...THREADS[t])[0];

// A ball lit from the left on white, with one dark spot smaller than a stitch
// and a hairline that runs between two rows of stitches.
const ball = paint((x, y) => {
  if (inDisc(x, y, 250.5, 230.5, 4)) return [30, 25, 25];
  if (Math.abs(y - 40 * S) < 1.5 && x > 200 && x < 440) return [60, 40, 30];
  if (inDisc(x, y, 320, 320, 220)) { const t = (x - 100) / 440; return [Math.round(235 - 110 * t), Math.round(170 - 100 * t), Math.round(120 - 80 * t)]; }
  return [255, 255, 255];
});

Deno.test("shading runs light to dark in a few clean bands", () => {
  const { shaded } = shadePicture(ball, W, W, N, N, THREADS);
  const row = Array.from({ length: N }, (_, x) => shaded.grid[50 * N + x]).filter((k) => k !== GROUND);
  const bands = row.filter((k, i) => i === 0 || k !== row[i - 1]).map((k) => light(shaded.threads[k]));
  assert(bands.length >= 3 && bands.length <= 7, `${bands.length} bands`);
  for (let i = 1; i < bands.length; i++) assert(bands[i] < bands[i - 1], `band ${i} is no darker than the one before`);
});

Deno.test("an eye smaller than a stitch is one dark stitch", () => {
  const { shaded } = shadePicture(ball, W, W, N, N, THREADS), at = (x: number, y: number) => light(shaded.threads[shaded.grid[y * N + x]]);
  assert(at(25, 23) < at(25, 26) - 15, `eye ${at(25, 23)}, face ${at(25, 26)}`);
});

Deno.test("a hairline between two rows is one unbroken row, not two and not dashes", () => {
  const { shaded } = shadePicture(ball, W, W, N, N, THREADS);
  const at = (x: number, y: number) => shaded.threads[shaded.grid[y * N + x]];
  // One of the two rows is the line's thread from end to end; the other, on the light side of the ball, never is.
  const row = [39, 40].find((y) => light(at(30, y)) < light(at(30, 37)) - 6)!, line = at(30, row);
  for (let x = 22; x < 42; x++) assertEquals(at(x, row), line);
  for (let x = 22; x < 34; x++) assert(at(x, 79 - row) !== line);
});

Deno.test("half red and half green is never charted grey", () => {
  const px = paint((x, y) => (y < 305 ? [200, 40, 40] : [40, 150, 60]));
  const { shaded } = shadePicture(px, W, W, N, N, THREADS);
  assertEquals(shaded.threads.length, 2);
});

Deno.test("a colour limit is kept, the white inside the design included", () => {
  const px = paint((x, y) => {
    if (inDisc(x, y, 320, 320, 60)) return [255, 255, 255];
    if (inDisc(x, y, 320, 320, 250)) return [Math.round(80 + 170 * (x / W)), Math.round(200 * (y / W)), 90];
    return [255, 255, 255];
  });
  for (const most of [3, 6]) assert(shadePicture(px, W, W, N, N, THREADS, most).shaded.threads.length <= most);
});

Deno.test("a page photographed in uneven light has one ground, not bands", () => {
  const px = paint((x, y) => { const g = 1 - 0.35 * ((x + y) / (2 * W)); const c: C = inDisc(x, y, 320, 320, 120) ? [190, 60, 50] : [250, 245, 235]; return c.map((v) => Math.round(v * g)) as C; });
  const { shaded, report } = shadePicture(px, W, W, N, N, THREADS);
  assert(report.lit);
  for (let i = 0; i < N; i++) assertEquals([shaded.grid[i], shaded.grid[N * (N - 1) + i], shaded.grid[i * N], shaded.grid[i * N + N - 1]], [GROUND, GROUND, GROUND, GROUND]);
});

Deno.test("the chart has a background entry, and next to no stray stitches", () => {
  const { chart } = shadeChart(ball, W, W, N, N, APPLETONS_PALETTE, ["a", "b", "c"]);
  assertEquals(chart.palette.filter((p) => p.id === "BG").length, 1);
  assertEquals(chart.pixelsRLE.reduce((t, [, n]) => t + n, 0), N * N);
  assert(strayShare(chart) < 0.002, `${strayShare(chart)}`);
});

// A small green head on a dark body, with a pale chin: what there is to see is
// mostly in a few stitches.
const figure = (size: number, cells: number) => {
  const s = size / cells, cx = size / 2, top = size / 2 - 17 * s, px = new Uint8Array(size * size * 3).fill(255);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x - cx) / s, v = (y - top) / s;
    const c: C | null = (u / 5) ** 2 + ((v - 4) / 4) ** 2 < 1 ? (v > 5.5 ? [240, 222, 175] : [128, 125, 45]) : Math.abs(u) < 7 && v >= 7.5 && v < 34 ? [60, 55, 50] : null;
    if (c) px.set(c, (y * size + x) * 3);
  }
  return px;
};

Deno.test("a small design has the same colours on a wide canvas as on its own", () => {
  for (const cells of [42, 84]) {
    const { shaded } = shadePicture(figure(840, cells), 840, 840, cells, cells, THREADS);
    const hues = shaded.threads.map((t) => rgbToLab(...THREADS[t]));
    assert(hues.some(([l, a, b]) => l > 35 && l < 65 && a < 2 && b > 20), `no green on ${cells}: ${JSON.stringify(hues)}`);
    assert(hues.some(([l]) => l > 82), `no pale chin on ${cells}`);
    assert(hues.some(([l]) => l < 35), `no dark body on ${cells}`);
  }
});

Deno.test("a small design is moved by less than a stitch to where the stitches suit it", () => {
  // Nine balls three stitches across, every one of them centred where four stitches meet.
  const px = paint((x, y) => {
    for (let v = 0; v < 3; v++) for (let u = 0; u < 3; u++) if (inDisc(x, y, 250 + u * 60, 250 + v * 60, 15)) return [190, 60, 50];
    return [255, 255, 255];
  });
  const { shaded, report } = shadePicture(px, W, W, N, N, THREADS);
  assert(report.moved > 0, JSON.stringify(report));
  // Each has a stitch at its middle and the same number all round it.
  const on = [...shaded.grid].map((k) => k !== GROUND), rows = Array.from({ length: N }, (_, y) => on.slice(y * N, y * N + N));
  const first = rows.findIndex((r) => r.includes(true)), across = rows[first + 1].filter(Boolean).length;
  assertEquals(across, 9, "three stitches across, three balls");
  assertEquals(on.filter(Boolean).length % 9, 0);
});

Deno.test("a small eye between two stitches is one dark stitch, not two dull ones", () => {
  const px = paint((x, y) => (inDisc(x, y, 300, 265, 4.5) ? [20, 18, 18] : inDisc(x, y, 320, 320, 220) ? [205, 170, 110] : [255, 255, 255]));
  const { shaded } = shadePicture(px, W, W, N, N, THREADS, undefined, [{ x: 300 / W, y: 265 / W }]);
  const dark = [...shaded.grid].filter((k) => k !== GROUND && light(shaded.threads[k]) < 40);
  assertEquals(dark.length, 1);
});

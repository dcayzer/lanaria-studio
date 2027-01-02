import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { GROUND, redrawMotif } from "./redraw.ts";
import { redrawChart } from "./redraw-chart.ts";
import { scoreChart } from "./chart-score.ts";
import { APPLETONS_PALETTE } from "./palettes.ts";

// A face like the cat that started this: an outlined orange disc, a pair of
// eyes, a pink nose and whiskers thinner than a stitch, placed a little off
// the grid so that nothing falls kindly on the stitches.
const W = 1024, N = 42, S = W / N;
type C = [number, number, number];
const BLACK: C = [0, 0, 0], ORANGE: C = [244, 164, 69], PINK: C = [224, 105, 90], WHITE: C = [255, 255, 255];
function face(shift = 0) {
  const px = new Uint8Array(W * W * 3).fill(255);
  const put = (x: number, y: number, c: C) => { x = Math.round(x + shift); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < W) px.set(c, (y * W + x) * 3); };
  const disc = (cx: number, cy: number, r: number, c: C) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) put(cx + x, cy + y, c); };
  const stroke = (x0: number, y0: number, x1: number, y1: number, w: number) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); for (let k = 0; k <= n; k++) disc(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, w / 2, BLACK); };
  disc(512, 512, 380, BLACK); disc(512, 512, 360, ORANGE);
  for (const s of [-1, 1]) {
    disc(512 + s * 130, 440, 34, BLACK);
    stroke(512 + s * 150, 640, 512 + s * 330, 760, 14);
  }
  disc(512, 570, 30, PINK);
  return px;
}
const rows = (g: Int16Array) => Array.from({ length: N }, (_, y) => [...g.slice(y * N, (y + 1) * N)]);

Deno.test("a face comes out the same on both sides, wherever it sits on the grid", () => {
  for (const shift of [0, 7, 13]) {
    const { drawn, report } = redrawMotif(face(shift), W, W, N, N);
    assert(drawn, JSON.stringify(report));
    const g = rows(drawn.grid), used = g.flat().map((k, i) => [k, i % N]).filter(([k]) => k !== GROUND).map(([, x]) => x);
    const mid = Math.min(...used) + Math.max(...used);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const m = mid - x; if (m >= 0 && m < N) assertEquals(g[y][x], g[y][m], `row ${y}, stitch ${x}, shifted ${shift}`); }
  }
});

Deno.test("the outline is closed and one stitch wide, and the small features are there", () => {
  const { drawn } = redrawMotif(face(5), W, W, N, N);
  const g = drawn!.grid, is = (c: number, rgb: C) => c >= 0 && g[c] !== GROUND && drawn!.colours[g[c]].every((v, i) => Math.abs(v - rgb[i]) < 40);
  // Nothing orange touches the ground side by side: the outline has no gap.
  for (let c = 0; c < g.length; c++) if (is(c, ORANGE)) for (const d of [1, -1, N, -N]) assert(g[c + d] !== GROUND, `gap at ${c % N},${(c / N) | 0}`);
  const count = (rgb: C) => [...g].filter((_, c) => is(c, rgb)).length;
  assert(count(PINK) >= 3, "nose");
  // Top of the disc: one row of outline, then orange.
  const x = Math.round(517 / S - 0.5), col = Array.from({ length: N }, (_, y) => y * N + x), top = col.findIndex((c) => g[c] !== GROUND);
  assert(is(col[top], BLACK) && is(col[top + 1], ORANGE), "outline one stitch wide");
});

Deno.test("a whisker thinner than a stitch is one stitch wide all along", () => {
  const { drawn } = redrawMotif(face(0), W, W, N, N);
  const g = drawn!.grid, black = (c: number) => g[c] !== GROUND && drawn!.colours[g[c]][0] < 40;
  // Between the face's edge and the whisker's inner end, no two-by-two block.
  for (let y = 27; y < 30; y++) for (let x = 27; x < 32; x++) assert(![0, 1, N, N + 1].every((d) => black(y * N + x + d)), `block at ${x},${y}`);
});

Deno.test("shaded artwork and full scenes are left to the main route", () => {
  const scene = new Uint8Array(W * W * 3);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) scene.set([(x * 255) / W, (y * 255) / W, 120], (y * W + x) * 3);
  assertEquals(redrawMotif(scene, W, W, N, N).drawn, null);
  assertEquals(redrawMotif(new Uint8Array(W * W * 3).fill(255), W, W, N, N).drawn, null);
});

Deno.test("the chart adds up, keeps the ground apart as B, and holds a chosen number of colours", () => {
  const symbols = "ACDEFGHIJKLMNOP".split("");
  const { chart } = redrawChart(face(3), W, W, N, N, APPLETONS_PALETTE, symbols);
  assert(chart);
  assertEquals(chart.pixelsRLE.reduce((a, [, n]) => a + n, 0), N * N);
  assertEquals(Object.values(chart.usage).reduce((a, b) => a + b, 0), N * N);
  const bg = chart.palette.findIndex((p) => p.id === "BG");
  assertEquals(chart.symMap[String(bg)], "B");
  assertEquals(new Set(Object.values(chart.symMap)).size, chart.palette.length);
  const two = redrawChart(face(3), W, W, N, N, APPLETONS_PALETTE, symbols, 2).chart!;
  assert(two.palette.filter((p) => p.id !== "BG").length <= 2);
});

Deno.test("the score tells a clean chart from a clumsy one", () => {
  const px = face(0), { drawn } = redrawMotif(px, W, W, N, N);
  const hex = (c: C) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  const hexes = [hex(WHITE), ...drawn!.colours.map(hex)], cells = [...drawn!.grid].map((k) => k + 1);
  const clean = scoreChart(px, W, W, cells, N, N, hexes, 0);
  const black = drawn!.colours.findIndex((c) => c[0] < 40) + 1;
  // Thicken every line by a stitch, and lose one eye.
  const clumsy = cells.map((k, c) => (k !== 0 && (cells[c - 1] === black || cells[c - N] === black) ? black : k));
  const rough = scoreChart(px, W, W, clumsy, N, N, hexes, 0);
  assert(clean.total < 15, JSON.stringify(clean));
  assert(rough.heavy > clean.heavy + 40 && rough.total > clean.total * 3, JSON.stringify(rough));
});

Deno.test("a small motif on a wide canvas keeps its outline and its eye", () => {
  // A fish with a thin soft outline, a twentieth of the canvas: there is little flat black in it.
  const px = new Uint8Array(W * W * 3).fill(255), cells = 84;
  const mix = (a: C, b: C, t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as C;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const d = (Math.hypot((x - 512) / 230, (y - 512) / 62) - 1) * 62; // about how far outside the fish, in pixels
    const body: C = y < 505 ? [110, 120, 70] : [240, 232, 200], edge = Math.min(1, Math.abs(d) / 3.2);
    let c: C = d > 0 ? WHITE : body;
    if (edge < 1) c = mix([20, 20, 20], c, edge ** 2);
    if ((x - 340) ** 2 + (y - 492) ** 2 < 42) c = [15, 15, 15];
    px.set(c, (y * W + x) * 3);
  }
  const { drawn, report } = redrawMotif(px, W, W, cells, cells);
  assert(drawn, JSON.stringify(report));
  const black = [...drawn.grid].filter((k) => k !== GROUND && drawn.colours[k].every((v) => v < 70)).length;
  assert(black > 20, `${black} black stitches`);
});

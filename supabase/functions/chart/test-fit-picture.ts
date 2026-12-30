// A shaded house (Heritage, a painting) has whole, even windows too.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { fitPicture } from "./fit-picture.ts";
import { shadePicture } from "./shade.ts";
import { readColours } from "./redraw.ts";
import { APPLETONS_PALETTE } from "./palettes.ts";
import { hexToRgb, rgbToLab } from "./colour-match.ts";

const SIDE = 1024;
type Rgb = [number, number, number];
const FRAME: Rgb = [92, 52, 34], GLASS: Rgb = [170, 200, 204], WALL: Rgb = [226, 200, 150], INK: Rgb = [28, 26, 28];
const THREADS = APPLETONS_PALETTE.map((p: { hex: string }) => hexToRgb(p.hex)) as Rgb[];
const far = (a: Rgb, b: Rgb) => { const p = rgbToLab(...a), q = rgbToLab(...b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/** Painted: the light falls off to one side, the brush leaves streaks, and every pane has a streak of glare. */
function painted(at: (x: number, y: number) => Rgb): Uint8Array {
  const px = new Uint8Array(SIDE * SIDE * 3);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const c = at(x, y), white = c[0] === 255, t = white ? 0 : 6 - (12 * x) / SIDE + 3 * Math.sin(y / 3.1) + 3 * Math.sin((x + 2 * y) / 47);
    for (let k = 0; k < 3; k++) px[(y * SIDE + x) * 3 + k] = Math.max(0, Math.min(255, Math.round(c[k] + t)));
  }
  return px;
}

/** Two windows of four panes with bars `bar` pixels wide, shifted by `by`. */
const house = (by: number, bar: number) => painted((x0, y0) => {
  const x = x0 - by, y = y0 - by;
  if (x < 170 || x > 850 || y < 250 || y > 900) return [255, 255, 255];
  for (const wx of [250, 610]) {
    const u = x - wx, v = y - 420, w = 160, frame = 1.6 * bar;
    if (u < 0 || v < 0 || u > w || v > w) continue;
    if (u < frame || v < frame || u > w - frame || v > w - frame || Math.abs(u - w / 2) < bar / 2 || Math.abs(v - w / 2) < bar / 2) return FRAME;
    return (u + v) % 60 < 14 ? [146, 180, 190] : GLASS;
  }
  return WALL;
});

Deno.test("the windows of a painted house are whole, wherever the grid falls", () => {
  for (const [by, bar, n] of [[0, 8, 70], [5, 8, 70], [9, 9, 56], [3, 8, 84], [11, 10, 56]]) {
    const { shaded } = shadePicture(house(by, bar), SIDE, SIDE, n, n, THREADS);
    const glass = Array.from(shaded.grid, (k) => k >= 0 && far(THREADS[shaded.threads[k]], GLASS) < 30 && far(THREADS[shaded.threads[k]], WALL) > 20), seen = new Set<number>(), panes: string[] = [];
    glass.forEach((g, s) => {
      if (!g || seen.has(s)) return;
      const cells = [s]; seen.add(s);
      for (let i = 0; i < cells.length; i++) for (const d of [1, -1, n, -n]) { const c = cells[i] + d; if (glass[c] && !seen.has(c)) { seen.add(c); cells.push(c); } }
      const xs = cells.map((c) => c % n), ys = cells.map((c) => Math.floor(c / n)), w = Math.max(...xs) - Math.min(...xs) + 1, h = Math.max(...ys) - Math.min(...ys) + 1;
      assertEquals(cells.length, w * h, `a clean rectangle at ${n} stitches, shifted ${by}`);
      panes.push(`${w}x${h}`);
    });
    assertEquals(panes.length, 8, `eight panes at ${n} stitches, shifted ${by}`);
    assertEquals(new Set(panes).size, 1, `all alike at ${n} stitches, shifted ${by}: ${panes}`);
  }
});

Deno.test("a sloping wall beside a window keeps its outline unbroken", () => {
  const tower = painted((x, y) => {
    if (y < 200 || y > 860) return [255, 255, 255];
    const half = 120 + (y - 200) * 0.09, d = Math.abs(x - 512);
    if (d > half) return [255, 255, 255];
    if (half - d < 9 || y < 209 || y > 851) return INK;
    for (const top of [280, 460, 640]) { const u = Math.abs(x - 512), v = Math.abs(y - top - 45); if (u < 45 && v < 45) return u > 37 || v > 37 || u < 4 || v < 4 ? INK : GLASS; }
    return [250, 248, 244];
  });
  for (const n of [70, 84]) {
    const { shaded } = shadePicture(tower, SIDE, SIDE, n, n, THREADS);
    const dark = Array.from(shaded.grid, (k) => k >= 0 && rgbToLab(...THREADS[shaded.threads[k]])[0] < 50);
    for (const side of [-1, 1]) for (let y = Math.ceil((205 * n) / SIDE) + 1; y < Math.floor((850 * n) / SIDE) - 1; y++) {
      const x = 512 + side * (116 + (((y + 0.5) * SIDE) / n - 200) * 0.09), c = Math.floor((x * n) / SIDE);
      assert([-1, 0, 1].some((d) => dark[y * n + c + d]), `row ${y} of the ${side < 0 ? "left" : "right"} wall at ${n} stitches`);
    }
  }
});

Deno.test("a picture with no straight lines is left exactly as it is", () => {
  const fruit = painted((x, y) => (Math.hypot(x - 480, y - 560) < 260 ? [200, 70, 50] : Math.hypot(x - 640, y - 260) < 110 ? [90, 130, 60] : [255, 255, 255]));
  assertEquals(fitPicture(fruit, SIDE, SIDE, 84, 84), null);
});

/** The colour a picture is read as at a pixel. */
const readAt = (read: ReturnType<typeof readColours>, x: number, y: number): Rgb => { assert(typeof read !== "string", `${read}`); return read.rgbs[read.colour[y * SIDE + x]]; };
const flat = (at: (x: number, y: number) => Rgb) => { const px = new Uint8Array(SIDE * SIDE * 3); for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) px.set(at(x, y), (y * SIDE + x) * 3); return px; };

Deno.test("the soft rim of a pane is not taken for a strip of its own", () => {
  // The rim of a white pane in a brown frame is the olive of the doorstep here
  // and there (Delaney, 30 Dec 2026: gaps in the top of a window surround).
  const WHITE: Rgb = [255, 255, 255], CABIN: Rgb = [142, 85, 36], WOOD: Rgb = [92, 50, 20], STEP: Rgb = [112, 72, 40];
  const px = flat((x, y) => {
    if (x < 150 || x > 870 || y < 250 || y > 880) return WHITE;
    if (y > 840) return STEP;
    if (x < 300 || x > 500 || y < 400 || y > 600) return CABIN;
    if (x < 330 || x > 470 || y < 430 || y > 570) return y >= 427 && y < 430 && x > 360 && x < 420 ? STEP : WOOD;
    return WHITE;
  });
  const read = readColours(px, SIDE, SIDE, 24);
  assert(far(readAt(read, 390, 860), STEP) < 3, "the doorstep is read as itself");
  for (let y = 405; y < 430; y++) assert(far(readAt(read, 390, y), WOOD) < 3, `frame down to the glass, not ${readAt(read, 390, y)} at ${y}`);
});

Deno.test("a glazing bar too thin to have a flat part is read as a bar, from end to end", () => {
  // Pixels of a bar of hers, side to side: soft, with a thread of wood between
  // two of ink. The house is a small one in a large garden.
  const ACROSS: Rgb[] = [[106, 150, 168], [90, 115, 121], [80, 77, 66], [95, 66, 44], [130, 87, 54], [160, 112, 74], [158, 115, 79], [112, 81, 56], [71, 58, 49], [86, 95, 98], [100, 125, 136]];
  const WOOD: Rgb = [156, 103, 63], PANE: Rgb = [108, 151, 168], WHITE: Rgb = [255, 255, 255], DARK: Rgb = [110, 74, 55], bar = (d: number): Rgb | null => ACROSS[d + 5] ?? null;
  const px = flat((x, y) => {
    if (x < 150 || x > 870 || y < 250 || y > 880) return WHITE;
    if (x < 400 || x > 500 || y < 400 || y > 500) return y > 800 ? DARK : WOOD;
    return bar(x - 450) ?? bar(y - 450) ?? PANE;
  });
  const read = readColours(px, SIDE, SIDE, 20, true);
  for (let v = 406; v < 495; v++) for (const [x, y] of [[450, v], [v, 450]]) assert(far(readAt(read, x, y), PANE) > 20, `no glass in the bar at ${x}, ${y}`);
  assert(far(readAt(read, 425, 425), PANE) < 5 && far(readAt(read, 475, 475), PANE) < 5);
});

// The lines of a house come out even, and nothing is ever added to make them so
// (Delaney, 31 Dec 2026: "I want to ensure that they won't automatically add
// pairs of chimneys etc").
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { redrawMotif, GROUND } from "./redraw.ts";
import { shadePicture } from "./shade.ts";
import { APPLETONS_PALETTE } from "./palettes.ts";
import { hexToRgb } from "./colour-match.ts";

type Rgb = [number, number, number];
const SIDE = 1024, WALL: Rgb = [142, 176, 200], TRIM: Rgb = [244, 240, 228], DARK: Rgb = [44, 48, 56], SHADOW: Rgb = [84, 126, 156], BRICK: Rgb = [168, 62, 48], GLASS: Rgb = [52, 58, 68], DOOR: Rgb = [60, 128, 84], BASE: Rgb = [92, 98, 108], GOLD: Rgb = [236, 186, 40];
const THREADS = APPLETONS_PALETTE.map((t) => hexToRgb(t.hex));
const SIZES = [28, 35, 42, 49, 56, 70, 84, 112], FEWER = [28, 42, 56, 84];
const far = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

type Stack = { x: number; wide: number; top: number; out: number };
type House = { stacks?: Stack[]; sills?: number[]; windows?: number[]; lamp?: boolean; leanTo?: boolean; trims?: number[] };
const RIGHT: Stack = { x: 700, wide: 76, top: 150, out: 9 }, LEFT: Stack = { x: 324, wide: 76, top: 150, out: 9 };

/** A blue house with a pale trim and its shadow under a dark roof edge. Only what is asked for is drawn, each thing once. */
function house({ stacks = [RIGHT], sills = [0, 1], windows = [0, 1], lamp = false, leanTo = false, trims = [-1, 1] }: House = {}): Uint8Array {
  const px = new Uint8Array(SIDE * SIDE * 3).fill(255);
  const box = (x: number, y: number, w: number, h: number, c: Rgb) => { for (let v = Math.round(y); v < Math.round(y + h); v++) for (let u = Math.round(x); u < Math.round(x + w); u++) if (u >= 0 && u < SIDE && v >= 0 && v < SIDE) px.set(c, (v * SIDE + u) * 3); };
  for (const s of stacks) { box(s.x - s.wide / 2, s.top, s.wide, 330, BRICK); if (s.out) box(s.x - s.wide / 2 - s.out, s.top, s.wide + 2 * s.out, 34, BRICK); }
  if (leanTo) for (let y = 640; y < 900; y++) box(860, y, Math.min(110, (y - 640) * 1.2), 1, DOOR);
  for (let y = 100; y < 480; y++) { // the gable: a dark edge, the trim and its shadow, one inside the other
    const at = (d: number) => Math.max(0, y - 100 - d);
    box(512 - at(0), y, 2 * at(0), 1, DARK);
    for (const side of [-1, 1]) {
      const strip = (d: number, c: Rgb) => (side < 0 ? box(512 - at(d), y, at(d), 1, c) : box(512, y, at(d), 1, c));
      if (trims.includes(side)) { strip(26, TRIM); strip(62, SHADOW); }
      strip(trims.includes(side) ? 100 : 26, WALL);
    }
  }
  box(160, 480, 704, 380, WALL); box(168, 860, 688, 50, BASE);
  box(438, 600, 148, 260, TRIM); box(462, 624, 100, 236, DOOR);
  for (const i of windows) {
    const x = [232, 664][i];
    box(x, 590, 128, 176, TRIM);
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) box(x + 14 + a * 54, 604 + b * 78, 46, 70, GLASS);
    if (sills.includes(i)) box(x - 10, 784, 148, 14, SHADOW);
  }
  if (lamp) box(606, 640, 22, 40, GOLD);
  return px;
}

type Chart = { n: number; at: (x: number, y: number) => ArrayLike<number> | null };
const shaded = (px: Uint8Array, n: number): Chart => { const { shaded: s } = shadePicture(px, SIDE, SIDE, n, n, THREADS); return { n, at: (x, y) => { const k = s.grid[y * n + x]; return k < 0 ? null : THREADS[s.threads[k]]; } }; };
const flat = (px: Uint8Array, n: number): Chart => { const { drawn } = redrawMotif(px, SIDE, SIDE, n, n); assert(drawn, `drawn at ${n}`); return { n, at: (x, y) => { const k = drawn.grid[y * n + x]; return k === GROUND || k < 0 ? null : drawn.colours[k]; } }; };
const ENGINES: Array<[string, (px: Uint8Array, n: number) => Chart, number[]]> = [["shaded", shaded, SIZES], ["flat", flat, FEWER]];

/** How many stitches of a colour there are between two columns (counted from 0 to 1) and two rows. */
const count = (c: Chart, colour: Rgb, x0 = 0, x1 = 1, y0 = 0, y1 = 1, near = 60) => {
  let n = 0;
  for (let y = Math.round(y0 * c.n); y < Math.round(y1 * c.n); y++) for (let x = Math.round(x0 * c.n); x < Math.round(x1 * c.n); x++) { const v = c.at(x, y); if (v && far(v, colour) < near) n++; }
  return n;
};

/** Every stitch is a colour that the picture has there, or within a stitch and a half of there. */
function allThere(px: Uint8Array, c: Chart, what: string) {
  const s = SIDE / c.n, nearest = new Map<string, number>(); // how near each thread comes to anything in the picture at all
  for (let y = 0; y < c.n; y++) for (let x = 0; x < c.n; x++) {
    const v = c.at(x, y);
    if (!v) continue;
    const key = Array.from(v).join();
    if (!nearest.has(key)) { let b = Infinity; for (let i = 0; i < SIDE * SIDE; i += 7) b = Math.min(b, far(v, px.subarray(i * 3, i * 3 + 3))); nearest.set(key, b); }
    let b = Infinity;
    for (let q = Math.max(0, Math.round((y - 1.5) * s)); q < Math.min(SIDE, (y + 2.5) * s); q += 3) for (let u = Math.max(0, Math.round((x - 1.5) * s)); u < Math.min(SIDE, (x + 2.5) * s); u += 3) b = Math.min(b, far(v, px.subarray((q * SIDE + u) * 3, (q * SIDE + u) * 3 + 3)));
    assert(b < nearest.get(key)! + 40, `${what}: stitch ${x}, ${y} of ${c.n} is in the picture`);
  }
}

for (const [name, chart, sizes] of ENGINES) {
  Deno.test(`one chimney stays one chimney, on the side it is on (${name})`, () => {
    for (const n of sizes) for (const [stack, x0, x1] of [[RIGHT, 0, 0.5], [LEFT, 0.5, 1]] as Array<[Stack, number, number]>) {
      const px = house({ stacks: [stack] }), c = chart(px, n), own = count(c, BRICK, 0.5 - x0, 1.5 - x1);
      assertEquals(count(c, BRICK, x0, x1), 0, `no second chimney at ${n}`);
      assert(own >= 2, `its own chimney is there at ${n}`);
      allThere(px, c, "chimney");
    }
  });

  Deno.test(`a house with no chimney gets none, and two that differ stay as they are (${name})`, () => {
    for (const n of sizes) {
      assertEquals(count(chart(house({ stacks: [] }), n), BRICK), 0, `none at ${n}`);
      const c = chart(house({ stacks: [{ x: 330, wide: 44, top: 210, out: 0 }, { x: 710, wide: 110, top: 120, out: 0 }] }), n);
      const [left, right] = [count(c, BRICK, 0, 0.5), count(c, BRICK, 0.5, 1)];
      assert(right > 2 * left, `the great one is still the greater at ${n}: ${left}, ${right}`);
    }
  });

  Deno.test(`what is on one side of a house stays on that side (${name})`, () => {
    for (const n of sizes) {
      const lamp = chart(house({ lamp: true }), n), shed = chart(house({ leanTo: true }), n), one = chart(house({ windows: [0], sills: [0] }), n);
      assertEquals(count(lamp, GOLD, 0, 0.5), 0, `no second lamp at ${n}`);
      assertEquals(count(shed, DOOR, 0, 0.3, 0, 1, 40), 0, `no second lean-to at ${n}`);
      assert(count(shed, DOOR, 0.86, 1, 0, 1, 70) > 0, `the lean-to is there at ${n}`);
      assertEquals(count(one, GLASS, 0.62, 0.8, 0.55, 0.8, 40), 0, `no second window at ${n}`);
      assert(count(one, GLASS, 0.2, 0.38, 0.55, 0.8, 40) > 0, `the window is there at ${n}`);
    }
  });
}

for (const [name, chart, sizes] of ENGINES) Deno.test(`a window without a sill gets none from its neighbour (${name})`, () => {
  for (const n of sizes) {
    const c = chart(house({ sills: [0] }), n), y0 = 772 / SIDE, y1 = 0.83;
    assertEquals(count(c, SHADOW, 0.6, 0.83, y0, y1, 40), 0, `none under the right window at ${n}`);
  }
});

for (const [name, chart, sizes] of ENGINES) Deno.test(`trim on one slope only is charted on that slope only (${name})`, () => {
  for (const n of sizes) for (const side of [-1, 1]) {
    const c = chart(house({ trims: [side], stacks: [] }), n), bare: [number, number] = side < 0 ? [0.55, 1] : [0, 0.45];
    assertEquals(count(c, TRIM, ...bare, 0, 0.45, 40), 0, `no trim on the other slope at ${n}`);
    assertEquals(count(c, SHADOW, ...bare, 0, 0.45, 40), 0, `nor its shadow at ${n}`);
  }
});

for (const [name, chart, sizes] of ENGINES) Deno.test(`the two slopes of a roof, its sills and its chimney's cap are even (${name})`, () => {
  for (const n of sizes) {
    const c = chart(house(), n), rows = (colour: Rgb, y: number, x0 = 0, x1 = n) => { const out: number[] = []; for (let x = x0; x < x1; x++) { const v = c.at(x, y); if (v && far(v, colour) < 45) out.push(x); } return out; };
    // The roof's edge starts as far in on the right as on the left, in every row down to the wall.
    const first = (y: number) => { for (let x = 0; x < n; x++) if (c.at(x, y)) return x; return -1; }, last = (y: number) => { for (let x = n - 1; x >= 0; x--) { const v = c.at(x, y); if (v && far(v, BRICK) > 45) return x; } return -1; };
    const sums = new Set<number>(), steps: number[] = [];
    for (let y = Math.ceil((130 * n) / SIDE), was = -1; y < Math.floor((440 * n) / SIDE); y++) { const a = first(y); if (a < 0) continue; sums.add(a + last(y)); if (was >= 0) steps.push(was - a); was = a; }
    assertEquals(sums.size, 1, `both slopes alike at ${n}: ${[...sums]}`);
    assert(steps.every((v) => v === 1), `one across for each down at ${n}: ${steps}`);
    // Each sill is one unbroken row, as far out on one side of its window as on the other.
    for (const [x0, x1] of [[0, n >> 1], [n >> 1, n]]) {
      const found = [];
      for (let y = Math.floor((740 * n) / SIDE); y < Math.ceil((840 * n) / SIDE); y++) { const r = rows(SHADOW, y, x0, x1); if (r.length) found.push(r); }
      assert(found.length >= 1, `a sill at ${n}`);
      for (const r of found) {
        assertEquals(r[r.length - 1] - r[0] + 1, r.length, `unbroken at ${n}`);
        const glass = []; for (let y = Math.floor((600 * n) / SIDE); y < (770 * n) / SIDE; y++) glass.push(...rows(GLASS, y, x0, x1));
        assertEquals(r[0] + r[r.length - 1], Math.min(...glass) + Math.max(...glass), `in the middle of its window at ${n}`);
      }
    }
    // The cap stands out as far on one side as on the other, or not at all.
    const brick: number[][] = [];
    for (let y = 0; y < (270 * n) / SIDE; y++) { const r = rows(BRICK, y); if (r.length) brick.push(r); }
    const wide = brick.reduce((a, b) => (b.length > a.length ? b : a)), stack = brick[Math.min(brick.length - 1, Math.ceil((60 * n) / SIDE))];
    assertEquals(stack[0] - wide[0], wide[wide.length - 1] - stack[stack.length - 1], `the cap at ${n}`);
  }
});

// --- The same in flat artwork with a line round everything, which only Graphic draws.
const INK: Rgb = [26, 28, 34], CREAM: Rgb = [236, 214, 160], TILE: Rgb = [96, 128, 92], PANE: Rgb = [150, 200, 220], SILL: Rgb = [250, 248, 240];

/** An outlined house; `rise` is how far its roof goes up for each across, and `stack` where its chimney is, if it has one. */
function lined({ rise = 0.95, stack = 676, sills = true, pen = 12 }: { rise?: number; stack?: number | null; sills?: boolean; pen?: number } = {}): Uint8Array {
  const px = new Uint8Array(SIDE * SIDE * 3).fill(255), h = pen / 2, eaves = 500, half = 400, top = eaves - half * rise;
  const put = (x: number, y: number, c: Rgb) => { if (x >= 0 && y >= 0 && x < SIDE && y < SIDE) px.set(c, (y * SIDE + x) * 3); };
  const box = (x0: number, y0: number, x1: number, y1: number, c: Rgb) => { for (let y = Math.round(y0 - h); y < y1 + h; y++) for (let x = Math.round(x0 - h); x < x1 + h; x++) put(x, y, x < x0 + h || x >= x1 - h || y < y0 + h || y >= y1 - h ? INK : c); };
  if (stack !== null) { box(stack - 40, 160, stack + 40, eaves - 20, BRICK); box(stack - 54, 150, stack + 54, 190, BRICK); }
  box(170, eaves, 854, 880, CREAM);
  const l = Math.hypot(1, rise);
  for (let y = 0; y < eaves + h; y++) for (let x = 0; x < SIDE; x++) { // how far in from the slope, square to it
    const d = (y - top - Math.abs(x - 512) * rise) / l;
    if (d < -h) continue;
    put(x, y, d < h || (d > 60 - h && d < 60 + h) || y > eaves - h ? INK : d < 60 ? TILE : CREAM);
  }
  box(440, 610, 584, 880, DOOR); box(410, 880, 614, 912, BASE);
  for (const x of [226, 650]) {
    box(x, 600, x + 148, 770, INK);
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let y = 600 + h + b * 85; y < 600 + (b + 1) * 85 - h; y++) for (let u = x + h + a * 74; u < x + (a + 1) * 74 - h; u++) put(u, y, PANE);
    if (sills) box(x - 14, 770, x + 162, 796, SILL);
  }
  return px;
}

Deno.test("an outlined house keeps its outline whole, its roof even and one chimney where it is", () => {
  for (const n of FEWER) for (const [rise, stack] of [[0.95, 676], [0.95, 348], [0.72, 322], [0.72, null], [0.95, null]] as Array<[number, number | null]>) {
    const px = lined({ rise, stack }), c = flat(px, n), what = `at ${n}, rise ${rise}, chimney ${stack}`, ink = (x: number, y: number) => { const v = c.at(x, y); return !!v && far(v, INK) < 45; };
    allThere(px, c, "outlined house");
    if (stack === null) assertEquals(count(c, BRICK), 0, `no chimney ${what}`);
    else { assertEquals(count(c, BRICK, ...(stack > 512 ? [0, 0.5] : [0.5, 1]) as [number, number]), 0, `no second chimney ${what}`); assert(count(c, BRICK) >= 2, `its chimney is there ${what}`); }
    // Whatever is next to the ground is line: nowhere does the outline have a gap in it.
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) if (c.at(x, y) && !ink(x, y)) for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert(c.at(x + u, y + v), `no gap in the outline at ${x}, ${y} ${what}`);
    // The side with no chimney on it: the roof goes down in steps that are as alike as whole stitches can be.
    const way = stack === null || stack > 512 ? 1 : -1, tops: number[] = [];
    for (let q = 0; q < Math.floor((370 * n) / SIDE); q++) { const x = Math.floor(n / 2) - way * (q + 1); for (let y = 0; y < n; y++) if (c.at(x, y)) { tops.push(y); break; } }
    for (let q = 1; q < tops.length; q++) assert(tops[q] - tops[q - 1] >= 0 && tops[q] - tops[q - 1] <= 1 + +(rise > 0.9), `an even step at ${q} ${what}: ${tops}`);
    for (let q = 3; q < tops.length; q++) assert(tops[q] - tops[q - 3] >= Math.floor(3 * rise) - 1 && tops[q] - tops[q - 3] <= Math.ceil(3 * rise) + 1, `even steps at ${q} ${what}: ${tops}`);
  }
});

Deno.test("the sills of an outlined house are even, and only where they are in the picture", () => {
  for (const n of FEWER) {
    const c = flat(lined(), n), half = n / 2, white = (x: number, y: number) => { const v = c.at(x, y); return !!v && far(v, SILL) < 14; };
    for (const [x0, x1] of [[0, Math.floor(half)], [Math.ceil(half), n]]) for (let y = Math.floor((740 * n) / SIDE); y < (850 * n) / SIDE; y++) {
      const r: number[] = [], glass: number[] = [];
      for (let x = x0; x < x1; x++) if (white(x, y)) r.push(x);
      if (!r.length) continue;
      for (let v = Math.floor((600 * n) / SIDE); v < y; v++) for (let x = x0; x < x1; x++) { const k = c.at(x, v); if (k && far(k, PANE) < 40) glass.push(x); }
      assertEquals(r[r.length - 1] - r[0] + 1, r.length, `unbroken at ${n}`);
      assertEquals(r[0] + r[r.length - 1], Math.min(...glass) + Math.max(...glass), `in the middle of its window at ${n}`);
    }
    const bare = flat(lined({ sills: false }), n);
    assertEquals(count(bare, SILL, 0, 1, 0, 1, 14), 0, `no sill where there is none at ${n}`);
  }
});

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { calmGrounds, labToRgb } from "./calm-grounds.ts";
import { shadeChart } from "./redraw-chart.ts";
import { APPLETONS_PALETTE } from "./palettes.ts";
import { rgbToLab } from "./colour-match.ts";

const W = 600, H = 1000, GW = 60, GH = 100, S = W / GW;
type C = [number, number, number];
const paint = (f: (x: number, y: number) => C) => { const px = new Uint8Array(W * H * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set(f(x, y), (y * W + x) * 3); return px; };
const at = (px: Uint8Array, x: number, y: number): C => [px[(y * W + x) * 3], px[(y * W + x) * 3 + 1], px[(y * W + x) * 3 + 2]];
const mix = (a: C, b: C, t: number): C => [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * t)) as C;
const inDisc = (x: number, y: number, cx: number, cy: number, r: number) => (x - cx) ** 2 + (y - cy) ** 2 < r * r;
const NAVY: C = [22, 34, 66], DUSK: C = [92, 122, 160], TREE: C = [30, 40, 38], STAR: C = [240, 236, 210];

// A night sky fading from navy to dusk blue down to a horizon, with a tree,
// a star and a ball shaded from light to dark standing in it.
function night(): Uint8Array {
  return paint((x, y) => {
    if (inDisc(x, y, 150, 150, 4)) return STAR;
    if (y > 420 && y < 620 && Math.abs(x - 450) < (y - 420) * 0.4) return TREE;
    if (inDisc(x, y, 160, 450, 60)) return mix([235, 170, 120], [125, 70, 40], (x - 100) / 120);
    if (y >= 640) return [230, 230, 238];
    return mix(NAVY, DUSK, y / 640);
  });
}

const distinct = (px: Uint8Array, x0: number, x1: number, y0: number, y1: number) => {
  const s = new Set<string>();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s.add(at(px, x, y).join());
  return s.size;
};

Deno.test("a fading sky is painted in one or two calm colours", () => {
  const px = night();
  const r = calmGrounds(px, W, H, GW, GH, "medium");
  assert(r.areas >= 1, JSON.stringify(r));
  // Away from the tree, star and ball, the sky holds at most two colours.
  assert(distinct(px, 300, 600, 0, 400) <= 2, `sky colours: ${distinct(px, 300, 600, 0, 400)}`);
});

Deno.test("light shading paints a fade in one colour", () => {
  const px = night();
  calmGrounds(px, W, H, GW, GH, "light");
  assertEquals(distinct(px, 300, 600, 0, 400), 1);
});

Deno.test("heavy shading leaves the fade as it is", () => {
  const px = night(), before = px.slice();
  const r = calmGrounds(px, W, H, GW, GH, "heavy");
  assertEquals(r.areas, 0);
  assertEquals(px, before);
});

Deno.test("subjects keep their own pixels: the tree, the star and the shaded ball", () => {
  const before = night(), px = before.slice();
  calmGrounds(px, W, H, GW, GH, "medium");
  // Tree middle, star middle and the ball's inside are untouched.
  assertEquals(at(px, 450, 560), at(before, 450, 560));
  assertEquals(at(px, 150, 150), at(before, 150, 150));
  for (const [x, y] of [[120, 450], [160, 450], [200, 450]]) assertEquals(at(px, x, y), at(before, x, y));
});

Deno.test("a plain area and an already flat picture are left alone", () => {
  const flat = paint((x, y) => (y < 640 ? NAVY : [230, 230, 238]));
  const before = flat.slice();
  const r = calmGrounds(flat, W, H, GW, GH, "medium");
  assertEquals(r.areas, 0);
  assertEquals(flat, before);
});

Deno.test("blank canvas round a shape is not a part of the picture", () => {
  // White margin and cuff, the sky below it.
  const px = paint((x, y) => (y < 150 || x < 60 ? [255, 255, 255] : mix(NAVY, DUSK, (y - 150) / 850)));
  calmGrounds(px, W, H, GW, GH, "medium");
  assertEquals(at(px, 30, 500), [255, 255, 255]);
  assertEquals(at(px, 300, 100), [255, 255, 255]);
});

Deno.test("the charted sky has no stripes", () => {
  const before = night(), px = before.slice();
  calmGrounds(px, W, H, GW, GH, "medium");
  const threadsIn = (p: Uint8Array) => {
    const { chart } = shadeChart(p, W, H, GW, GH, APPLETONS_PALETTE, ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p"]);
    const flat: number[] = []; for (const [k, n] of chart.pixelsRLE) for (let i = 0; i < n; i++) flat.push(k);
    const s = new Set<number>();
    // The sky beside the tree, stitches 30-59 across, rows 0-39.
    for (let y = 0; y < 40; y++) for (let x = 30; x < 60; x++) s.add(flat[y * GW + x]);
    return s.size;
  };
  const was = threadsIn(before), now = threadsIn(px);
  assert(now <= 2, `sky threads now ${now}`);
  assert(now < was, `sky threads ${was} -> ${now}`);
});

Deno.test("Lab and back again", () => {
  for (const c of [[22, 34, 66], [230, 230, 238], [240, 120, 30], [0, 0, 0], [255, 255, 255]] as C[]) {
    const back = labToRgb(rgbToLab(...c));
    for (let k = 0; k < 3; k++) assert(Math.abs(back[k] - c[k]) <= 1, `${c} -> ${back}`);
  }
});

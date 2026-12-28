// Run: deno test --allow-read supabase/functions/chart/test-window-regularise.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { regulariseWindows } from "./window-regularise.ts";

type Rgb = [number, number, number];
const W = 60, H = 40, S = 16; // 16 picture pixels a stitch
const WHITE: Rgb = [255, 255, 255], WALL: Rgb = [214, 200, 170], STONE: Rgb = [170, 140, 100],
  FRAME: Rgb = [92, 64, 37], GLASS: Rgb = [96, 90, 84], RED: Rgb = [190, 40, 40], BLACK: Rgb = [20, 20, 20];
const LIT: Rgb = [128, 140, 138];
const PAL: (Rgb | null)[] = [WHITE, WALL, STONE, FRAME, GLASS, RED, BLACK, LIT];

function picture(paint: (put: (x0: number, y0: number, x1: number, y1: number, c: Rgb) => void) => void, ground: Rgb = WALL) {
  const src = new Uint8Array(W * S * H * S * 3);
  for (let p = 0; p < W * S * H * S; p++) src.set(ground, p * 3);
  paint((x0, y0, x1, y1, c) => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(H * S, Math.round(y1)); y++) {
      for (let x = Math.max(0, Math.round(x0)); x < Math.min(W * S, Math.round(x1)); x++) src.set(c, (y * W * S + x) * 3);
    }
  });
  return src;
}
// A sash window: stone surround, frame, glass split by one bar each way.
// gw, gh: glass size in picture pixels; bar: bar width in pixels.
function sash(put: (x0: number, y0: number, x1: number, y1: number, c: Rgb) => void, x: number, y: number, gw: number, gh: number, bar = 3) {
  put(x - 14, y - 14, x + gw + 14, y + gh + 18, STONE);
  put(x - 7, y - 7, x + gw + 7, y + gh + 7, FRAME);
  put(x, y, x + gw, y + gh, GLASS);
  put(x + gw / 2 - bar / 2, y, x + gw / 2 + bar / 2, y + gh, FRAME);
  put(x, y + gh / 2 - bar / 2, x + gw, y + gh / 2 + bar / 2, FRAME);
}
// Each stitch the thread most of its patch is, with a little of the
// unevenness a real chart has: any stitch the frame colour touches at all
// becomes frame.
function chart(src: Uint8Array, roughen = true) {
  const g = new Uint16Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const n = new Array(PAL.length).fill(0);
    for (let y = cy * S; y < cy * S + S; y++) for (let x = cx * S; x < cx * S + S; x++) {
      const o = (y * W * S + x) * 3;
      let b = 0, bd = Infinity;
      PAL.forEach((p, i) => { const d = (src[o] - p![0]) ** 2 + (src[o + 1] - p![1]) ** 2 + (src[o + 2] - p![2]) ** 2; if (d < bd) { bd = d; b = i; } });
      n[b]++;
    }
    let best = 0;
    for (let i = 1; i < n.length; i++) if (n[i] > n[best]) best = i;
    g[cy * W + cx] = roughen && n[3] > S ? 3 : best;
  }
  return g;
}
const run = (src: Uint8Array, g: Uint16Array) => regulariseWindows(src, W * S, H * S, g, W, H, W, H, 0, 0, PAL, {});
// The stitches of the chart in a box.
const patch = (g: Uint16Array, x0: number, y0: number, w: number, h: number) => {
  const out: number[] = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) out.push(g[y * W + x]);
  return out.join(",");
};
// Top-left stitch of each frame-coloured window found by scanning rows.
function windowsIn(g: Uint16Array) {
  const seen = new Uint8Array(W * H), out: { x: number; y: number; w: number; h: number }[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (seen[y * W + x] || g[y * W + x] !== 2) continue;
    let x1 = x, y1 = y;
    while (x1 + 1 < W && g[y * W + x1 + 1] === 2) x1++;
    while (y1 + 1 < H && g[(y1 + 1) * W + x] === 2) y1++;
    for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) seen[yy * W + xx] = 1;
    if (x1 - x >= 3 && y1 - y >= 3) out.push({ x, y, w: x1 - x + 1, h: y1 - y + 1 });
  }
  return out;
}

Deno.test("windows of about the same size are charted the same, with centred bars", () => {
  // Three windows, each a few pixels different and set off the stitch grid.
  const src = picture((put) => {
    sash(put, 100, 120, 76, 140);
    sash(put, 403, 117, 79, 143);
    sash(put, 709, 122, 74, 138);
  });
  const g = chart(src);
  const rep = run(src, g);
  assertEquals(rep.found, 3);
  assertEquals(rep.kinds.length, 1);
  const k = rep.kinds[0];
  assertEquals(k.bars, [1, 1]);
  // A single bar each way sits centred: glass an odd number of stitches.
  assertEquals(k.glass[0] % 2, 1);
  assertEquals(k.glass[1] % 2, 1);
  const found = windowsIn(g);
  assertEquals(found.length, 3);
  const [a, b, c] = found.sort((p, q) => p.x - q.x);
  assertEquals(a.w, b.w); assertEquals(b.w, c.w);
  // Same rows, same stitches.
  assertEquals(a.y, b.y); assertEquals(b.y, c.y);
  const p = patch(g, a.x, a.y, a.w, a.h);
  assertEquals(patch(g, b.x, b.y, b.w, b.h), p);
  assertEquals(patch(g, c.x, c.y, c.w, c.h), p);
  // The vertical bar is the middle column of the glass, frame-coloured all the way down.
  const midX = a.x + Math.floor(a.w / 2);
  let barCells = 0;
  for (let y = a.y; y < a.y + a.h; y++) if (g[y * W + midX] === 3) barCells++;
  assert(barCells >= k.glass[1], `bar broken: ${barCells}`);
});

Deno.test("a symmetric front is placed as mirror pairs", () => {
  const src = picture((put) => {
    put(60, 60, 900, 600, WALL);
    sash(put, 150, 150, 76, 140);
    sash(put, 450, 150, 76, 140);
    sash(put, 750, 150, 76, 140); // mirror of the first about the middle one (x = 488)
  });
  const g = chart(src);
  run(src, g);
  const [a, b, c] = windowsIn(g).sort((p, q) => p.x - q.x);
  assertEquals((a.x + c.x + c.w - 1) / 2, (b.x * 2 + b.w - 1) / 2);
});

Deno.test("no windows in a chessboard, a calendar grid or plain shapes", () => {
  const chess = picture((put) => {
    for (let r = 0; r < 6; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2) put(80 + c * 100, 40 + r * 100, 180 + c * 100, 140 + r * 100, BLACK);
  }, WHITE);
  const g1 = chart(chess, false), before1 = g1.slice();
  assertEquals(run(chess, g1).found, 0);
  assertEquals(g1, before1);

  const shapes = picture((put) => {
    put(100, 100, 300, 260, RED);
    put(500, 120, 700, 280, RED);
    for (let y = 300; y < 600; y++) put(400 + Math.sin(y / 30) * 40, y, 520 + Math.sin(y / 30) * 40, y + 1, BLACK);
  }, WHITE);
  const g2 = chart(shapes, false), before2 = g2.slice();
  assertEquals(run(shapes, g2).found, 0);
  assertEquals(g2, before2);
});

Deno.test("something in front of a window is left alone", () => {
  const src = picture((put) => {
    sash(put, 100, 120, 76, 140);
    sash(put, 403, 120, 76, 140);
    sash(put, 709, 120, 76, 140);
    put(700, 180, 800, 230, RED); // a red flag across the third window
  });
  const g = chart(src);
  run(src, g);
  let red = 0;
  for (let y = 11; y < 15; y++) for (let x = 44; x < 50; x++) if (g[y * W + x] === 5) red++;
  assert(red >= 8, `red covered: ${red}`);
});

Deno.test("a lighter upper sash and uneven rows still make one window with even bars", () => {
  // Two short rows of lit panes over one tall row of darker panes, under
  // a band of brick close above the windows.
  const tall = (put: (x0: number, y0: number, x1: number, y1: number, c: Rgb) => void, x: number, y: number) => {
    put(x - 7, y - 7, x + 76 + 7, y + 150 + 7, FRAME);
    put(x, y, x + 36, y + 36, LIT); put(x + 40, y, x + 76, y + 36, LIT);
    put(x, y + 40, x + 36, y + 80, LIT); put(x + 40, y + 40, x + 76, y + 80, LIT);
    put(x, y + 84, x + 36, y + 150, GLASS); put(x + 40, y + 84, x + 76, y + 150, GLASS);
  };
  const src = picture((put) => {
    put(0, 90, W * S, 104, RED);
    tall(put, 100, 112); tall(put, 403, 112); tall(put, 709, 112);
  });
  const g = chart(src);
  const rep = run(src, g);
  assertEquals(rep.found, 3);
  assertEquals(rep.kinds.length, 1);
  assertEquals(rep.kinds[0].bars, [1, 2]);
  // Equal panes: glass height is two bars plus three equal rows.
  assertEquals((rep.kinds[0].glass[1] - 2) % 3, 0);
});

Deno.test("a window placed in its mirrored spot leaves no frame beside it", () => {
  // The middle window sits 11 pixels (two-thirds of a stitch) right of the
  // front's centre in the picture; it is moved into its mirrored place, and
  // the picture's frame edge it leaves behind must go back to wall.
  const src = picture((put) => {
    sash(put, 100, 120, 76, 140);
    sash(put, 415, 120, 76, 140);
    sash(put, 709, 120, 76, 140);
  });
  const g = chart(src);
  const rep = run(src, g);
  assertEquals(rep.found, 3);
  for (const b of rep.boxes) {
    let stray = 0;
    // Beside the window, level with its glass: wall only.
    for (let y = b.y0 + 2; y <= b.y1 - 3; y++) for (const x of [b.x0 - 1, b.x0, b.x1, b.x1 + 1]) {
      if (x >= 0 && x < W && (g[y * W + x] === 3 || g[y * W + x] === 2)) stray++;
    }
    assertEquals(stray, 0, `frame left beside window at ${JSON.stringify(b)}`);
  }
});

Deno.test("windows with curtains drawn are found and charted alike, curtains and all", () => {
  // A cream frame and bars, dark glass, and sage curtains drawn differently
  // in each window: no pane is one colour, so only the frame shows the panes.
  const CREAM: Rgb = [240, 232, 205], DARK: Rgb = [45, 48, 52], SAGE: Rgb = [112, 124, 106], TAN: Rgb = [200, 160, 105];
  const pal: (Rgb | null)[] = [WHITE, TAN, CREAM, DARK, SAGE];
  const gw = 118, gh = 178, fr = 11, bar = 4;
  const src = picture((put) => {
    for (const [x, y, side] of [[150, 140, "left"], [603, 137, "right"]] as [number, number, string][]) {
      put(x - fr, y - fr, x + gw + fr, y + gh + fr, CREAM);
      put(x, y, x + gw, y + gh, DARK);
      if (side === "left") put(x, y, x + gw * 0.22, y + gh * 0.62, SAGE);
      else put(x + gw * 0.8, y, x + gw, y + gh, SAGE);
      put(x + gw / 2 - bar / 2, y, x + gw / 2 + bar / 2, y + gh, CREAM);
      for (const f of [1 / 3, 2 / 3]) put(x, y + gh * f - bar / 2, x + gw, y + gh * f + bar / 2, CREAM);
    }
  }, TAN);
  const g = new Uint16Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const n = new Array(pal.length).fill(0);
    for (let y = cy * S; y < cy * S + S; y++) for (let x = cx * S; x < cx * S + S; x++) {
      const o = (y * W * S + x) * 3;
      let b = 0, bd = Infinity;
      pal.forEach((p, i) => { const d = (src[o] - p![0]) ** 2 + (src[o + 1] - p![1]) ** 2 + (src[o + 2] - p![2]) ** 2; if (d < bd) { bd = d; b = i; } });
      n[b]++;
    }
    let best = 0;
    for (let i = 1; i < n.length; i++) if (n[i] > n[best]) best = i;
    g[cy * W + cx] = best;
  }
  const rep = regulariseWindows(src, W * S, H * S, g, W, H, W, H, 0, 0, pal, {});
  assertEquals(rep.found, 2);
  assertEquals(rep.kinds.length, 1);
  assertEquals(rep.kinds[0].bars, [1, 2]);
  assertEquals((rep.kinds[0].glass[1] - 2) % 3, 0);
  // Frame, bars and curtains the same in both.
  const [a, b] = [...rep.boxes].sort((p, q) => p.x0 - q.x0);
  assertEquals(a.x1 - a.x0, b.x1 - b.x0);
  assertEquals(a.y1 - a.y0, b.y1 - b.y0);
  assertEquals(patch(g, a.x0, a.y0, a.x1 - a.x0 + 1, a.y1 - a.y0 + 1), patch(g, b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1));
});

Deno.test("curtained windows in a soft picture, on a wall close to the frame's colour, are still found", () => {
  // The picture as an image generator gives it: edges softened, thin bars
  // blurred into the glass, and a wall only a little darker than the frame.
  const CREAM: Rgb = [236, 227, 191], DARK: Rgb = [45, 48, 52], SAGE: Rgb = [112, 124, 106], WALL2: Rgb = [225, 194, 152];
  const pal: (Rgb | null)[] = [WHITE, WALL2, CREAM, DARK, SAGE];
  const gw = 118, gh = 178, fr = 9, bar = 5;
  const sharp = picture((put) => {
    for (const [x, y, side] of [[150, 140, "left"], [603, 137, "right"]] as [number, number, string][]) {
      put(x - fr, y - fr, x + gw + fr, y + gh + fr, CREAM);
      put(x, y, x + gw, y + gh, DARK);
      if (side === "left") put(x, y, x + gw * 0.22, y + gh * 0.62, SAGE);
      else put(x + gw * 0.8, y, x + gw, y + gh, SAGE);
      put(x + gw / 2 - bar / 2, y, x + gw / 2 + bar / 2, y + gh, CREAM);
      for (const f of [1 / 3, 2 / 3]) put(x, y + gh * f - bar / 2, x + gw, y + gh * f + bar / 2, CREAM);
    }
  }, WALL2);
  // A 5-pixel blur.
  const PW = W * S, PH = H * S, r = 2;
  const src = new Uint8Array(sharp.length);
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) for (let ch = 0; ch < 3; ch++) {
    let sum = 0, n = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= PW || yy >= PH) continue;
      sum += sharp[(yy * PW + xx) * 3 + ch]; n++;
    }
    src[(y * PW + x) * 3 + ch] = Math.round(sum / n);
  }
  const g = new Uint16Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const n = new Array(pal.length).fill(0);
    for (let y = cy * S; y < cy * S + S; y++) for (let x = cx * S; x < cx * S + S; x++) {
      const o = (y * PW + x) * 3;
      let b = 0, bd = Infinity;
      pal.forEach((p, i) => { const d = (src[o] - p![0]) ** 2 + (src[o + 1] - p![1]) ** 2 + (src[o + 2] - p![2]) ** 2; if (d < bd) { bd = d; b = i; } });
      n[b]++;
    }
    let best = 0;
    for (let i = 1; i < n.length; i++) if (n[i] > n[best]) best = i;
    g[cy * W + cx] = best;
  }
  const rep = regulariseWindows(src, PW, PH, g, W, H, W, H, 0, 0, pal, {});
  assertEquals(rep.found, 2);
  assertEquals(rep.kinds.length, 1);
  assertEquals(rep.kinds[0].bars, [1, 2]);
  // Every bar a full line of frame across the glass.
  const [a] = [...rep.boxes].sort((p, q) => p.x0 - q.x0);
  let barRows = 0;
  for (let y = a.y0 + 1; y < a.y1; y++) {
    let cream = 0;
    for (let x = a.x0 + 1; x < a.x1; x++) if (g[y * W + x] === 2) cream++;
    if (cream >= a.x1 - a.x0 - 3) barRows++;
  }
  assert(barRows >= 4, `frame top, two bars and frame bottom run right across (found ${barRows})`);
});

Deno.test("windows alike but for the shade of their glass get one even glass colour", () => {
  // One window in the light, one in shade, and a smudge in one pane.
  const CREAM: Rgb = [241, 229, 191], FRAMET: Rgb = [225, 194, 152], SAGEL: Rgb = [122, 136, 98], SAGED: Rgb = [70, 92, 66];
  const pal: (Rgb | null)[] = [WHITE, CREAM, FRAMET, SAGEL, SAGED];
  const gw = 118, gh = 120, fr = 12, bar = 8;
  const src = picture((put) => {
    for (const [x, y, light] of [[150, 140, true], [603, 137, false]] as [number, number, boolean][]) {
      put(x - fr, y - fr, x + gw + fr, y + gh + fr, FRAMET);
      put(x, y, x + gw, y + gh, light ? SAGEL : SAGED);
      if (light) put(x + 8, y + 8, x + 26, y + 24, SAGED);
      put(x + gw / 2 - bar / 2, y, x + gw / 2 + bar / 2, y + gh, FRAMET);
      put(x, y + gh / 2 - bar / 2, x + gw, y + gh / 2 + bar / 2, FRAMET);
    }
  }, CREAM);
  const g = new Uint16Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const n = new Array(pal.length).fill(0);
    for (let y = cy * S; y < cy * S + S; y++) for (let x = cx * S; x < cx * S + S; x++) {
      const o = (y * W * S + x) * 3;
      let b = 0, bd = Infinity;
      pal.forEach((p, i) => { const d = (src[o] - p![0]) ** 2 + (src[o + 1] - p![1]) ** 2 + (src[o + 2] - p![2]) ** 2; if (d < bd) { bd = d; b = i; } });
      n[b]++;
    }
    let best = 0;
    for (let i = 1; i < n.length; i++) if (n[i] > n[best]) best = i;
    g[cy * W + cx] = best;
  }
  const rep = regulariseWindows(src, W * S, H * S, g, W, H, W, H, 0, 0, pal, {});
  assertEquals(rep.found, 2);
  assertEquals(rep.kinds.length, 1);
  const [a, b] = [...rep.boxes].sort((p, q) => p.x0 - q.x0);
  assertEquals(patch(g, a.x0, a.y0, a.x1 - a.x0 + 1, a.y1 - a.y0 + 1), patch(g, b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1));
  // The glass all one colour.
  const glass = new Set<number>();
  for (let y = a.y0 + 1; y < a.y1; y++) for (let x = a.x0 + 1; x < a.x1; x++) if (g[y * W + x] >= 3) glass.add(g[y * W + x]);
  assertEquals(glass.size, 1);
});

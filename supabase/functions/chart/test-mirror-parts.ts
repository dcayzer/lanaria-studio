// Run: deno test supabase/functions/chart/test-mirror-parts.ts
import { evenRuns, mirrorSymmetricParts, steadyRuns } from "./mirror-parts.ts";

const PALETTE = [{ hex: "#F4F1EA" }, { hex: "#3B2A1E" }, { hex: "#E5772B" }, { hex: "#5E8A3A" }, { hex: "#2A4C8C" }];
const BG = 0, INK = 1, ORANGE = 2, GREEN = 3, BLUE = 4;
const check = (ok: boolean, msg: string) => { if (!ok) throw new Error(msg); };

type Grid = { g: Uint16Array; W: number; H: number };
const blank = (W: number, H: number): Grid => ({ g: new Uint16Array(W * H), W, H });
const set = (G: Grid, x: number, y: number, c: number) => { if (x >= 0 && y >= 0 && x < G.W && y < G.H) G.g[y * G.W + x] = c; };
/** Fill rows from [left, right] pairs starting at row y0, with a one-stitch outline. */
function body(G: Grid, y0: number, rows: Array<[number, number]>, fill: number, outline = true) {
  rows.forEach(([l, r], n) => { for (let x = l; x <= r; x++) set(G, x, y0 + n, fill); });
  if (!outline) return;
  const inShape = (x: number, y: number) => {
    const n = y - y0;
    return n >= 0 && n < rows.length && x >= rows[n][0] && x <= rows[n][1];
  };
  rows.forEach(([l, r], n) => {
    for (let x = l; x <= r; x++) {
      const y = y0 + n;
      if (!inShape(x - 1, y) || !inShape(x + 1, y) || !inShape(x, y - 1) || !inShape(x, y + 1)) set(G, x, y, INK);
    }
  });
}
const extent = (G: Grid, y: number) => {
  const xs = [...Array(G.W).keys()].filter((x) => G.g[y * G.W + x] !== BG);
  return xs.length ? [xs[0], xs[xs.length - 1]] : null;
};
const run = (G: Grid) => mirrorSymmetricParts(G.g, G.W, G.H, PALETTE, {});

Deno.test("a carrot's body narrows in matching steps on both sides; its leaves are left alone", () => {
  const G = blank(40, 60);
  // Body centred on 19.5; the right side steps a row late in places.
  const rows: Array<[number, number]> = [];
  for (let n = 0; n < 36; n++) {
    const h = 7 - Math.floor(n / 6);
    const lateRight = n % 6 === 0 && n > 0 ? 1 : 0;
    rows.push([20 - h, 19 + h + lateRight]);
  }
  body(G, 16, rows, ORANGE);
  // Lopsided leaves on top.
  for (let y = 4; y < 16; y++) { set(G, 15 + (y >> 2), y, GREEN); set(G, 22 + (y >> 1), y, GREEN); }
  const leaves = [...G.g.slice(0, 16 * 40)];
  run(G);
  for (let y = 17; y < 16 + 36; y++) {
    const e = extent(G, y)!;
    check(e[0] + e[1] === 39, `row ${y}: ${e[0]}..${e[1]} not mirrored about 19.5`);
  }
  check(G.g.slice(0, 16 * 40).every((v, i) => v === leaves[i]), "leaves changed");
});

Deno.test("the edge keeps an unbroken outline after evening", () => {
  const G = blank(40, 60);
  const rows: Array<[number, number]> = [];
  for (let n = 0; n < 36; n++) {
    const h = 8 - Math.floor(n / 5);
    rows.push([20 - h - (n % 7 === 3 ? 1 : 0), 19 + h]);
  }
  body(G, 10, rows, ORANGE);
  run(G);
  for (let y = 11; y < 10 + 35; y++) {
    const e = extent(G, y)!;
    check(G.g[y * 40 + e[0]] === INK && G.g[y * 40 + e[1]] === INK, `row ${y}: edge not outlined`);
  }
});

Deno.test("a deliberately slanted tip is not evened away", () => {
  const G = blank(40, 60);
  const rows: Array<[number, number]> = [];
  for (let n = 0; n < 8; n++) rows.push([14, 14 + 3 + n]);   // slanted top
  for (let n = 0; n < 30; n++) rows.push([14, 25]);          // straight bullet and case
  body(G, 10, rows, ORANGE);
  const before = G.g.slice();
  run(G);
  check(G.g.every((v, i) => v === before[i]), "slanted tip changed");
});

Deno.test("a curved band (a banana's back) is not flattened", () => {
  const G = blank(60, 40);
  for (let x = 6; x < 54; x++) {
    const top = Math.round(8 + ((x - 18) / 12) ** 2 * (x < 18 ? 1 : 0.35));
    for (let y = top; y < top + 5; y++) set(G, x, y, y === top || y === top + 4 ? INK : ORANGE);
  }
  const before = G.g.slice();
  run(G);
  check(G.g.every((v, i) => v === before[i]), "curved band changed");
});

Deno.test("a bottle drawn a little off upright stands up straight", () => {
  const G = blank(40, 60);
  // Neck one stitch left of the body: how a 2° lean comes out at this size.
  const rows: Array<[number, number]> = [];
  for (let n = 0; n < 14; n++) rows.push([17, 21]);          // neck centred on 19
  for (let n = 0; n < 2; n++) rows.push([16 - n, 24 + n]);   // shoulders
  for (let n = 0; n < 24; n++) rows.push([14, 26]);          // body centred on 20
  body(G, 8, rows, GREEN);
  run(G);
  const centres = new Set<number>();
  for (let y = 8; y < 8 + rows.length; y++) { const e = extent(G, y)!; centres.add((e[0] + e[1]) / 2); }
  check(centres.size === 1, `centres differ: ${[...centres]}`);
  const e = extent(G, 30)!;
  check(e[1] - e[0] === 12, "body width changed");
});

Deno.test("a knob on one side of a round body is kept", () => {
  const G = blank(50, 50);
  for (let y = 0; y < 50; y++) for (let x = 0; x < 50; x++) {
    if ((x - 25) ** 2 + (y - 26) ** 2 <= 14 ** 2) set(G, x, y, ORANGE);
  }
  for (let y = 9; y < 12; y++) for (let x = 24; x < 27; x++) set(G, x, y, BLUE); // knob on top
  const knob = [9, 10, 11].flatMap((y) => [24, 25, 26].map((x) => G.g[y * 50 + x]));
  run(G);
  const after = [9, 10, 11].flatMap((y) => [24, 25, 26].map((x) => G.g[y * 50 + x]));
  check(after.every((v, i) => v === knob[i]), "knob changed");
});

Deno.test("steps already even are left as they are", () => {
  const k = [7, 7, 7, 7, 7, 7, 7, 6, 6, 6, 6, 6, 6, 5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4, 3, 3, 3];
  check(JSON.stringify(evenRuns(k)) === JSON.stringify(k), `changed: ${evenRuns(k)}`);
});

Deno.test("uneven runs down a taper are steadied", () => {
  // Runs of 3, 7, 2, 6, 3 between steps: steadied, same number of steps, same ends.
  const k = [9, 9, 9, 9, 8, 8, 8, 7, 7, 7, 7, 7, 7, 7, 6, 6, 5, 5, 5, 5, 5, 5, 4, 4, 4, 3, 3, 3, 3];
  const out = steadyRuns(k);
  check(out[0] === k[0] && out[out.length - 1] === k[k.length - 1], "ends moved");
  const runs: number[] = [];
  out.forEach((v, i) => { if (!i || v !== out[i - 1]) runs.push(0); runs[runs.length - 1]++; });
  const inner = runs.slice(1, -1);
  const monotone = inner.every((r, i) => !i || r <= inner[i - 1]) || inner.every((r, i) => !i || r >= inner[i - 1]);
  check(monotone, `runs not steady: ${runs}`);
  check(out.every((v, i) => Math.abs(v - k[i]) <= 1), "moved more than a stitch");
});

Deno.test("a single step (a shoulder) stays where it is", () => {
  const k = [6, 6, 6, 6, 6, 6, 6, 6, 5, 5, 5, 5, 5, 5, 5, 5, 5];
  check(JSON.stringify(evenRuns(k)) === JSON.stringify(k), `moved: ${evenRuns(k)}`);
});

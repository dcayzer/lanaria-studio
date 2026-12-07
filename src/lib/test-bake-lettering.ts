// Run: bun run src/lib/test-bake-lettering.ts
import assert from "node:assert/strict";
import { codeGridToChart, chartToCodeGrid, applyLayersToChart } from "./chart-layer-compositor";
import { makeLayer } from "./layer-model";
import { bakeEditedLettering } from "./bake-lettering";
import { motifWithoutBackground, shrinkMotif } from "./motif-library";

const S = "__";
const pal = new Map([["W", { id: "W", name: "white", family: "", hex: "#fff" }], ["R", { id: "R", name: "red", family: "", hex: "#f00" }]]);
const chart = (g: string[][]) => codeGridToChart(g, (c) => pal.get(c)!);
const blank = () => Array.from({ length: 6 }, () => Array(8).fill("W"));
// Text layer: a 2x2 red block at (2,2), drawn at scale 1.
const text = makeLayer({ id: "text", kind: "letter", cells: [["R", "R"], ["R", "R"]], offset: { x: 2, y: 2 }, scale: 1 });
const base = chart(blank());
const composite = applyLayersToChart(base, [text], [{ code: "R", name: "red", family: "", hex: "#f00" }, { code: "W", name: "white", family: "", hex: "#fff" }] as never, S);
// The stitcher shrinks it to one stitch at (5,1): the original area becomes white.
const g = chartToCodeGrid(composite);
for (const [x, y] of [[2, 2], [3, 2], [2, 3], [3, 3]]) g[y][x] = "W";
g[1][5] = "R";
const edited = chart(g);
const out = bakeEditedLettering(base, composite, edited, [text], S, ["text"]);
assert.deepEqual(out.ids, ["text"]);
const og = chartToCodeGrid(out.base);
assert.equal(og[2][2], "W", "original lettering must not come back");
assert.equal(og[3][3], "W");
// Untouched lettering is left alone.
assert.deepEqual(bakeEditedLettering(base, composite, composite, [text], S, ["text"]).ids, []);

// Motif background: white surround removed, enclosed white kept.
const m = [
  ["W", "W", "W", "W", "W"],
  ["W", "R", "R", "R", "W"],
  ["W", "R", "W", "R", "W"],
  ["W", "R", "R", "R", "W"],
  ["W", "W", "W", "W", "W"],
];
const nb = motifWithoutBackground(m, S);
assert.equal(nb[0][0], S);
assert.equal(nb[2][2], "W", "enclosed white kept");
assert.equal(nb[1][1], "R");
// Shrink by 2: 5x5 -> 3x3, stitches kept, empty corners stay empty.
const half = shrinkMotif(nb, 2, S);
assert.equal(half.length, 3);
assert.equal(half[0].length, 3);
assert.ok(half.flat().includes("R"));
console.log("ok: edited lettering kept once; motif background left out; motif shrinks");
// Her case: white background on only part of the edge (olive fills the rest).
const part = [
  ["O", "O", "W", "W"],
  ["O", "R", "W", "W"],
  ["O", "O", "O", "W"],
];
const pb = motifWithoutBackground(part, S, (c) => c === "W");
assert.equal(pb[0][3], S, "pale edge background removed");
assert.equal(pb[0][0], "O", "coloured stitches kept");
console.log("ok: pale background removed even when it is only part of the edge");

// Tests for the half-drop and diamond trellis tile fills (tile-fill.ts).
// Run via: bun run src/lib/test-tile-fill-layouts.ts

import { buildPatternFillLayer, buildTileFillLayer, stitchableCells } from "./tile-fill";

const S = "~";
const motif = { cells: ["~r~", "rrr", "~g~"].map((r) => r.split("")), width: 3, height: 3 };
const W = 60, H = 50;
let failed = 0;
const t = (name: string, ok: boolean) => { console.log(`${ok ? "  ok " : "FAIL "} ${name}`); if (!ok) failed++; };

const region = new Set<number>();
for (let y = 5; y < 45; y++) for (let x = 5; x < 40; x++) region.add(y * W + x);

for (const layout of ["halfdrop", "trellis"] as const) {
  for (const scale of [1, 2]) {
    const g = buildPatternFillLayer("t", motif, W, H, region, S, layout, scale, { vine: "v", leaf: "l" }).cells;
    t(`${layout} ${scale}x paints only inside the area`, g.every((r, y) => r.every((c, x) => c === S || region.has(y * W + x))));
    t(`${layout} ${scale}x places the motif`, g.flat().includes("r"));
    t(`${layout} ${scale}x leaves gaps for the colour beneath`, [...region].some((i) => g[Math.floor(i / W)][i % W] === S));
    t(`${layout} ${scale}x vine only in the trellis`, g.flat().includes("v") === (layout === "trellis"));
  }
}

// A shaped canvas: the whole-canvas fill stays inside the shape.
const shape = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => (x > 30 && y < 25 ? "NS" : ".")));
const inside = stitchableCells(shape, "NS");
const fills = {
  grid: buildTileFillLayer("t", motif, W, H, inside, S),
  halfdrop: buildPatternFillLayer("t", motif, W, H, inside, S, "halfdrop"),
  trellis: buildPatternFillLayer("t", motif, W, H, inside, S, "trellis", 1, { vine: "v", leaf: "l" }),
};
for (const [name, layer] of Object.entries(fills)) {
  t(`${name} whole canvas stays inside the shape`, layer.cells.every((r, y) => r.every((c, x) => shape[y][x] !== "NS" || c === S)) && layer.cells.flat().includes("r"));
}

if (failed) throw new Error(`${failed} failed`);

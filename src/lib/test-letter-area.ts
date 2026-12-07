// Lettering stays inside the border and reports when it cannot fit.
// Run: bun run src/lib/test-letter-area.ts
import assert from "node:assert/strict";
import { DMC_PALETTE, type ThreadColor } from "../data/threadPalettes";
import { borderToLayer, letterAreaInsideBorder } from "./border-layers";
import { monogramToLayer, textToLayer, letterFit, type LetterArea } from "./glyph-layers";

const S = "__";
const palette: ThreadColor[] = DMC_PALETTE.map((c) => ({ code: c.id, name: c.n, family: c.f, hex: c.hex }));
const styles = ["simple", "double", "poppy", "flowers", "ladder", "interlock", "spades", "small-flowers", "scandi-double", "oak-and-acorn", "scalloped-tulips"];
const fonts = [null, "classic-mini", "serif-mini", "copperplate", "tuscan-serif-monogram", "patchwork-large"];

function areaFor(gw: number, gh: number, style: string): { area?: LetterArea; border: string[][] } {
  const layer = borderToLayer("b", { style, colors: ["#3B4F35", "#C04040", "#E0C080"] }, gw, gh, palette, S)!;
  const cells = layer.cells as string[][];
  const area = letterAreaInsideBorder(cells, S);
  return { area, border: cells };
}

function overlaps(layer: ReturnType<typeof monogramToLayer>, border: string[][]): number {
  if (!layer) return 0;
  let n = 0;
  const cells = layer.cells as string[][];
  for (let r = 0; r < layer.height; r++)
    for (let c = 0; c < layer.width; c++) {
      if (cells[r][c] === S) continue;
      for (let dy = 0; dy < layer.scale; dy++)
        for (let dx = 0; dx < layer.scale; dx++) {
          const X = layer.offset.x + c * layer.scale + dx, Y = layer.offset.y + r * layer.scale + dy;
          if (border[Y]?.[X] !== undefined && border[Y][X] !== S) n++;
        }
    }
  return n;
}

let checked = 0, warned = 0, corner = 0;
for (const [gw, gh] of [[65, 65], [130, 130], [104, 78], [182, 182]]) {
  for (const style of styles) {
    const { area, border } = areaFor(gw, gh, style);
    if (!area) continue;
    for (const fontId of fonts) {
      for (const pos of [{ x: 0.5, y: 0.14 }, { x: 0.5, y: 0.5 }, { x: 0.05, y: 0.02 }, { x: 0.95, y: 0.95 }]) {
        const mono = monogramToLayer("m", { initials: ["A", "J", "C"], colors: ["#3B4F35", "#3B4F35", "#3B4F35"], count: 3, fontCss: "", fontId, shadowColor: null, rotation: 0 }, gw, gh, palette, S, pos, area);
        const fit = letterFit(mono, gw, gh, area, S);
        if (fit) {
          warned++;
          assert.ok(fit.needW > area.w || fit.needH > area.h || fit.touchesBorder);
          if (fit.touchesBorder && fit.needW <= area.w && fit.needH <= area.h) corner++;
        } else {
          const n = overlaps(mono, border);
          assert.equal(n, 0, `${style} ${gw}x${gh} ${fontId} at ${JSON.stringify(pos)}: ${n} stitches on the border`);
        }
        const text = textToLayer("t", { text: "Home Sweet Home", fontCss: "", color: "#3B4F35", align: "center", fontId }, gw, gh, palette, S, pos, area);
        if (!letterFit(text, gw, gh, area, S)) assert.equal(overlaps(text, border), 0, `text on ${style} ${gw}x${gh} ${fontId}`);
        checked++;
      }
    }
  }
}
// Tuscan Serif initials (93 stitches wide) cannot fit a 5-inch, 13-mesh canvas: must warn.
const small = areaFor(65, 65, "double");
const big = monogramToLayer("m", { initials: ["A", "J", "C"], colors: ["#000", "#000", "#000"], count: 3, fontCss: "", fontId: "tuscan-serif-monogram", shadowColor: null, rotation: 0 }, 65, 65, palette, S, undefined, small.area);
assert.ok(letterFit(big, 65, 65, small.area), "oversized monogram should warn");
// Without a border area, the whole canvas is used (old behaviour).
const plain = monogramToLayer("m", { initials: ["A", "J", "C"], colors: ["#000", "#000", "#000"], count: 3, fontCss: "", fontId: null, shadowColor: null, rotation: 0 }, 130, 130, palette, S);
assert.equal(letterFit(plain, 130, 130), null);
console.log(`ok: ${checked} placements checked, ${warned} flagged (${corner} of them for a corner motif only)`);

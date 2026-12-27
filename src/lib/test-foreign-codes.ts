// Run: bun src/lib/test-foreign-codes.ts
import { applyLayersToChart, codeGridToChart } from "./chart-layer-compositor";
import { THREAD_PALETTES } from "@/data/threadPalettes";
let passed = 0, failed = 0;
const t = (name: string, fn: () => void) => { try { fn(); passed++; console.log("ok  ", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); } };
const assert = (c: boolean, m: string) => { if (!c) throw new Error(m); };
const S = "__S__";
const dmc = THREAD_PALETTES.dmc;
const white = dmc.find((c) => c.code === "B5200") ?? dmc[0];
const entry = (c: { code: string; name: string; family: string; hex: string }) => ({ id: c.code, name: c.name, family: c.family, hex: c.hex });
const base = codeGridToChart(Array.from({ length: 4 }, () => Array(4).fill(white.code)), (c) => (c === white.code ? entry(white) : undefined));
// A placed motif still in Appletons Jacobean Green 296 after the brand
// was changed to DMC.
const layer = { id: "m", kind: "motif", cells: [["296", S], [S, "296"]], width: 2, height: 2, offset: { x: 1, y: 1 }, scale: 1 } as any;

t("a thread from another brand becomes the nearest shade of the chart's brand", () => {
  const out = applyLayersToChart(base, [layer], dmc, S);
  const ids = out.palette.map((p) => p.id);
  assert(!ids.includes("296"), "Appletons code kept");
  assert(ids.length === 2, `palette ${ids.join(",")}`);
  const green = out.palette.find((p) => p.id !== white.code)!;
  assert(dmc.some((c) => c.code === green.id), "a DMC thread");
});
t("with no brand to match, the thread is kept as it is", () => {
  const out = applyLayersToChart(base, [layer], [], S);
  assert(out.palette.some((p) => p.id === "296" && p.hex.toUpperCase() === "#2D893D"), "Appletons 296 kept");
});
t("a code no brand has is still reported", () => {
  const bad = { ...layer, cells: [["NOPE"]], width: 1, height: 1 };
  let threw = false;
  try { applyLayersToChart(base, [bad], dmc, S); } catch { threw = true; }
  assert(threw, "should report");
});
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} failed`);

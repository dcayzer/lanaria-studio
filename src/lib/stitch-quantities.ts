// Thread quantities when some areas are worked in decorative stitches.
//
// Each colour's stitches are split into tent (the project's basketweave or
// continental) and decorative. The two parts are estimated separately with
// the existing calculator and added together. Decorative stitches have no
// sourced multiplier, so the calculator uses the basketweave rate as a floor
// for them; the line says so, and the stitcher should budget extra.

import type { CalcResult, KnownThreadKey, StitchType } from "./thread-calculator";
import { estimateProjectThreads, type ColourShoppingLine } from "./thread-calculator-bridge";

export interface StitchSplitUsage {
  id: string;
  label?: string;
  tent: number;
  decorative: number;
}

export interface SplitShoppingLine extends ColourShoppingLine {
  decorative: number;
}

const ceilSafe = (x: number) => Math.ceil(x - 1e-9);

function addResults(a: CalcResult, b: CalcResult): CalcResult {
  const yardsNeeded = a.yardsNeeded + b.yardsNeeded;
  const yardsRange = {
    min: a.yardsRange.min + b.yardsRange.min,
    max: a.yardsRange.max + b.yardsRange.max,
  };
  const ypu = a.yardsPerUnit ?? b.yardsPerUnit;
  const unitsNeeded = ypu ? ceilSafe(yardsNeeded / ypu) : null;
  const unitsRange = ypu
    ? { min: ceilSafe(yardsRange.min / ypu), max: ceilSafe(yardsRange.max / ypu) }
    : null;
  return {
    ...a,
    sqInches: a.sqInches + b.sqInches,
    yardsNeeded,
    yardsRange,
    unitsNeeded,
    unitsRange,
    orderBlurb: a.orderBlurb ?? b.orderBlurb,
    notes: [...new Set([...a.notes, ...b.notes])],
  };
}

export function estimateWithStitchTypes(input: {
  usage: StitchSplitUsage[];
  mesh: number;
  stitchType: StitchType;
  knownThreadKey: KnownThreadKey;
  excludeIds?: string[];
}): { lines: SplitShoppingLine[]; totalYards: number } {
  const common = {
    mesh: input.mesh,
    thread: { knownThreadKey: input.knownThreadKey },
    excludeIds: input.excludeIds,
  };
  const tent = estimateProjectThreads({
    ...common,
    usage: input.usage.map((u) => ({ id: u.id, name: u.label, count: u.tent })),
    stitchType: input.stitchType,
  });
  const decoUsage = input.usage.filter((u) => u.decorative > 0);
  const deco = decoUsage.length
    ? estimateProjectThreads({
        ...common,
        usage: decoUsage.map((u) => ({ id: u.id, name: u.label, count: u.decorative })),
        stitchType: "decorative",
      })
    : { lines: [] as ColourShoppingLine[] };
  const tentById = new Map(tent.lines.map((l) => [l.colourId, l]));
  const decoById = new Map(deco.lines.map((l) => [l.colourId, l]));
  const lines: SplitShoppingLine[] = [];
  let totalYards = 0;
  for (const u of input.usage) {
    const t = tentById.get(u.id),
      d = decoById.get(u.id);
    if (!t && !d) continue;
    const error = t?.error ?? d?.error;
    let result: CalcResult | undefined;
    if (!error) {
      result = t?.result && d?.result ? addResults(t.result, d.result) : (t?.result ?? d?.result);
      if (result) totalYards += result.yardsNeeded;
    }
    lines.push({
      colourId: u.id,
      label: u.label,
      cellCount: u.tent + u.decorative,
      decorative: u.decorative,
      ...(error ? { error } : { result }),
    });
  }
  return { lines, totalYards };
}

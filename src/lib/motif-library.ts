// Motif Library — read/add path.
//
// A motif is a small piece of hand-charted artwork stored as a grid of thread
// codes (with the `LAYER_SENTINEL` marking transparent/background cells, same
// convention layer-model.ts uses). Two audiences live in the same table:
//   - Preloaded motifs: rows with user_id = null, readable by everyone
//     (anon + authenticated). Seeded server-side; never editable from the app.
//   - Personal motifs: rows with user_id = auth.uid(), readable and editable
//     only by their owner.
// RLS enforces both; this module just does the fetch + partition and the
// motif -> Layer conversion.
//
// The "add to chart" path is a ONE-SHOT bake into chartBase (not a live
// draggable layer) for now -- see the scope note in the plan. The heavy
// lifting is delegated to applyLayersToChart from chart-layer-compositor.ts
// so this module stays a thin, palette-aware adapter.

import type { ChartData, ChartPaletteEntry } from "@/components/StitchChart";
import { THREAD_PALETTES, type ThreadBrand, type ThreadColor } from "@/data/threadPalettes";
import { ciede2000, hexToLab } from "./thread-match";
import { supabase } from "@/integrations/supabase/client";
import { applyLayersToChart } from "./chart-layer-compositor";
import { type Layer, makeLayer } from "./layer-model";
import { EMPTY_STITCH, type MotifSizeName, type MotifSizes, packCells, readPacked, sizeForCanvas, swapCodes, unpackCells } from "./motif-sizes";

export interface MotifRecord {
  id: string;
  /** null = preloaded (shipped with the app). Non-null = a user's own motif. */
  userId: string | null;
  name: string;
  brand: ThreadBrand;
  width: number;
  height: number;
  /** Row-major `cells[row][col]`; transparent cells hold the layer sentinel. */
  cells: string[][];
  thumbnailUrl: string | null;
  updatedAt: string;
  /** Library section, e.g. "Animals & Birds". Null for a user's own motifs. */
  category: string | null;
  /** Every size it comes in, when there is more than one; "large" is the
   *  motif as charted, the same stitches as `cells`. */
  sizes?: MotifSizes;
  /** Which of `sizes` the cells are. */
  size?: MotifSizeName;
}

/** The motif at one of its sizes, ready to place. */
export function motifAtSize(m: MotifRecord, size: MotifSizeName): MotifRecord {
  const s = m.sizes?.[size];
  return s && m.size !== size ? { ...m, size, ...unpackCells(s, EMPTY_STITCH) } : m;
}

/** The motif at the size that suits a canvas best. */
export function motifForCanvas(m: MotifRecord, canvasW: number, canvasH: number): MotifRecord {
  return m.sizes ? motifAtSize(m, sizeForCanvas(m.sizes, canvasW, canvasH)) : m;
}

interface MotifSizeRow {
  motif_id: string;
  size: string;
  art: unknown;
}

interface MotifRow {
  id: string;
  user_id: string | null;
  name: string;
  brand: string;
  width: number;
  height: number;
  cells: unknown;
  thumbnail_url: string | null;
  updated_at: string;
  category?: string | null;
}

function rowToRecord(row: MotifRow): MotifRecord | null {
  // Defensive: `cells` is jsonb -- validate shape before handing it downstream.
  // A malformed row shouldn't crash the whole dialog, just skip it.
  const cells = row.cells;
  if (!Array.isArray(cells)) return null;
  if (cells.length !== row.height) return null;
  for (const r of cells) {
    if (!Array.isArray(r) || r.length !== row.width) return null;
  }
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    brand: row.brand as ThreadBrand,
    width: row.width,
    height: row.height,
    cells: cells as string[][],
    thumbnailUrl: row.thumbnail_url,
    updatedAt: row.updated_at,
    category: row.category ?? null,
  };
}

/**
 * Re-thread a motif charted in another brand: every thread is swapped for the
 * nearest colour (CIEDE2000) in the brand being designed in. Only colours
 * change; every stitch stays where it was charted. Codes that aren't threads
 * of the motif's brand (the transparent-background marker) pass through.
 */
export function rethreadMotif(m: MotifRecord, brand: ThreadBrand): MotifRecord {
  const swap = m.brand === brand ? null : threadSwap(m.brand, brand);
  return swap ? { ...m, brand, cells: m.cells.map((row) => row.map(swap)) } : m;
}

/** Each thread of one brand as the nearest in another; null if either brand
 *  has no threads. */
function threadSwap(fromBrand: ThreadBrand, brand: ThreadBrand): ((code: string) => string) | null {
  const from = THREAD_PALETTES[fromBrand];
  const to = THREAD_PALETTES[brand];
  if (!from || !to?.length) return null;
  const toLabs = to.map((t) => ({ code: t.code, lab: hexToLab(t.hex) }));
  const map = new Map<string, string>();
  return (code: string): string => {
    let out = map.get(code);
    if (out === undefined) {
      const src = from.find((t) => t.code === code);
      if (!src) out = code;
      else {
        const lab = hexToLab(src.hex);
        let best = toLabs[0], bestD = Infinity;
        for (const t of toLabs) {
          const d = ciede2000(lab, t.lab);
          if (d < bestD) { bestD = d; best = t; }
        }
        out = best.code;
      }
      map.set(code, out);
    }
    return out;
  };
}

/**
 * Fetch every motif visible to the caller (RLS decides which those are) and
 * partition into preloaded (user_id null) vs mine (owned by the caller).
 * Motifs charted in another thread brand are re-threaded to the nearest
 * colours in `brand`, so every motif is available whatever brand the design
 * uses, and applyLayersToChart never meets an unknown thread code.
 */
export async function listMotifs(brand: ThreadBrand): Promise<{
  mine: MotifRecord[];
  preloaded: MotifRecord[];
  error: string | null;
}> {
  const [{ data, error }, sized] = await Promise.all([
    supabase
      .from("motifs")
      .select("id, user_id, name, width, height, cells, brand, thumbnail_url, updated_at, category")
      .order("updated_at", { ascending: false }),
    // The smaller sizes Delaney has approved. Without them (an error, or none
    // yet) every motif is simply offered as charted.
    supabase.from("motif_sizes").select("motif_id, size, art").eq("approved", true),
  ]);
  if (error) return { mine: [], preloaded: [], error: error.message };
  const rows = (data ?? []) as MotifRow[];
  const sizesOf = new Map<string, MotifSizes>();
  for (const s of (sized.data ?? []) as MotifSizeRow[]) {
    const art = readPacked(s.art);
    if (!art || (s.size !== "small" && s.size !== "medium")) continue;
    sizesOf.set(s.motif_id, { ...sizesOf.get(s.motif_id), [s.size]: art });
  }
  // The same artwork seeded in two brands has its sizes once.
  const sizedRow = new Map(rows.filter((r) => r.user_id === null && sizesOf.has(r.id)).map((r) => [r.name, r]));
  // Where a motif exists in this brand and another (the same artwork seeded
  // twice), keep the one charted in this brand.
  const native = new Set(rows.filter((r) => r.brand === brand && r.user_id === null).map((r) => r.name));
  const mine: MotifRecord[] = [];
  const preloaded: MotifRecord[] = [];
  for (const row of rows) {
    if (row.user_id === null && row.brand !== brand && native.has(row.name)) continue;
    const rec0 = rowToRecord(row);
    if (!rec0) continue;
    const rec = rethreadMotif(rec0, brand);
    const from = row.user_id === null ? sizedRow.get(row.name) : undefined;
    if (from) {
      const swap = from.brand === brand ? null : threadSwap(from.brand as ThreadBrand, brand);
      const sizes: MotifSizes = {};
      for (const [n, s] of Object.entries(sizesOf.get(from.id)!))
        sizes[n as MotifSizeName] = swap ? swapCodes(s, swap) : s;
      rec.sizes = { ...sizes, large: packCells(rec.cells, EMPTY_STITCH) };
      rec.size = "large";
    }
    if (rec.userId === null) preloaded.push(rec);
    else mine.push(rec);
  }
  return { mine, preloaded, error: null };
}

/**
 * Save a new personal motif to the library from extracted chart cells.
 * `cells` is a flat, row-major array (length w*h) as produced by
 * StitchChart's onSaveAsMotif callback -- ChartPaletteEntry|null per cell,
 * null meaning "not part of the selection" (a lasso gap). Converted here to
 * the nested string[][] grid the `cells` jsonb column expects, with null
 * entries becoming `sentinel` (the same layer-transparency convention used
 * everywhere else) so a saved motif with gaps composites correctly later via
 * motifToLayer/applyLayersToChart, exactly like any other motif.
 *
 * Explicitly NOT doing automatic background removal here -- §11.2 of the
 * project's own plan flags that as needing real images to validate against
 * before building it. This saves the selection exactly as charted; the user
 * decides what to select.
 */
export async function saveMotif(
  name: string,
  brand: ThreadBrand,
  width: number,
  height: number,
  cells: (ChartPaletteEntry | null)[],
  sentinel: string,
  userId: string,
): Promise<{ id: string | null; error: string | null }> {
  if (cells.length !== width * height) {
    return { id: null, error: `cell count ${cells.length} does not match ${width}x${height}` };
  }
  const grid: string[][] = [];
  for (let r = 0; r < height; r++) {
    const row: string[] = [];
    for (let c = 0; c < width; c++) {
      const entry = cells[r * width + c];
      row.push(entry ? entry.id : sentinel);
    }
    grid.push(row);
  }
  const { data, error } = await supabase
    .from("motifs")
    .insert({
      user_id: userId,
      name,
      brand,
      width,
      height,
      cells: grid,
    })
    .select("id")
    .single();
  if (error) return { id: null, error: error.message };
  return { id: data.id as string, error: null };
}

/** Default centred offset for a motif placed on a canvas of the given size. */
export function centeredOffset(
  motif: MotifRecord,
  canvasW: number,
  canvasH: number,
  scale: number,
): { x: number; y: number } {
  return {
    x: Math.max(0, Math.floor((canvasW - motif.width * scale) / 2)),
    y: Math.max(0, Math.floor((canvasH - motif.height * scale) / 2)),
  };
}

/**
 * Wrap a motif in a Layer suitable for `applyLayersToChart`. Cells pass
 * through verbatim -- the sentinel convention already matches layer-model.ts,
 * so no re-encoding is needed.
 */
export function motifToLayer(
  motif: MotifRecord,
  layerId: string,
  canvasW: number,
  canvasH: number,
  opts?: { offset?: { x: number; y: number }; scale?: number },
): Layer {
  const scale = opts?.scale ?? 1;
  const offset = opts?.offset ?? centeredOffset(motif, canvasW, canvasH, scale);
  return makeLayer({
    id: layerId,
    kind: "motif",
    cells: motif.cells,
    offset,
    scale,
  });
}

/**
 * One-shot bake: composite the motif onto `chartBase` and return the new
 * base. Overlapping cells (non-sentinel motif cells) overwrite whatever was
 * underneath -- the same behaviour as text/monogram overlays today.
 * Out-of-bounds motif cells are clipped by paintLayer (already handled).
 */
export function insertMotifIntoChart(
  chartBase: ChartData,
  motif: MotifRecord,
  brandPalette: ThreadColor[],
  sentinel: string,
  opts?: { offset?: { x: number; y: number }; scale?: number },
): ChartData {
  const layer = motifToLayer(motif, `motif-${motif.id}`, chartBase.width, chartBase.height, opts);
  return applyLayersToChart(chartBase, [layer], brandPalette, sentinel);
}

/**
 * Every motif the caller owns, across ALL brands, newest first. Distinct from
 * `listMotifs(brand)` -- that one is for the in-context picker while charting
 * (brand-filtered, so a mismatched-brand motif can never reach
 * applyLayersToChart). This one is for browsing your whole library in
 * Account, where there's no "current brand" to filter by.
 */
export async function listMyMotifs(): Promise<{ motifs: MotifRecord[]; error: string | null }> {
  const { data, error } = await supabase
    .from("motifs")
    .select("id, user_id, name, width, height, cells, brand, thumbnail_url, updated_at, category")
    .not("user_id", "is", null)
    .order("updated_at", { ascending: false });
  if (error) return { motifs: [], error: error.message };
  const motifs: MotifRecord[] = [];
  for (const row of (data ?? []) as MotifRow[]) {
    const rec = rowToRecord(row);
    if (rec) motifs.push(rec);
  }
  return { motifs, error: null };
}

export async function renameMotif(id: string, name: string): Promise<{ error: string | null }> {
  const { error } = await supabase.from("motifs").update({ name }).eq("id", id);
  return { error: error?.message ?? null };
}

export async function deleteMotif(id: string): Promise<{ error: string | null }> {
  const { error } = await supabase.from("motifs").delete().eq("id", id);
  return { error: error?.message ?? null };
}

/**
 * A motif's stitches without its background, for placing on a chart: the
 * colour that fills the motif's outer edge (when it covers at least half of
 * the edge) is treated as background, or, when the edge has any white or
 * very pale colour, that pale colour is; it is treated as
 * background wherever it is connected to the edge, and becomes transparent. The same colour enclosed inside the design (a
 * white eye, say) is kept. The stored motif is never changed.
 */
export function motifWithoutBackground(
  cells: string[][],
  sentinel: string,
  isPale: (code: string) => boolean = () => false,
): string[][] {
  const h = cells.length, w = cells[0]?.length ?? 0;
  if (!w || !h) return cells;
  const counts = new Map<string, number>();
  let edge = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (y !== 0 && y !== h - 1 && x !== 0 && x !== w - 1) continue;
      edge++;
      const c = cells[y][x];
      if (c !== sentinel) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  let top: string | null = null, best = 0;
  for (const [c, n] of counts) if (n > best) { best = n; top = c; }
  // Pale edge colours are the background when there are any; otherwise the
  // colour filling most of the edge.
  const bgs = new Set<string>([...counts.keys()].filter(isPale));
  if (!bgs.size && top && best * 2 >= edge) bgs.add(top);
  if (!bgs.size) return cells;
  const out = cells.map((r) => r.slice());
  const stack: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if ((y === 0 || y === h - 1 || x === 0 || x === w - 1) && bgs.has(out[y][x])) {
        out[y][x] = sentinel;
        stack.push(y * w + x);
      }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i / w) | 0;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || out[ny][nx] !== cells[y][x]) continue;
      out[ny][nx] = sentinel;
      stack.push(ny * w + nx);
    }
  }
  return out;
}

/**
 * A motif at a smaller size: every `n` x `n` block becomes one stitch, the
 * colour most of that block's stitches use (background only when the block
 * is mostly background). For placing only; the stored motif is unchanged.
 */
export function shrinkMotif(cells: string[][], n: number, sentinel: string): string[][] {
  if (n <= 1) return cells;
  const h = cells.length, w = cells[0]?.length ?? 0;
  const out: string[][] = [];
  for (let y = 0; y < h; y += n) {
    const row: string[] = [];
    for (let x = 0; x < w; x += n) {
      const counts = new Map<string, number>();
      let cellsIn = 0;
      for (let dy = 0; dy < n && y + dy < h; dy++)
        for (let dx = 0; dx < n && x + dx < w; dx++) {
          cellsIn++;
          const c = cells[y + dy][x + dx];
          counts.set(c, (counts.get(c) ?? 0) + 1);
        }
      let pick = sentinel, best = 0;
      for (const [c, k] of counts) if (c !== sentinel && k > best) { best = k; pick = c; }
      const empty = counts.get(sentinel) ?? 0;
      row.push(empty * 2 > cellsIn ? sentinel : pick);
    }
    out.push(row);
  }
  return out;
}

/** Categories shared by the motif library and My Designs. */
export const DESIGN_CATEGORIES = [
  "Animals & Birds",
  "Baby & Nursery",
  "Christmas & Celebrations",
  "Country & Sporting",
  "Drinks",
  "Food",
  "Garden & Flowers",
  "Home & Leisure",
  "Nautical",
  "Patterns & Repeats",
  "Symbols & Charms",
] as const;

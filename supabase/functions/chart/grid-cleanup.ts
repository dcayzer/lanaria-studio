// grid-cleanup.ts: moved out of index.ts unchanged.

import { hexToRgb, nearestRgbIndex, rgbToLab, type ClusterColour, type Rgb } from "./colour-match.ts";
import { isPlainWhite } from "./palette-derivation.ts";

// Pixel-level despeckle: a single stitch whose own colour has almost no
// support among its 8 immediate neighbours, while one other colour
// dominates around it, is very likely a stray misclassification (source
// noise tipping a pixel to the "wrong" nearest thread) rather than a
// deliberate feature. Genuine thin features (lines, arcs) are protected
// because their interior pixels keep 1-2 same-colour neighbours continuing
// their own run, which fails the "almost no support" gate. Runs once on
// the per-pixel index grid, before cleanConfetti and before border stamping.
export const DESPECKLE_MAX_OWN_SUPPORT = 0;
export const DESPECKLE_MIN_DOMINANT_SUPPORT = 6;

// Identify final-palette indices that look like outline/ink strokes rather
// than fill regions: small population (thin lines cover few stitches) AND
// notably darker than the image's overall lightness (outline strokes in
// flat illustrations are conventionally a dark "ink" tone against lighter
// fills, not a small dark fill region). Flagged indices are protected from
// despeckle/confetti cleanup below, so a genuine — if fragmented at this
// resolution — outline isn't cleaned away as if it were stray noise.
export const OUTLINE_MAX_POPULATION_FRACTION = 0.03;
export const OUTLINE_MIN_LIGHTNESS_GAP = 20;

// Confetti cleanup — finds small connected regions of a single palette index
// (lone stitches AND small clusters) and merges each into whichever
// neighbouring index borders it most. 4-way connectivity defines a region.
// Operates directly on the final remapped index grid and keeps `usage` counts
// accurate by transferring the merged region's stitch count to the colour it
// was merged into. Returns the number of regions removed.
// Scan the grid in all 4 directions (H, V, diagonal \, diagonal /) and
// mark every pixel that belongs to a run of ≥ minRun consecutive
// same-colour stitches. These pixels are protected from confetti cleanup
// regardless of their region size — they represent continuous line features
// (outlines, pith lines, salt rim arcs, stem edges) that must survive.
export function buildLinearRunProtection(
  grid: Uint16Array,
  W: number,
  H: number,
  minRun: number = 3,
): Set<number> {
  const prot = new Set<number>();

  function check(indices: number[]) {
    if (indices.length < minRun) return;
    let runColor = grid[indices[0]];
    let runStart = 0;
    for (let i = 1; i <= indices.length; i++) {
      const color = i < indices.length ? grid[indices[i]] : -1;
      if (color === runColor) continue;
      if (i - runStart >= minRun) {
        for (let j = runStart; j < i; j++) prot.add(indices[j]);
      }
      runStart = i;
      runColor = color as number;
    }
  }

  // Horizontal
  for (let r = 0; r < H; r++) {
    const row: number[] = [];
    for (let c = 0; c < W; c++) row.push(r * W + c);
    check(row);
  }
  // Vertical
  for (let c = 0; c < W; c++) {
    const col: number[] = [];
    for (let r = 0; r < H; r++) col.push(r * W + c);
    check(col);
  }
  // Diagonal \ (down-right)
  for (let startR = 0; startR < H; startR++) {
    const diag: number[] = [];
    for (let r = startR, c = 0; r < H && c < W; r++, c++) diag.push(r * W + c);
    check(diag);
  }
  for (let startC = 1; startC < W; startC++) {
    const diag: number[] = [];
    for (let r = 0, c = startC; r < H && c < W; r++, c++) diag.push(r * W + c);
    check(diag);
  }
  // Anti-diagonal / (down-left)
  for (let startR = 0; startR < H; startR++) {
    const diag: number[] = [];
    for (let r = startR, c = W - 1; r < H && c >= 0; r++, c--) diag.push(r * W + c);
    check(diag);
  }
  for (let startC = W - 2; startC >= 0; startC--) {
    const diag: number[] = [];
    for (let r = 0, c = startC; r < H && c >= 0; r++, c--) diag.push(r * W + c);
    check(diag);
  }

  return prot;
}

export function cleanConfetti(
  grid: Uint16Array,
  W: number,
  H: number,
  minSize: number,
  usage: Record<string, number>,
  protectedIds?: Set<number>,
  protectedPositions?: Set<number>,
): number {
  const N = W * H;
  const visited = new Uint8Array(N);
  let removed = 0;
  for (let start = 0; start < N; start++) {
    if (visited[start]) continue;
    const id = grid[start];
    const region: number[] = [];
    const stack: number[] = [start];
    visited[start] = 1;
    while (stack.length) {
      const idx = stack.pop()!;
      region.push(idx);
      const r = (idx / W) | 0, c = idx % W;
      // 8-connectivity: include diagonal neighbours so that 1-stitch-wide
      // diagonal arcs (salt rim curve, pith segment lines, glass outline
      // edges) are treated as one connected region rather than N isolated
      // single-stitch islands. Without this, each diagonal stitch gets
      // found as a separate size-1 region and cleaned up as confetti.
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nr = r + dy, nc = c + dx;
          if (nr < 0 || nr >= H || nc < 0 || nc >= W) continue;
          const n = nr * W + nc;
          if (!visited[n] && grid[n] === id) { visited[n] = 1; stack.push(n); }
        }
      }
    }
    if (protectedIds?.has(id)) continue;
      // Protect any region that contains a linear run of ≥3 stitches in
      // H/V/diagonal — thin pith lines, salt arcs, outline edges — even if
      // the total region size is below the confetti threshold.
      if (region.length <= minSize && !hasLinearRun(region, W, 3) && !(protectedPositions && region.some(p => protectedPositions.has(p)))) {
      const tally: Record<number, number> = {};
      for (const idx of region) {
        const r = (idx / W) | 0, c = idx % W;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const r2 = r + dy, c2 = c + dx;
            if (r2 < 0 || r2 >= H || c2 < 0 || c2 >= W) continue;
            const nb = grid[r2 * W + c2];
            if (nb === id) continue;
            tally[nb] = (tally[nb] ?? 0) + 1;
          }
        }
      }
      let bestId = -1, bestN = 0;
      for (const k in tally) { const n = tally[+k]; if (n > bestN) { bestN = n; bestId = +k; } }
      if (bestId >= 0) {
        for (const idx of region) grid[idx] = bestId;
        usage[String(id)] = Math.max(0, (usage[String(id)] ?? 0) - region.length);
        usage[String(bestId)] = (usage[String(bestId)] ?? 0) + region.length;
        removed++;
      }
    }
  }
  return removed;
}

// Returns true if the given set of pixel indices contains a run of ≥ minRun
// consecutive stitches in any of the 4 linear directions (H, V, diagonal \,
// anti-diagonal /). Used to protect thin outline and pith-line features from
// confetti cleanup even when their connected region is small.
export function hasLinearRun(region: number[], W: number, minRun = 3): boolean {
  // Group row/col coordinates by each axis key, then check for consecutive runs.
  const byRow = new Map<number, number[]>();
  const byCol = new Map<number, number[]>();
  const byDiag1 = new Map<number, number[]>(); // r - c = const  (\)
  const byDiag2 = new Map<number, number[]>(); // r + c = const  (/)
  for (const idx of region) {
    const r = (idx / W) | 0, c = idx % W;
    (byRow.get(r) ?? (byRow.set(r, []), byRow.get(r)!)).push(c);
    (byCol.get(c) ?? (byCol.set(c, []), byCol.get(c)!)).push(r);
    const d1 = r - c;
    (byDiag1.get(d1) ?? (byDiag1.set(d1, []), byDiag1.get(d1)!)).push(r);
    const d2 = r + c;
    (byDiag2.get(d2) ?? (byDiag2.set(d2, []), byDiag2.get(d2)!)).push(r);
  }
  const checkRun = (groups: Map<number, number[]>): boolean => {
    for (const vals of groups.values()) {
      if (vals.length < minRun) continue;
      vals.sort((a, b) => a - b);
      let run = 1;
      for (let i = 1; i < vals.length; i++) {
        if (vals[i] === vals[i - 1] + 1) { if (++run >= minRun) return true; }
        else run = 1;
      }
    }
    return false;
  };
  return checkRun(byRow) || checkRun(byCol) || checkRun(byDiag1) || checkRun(byDiag2);
}

export function despeckleGrid(grid: Uint16Array, W: number, H: number, usage: Record<string, number>, protectedIds?: Set<number>, protectedPositions?: Set<number>): number {
  const out = grid.slice();
  let flipped = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const own = grid[i];
      if (protectedIds?.has(own)) continue;
      if (protectedPositions?.has(i)) continue;
      const tally: Record<number, number> = {};
      let ownSupport = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const ny = y + dy, nx = x + dx;
          if (ny < 0 || ny >= H || nx < 0 || nx >= W) continue;
          const n = grid[ny * W + nx];
          if (n === own) { ownSupport++; continue; }
          tally[n] = (tally[n] ?? 0) + 1;
        }
      }
      if (ownSupport > DESPECKLE_MAX_OWN_SUPPORT) continue;
      let bestId = -1, bestN = 0;
      for (const k in tally) { const n = tally[+k]; if (n > bestN) { bestN = n; bestId = +k; } }
      if (bestId >= 0 && bestN >= DESPECKLE_MIN_DOMINANT_SUPPORT) {
        out[i] = bestId;
        usage[String(own)] = Math.max(0, (usage[String(own)] ?? 0) - 1);
        usage[String(bestId)] = (usage[String(bestId)] ?? 0) + 1;
        flipped++;
      }
    }
  }
  grid.set(out);
  return flipped;
}

// Diagnostic-only: for each raw cluster, find its largest spatially-
// contiguous component size and how many separate components it has, by
// assigning every pixel in the (already resized+smoothed) grid to its
// nearest raw cluster and running 4-connected flood fill. This does NOT
// affect any merge decision — read-only instrumentation to test whether
// component size can distinguish "real distinct surface" (one or a few
// large compact blobs) from "shading/noise" (many small scattered specks)
// before committing to using it as a merge signal.
export function computeRawClusterSpatialStats(
  pixelRgb: Uint8Array,
  gridW: number,
  gridH: number,
  clusters: ClusterColour[],
): Array<{ largestComponent: number; componentCount: number }> {
  const total = gridW * gridH;
  const clusterRgb: Rgb[] = clusters.map(c => c.rgb);
  const idxGrid = new Uint16Array(total);
  for (let i = 0; i < total; i++) {
    const offset = i * 3;
    const px: Rgb = [pixelRgb[offset], pixelRgb[offset + 1], pixelRgb[offset + 2]];
    idxGrid[i] = nearestRgbIndex(px, clusterRgb);
  }
  const stats = clusters.map(() => ({ largestComponent: 0, componentCount: 0 }));
  const visited = new Uint8Array(total);
  for (let start = 0; start < total; start++) {
    if (visited[start]) continue;
    const id = idxGrid[start];
    let size = 0;
    const stack: number[] = [start];
    visited[start] = 1;
    while (stack.length) {
      const idx = stack.pop()!;
      size++;
      const r = (idx / gridW) | 0, c = idx % gridW;
      if (c > 0) { const n = idx - 1; if (!visited[n] && idxGrid[n] === id) { visited[n] = 1; stack.push(n); } }
      if (c < gridW - 1) { const n = idx + 1; if (!visited[n] && idxGrid[n] === id) { visited[n] = 1; stack.push(n); } }
      if (r > 0) { const n = idx - gridW; if (!visited[n] && idxGrid[n] === id) { visited[n] = 1; stack.push(n); } }
      if (r < gridH - 1) { const n = idx + gridW; if (!visited[n] && idxGrid[n] === id) { visited[n] = 1; stack.push(n); } }
    }
    stats[id].componentCount++;
    if (size > stats[id].largestComponent) stats[id].largestComponent = size;
  }
  return stats;
}

export function findOutlineProtectedIndices(
  outPalette: Array<{ hex: string }>,
  outUsage: Record<string, number>,
  totalPixels: number,
): Set<number> {
  const protectedIds = new Set<number>();
  if (outPalette.length < 2) return protectedIds;
  const lightness = outPalette.map((p) => {
    const rgb = hexToRgb(p.hex);
    return rgbToLab(rgb[0], rgb[1], rgb[2])[0];
  });
  let weightedSum = 0, weightTotal = 0;
  outPalette.forEach((_, i) => {
    const pop = outUsage[String(i)] ?? 0;
    weightedSum += lightness[i] * pop;
    weightTotal += pop;
  });
  const avgL = weightTotal > 0 ? weightedSum / weightTotal : 50;
  outPalette.forEach((_, i) => {
    const pop = outUsage[String(i)] ?? 0;
    const fraction = totalPixels > 0 ? pop / totalPixels : 0;
    if (fraction > 0 && fraction <= OUTLINE_MAX_POPULATION_FRACTION && (avgL - lightness[i]) >= OUTLINE_MIN_LIGHTNESS_GAP) {
      protectedIds.add(i);
    }
  });
  return protectedIds;
}

// Normalise window frame borders: for each connected region of a light/cream
// colour that forms a rectangular frame (hollow rectangle — a ring of cells
// surrounding an interior of a different colour), enforce that the left and
// right border widths are equal, and the top and bottom border widths are
// equal. Trims the wider side by reverting excess cells to the most common
// surrounding non-frame colour. This corrects the asymmetric surround that
// results when a source window frame is a few pixels off-centre.
export function normaliseWindowFrameBorders(
  remapped: Uint16Array,
  gridW: number,
  gridH: number,
  outPalette: Array<{ hex: string }>,
  outUsage: Record<string, number>,
  junctionCells: Set<number>,
): void {
  const bgIds = new Set<number>();
  const frameIds = new Set<number>();
  for (let i = 0; i < outPalette.length; i++) {
    const [r, g, b] = hexToRgb(outPalette[i].hex);
    const lab = rgbToLab(r, g, b);
    if (isPlainWhite(r, g, b, 230)) { bgIds.add(i); continue; }
    if (lab[0] >= 78) frameIds.add(i);
  }
  if (!frameIds.size) return;

  const N = gridW * gridH;
  const visited = new Uint8Array(N);

  for (let start = 0; start < N; start++) {
    if (visited[start] || !frameIds.has(remapped[start])) continue;

    const region: number[] = [];
    const queue = [start];
    visited[start] = 1;
    while (queue.length) {
      const idx = queue.shift()!;
      region.push(idx);
      const r = (idx / gridW) | 0, c = idx % gridW;
      for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]] as const) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
        const ni = nr * gridW + nc;
        if (!visited[ni] && frameIds.has(remapped[ni])) { visited[ni] = 1; queue.push(ni); }
      }
    }

    let minR = gridH, maxR = 0, minC = gridW, maxC = 0;
    for (const idx of region) {
      const r = (idx / gridW) | 0, c = idx % gridW;
      if (r < minR) minR = r; if (r > maxR) maxR = r;
      if (c < minC) minC = c; if (c > maxC) maxC = c;
    }
    const bboxH = maxR - minR + 1;
    const bboxW = maxC - minC + 1;

    if (bboxW < 6 || bboxH < 6) continue;

    const regionSet = new Set(region);
    let hasInterior = false;
    for (let r = minR + 1; r < maxR; r++) {
      for (let c = minC + 1; c < maxC; c++) {
        const idx = r * gridW + c;
        if (!regionSet.has(idx)) { hasInterior = true; break; }
      }
      if (hasInterior) break;
    }
    if (!hasInterior) continue;

    // First pass: measure raw per-row/column spans to identify which rows
    // are part of the top/bottom bar (span nearly the full bbox width) and
    // which columns are part of the left/right bar (span nearly the full
    // bbox height). These "bar rows/columns" must be excluded before
    // measuring border width, because a hollow rectangle's own top/bottom
    // bar looks identical to an oversized left-border reading if measured
    // the same way — leading to the bar being trimmed down to border width.
    const rawRowSpan: number[] = [];
    for (let r = minR; r <= maxR; r++) {
      let span = 0;
      for (let c = minC; c <= maxC; c++) { if (regionSet.has(r * gridW + c)) span++; }
      rawRowSpan.push(span);
    }
    const rawColSpan: number[] = [];
    for (let c = minC; c <= maxC; c++) {
      let span = 0;
      for (let r = minR; r <= maxR; r++) { if (regionSet.has(r * gridW + c)) span++; }
      rawColSpan.push(span);
    }
    const fullWidthThreshold = bboxW * 0.75;
    const fullHeightThreshold = bboxH * 0.75;
    const isBarRow = rawRowSpan.map(s => s >= fullWidthThreshold);
    const isBarCol = rawColSpan.map(s => s >= fullHeightThreshold);

    // Measure left/right border width only on non-bar rows (the rows that
    // actually show the side border, not the top/bottom bar itself).
    const rowLeftWidths: number[] = [];
    const rowRightWidths: number[] = [];
    for (let r = minR; r <= maxR; r++) {
      if (isBarRow[r - minR]) { rowLeftWidths.push(0); rowRightWidths.push(0); continue; }
      let lw = 0, rw = 0;
      for (let c = minC; c <= maxC; c++) { if (regionSet.has(r * gridW + c)) lw++; else break; }
      for (let c = maxC; c >= minC; c--) { if (regionSet.has(r * gridW + c)) rw++; else break; }
      rowLeftWidths.push(lw);
      rowRightWidths.push(rw);
    }
    const modeOf = (arr: number[]): number => {
      // Use the minimum non-zero width, not the mode. Since we only ever
      // trim (never extend), converging to the tightest observed border is
      // safe and guarantees we never end up thicker than the thinnest real
      // measurement — whereas the mode can still be pulled wide by a
      // plurality of over-wide rows near corners or adjacent shapes.
      const nonZero = arr.filter(v => v > 0);
      if (!nonZero.length) return 0;
      return Math.min(...nonZero);
    };
    const leftWidth = modeOf(rowLeftWidths);
    const rightWidth = modeOf(rowRightWidths);

    // Measure top/bottom border width only on non-bar columns.
    const colTopWidths: number[] = [];
    const colBottomWidths: number[] = [];
    for (let c = minC; c <= maxC; c++) {
      if (isBarCol[c - minC]) { colTopWidths.push(0); colBottomWidths.push(0); continue; }
      let tw = 0, bw = 0;
      for (let r = minR; r <= maxR; r++) { if (regionSet.has(r * gridW + c)) tw++; else break; }
      for (let r = maxR; r >= minR; r--) { if (regionSet.has(r * gridW + c)) bw++; else break; }
      colTopWidths.push(tw);
      colBottomWidths.push(bw);
    }
    const topWidth = modeOf(colTopWidths);
    const bottomWidth = modeOf(colBottomWidths);
    console.log("frame border normalise:", {
      bbox: { minR, maxR, minC, maxC },
      leftWidth, rightWidth, topWidth, bottomWidth,
      barRowCount: isBarRow.filter(Boolean).length,
      barColCount: isBarCol.filter(Boolean).length,
    });
    const nonBarRowCount = isBarRow.filter(v => !v).length;
    const zeroLeftCount = rowLeftWidths.filter((v, idx) => !isBarRow[idx] && v === 0).length;
    if (nonBarRowCount > 0 && zeroLeftCount / nonBarRowCount > 0.6) {
      console.log("frame border normalise: SKIPPING irregular region", { minR, maxR, minC, maxC });
      continue;
    }

    // Determine fill colour PER SIDE — a window can be adjacent to two
    // different colours (e.g. wall on one side, chimney on another), so a
    // single global fill colour risks recolouring trimmed cells with the
    // wrong neighbour's colour. Each side only looks at its own outward
    // neighbours.
    const fillColourForSide = (side: 'left' | 'right' | 'top' | 'bottom'): number => {
      const tally: Record<number, number> = {};
      for (const idx of region) {
        const r = (idx / gridW) | 0, c = idx % gridW;
        let nr = r, nc = c;
        if (side === 'left') nc = c - 1;
        else if (side === 'right') nc = c + 1;
        else if (side === 'top') nr = r - 1;
        else nr = r + 1;
        if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
        const nb = remapped[nr * gridW + nc];
        if (!frameIds.has(nb) && !bgIds.has(nb)) {
          tally[nb] = (tally[nb] ?? 0) + 1;
        }
      }
      let best = -1, bestCount = 0;
      for (const k in tally) { if (tally[+k] > bestCount) { bestCount = tally[+k]; best = +k; } }
      return best;
    };
    const fillLeft = fillColourForSide('left');
    const fillRight = fillColourForSide('right');
    const fillTop = fillColourForSide('top');
    const fillBottom = fillColourForSide('bottom');
    if (fillLeft < 0 && fillRight < 0 && fillTop < 0 && fillBottom < 0) continue;

    const frameColour = remapped[region[0]];

    if (leftWidth > 0 && fillLeft >= 0) {
      for (let r = minR; r <= maxR; r++) {
        if (isBarRow[r - minR]) continue;
        const actualLeft = rowLeftWidths[r - minR];
        if (actualLeft > leftWidth) {
          for (let col = minC + leftWidth; col < minC + actualLeft; col++) {
            const idx = r * gridW + col;
            if (regionSet.has(idx) && !junctionCells.has(idx)) {
              outUsage[String(frameColour)] = Math.max(0, (outUsage[String(frameColour)] ?? 0) - 1);
              outUsage[String(fillLeft)] = (outUsage[String(fillLeft)] ?? 0) + 1;
              remapped[idx] = fillLeft;
            }
          }
        }
        // No extend branch — only ever trim excess, never pad outward.
      }
    }
    if (rightWidth > 0 && fillRight >= 0) {
      for (let r = minR; r <= maxR; r++) {
        if (isBarRow[r - minR]) continue;
        const actualRight = rowRightWidths[r - minR];
        if (actualRight > rightWidth) {
          for (let col = maxC - actualRight + 1; col <= maxC - rightWidth; col++) {
            const idx = r * gridW + col;
            if (regionSet.has(idx) && !junctionCells.has(idx)) {
              outUsage[String(frameColour)] = Math.max(0, (outUsage[String(frameColour)] ?? 0) - 1);
              outUsage[String(fillRight)] = (outUsage[String(fillRight)] ?? 0) + 1;
              remapped[idx] = fillRight;
            }
          }
        }
      }
    }
    if (topWidth > 0 && fillTop >= 0) {
      for (let c = minC; c <= maxC; c++) {
        if (isBarCol[c - minC]) continue;
        const actualTop = colTopWidths[c - minC];
        if (actualTop > topWidth) {
          for (let row = minR + topWidth; row < minR + actualTop; row++) {
            const idx = row * gridW + c;
            if (regionSet.has(idx) && !junctionCells.has(idx)) {
              outUsage[String(frameColour)] = Math.max(0, (outUsage[String(frameColour)] ?? 0) - 1);
              outUsage[String(fillTop)] = (outUsage[String(fillTop)] ?? 0) + 1;
              remapped[idx] = fillTop;
            }
          }
        }
      }
    }
    if (bottomWidth > 0 && fillBottom >= 0) {
      for (let c = minC; c <= maxC; c++) {
        if (isBarCol[c - minC]) continue;
        const actualBottom = colBottomWidths[c - minC];
        if (actualBottom > bottomWidth) {
          for (let row = maxR - actualBottom + 1; row <= maxR - bottomWidth; row++) {
            const idx = row * gridW + c;
            if (regionSet.has(idx) && !junctionCells.has(idx)) {
              outUsage[String(frameColour)] = Math.max(0, (outUsage[String(frameColour)] ?? 0) - 1);
              outUsage[String(fillBottom)] = (outUsage[String(fillBottom)] ?? 0) + 1;
              remapped[idx] = fillBottom;
            }
          }
        }
      }
    }
  }
}

// Enforce symmetry between horizontally paired connected regions of the same
// colour. Finds pairs of same-colour regions that are:
//   - at the same vertical position (row extents overlap significantly)
//   - roughly equidistant from the canvas centre column
//   - similar in size (within 40% of each other)
// For each qualifying pair, mirrors the larger/more-complete region onto the
// smaller one, replacing it exactly. This corrects paired windows, window
// surrounds, and flanking elements that don't match due to source asymmetry.
// Only runs on non-background, non-pure-white colours to avoid touching
// the canvas background or pith/salt detail colours.
export function enforcePairedRegionSymmetry(
  remapped: Uint16Array,
  gridW: number,
  gridH: number,
  outPalette: Array<{ hex: string }>,
  outUsage: Record<string, number>,
  junctionCells: Set<number>,
): void {
  const bgIds = new Set<number>();
  for (let i = 0; i < outPalette.length; i++) {
    const [r, g, b] = hexToRgb(outPalette[i].hex);
    if (isPlainWhite(r, g, b, 220)) bgIds.add(i);
  }

  const N = gridW * gridH;
  const visited = new Uint8Array(N);

  type Region = {
    colour: number;
    cells: number[];
    minR: number; maxR: number; minC: number; maxC: number;
    centreC: number; centreR: number;
  };
  const regions: Region[] = [];

  for (let start = 0; start < N; start++) {
    if (visited[start] || bgIds.has(remapped[start])) continue;
    const colour = remapped[start];
    const cells: number[] = [];
    const stack = [start];
    visited[start] = 1;
    let minR = gridH, maxR = 0, minC = gridW, maxC = 0;
    while (stack.length) {
      const idx = stack.pop()!;
      cells.push(idx);
      const r = (idx / gridW) | 0, c = idx % gridW;
      if (r < minR) minR = r; if (r > maxR) maxR = r;
      if (c < minC) minC = c; if (c > maxC) maxC = c;
      for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]] as const) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
        const ni = nr * gridW + nc;
        if (!visited[ni] && remapped[ni] === colour) { visited[ni] = 1; stack.push(ni); }
      }
    }
    if (cells.length < 4) continue;
    regions.push({
      colour, cells, minR, maxR, minC, maxC,
      centreC: (minC + maxC) / 2,
      centreR: (minR + maxR) / 2,
    });
  }

  const canvasCentreC = gridW / 2;

  const paired = new Set<number>();
  for (let i = 0; i < regions.length; i++) {
    if (paired.has(i)) continue;
    const a = regions[i];
    const aH = a.maxR - a.minR + 1;
    const aW = a.maxC - a.minC + 1;
    if (aW < 3 || aH < 3) continue;

    for (let j = i + 1; j < regions.length; j++) {
      if (paired.has(j)) continue;
      const b = regions[j];
      if (b.colour !== a.colour) continue;

      if (Math.abs(a.centreR - b.centreR) > 3) continue;
      const bH = b.maxR - b.minR + 1;
      if (Math.abs(aH - bH) > 3) continue;

      const aDist = Math.abs(a.centreC - canvasCentreC);
      const bDist = Math.abs(b.centreC - canvasCentreC);
      if (Math.abs(aDist - bDist) > 4) continue;

      if (a.centreC > canvasCentreC && b.centreC > canvasCentreC) continue;
      if (a.centreC < canvasCentreC && b.centreC < canvasCentreC) continue;

      const sizeRatio = Math.max(a.cells.length, b.cells.length) / Math.min(a.cells.length, b.cells.length);
      if (sizeRatio > 2.0) continue;

      paired.add(i); paired.add(j);
      const bgFill = [...bgIds][0] ?? 0;

      // Equalise row extents: find the shared (intersection) row range and
      // trim frame-colour cells outside it from both regions. This directly
      // fixes "one window runs a row taller than the other" without any
      // mirror-axis calculation that could drift if the motif isn't perfectly
      // centred in the grid.
      const sharedMinR = Math.max(a.minR, b.minR);
      const sharedMaxR = Math.min(a.maxR, b.maxR);
      const sharedMinC_a = a.minC, sharedMaxC_a = a.maxC;
      const sharedMinC_b = b.minC, sharedMaxC_b = b.maxC;
      // Also equalise column extents (use the narrower width, centred)
      const aW = a.maxC - a.minC;
      const bW = b.maxC - b.minC;
      const sharedW = Math.min(aW, bW);

      for (const region of [a, b]) {
        const colour = region.colour;
        // Trim rows outside shared row range
        for (const idx of region.cells) {
          const r = (idx / gridW) | 0;
          if (junctionCells.has(idx)) continue;
          if (r < sharedMinR || r > sharedMaxR) {
            if (remapped[idx] === colour) {
              outUsage[String(colour)] = Math.max(0, (outUsage[String(colour)] ?? 0) - 1);
              outUsage[String(bgFill)] = (outUsage[String(bgFill)] ?? 0) + 1;
              remapped[idx] = bgFill;
            }
          }
        }
        // Trim columns outside shared width (trim from the side that has more)
        const regionW = region.maxC - region.minC;
        if (regionW > sharedW) {
          const excess = regionW - sharedW;
          // Trim from left side: remove excess columns from minC
          const trimLeft = Math.ceil(excess / 2);
          const trimRight = Math.floor(excess / 2);
          for (const idx of region.cells) {
            const r = (idx / gridW) | 0;
            const c = idx % gridW;
            if (junctionCells.has(idx)) continue;
            if (r < sharedMinR || r > sharedMaxR) continue; // already trimmed
            const fromLeft = c - region.minC;
            const fromRight = region.maxC - c;
            if (fromLeft < trimLeft || fromRight < trimRight) {
              if (remapped[idx] === colour) {
                outUsage[String(colour)] = Math.max(0, (outUsage[String(colour)] ?? 0) - 1);
                outUsage[String(bgFill)] = (outUsage[String(bgFill)] ?? 0) + 1;
                remapped[idx] = bgFill;
              }
            }
          }
        }
      }

      break;
    }
  }
}

// line-segments.ts: moved out of index.ts unchanged.
import { repairJunctionErosion } from "./junction-repair.ts";

// Detects thin linear feature pixels in a full-resolution source image.
// Returns a Uint8Array where 1 = thin line pixel, 0 = normal pixel.
// Uses a simple cross-pattern contrast check: a pixel is a thin line pixel
// if it contrasts strongly with its horizontal OR vertical neighbours,
// but those neighbours contrast with EACH OTHER (i.e. the pixel is sandwiched).
export function detectThinLinePixels(
  srcRgb: Uint8Array,
  srcW: number,
  srcH: number,
  contrastThreshold: number = 40
): Uint8Array {
  const result = new Uint8Array(srcW * srcH);
  for (let y = 1; y < srcH - 1; y++) {
    for (let x = 1; x < srcW - 1; x++) {
      const i = y * srcW + x;
      const off = i * 3;
      const r = srcRgb[off], g = srcRgb[off+1], b = srcRgb[off+2];

      const lOff = (y * srcW + (x-1)) * 3;
      const rOff = (y * srcW + (x+1)) * 3;
      const tOff = ((y-1) * srcW + x) * 3;
      const bOff = ((y+1) * srcW + x) * 3;

      const lDiff = Math.abs(r - srcRgb[lOff]) + Math.abs(g - srcRgb[lOff+1]) + Math.abs(b - srcRgb[lOff+2]);
      const rDiff = Math.abs(r - srcRgb[rOff]) + Math.abs(g - srcRgb[rOff+1]) + Math.abs(b - srcRgb[rOff+2]);
      const tDiff = Math.abs(r - srcRgb[tOff]) + Math.abs(g - srcRgb[tOff+1]) + Math.abs(b - srcRgb[tOff+2]);
      const bDiff = Math.abs(r - srcRgb[bOff]) + Math.abs(g - srcRgb[bOff+1]) + Math.abs(b - srcRgb[bOff+2]);

      const hThin = lDiff > contrastThreshold && rDiff > contrastThreshold;
      const vThin = tDiff > contrastThreshold && bDiff > contrastThreshold;

      if (hThin || vThin) result[i] = 1;
    }
  }
  return result;
}

export function detectLineSegments(
  srcPixelRgb: Uint8Array,
  srcW: number,
  srcH: number,
  thinLineMap: Uint8Array,
  gridW: number,
  gridH: number,
  rw: number,
  rh: number,
  ox: number,
  oy: number,
): Array<{ colour: [number, number, number]; outputCells: Set<number> }> {
  const visited = new Uint8Array(srcW * srcH);
  const segments: Array<{ colour: [number, number, number]; outputCells: Set<number> }> = [];

  for (let startY = 0; startY < srcH; startY++) {
    for (let startX = 0; startX < srcW; startX++) {
      const startIdx = startY * srcW + startX;
      if (!thinLineMap[startIdx] || visited[startIdx]) continue;

      // BFS flood fill on thin-line pixels
      const pixels: Array<[number, number]> = [];
      const queue: number[] = [startIdx];
      visited[startIdx] = 1;
      while (queue.length) {
        const idx = queue.pop()!;
        const py = (idx / srcW) | 0;
        const px = idx % srcW;
        pixels.push([px, py]);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const ny = py + dy, nx = px + dx;
            if (ny < 0 || ny >= srcH || nx < 0 || nx >= srcW) continue;
            const ni = ny * srcW + nx;
            if (!thinLineMap[ni] || visited[ni]) continue;
            visited[ni] = 1;
            queue.push(ni);
          }
        }
      }

      if (pixels.length < Math.max(6, Math.round(1.4 * (srcW / gridW)))) continue;

      // Elongation check: genuine line features (glazing bars, door
      // surrounds, pith lines) are long and thin. Noise blobs (antialiasing
      // fringe, shadow patches) are roughly blob-shaped. Compute the
      // bounding box and require the longer dimension to be at least 2.5x
      // the shorter dimension, OR the pixel count to be much smaller than
      // the bounding box area (sparse/diagonal lines don't fill their box).
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [px, py] of pixels) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      const bboxW = maxX - minX + 1;
      const bboxH = maxY - minY + 1;
      const longSide = Math.max(bboxW, bboxH);
      const shortSide = Math.max(1, Math.min(bboxW, bboxH));
      const aspectRatio = longSide / shortSide;
      const bboxArea = bboxW * bboxH;
      const fillRatio = pixels.length / bboxArea;
      // Require BOTH a minimum pixel count scaled to bounding box AND either
      // strong elongation or low fill ratio. This excludes thin diagonal
      // noise slivers (1px wide, technically "elongated" by aspect ratio
      // but only 2-3px total) while still allowing short curved pith runs
      // (low fill ratio because they curve outside a tight bbox).
      // Hard bounding-box cap: a genuine thin line feature (glazing bar,
      // door surround, pith arc) spans a small fraction of the source image
      // — it's a 1-2 output-cell-wide stroke, not an object-sized region.
      // A component whose bounding box exceeds ~8% of the source image in
      // EITHER dimension is an ordinary shape edge or shading gradient that
      // happened to pass the contrast/elongation checks, not a fine line.
      // (Real-world evidence: legitimate glazing bar/pith components in
      // passing runs measured well under this; the false positives causing
      // stray stitches in the bowl/stem/lime measured 100-131px bboxes
      // against a ~1024px source — i.e. ~10-13% — while genuine thin
      // features measured under 45px, ~4%.)
      const MAX_SEGMENT_BBOX_FRACTION = 0.06;
      const oversizedBbox =
        bboxW > srcW * MAX_SEGMENT_BBOX_FRACTION || bboxH > srcH * MAX_SEGMENT_BBOX_FRACTION;
      if (oversizedBbox) {
        // A long object OUTLINE is thin but large-bounding-box: it wraps the
        // subject, so it fails the size test while being exactly the kind of
        // feature this detector exists to protect. Distinguish by actual
        // stroke width (area / length), which stays small however long the
        // stroke runs, rather than by extent. The original size gate is kept
        // for everything else -- it was added against real false positives
        // (stray stitches in a bowl/stem/lime, 100-131px bboxes).
        const longSideExtent = Math.max(bboxW, bboxH);
        const strokeWidthPx = pixels.length / Math.max(1, longSideExtent);
        const pxPerCellHere = srcW / gridW;
        const isThinStroke = strokeWidthPx <= 1.2 * pxPerCellHere;
        if (!isThinStroke) continue;
      }

      // Scale-relative minimum: ~1.4 cell-lengths of source pixels. At the
      // default 1024px→78 cells (≈13.1 px/cell) this equals the previously
      // tuned 18; at other canvas sizes / mesh counts it scales with the
      // source-to-grid ratio instead of silently becoming too strict or too
      // loose (technical plan §5.1, resolution generalisation).
      const pxPerCell = srcW / gridW;
      const minSegmentPixels = Math.max(6, Math.round(1.4 * pxPerCell));
      const isElongated = (aspectRatio >= 3.0 || fillRatio <= 0.35) && pixels.length >= minSegmentPixels;
      if (!isElongated) continue;


      // Skeletonize this component to its 1-pixel-wide medial axis BEFORE
      // mapping to grid cells. A thick source bar (e.g. 1.5 output-cells wide)
      // otherwise stamps two columns of cells, producing wonky/two-wide/
      // asymmetric output. The skeleton is a single centerline, so it maps to
      // exactly one cell-wide stroke. Junctions (window crosses, T-joins) are
      // preserved because we stamp every skeleton pixel's cell rather than
      // stroking endpoint-to-endpoint.

      // Build a tight local bitmap of this component for thinning.
      const compW = bboxW + 2; // 1px padding each side
      const compH = bboxH + 2;
      const baseX = minX - 1;
      const baseY = minY - 1;
      let bmp = new Uint8Array(compW * compH);
      for (const [px, py] of pixels) {
        bmp[(py - baseY) * compW + (px - baseX)] = 1;
      }

      // Zhang-Suen thinning: iteratively removes boundary pixels until only
      // a 1-pixel-wide skeleton remains, preserving connectivity and topology.
      // Allocation-free inner loop: neighbour values read inline, transition
      // count computed without building arrays, so this stays within the
      // Edge Function CPU budget even across many components.
      const toRemove: number[] = [];
      // Only the component's own pixels can ever be removed, so each pass
      // walks that list rather than the whole bounding box (a long outline's
      // box is mostly empty). Same pixels, same order, same result.
      let live: number[] = [];
      for (const [px, py] of pixels) live.push((py - baseY) * compW + (px - baseX));
      live.sort((x, y) => x - y);
      let changed = true;
      let guard = 0;
      while (changed && guard < 100) {
        changed = false;
        guard++;
        for (let step = 0; step < 2; step++) {
          toRemove.length = 0;
          {
            for (let li = 0; li < live.length; li++) {
              const ci = live[li];
              if (bmp[ci] !== 1) continue;
              // P2..P9 clockwise from North
              const p2 = bmp[ci - compW];      // N
              const p3 = bmp[ci - compW + 1];  // NE
              const p4 = bmp[ci + 1];          // E
              const p5 = bmp[ci + compW + 1];  // SE
              const p6 = bmp[ci + compW];      // S
              const p7 = bmp[ci + compW - 1];  // SW
              const p8 = bmp[ci - 1];          // W
              const p9 = bmp[ci - compW - 1];  // NW
              const bp = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
              if (bp < 2 || bp > 6) continue;
              // transition count A(P1): 0->1 transitions in ordered sequence
              let a = 0;
              if (p2 === 0 && p3 === 1) a++;
              if (p3 === 0 && p4 === 1) a++;
              if (p4 === 0 && p5 === 1) a++;
              if (p5 === 0 && p6 === 1) a++;
              if (p6 === 0 && p7 === 1) a++;
              if (p7 === 0 && p8 === 1) a++;
              if (p8 === 0 && p9 === 1) a++;
              if (p9 === 0 && p2 === 1) a++;
              if (a !== 1) continue;
              if (step === 0) {
                if (p2 * p4 * p6 !== 0) continue; // N*E*S
                if (p4 * p6 * p8 !== 0) continue; // E*S*W
              } else {
                if (p2 * p4 * p8 !== 0) continue; // N*E*W
                if (p2 * p6 * p8 !== 0) continue; // N*S*W
              }
              toRemove.push(ci);
            }
          }
          if (toRemove.length) {
            changed = true;
            for (let i = 0; i < toRemove.length; i++) bmp[toRemove[i]] = 0;
            live = live.filter((ci) => bmp[ci] === 1);
          }
        }
      }

      if (guard >= 100) {
        console.log("skeleton thinning HIT GUARD LIMIT for component at", { minX, minY, bboxW, bboxH, pixelCount: pixels.length });
      }
      // Repair junction erosion BEFORE mapping: Zhang-Suen deletes the
      // centre of "+" crossings, leaving four disconnected arms. Reconnect
      // endpoints across the void so the mapped skeleton is a connected
      // cross, not four stubs. This fixes the missing-chunk-in-crossing-bar
      // defect at its true source.
      const bridged = repairJunctionErosion(bmp, compW, compH, 3);
      if (bridged > 0) console.log("junction erosion repaired:", bridged, "bridge px");

      // Mode colour, sampled from the MEDIAL AXIS (the thinned skeleton in
      // `bmp`), not from the raw thin-line component.
      //
      // detectThinLinePixels flags a pixel only when both opposite neighbours
      // differ sharply from it. On a stroke wider than one pixel that holds at
      // the stroke's EDGES and not through its core, because the core's
      // neighbours are the same ink. The edges of black ink on white paper are
      // the anti-aliased blend, so tallying the component's pixels returns a
      // mid-tone -- measured live, black handwriting produced [184,185,169],
      // a beige that appears nowhere in the artwork, and the darkest segment
      // colour in the whole run was pixSum 394. Everything downstream then
      // faithfully carried that wrong colour.
      //
      // The skeleton is by definition the centreline of the stroke, so its
      // pixels are ink rather than halo. This is direction-agnostic: it is
      // equally correct for a pale line on a dark ground, so cream glazing
      // bars and pith arcs keep working.
      // Ink colour = mode of the stroke's DARKEST-CONTRAST quarter, not the
      // mode of all its pixels. detectThinLinePixels flags stroke EDGES, not
      // the core, so tallying the component returns anti-aliased halo: black
      // handwriting reported [125,124,124] and stamped grey. Ranking pixels
      // by distance from the measured local ground and taking the extreme
      // quarter isolates the ink ridge. Measured on real artwork, text block:
      // median pixel sum 500 -> 117, segments reading as ink 45% -> 100%.
      // Direction-agnostic: a pale line on a dark field yields its own pale
      // extreme, so cream glazing bars and pith arcs are unaffected.
      const ringTally = new Map<string, number>();
      for (let y = -1; y <= compH; y++) {
        for (let x = -1; x <= compW; x++) {
          const srcPx = x + baseX, srcPy = y + baseY;
          if (srcPx < 0 || srcPy < 0 || srcPx >= srcW || srcPy >= srcH) continue;
          if (y >= 0 && y < compH && x >= 0 && x < compW && bmp[y * compW + x] === 1) continue;
          const off = (srcPy * srcW + srcPx) * 3;
          const key = `${srcPixelRgb[off] >> 4},${srcPixelRgb[off + 1] >> 4},${srcPixelRgb[off + 2] >> 4}`;
          ringTally.set(key, (ringTally.get(key) ?? 0) + 1);
        }
      }
      let groundSum = 384;
      let groundBest = 0;
      for (const [k, n] of ringTally) {
        if (n <= groundBest) continue;
        groundBest = n;
        const parts = k.split(",");
        groundSum = (Number(parts[0]) + Number(parts[1]) + Number(parts[2])) * 16 + 24;
      }
      const inkPixels: { r: number; g: number; b: number; d: number }[] = [];
      for (const [px, py] of pixels) {
        const off = (py * srcW + px) * 3;
        const r = srcPixelRgb[off], g = srcPixelRgb[off + 1], b = srcPixelRgb[off + 2];
        inkPixels.push({ r, g, b, d: Math.abs(r + g + b - groundSum) });
      }
      inkPixels.sort((p, q) => q.d - p.d);
      const keepCount = Math.max(1, Math.ceil(inkPixels.length * 0.25));
      const colourTally = new Map<string, { count: number; r: number; g: number; b: number }>();
      for (let i = 0; i < keepCount; i++) {
        const p = inkPixels[i];
        const key = `${p.r >> 4},${p.g >> 4},${p.b >> 4}`;
        const entry = colourTally.get(key);
        if (entry) { entry.count++; }
        else { colourTally.set(key, { count: 1, r: p.r, g: p.g, b: p.b }); }
      }
      let bestEntry = { count: 0, r: 0, g: 0, b: 0 };
      for (const e of colourTally.values()) {
        if (e.count > bestEntry.count) bestEntry = e;
      }
      const colour: [number, number, number] = [bestEntry.r, bestEntry.g, bestEntry.b];

      const INK_TOLERANCE = 90; // summed RGB difference
      const inkNear = (cx: number, cy: number): boolean => {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= srcW || ny >= srcH) continue;
            const o = (ny * srcW + nx) * 3;
            if (Math.abs(srcPixelRgb[o] - colour[0]) + Math.abs(srcPixelRgb[o + 1] - colour[1]) + Math.abs(srcPixelRgb[o + 2] - colour[2]) <= INK_TOLERANCE) return true;
          }
        }
        return false;
      };
      let offColourSkeleton = 0;

      // Map skeleton pixels to output grid cells.
      const outputCells = new Set<number>();
      const skelCellsList: Array<[number, number]> = [];
      for (let y = 0; y < compH; y++) {
        for (let x = 0; x < compW; x++) {
          if (bmp[y * compW + x] !== 1) continue;
          const srcPx = x + baseX;
          const srcPy = y + baseY;
          // Only stamp where the line's own colour is actually present. A
          // thin-pixel component can run on from a real line into the soft
          // edge of a neighbouring filled shape (a stem joining a flower
          // head); that edge is a blend of the shape and the ground, nowhere
          // near the line's colour, and stamping it drew a ring of the line's
          // colour round the shape. A genuine stroke always has pixels of its
          // own colour on or right beside its centreline.
          if (!inkNear(srcPx, srcPy)) { offColourSkeleton++; continue; }
          const gx = Math.floor(srcPx * rw / srcW) + ox;
          const gy = Math.floor(srcPy * rh / srcH) + oy;
          if (gx >= 0 && gx < gridW && gy >= 0 && gy < gridH) {
            const cellIdx = gy * gridW + gx;
            if (!outputCells.has(cellIdx)) {
              outputCells.add(cellIdx);
              skelCellsList.push([gx, gy]);
            }
          }
        }
      }

      // Bridge 1-cell diagonal gaps between skeleton cells so the stroke is
      // 4-connected (no diagonal-only breaks that would render as a broken
      // line). For each pair of skeleton cells exactly one diagonal step
      // apart with no shared orthogonal cell already set, add the connecting
      // orthogonal cell.
      const skelSet = new Set(outputCells);
      for (const [gx, gy] of skelCellsList) {
        for (const [ddx, ddy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
          const nx = gx + ddx, ny = gy + ddy;
          if (nx < 0 || nx >= gridW || ny < 0 || ny >= gridH) continue;
          if (!skelSet.has(ny * gridW + nx)) continue;
          // diagonal neighbour present — ensure 4-connectivity via one bridge
          const b1 = gy * gridW + nx;
          const b2 = ny * gridW + gx;
          if (!skelSet.has(b1) && !skelSet.has(b2)) {
            outputCells.add(b1); // add horizontal-then-vertical bridge cell
          }
        }
      }

      console.log("segment skeleton mapped:", { bboxW, bboxH, sourcePixelCount: pixels.length, skeletonCellCount: outputCells.size, offColourSkeleton, colour });
      if (outputCells.size > 0) {
        segments.push({ colour, outputCells });
      }
    }
  }

  return segments;
}

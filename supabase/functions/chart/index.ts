import { fitShapes, removeSlivers } from "./shape-fit.ts";
import { geometricClean } from "./geometric-clean.ts";
import { FAIR_USE_MESSAGE, withinFairUse } from "./fair-use.ts";
import { exactRepeats } from "./geometric-repeat.ts";
// Quantize an input image into a cross-stitch / needlepoint chart using a
// real thread palette. Returns palette, symbol map, usage counts, sections
// and a run-length encoded pixel grid.
//
// Body: { imageUrl, brand: "appletons"|"dmc"|"silk-ivory"|"pepper-pot"|"planet-earth-silk", mesh, finishedWidthInches,
//   finishedHeightInches, maxColours, shading: "none"|"light"|"medium"|"heavy" }

import { decode, Image } from "https://deno.land/x/imagescript@1.2.17/mod.ts";
import { runStructuralPass, identifyOutermostRegion } from "./structural-model.ts";
import { regularizeSymmetricShapes } from "./subject-symmetry.ts";
import { mirrorSymmetricParts, type MirrorReport } from "./mirror-parts.ts";
import { tidyStrayStitches } from "./stray-tidy.ts";
import { tidyShading } from "./shade-tidy.ts";
import { redrawSmallLettering } from "./lettering.ts";
import { foldRareShades } from "./rare-shades.ts";
import { tidyLoneStitches } from "./lone-stitches.ts";
import { enforceMinimumPatch, foldMinorShades, holdColourCount } from "./min-patch.ts";
import { redrawChart, shadeChart, strayShare } from "./redraw-chart.ts";
import { calmGrounds } from "./calm-grounds.ts";
import { easeSmallOutlines } from "./small-outlines.ts";
import { rescueSmallFeatures } from "./small-features.ts";
import { thinChartedLines } from "./thin-lines.ts";
// Heritage colour economy (see the step before the three-stitch minimum).
const HERITAGE_SAME_SHADE = 7;   // CIELAB: shades this close look the same once stitched
const HERITAGE_SLIVER = 0.01;    // share of the design below which a shade is a sliver
const HERITAGE_NEAR_SHADE = 12;  // CIELAB: a sliver folds only into a shade this close
import { traceSoftLines } from "./pale-lines.ts";
import { traceDrawnLines } from "./drawn-lines.ts";
import { closeOutlines } from "./outline-close.ts";
import { fitSilhouettes } from "./silhouette-steps.ts";
import { keepDetails } from "./detail-keep.ts";
import { trimToPicture } from "./edge-trim.ts";
import { regulariseWindows } from "./window-regularise.ts";
import { straightenThinLines } from "./straight-lines.ts";
import { clearSoftFringe } from "./soft-fringe.ts";
import { rectStructures } from "./rect-structures.ts";
import { holeFill, gapBridge } from "./cleanup-passes.ts";
import { mergeNearDuplicatePaletteEntries, cullTinyEntries } from "./palette-merge.ts";
import { ciede2000 } from "./chartability.ts";
import {
  averageColour,
  channelWithLargestRange,
  medianCut,
  isPlainWhite,
  buildClusterColours,
  medianDenoise,
  computeFlatRegionMask,
  estimateNaturalColourCount,
  findSalientColourIslands,
} from "./palette-derivation.ts";
import { shapeMask } from "./shape-outline.ts";
import { evenStroke } from "./line-evening.ts";
import { traceInteriorLines } from "./interior-lines.ts";
import { unifyOutline } from "./one-outline.ts";
import { eyesPaused, findEyePoints, motifBox, placeEyes, type EyePoint } from "./eyes.ts";
import { keepPaleSubject } from "./pale-subject.ts";
import { findBackgroundCells, BACKGROUND_CODE, BACKGROUND_SYMBOL } from "./background.ts";
import { CHART_DIAG, resetChartDiag } from "./diag.ts";
import {
  depthsForMask,
  shapedFrameCells,
  accentsAroundShape,
  stampsAroundShape,
} from "./shape-aware-border.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

import { DMC_PALETTE, APPLETONS_PALETTE, SILK_IVORY_PALETTE, PEPPER_POT_PALETTE, PLANET_EARTH_SILK_PALETTE } from "./palettes.ts";
import { detectThinLinePixels, detectLineSegments } from "./line-segments.ts";
import { stampBorderOnGrid, type BorderInput } from "./stamp-border.ts";
import {
  Raw,
  Rgb,
  Shading,
  hexToRgb,
  dist,
  srgbToLinear,
  rgbToLab,
  labDistSq,
  ClusterColour,
  CEILING_FUSION_DE,
  weightedMergePair,
  MERGE_RATIO_GATE,
  MERGE_NEAR_IDENTICAL_FRACTION,
  SPATIAL_PROTECT_MIN_COMPONENT,
  mergeSimilarClusters,
  enforceColourCeiling,
  labCache,
  getLabs,
  nearestRgbIndex,
  labChroma,
  labHue,
  hueDelta,
  THREAD_HUE_WEIGHT,
  THREAD_CHROMA_WEIGHT,
  THREAD_HUE_RAMP_START,
  THREAD_HUE_RAMP_END,
  weightedThreadDistance,
  ThreadFamily,
  familyCache,
  buildFamilies,
  pickThreadInFamily,
  keepNeutral,
  NEUTRAL_SOURCE_CHROMA,
  NEUTRAL_THREAD_CHROMA,
  KEEP_HUE_DEGREES,
  KEEP_HUE_MIN_GAIN,
  SEGMENT_HUE_DEGREES,
  NEUTRAL_MAX_LIGHTNESS_GAP,
  NEUTRAL_PREFERENCE_DE,
  UNUSED_SHADE_MARGIN,
  isNeutralHex,
  keepHue,
  nearestPaletteIndex,
} from "./colour-match.ts";
import { smoothRgb, decodeImage, areaAverageResize } from "./image-ops.ts";
import { buildLinearRunProtection, cleanConfetti, hasLinearRun, despeckleGrid, computeRawClusterSpatialStats, findOutlineProtectedIndices, normaliseWindowFrameBorders, enforcePairedRegionSymmetry } from "./grid-cleanup.ts";
import { MAX_COLOURS, requestProblem } from "./request-limits.ts";


// averageColour / channelWithLargestRange / medianCut / isPlainWhite /
// buildClusterColours / medianDenoise / computeFlatRegionMask now live in
// ./palette-derivation.ts (imported at the top of this file).



// Detects coherent thin line segments in the full-resolution source image
// by running 8-connected flood fill on the thinLineMap bitmap, then maps
// each component's pixel positions to output grid cell indices.
// Returns one entry per segment with the segment's dominant colour (mode RGB
// among its thin pixels) and the set of output grid cell indices it covers.
// Minimum component size is scale-relative — see detectLineSegments body.

const MAX_LETTERING_PIXELS = 4_000_000;      // keeps the lettering pass within the function's limits

// Below this many picture pixels a stitch there is too little to draw from, and
// a chart that size has room for the main route.
const REDRAW_MIN_PX = 7;
/** An uploaded picture whose redrawn chart has more strays of shading than this for each stitch was not flat artwork. */
const UPLOAD_STRAYS = 0.02;

const SYMBOLS =
  // No "B": it marks the background alone (background.ts).
  "ACDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789★☆●○◆◇■□▲△▼▽♠♥♦♣✚✦✪✱✳✺✿❀❂❄❉❋☀☂☘⚑⚙⚛⚜⚪⚫".split("");








// Centre glazing bars within window frames so both columns of panes are
// equal width. The glazing bar (a vertical run of the frame colour inside
// the frame's hollow interior) is found and shifted to the exact midpoint
// of the interior column range. Does the same for horizontal bars.
// Centre any confirmed divider line within the enclosed region it splits.
// A divider line (already validated by the segment-detection system as a
// genuine thin structural feature) separates a bounded non-background area
// into two sub-regions. This pass finds each divider's two sub-regions,
// compares their cell counts, and shifts the divider by whole cells toward
// the smaller side until they're as balanced as possible. This is a
// universal fix: it works identically for window glazing bars, pith lines,
// salt rim segments, door surrounds, or any other divider — it has no
// knowledge of what the motif is, only that a line splits an enclosed area.
function centreDividerLines(
  remapped: Uint16Array,
  gridW: number,
  gridH: number,
  outPalette: Array<{ hex: string }>,
  outUsage: Record<string, number>,
  segmentStampedCells: Set<number>,
  junctionCells: Set<number>,
): void {
  const bgIds = new Set<number>();
  for (let i = 0; i < outPalette.length; i++) {
    const [r, g, b] = hexToRgb(outPalette[i].hex);
    if (isPlainWhite(r, g, b, 220)) bgIds.add(i);
  }
  if (segmentStampedCells.size === 0) return;

  const N = gridW * gridH;
  const visited = new Uint8Array(N);

  const lineComponents: number[][] = [];
  for (const start of segmentStampedCells) {
    if (visited[start]) continue;
    const colour = remapped[start];
    const cells: number[] = [];
    const stack = [start];
    visited[start] = 1;
    while (stack.length) {
      const idx = stack.pop()!;
      cells.push(idx);
      const r = (idx / gridW) | 0, c = idx % gridW;
      for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]] as const) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
        const ni = nr * gridW + nc;
        if (!visited[ni] && segmentStampedCells.has(ni) && remapped[ni] === colour) {
          visited[ni] = 1;
          stack.push(ni);
        }
      }
    }
    // Skip any line component that touches a junction — shifting a line
    // that crosses another would break the intersection. Junction-involved
    // dividers are left exactly as stamped.
    const touchesJunction = cells.some(c => junctionCells.has(c));
    if (cells.length >= 3 && !touchesJunction) lineComponents.push(cells);
  }

  // Detect cross/junction components: a component whose shape is NOT a
  // simple straight line (i.e. it has a branch point — a cell with 3+
  // same-colour 4-connected neighbours within the component) is a cross
  // where a horizontal and vertical bar meet. Shifting one arm of a cross
  // can corrupt the intersection cell (its "revert to pane colour" step has
  // no valid neighbour to sample, since all 4 sides are also line cells).
  // These are left untouched — only simple isolated dividers are shifted.
  const isJunctionComponent = (cells: number[]): boolean => {
    const cellSet = new Set(cells);
    for (const idx of cells) {
      const r = (idx / gridW) | 0, c = idx % gridW;
      let neighbourCount = 0;
      for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]] as const) {
        const nr = r + dr, nc = c + dc;
        if (cellSet.has(nr * gridW + nc)) neighbourCount++;
      }
      if (neighbourCount >= 3) return true; // branch point found
    }
    return false;
  };

  for (const lineCells of lineComponents) {
    if (isJunctionComponent(lineCells)) continue; // never shift a cross/junction
    const colour = remapped[lineCells[0]];
    let minR = gridH, maxR = 0, minC = gridW, maxC = 0;
    for (const idx of lineCells) {
      const r = (idx / gridW) | 0, c = idx % gridW;
      if (r < minR) minR = r; if (r > maxR) maxR = r;
      if (c < minC) minC = c; if (c > maxC) maxC = c;
    }
    const lineW = maxC - minC + 1;
    const lineH = maxR - minR + 1;
    const isVertical = lineW <= 2 && lineH >= 4;
    const isHorizontal = lineH <= 2 && lineW >= 4;
    if (!isVertical && !isHorizontal) continue;

    const lineSet = new Set(lineCells);

    if (isVertical) {
      const midRow = Math.round((minR + maxR) / 2);
      const leftStart = midRow * gridW + (minC - 1);
      const rightStart = midRow * gridW + (maxC + 1);
      if (minC - 1 < 0 || maxC + 1 >= gridW) continue;
      if (bgIds.has(remapped[leftStart]) || bgIds.has(remapped[rightStart])) continue;

      const countSide = (startIdx: number): number => {
        const seen = new Set<number>([startIdx]);
        const stack = [startIdx];
        let count = 0;
        const cap = 400;
        while (stack.length && count < cap) {
          const idx = stack.pop()!;
          count++;
          const r = (idx / gridW) | 0, c = idx % gridW;
          for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]] as const) {
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
            const ni = nr * gridW + nc;
            if (seen.has(ni) || lineSet.has(ni)) continue;
            if (bgIds.has(remapped[ni])) continue;
            seen.add(ni);
            stack.push(ni);
          }
        }
        return count;
      };

      const leftCount = countSide(leftStart);
      const rightCount = countSide(rightStart);
      if (leftCount === 0 || rightCount === 0) continue;
      const diff = leftCount - rightCount;
      const shift = Math.max(-2, Math.min(2, Math.round(diff / Math.max(leftCount, rightCount) * 4)));
      if (shift === 0) continue;

      for (const idx of lineCells) {
        const r = (idx / gridW) | 0, c = idx % gridW;
        let paneColour = -1;
        for (const [dr, dc] of [[0,-2],[0,2],[0,-1],[0,1]] as const) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
          const ni = nr * gridW + nc;
          if (!lineSet.has(ni) && !bgIds.has(remapped[ni])) { paneColour = remapped[ni]; break; }
        }
        if (paneColour < 0) continue;
        outUsage[String(colour)] = Math.max(0, (outUsage[String(colour)] ?? 0) - 1);
        outUsage[String(paneColour)] = (outUsage[String(paneColour)] ?? 0) + 1;
        remapped[idx] = paneColour;
      }
      for (const idx of lineCells) {
        const r = (idx / gridW) | 0, c = idx % gridW;
        const nc = c + shift;
        if (nc < 0 || nc >= gridW) continue;
        const ni = r * gridW + nc;
        const old = remapped[ni];
        if (!bgIds.has(old)) {
          outUsage[String(old)] = Math.max(0, (outUsage[String(old)] ?? 0) - 1);
        }
        outUsage[String(colour)] = (outUsage[String(colour)] ?? 0) + 1;
        remapped[ni] = colour;
      }
    } else {
      const midCol = Math.round((minC + maxC) / 2);
      const topStart = (minR - 1) * gridW + midCol;
      const bottomStart = (maxR + 1) * gridW + midCol;
      if (minR - 1 < 0 || maxR + 1 >= gridH) continue;
      if (bgIds.has(remapped[topStart]) || bgIds.has(remapped[bottomStart])) continue;

      const countSide = (startIdx: number): number => {
        const seen = new Set<number>([startIdx]);
        const stack = [startIdx];
        let count = 0;
        const cap = 400;
        while (stack.length && count < cap) {
          const idx = stack.pop()!;
          count++;
          const r = (idx / gridW) | 0, c = idx % gridW;
          for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]] as const) {
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
            const ni = nr * gridW + nc;
            if (seen.has(ni) || lineSet.has(ni)) continue;
            if (bgIds.has(remapped[ni])) continue;
            seen.add(ni);
            stack.push(ni);
          }
        }
        return count;
      };

      const topCount = countSide(topStart);
      const bottomCount = countSide(bottomStart);
      if (topCount === 0 || bottomCount === 0) continue;
      const diff = topCount - bottomCount;
      const shift = Math.max(-2, Math.min(2, Math.round(diff / Math.max(topCount, bottomCount) * 4)));
      if (shift === 0) continue;

      for (const idx of lineCells) {
        const r = (idx / gridW) | 0, c = idx % gridW;
        let paneColour = -1;
        for (const [dr, dc] of [[-2,0],[2,0],[-1,0],[1,0]] as const) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
          const ni = nr * gridW + nc;
          if (!lineSet.has(ni) && !bgIds.has(remapped[ni])) { paneColour = remapped[ni]; break; }
        }
        if (paneColour < 0) continue;
        outUsage[String(colour)] = Math.max(0, (outUsage[String(colour)] ?? 0) - 1);
        outUsage[String(paneColour)] = (outUsage[String(paneColour)] ?? 0) + 1;
        remapped[idx] = paneColour;
      }
      for (const idx of lineCells) {
        const r = (idx / gridW) | 0, c = idx % gridW;
        const nr = r + shift;
        if (nr < 0 || nr >= gridH) continue;
        const ni = nr * gridW + c;
        const old = remapped[ni];
        if (!bgIds.has(old)) {
          outUsage[String(old)] = Math.max(0, (outUsage[String(old)] ?? 0) - 1);
        }
        outUsage[String(colour)] = (outUsage[String(colour)] ?? 0) + 1;
        remapped[ni] = colour;
      }
    }
  }
}



Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (!(await withinFairUse(req))) {
    return new Response(JSON.stringify({ error: FAIR_USE_MESSAGE, code: "chartlimit" }), {
      status: 429,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  // Diagnostics only: clear any values left over from a previous request that
  // shared this warm isolate. Never affects charting.
  resetChartDiag();
  try {
    const body = await req.json();
    const {
      imageUrl,
      brand,
      mesh,
      finishedWidthInches,
      finishedHeightInches,
      shading: shadingRaw = "medium",
      mode = "scene",
      border = null,
      cleanupLevel = "tidy",
      shape = null,
      // Input regime (technical plan §5.3): "generated" (flat AI art,
      // default) or "photo" (continuous-tone photograph). Photos need a much
      // higher colour budget and have no structural thin-line features.
      inputType = "generated",
      // Geometric designs (patchwork, stars, checks): straighten edges and
      // clear specks inside solid patches.
      geometric = false,
      // The drawing style the picture was made in. "heritage" (a painted,
      // shaded picture) keeps all its shades and has its lone stitches tidied
      // (lone-stitches.ts).
      artStyle = null,
      // Set by the app for the two clean routes (redraw.ts, shade.ts).
      redraw = false,
      // The picture was uploaded, so whether it is flat artwork is a guess.
      upload = false,
    } = body ?? {};
    let geometricAdvice: string | undefined;
    // Colour-limit default branches on input regime: generated flat art
    // flattens well at 24; photographs go muddy below ~40 and default to 48
    // (user-supplied maxColours always wins).
    // Requested colours are held to 2-60, the same limit the app shows.
    const requestedColours = Number(body?.maxColours);
    const maxColours = typeof body?.maxColours === "number" && Number.isFinite(requestedColours)
      ? Math.min(MAX_COLOURS, Math.max(2, Math.round(requestedColours)))
      : (inputType === "photo" ? 48 : 24);
    // The client only sends maxColours once the user has actually touched the
    // control, so this distinguishes "user explicitly asked for N colours"
    // from "nobody chose, use the default". Without that distinction the
    // default (24) would silently override the artwork-derived estimate on
    // every generation, which is exactly what the estimate exists to prevent.
    const userSetMaxColours = typeof body?.maxColours === "number";
    console.log("inputType:", inputType, "maxColours:", maxColours);

    const shading = (typeof shadingRaw === "string" ? shadingRaw : "medium")
      .toLowerCase()
      .trim() as Shading;
    let validShading = ["none", "light", "medium", "heavy"].includes(shading)
      ? shading
      : "medium";
    if (mode === "motif" && validShading !== "none") {
      console.warn("mode=motif but shading requested was", validShading, "— forcing none");
      validShading = "none";
    }
    // Flat artwork has no continuous tone to model. Charting it with a
    // shading model manufactures intermediate blends that don't exist in the
    // source -- measured on a real upload: the source's flat regions contain
    // exactly 5 colours and no pink at all, yet medium shading produced a
    // pink AND a brown from red bleeding into its neighbours. "none" is not a
    // downgrade here, it is the correct model: ceiling 6, tight merge
    // threshold, no cluster inflation.
    if (inputType !== "photo" && validShading !== "none") {
      console.log("flat art detected — forcing shading from", validShading, "to none");
      validShading = "none";
    }

    // Truncate imageUrl in logs: keep enough to identify the storage object
    // (path + first ~16 chars of signed token) but drop the long JWT tail.
    const imageUrlForLog = typeof imageUrl === "string"
      ? (imageUrl.length > 160 ? imageUrl.slice(0, 160) + "…[truncated]" : imageUrl)
      : String(imageUrl);
    console.log(
      "chart request shading:", validShading,
      "mode:", mode,
      "maxColours:", maxColours,
      "mesh:", mesh,
      "finishedWidthInches:", finishedWidthInches,
      "finishedHeightInches:", finishedHeightInches,
      "brand:", brand,
      "cleanupLevel:", cleanupLevel,
      "imageUrl:", imageUrlForLog,
    );
    const CONFETTI_LEVELS: Record<string, number> = { off: 0, tidy: 1, max: 5 };
    const confettiMin = CONFETTI_LEVELS[String(cleanupLevel)] ?? 4;

    if (!imageUrl || !brand || !mesh || !finishedWidthInches || !finishedHeightInches) {
      return new Response(
        JSON.stringify({ error: "Missing required fields" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const refusal = requestProblem(imageUrl, mesh, finishedWidthInches, finishedHeightInches);
    if (refusal) {
      return new Response(
        JSON.stringify({ error: refusal }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Shading now controls the actual thread-selection stage. Each level first
    // builds a limited image-derived colour model, then maps pixels only to
    // those selected thread colours. This makes each setting visibly distinct.
    const shadingConfig: Record<Shading, { clusterMultiplier: number; smoothRadius: number; whiteFloor: number; mergeThreshold: number; ceiling: number }> = {
      // mergeThreshold is SQUARED Lab distance. 600 meant Lab distance 24.5 --
      // roughly 7x looser than every other row here, not "tight" as the note
      // above once described it. At that radius genuinely different hues fused:
      // a green background into grey (labDistSq 435, dE00 19.5), light blue
      // trim into white (338, dE00 12.8), teal into tan (362, dE00 18.8). It
      // also silently defeated the user's colour count, because this merge runs
      // after clustering and collapsed the result back down however many
      // clusters the quantiser had been given. 150 (Lab distance ~12.2) is
      // comparable to the dE 11 ceiling used by the later palette merge, so
      // real duplicates still collapse while distinct hues survive. Count
      // limiting stays with enforceColourCeiling, which already honours
      // maxColours.
      none:   { clusterMultiplier: 0.8, smoothRadius: 1, whiteFloor: 244, mergeThreshold: 150, ceiling: 6 },
      light:  { clusterMultiplier: 1,   smoothRadius: 2, whiteFloor: 247, mergeThreshold: 80,  ceiling: 14 },
      medium: { clusterMultiplier: 1.5, smoothRadius: 1, whiteFloor: 249, mergeThreshold: 50,  ceiling: 16 },
      heavy:  { clusterMultiplier: 1.5, smoothRadius: 0, whiteFloor: 248, mergeThreshold: 30,  ceiling: 18 },
    };
    const { clusterMultiplier, smoothRadius, whiteFloor, mergeThreshold, ceiling: shadingCeiling } = shadingConfig[validShading];
    // "Number of Colours" (maxColours) used to be silently overridden by this
    // table's fixed per-shading ceiling regardless of what the user actually
    // asked for. That ceiling predates shading being removable as a user
    // control (it's now fixed to "medium" for the only live generation path,
    // Single Motif) and predates the chartability prompt work that already
    // reduced how many genuinely-distinct colours a generation tends to
    // produce. Kept as a QUALITY FLOOR (still guards against confetti on a
    // low/default request), but it must never sit BELOW what the user
    // explicitly asked for. colourCap is removed entirely: it no longer
    // serves a purpose separate from this.
    // The shading ceiling (6 for "none") must never override an explicit user
    // request -- asking for more colours and receiving FEWER is indefensible.
    const ceiling = userSetMaxColours ? maxColours : Math.max(shadingCeiling, maxColours);
    const effectiveMaxColours = maxColours;


    const PALETTES: Record<string, Raw[]> = {
      dmc: DMC_PALETTE,
      appletons: APPLETONS_PALETTE,
      "silk-ivory": SILK_IVORY_PALETTE,
      "pepper-pot": PEPPER_POT_PALETTE,
      "planet-earth-silk": PLANET_EARTH_SILK_PALETTE,
    };
    const palette: Raw[] = PALETTES[brand] ?? APPLETONS_PALETTE;
    const palRgb = palette.map((p) => hexToRgb(p.hex));

    const gridW = Math.max(1, Math.round(finishedWidthInches * mesh));
    const gridH = Math.max(1, Math.round(finishedHeightInches * mesh));

    const img = await decodeImage(imageUrl);

    // Ask where the eyes are now, in parallel with charting (see eyes.ts).
    const eyePointsPromise: Promise<EyePoint[]> = (async () => {
      try {
        if (eyesPaused()) return [];
        // Shown the motif alone, so that a small one on a wide canvas is seen as well as a large one.
        const box = motifBox(img.bitmap, img.width, img.height) ?? { x: 0, y: 0, w: img.width, h: img.height };
        const view = new Image(box.w, box.h);
        for (let y = 0; y < box.h; y++) { const from = ((box.y + y) * img.width + box.x) * 4; view.bitmap.set(img.bitmap.subarray(from, from + box.w * 4), y * box.w * 4); }
        const scale = Math.min(1, 512 / Math.max(box.w, box.h));
        const small = view.resize(Math.max(1, Math.round(box.w * scale)), Math.max(1, Math.round(box.h * scale)));
        const png = await small.encode();
        let bin = "";
        for (let i = 0; i < png.length; i += 0x8000) bin += String.fromCharCode(...png.subarray(i, i + 0x8000));
        const points = await findEyePoints("data:image/png;base64," + btoa(bin));
        return points.map((p) => ({ x: (box.x + p.x * box.w) / img.width, y: (box.y + p.y * box.h) / img.height }));
      } catch {
        return [];
      }
    })();
    // The two clean routes. Flat artwork (Graphic, or an upload like it) is
    // drawn for the grid (redraw.ts); a shaded picture (Heritage, a painting, a
    // photograph) is charted as the cheapest chart under one cost (shade.ts).
    // Neither is repaired afterwards. Geometric designs, doorstops and requests
    // without the flag take the main route below. (Delaney, 29-30 Dec 2026.)
    if (redraw === true && !geometric && shape !== "brick" && Math.abs((img.width / img.height) / (gridW / gridH) - 1) < 0.03) {
      const n = img.width * img.height, bm = img.bitmap, rgb = new Uint8Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = bm[i * 4 + 3] / 255;
        for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(bm[i * 4 + c] * a + 255 * (1 - a));
      }
      const most = userSetMaxColours ? maxColours : undefined;
      const send = (chart: unknown) => new Response(JSON.stringify(chart), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (inputType !== "photo" && artStyle !== "heritage" && img.width / gridW >= REDRAW_MIN_PX) {
        const { chart, report } = redrawChart(rgb, img.width, img.height, gridW, gridH, palette, SYMBOLS, most);
        console.log("redraw:", JSON.stringify(report));
        if (chart && !(upload && strayShare(chart, true) > UPLOAD_STRAYS)) return send(chart);
      }
      // A scene's sky, water and fields are charted as calm areas, not as
      // stripes following the picture's fades (calm-grounds.ts).
      if (mode === "scene") console.log("calm grounds:", JSON.stringify(calmGrounds(rgb, img.width, img.height, gridW, gridH, validShading)));
      const { chart, report } = shadeChart(rgb, img.width, img.height, gridW, gridH, palette, SYMBOLS, most, await eyePointsPromise);
      console.log("shade:", JSON.stringify(report));
      return send(chart);
    }

    // contain into gridW x gridH preserving aspect
    const srcRatio = img.width / img.height;
    const dstRatio = gridW / gridH;
    let rw: number, rh: number;
    if (srcRatio > dstRatio) {
      rw = gridW;
      rh = Math.max(1, Math.round(gridW / srcRatio));
    } else {
      rh = gridH;
      rw = Math.max(1, Math.round(gridH * srcRatio));
    }
    // Outlines too thin for a stitch, on a motif small enough that they would
    // overwhelm it, are eased before charting (small-outlines.ts). Flat
    // artwork only; geometric designs and Heritage keep their own handling.
    // The eye finder above has already taken its copy of the picture.
    let outlinesEased = false;
    if (inputType !== "photo" && !geometric && artStyle !== "heritage") {
      const bm = img.bitmap, n = img.width * img.height;
      const rgb = new Uint8Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = bm[i * 4 + 3] / 255;
        for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(bm[i * 4 + c] * a + 255 * (1 - a));
      }
      const eased = easeSmallOutlines(rgb, img.width, img.height, rw);
      console.log("small outlines:", JSON.stringify(eased));
      outlinesEased = eased.applied;
      if (eased.applied) {
        for (let i = 0; i < n; i++) {
          if (rgb[i * 3] === bm[i * 4] && rgb[i * 3 + 1] === bm[i * 4 + 1] && rgb[i * 3 + 2] === bm[i * 4 + 2]) continue;
          bm[i * 4] = rgb[i * 3]; bm[i * 4 + 1] = rgb[i * 3 + 1]; bm[i * 4 + 2] = rgb[i * 3 + 2]; bm[i * 4 + 3] = 255;
        }
      }
    }
    const resized = areaAverageResize(img, rw, rh);

    // pad/center into gridW x gridH (white background)
    const padded = new Image(gridW, gridH);
    padded.fill(0xffffffff);
    const ox = Math.floor((gridW - rw) / 2);
    const oy = Math.floor((gridH - rh) / 2);
    padded.composite(resized, ox, oy);

    // Read source pixels once, then select an allowed thread set for the chosen
    // shading level. Lower shading levels deliberately get fewer image-derived
    // thread choices, so they produce flatter blocks instead of fine gradients.
    const total = gridW * gridH;
    const sourceRgb = new Uint8Array(total * 3);
    let hasPlainWhite = false;
    for (let y = 0; y < gridH; y++) {
      for (let x = 0; x < gridW; x++) {
        const px = padded.getPixelAt(x + 1, y + 1);
        const offset = (y * gridW + x) * 3;
        const r = (px >>> 24) & 0xff;
        const g = (px >>> 16) & 0xff;
        const b = (px >>> 8) & 0xff;
        sourceRgb[offset] = r;
        sourceRgb[offset + 1] = g;
        sourceRgb[offset + 2] = b;
        if (isPlainWhite(r, g, b, whiteFloor)) hasPlainWhite = true;
      }
    }

    const shadedRgb = smoothRgb(sourceRgb, gridW, gridH, smoothRadius, whiteFloor);

    // Read full-resolution source pixels BEFORE cluster building so that
    // colour discrimination uses the original image rather than the 72×72
    // resized average. At low resolution, similar greens blend together and
    // collapse to one cluster; full-res preserves the distinct lime, liquid,
    // and glass colours. buildClusterColours subsamples internally so the
    // size is handled automatically.
    const srcW = img.width;
    const srcH = img.height;
    const srcPixelRgb = new Uint8Array(srcW * srcH * 3);
    for (let sy = 0; sy < srcH; sy++) {
      for (let sx = 0; sx < srcW; sx++) {
        const px = img.getPixelAt(sx + 1, sy + 1);
        const off = (sy * srcW + sx) * 3;
        srcPixelRgb[off]     = (px >>> 24) & 0xff;
        srcPixelRgb[off + 1] = (px >>> 16) & 0xff;
        srcPixelRgb[off + 2] = (px >>> 8)  & 0xff;
      }
    }
    // Source-pixel census. The engine receives a browser-exported crop, not
    // the user's original file; if that export is downscaled or re-encoded,
    // thin dark strokes blend to mid-grey before any detection runs and no
    // downstream sampling can recover them. Measuring rather than assuming.
    {
      let minSum = 765, darkCount = 0, veryDarkCount = 0, total = 0;
      const darkTally = new Map<string, number>();
      for (let i = 0; i < srcW * srcH; i++) {
        const o = i * 3;
        const s = srcPixelRgb[o] + srcPixelRgb[o + 1] + srcPixelRgb[o + 2];
        total++;
        if (s < minSum) minSum = s;
        if (s < 250) veryDarkCount++;
        if (s < 450) {
          darkCount++;
          const key = `${srcPixelRgb[o] >> 4},${srcPixelRgb[o + 1] >> 4},${srcPixelRgb[o + 2] >> 4}`;
          darkTally.set(key, (darkTally.get(key) ?? 0) + 1);
        }
      }
      const topDark = [...darkTally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)
        .map(([k, n]) => ({ bucket: k, n }));
      const stats = {
        srcW, srcH, total,
        minPixelSum: minSum,
        pixelsUnder250: veryDarkCount,
        pixelsUnder450: darkCount,
        fracUnder250: Math.round((veryDarkCount / total) * 100000) / 100000,
        topDarkBuckets: topDark,
      };
      console.log("sourceStats:", JSON.stringify(stats));
      CHART_DIAG.sourceStats = stats;
    }
    // Moved earlier: only depends on srcPixelRgb, needed before palette
    // derivation now so thin-line pixels (including fine script text, not
    // just the object outline) can be protected from the median denoise
    // below. A median filter's known weakness is erasing features smaller
    // than its window -- exactly what happened to "Diet"'s script strokes
    // when this ran after denoising with no protection.
    const thinLineMap = detectThinLinePixels(srcPixelRgb, srcW, srcH, 50);
    {
      let flagged = 0, flaggedDark = 0;
      for (let i = 0; i < srcW * srcH; i++) {
        if (!thinLineMap[i]) continue;
        flagged++;
        const o = i * 3;
        if (srcPixelRgb[o] + srcPixelRgb[o + 1] + srcPixelRgb[o + 2] < 250) flaggedDark++;
      }
      const tl = { flagged, flaggedDark };
      console.log("thinLineMap:", JSON.stringify(tl));
      CHART_DIAG.sourceStats = { ...(CHART_DIAG.sourceStats as Record<string, unknown>), thinLine: tl };
    }


    // Flat art only: photographs are continuous-tone by definition and their
    // "edge" pixels are real image content, not artifacts.
    // Computed ONCE and shared by both palette-derivation consumers below;
    // every other consumer of srcPixelRgb stays on the unfiltered pixels.
    const denoiseStart = Date.now();
    const paletteSourceRgb = inputType === "photo"
      ? srcPixelRgb
      : medianDenoise(srcPixelRgb, srcW, srcH);
    if (paletteSourceRgb !== srcPixelRgb) {
      console.log("palette median denoise ms:", Date.now() - denoiseStart);
      // Restore ONE colour per connected thin-line component -- its modal
      // raw colour -- rather than every pixel's own raw value. A stroke is
      // one ink colour; per-pixel restore re-injected each stroke's JPEG/
      // anti-aliasing noise into palette derivation, the exact speckle the
      // median denoise exists to remove. Pixels whose raw colour is far
      // from the component's mode (a different-coloured stroke fused into
      // the same component) keep their raw value instead of being repainted.
      {
        const visited = new Uint8Array(thinLineMap.length);
        const stack: number[] = [];
        for (let s = 0; s < thinLineMap.length; s++) {
          if (!thinLineMap[s] || visited[s]) continue;
          const comp: number[] = [];
          visited[s] = 1; stack.length = 0; stack.push(s);
          while (stack.length) {
            const i = stack.pop()!;
            comp.push(i);
            const py = (i / srcW) | 0, px = i % srcW;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (!dx && !dy) continue;
                const ny = py + dy, nx = px + dx;
                if (ny < 0 || ny >= srcH || nx < 0 || nx >= srcW) continue;
                const ni = ny * srcW + nx;
                if (thinLineMap[ni] && !visited[ni]) { visited[ni] = 1; stack.push(ni); }
              }
            }
          }
          const tally = new Map<number, number>();
          for (const i of comp) {
            const off = i * 3;
            const key = (srcPixelRgb[off] << 16) | (srcPixelRgb[off + 1] << 8) | srcPixelRgb[off + 2];
            tally.set(key, (tally.get(key) ?? 0) + 1);
          }
          let modal = 0, best = 0;
          for (const [k, n] of tally) if (n > best) { best = n; modal = k; }
          const mr = (modal >> 16) & 255, mg = (modal >> 8) & 255, mb = modal & 255;
          for (const i of comp) {
            const off = i * 3;
            const d = Math.abs(srcPixelRgb[off] - mr) + Math.abs(srcPixelRgb[off + 1] - mg) + Math.abs(srcPixelRgb[off + 2] - mb);
            if (d > 90) {
              paletteSourceRgb[off] = srcPixelRgb[off];
              paletteSourceRgb[off + 1] = srcPixelRgb[off + 1];
              paletteSourceRgb[off + 2] = srcPixelRgb[off + 2];
            } else {
              paletteSourceRgb[off] = mr;
              paletteSourceRgb[off + 1] = mg;
              paletteSourceRgb[off + 2] = mb;
            }
          }
        }
      }
    }
    const flatMask = inputType === "photo"
      ? null
      : computeFlatRegionMask(paletteSourceRgb, srcW, srcH);
    if (flatMask) {
      let flatCount = 0;
      for (let i = 0; i < flatMask.length; i++) flatCount += flatMask[i];
      console.log("flat-region palette derivation:", JSON.stringify({
        flatPixels: flatCount,
        totalPixels: flatMask.length,
        edgeFraction: Math.round((1 - flatCount / flatMask.length) * 100) / 100,
      }));
    }
    // Flat art: derive the budget from the artwork's own measured colour
    // count instead of a fixed floor, which guarantees overshoot on simple
    // artwork regardless of anything else in the pipeline (measured: a real
    // 5-colour icon was still floored to a minimum of 16 quantiser bins).
    // +2 buffer allows legitimate anti-aliased accent tones some room
    // without inviting the noise a full extra 11 bins invites back in.
    // Flat-art colour budget.
    //
    // The estimate is measured over computeFlatRegionMask so anti-aliasing
    // blends along edges aren't counted as real design colours. That is right
    // for a clean vector-style icon, where the flat regions ARE the design's
    // colour fields. It is badly wrong for textured artwork -- a hand-coloured
    // engraving, a photo of framed fabric -- where the only genuinely flat
    // region is the blank paper margin and every actual colour lives in
    // hatching or weave. Measured on two real uploads: 5 and 9 colours over
    // the flat regions versus 21 and 39 over the whole image, so the quantiser
    // got 7 and 11 bins for artwork needing far more, and spent them all on
    // the dominant neutral mass. The hues were never given a bin to land in.
    //
    // So: if the flat regions are dramatically poorer in colour than the image
    // as a whole, they are a margin/backdrop rather than the design, and the
    // whole-image measurement is the trustworthy one. Capped at 24 so a noisy
    // or heavily anti-aliased source can't run the budget away.
    //
    // And an explicit user request always raises the budget: previously
    // maxColours only capped `allowed` downstream, so asking for more colours
    // could not create the clusters needed to represent them -- the control
    // genuinely could not work on this path.
    let flatArtEstimate = 3;
    if (inputType !== "photo") {
      const flatRegionEstimate = estimateNaturalColourCount(paletteSourceRgb, flatMask!, srcW * srcH);
      const wholeImageEstimate = estimateNaturalColourCount(paletteSourceRgb, null, srcW * srcH);
      flatArtEstimate = wholeImageEstimate > flatRegionEstimate * 2
        ? Math.min(wholeImageEstimate, 24)
        : flatRegionEstimate;
      if (userSetMaxColours) flatArtEstimate = Math.max(flatArtEstimate, maxColours);
      console.log("flat-art colour budget:", JSON.stringify({
        flatRegionEstimate,
        wholeImageEstimate,
        userSetMaxColours,
        maxColours,
        chosen: flatArtEstimate,
      }));
    }
    const clusterCount = inputType === "photo"
      ? Math.max(16, Math.round(effectiveMaxColours * clusterMultiplier))
      : Math.max(3, flatArtEstimate + 2);
    const clusterColoursRaw0 = buildClusterColours(paletteSourceRgb, srcW * srcH, clusterCount, hasPlainWhite, flatMask);
    // Guarantee locally-contrasting details a seat at the table. These are
    // features a person would name when describing the picture (a collar, a
    // ribbon) that are too small to win a population-weighted median-cut box
    // but plainly visible once stitched. Only islands with no existing
    // representative are added, so this cannot inflate the palette on an
    // image whose details are already covered.
    const salientIslands = findSalientColourIslands(paletteSourceRgb, srcW, srcH, gridW, gridH);
    const clusterColoursRaw = [...clusterColoursRaw0];
    for (const isl of salientIslands) {
      const il = rgbToLab(isl.rgb[0], isl.rgb[1], isl.rgb[2]);
      let nearest = Infinity;
      for (const c of clusterColoursRaw) {
        const d = ciede2000(il, rgbToLab(c.rgb[0], c.rgb[1], c.rgb[2]));
        if (d < nearest) nearest = d;
      }
      if (nearest >= 12) clusterColoursRaw.push({ rgb: isl.rgb, population: isl.stitches });
    }
    if (salientIslands.length) {
      console.log("salient colour islands:", JSON.stringify(
        salientIslands.slice(0, 8).map((i) => ({ rgb: i.rgb, stitches: i.stitches })),
      ));
    }

    // Thin line pixels (computed above) are weighted in the majority vote

    const THIN_LINE_VOTE_WEIGHT = 6; // thin line pixels count 6x in majority vote
    // Detect line segments as geometric objects for post-vote stamping
    // Structural thin-line detection applies to generated flat art only:
    // photographs have no glazing bars / frames / pith lines to detect, and
    // running the detector on photographic gradients produces false-positive
    // segments (technical plan §5.3).
    const lineSegments = inputType === "photo"
      ? []
      : detectLineSegments(srcPixelRgb, srcW, srcH, thinLineMap, gridW, gridH, rw, rh, ox, oy);
    if (inputType === "photo") console.log("photo mode: structural detection disabled");
    console.log("lineSegments detected:", lineSegments.length, "total output cells:", lineSegments.reduce((s, seg) => s + seg.outputCells.size, 0));

    // Cluster segment colours together so visually-identical structural lines
    // (multiple glazing bars, multiple window frames) all resolve to ONE
    // shared thread rather than each independently picking its own nearest
    // match and landing on two near-identical but different Appletons shades.
    // Tolerance picked to merge anti-aliasing variance within the same
    // physical line colour while keeping genuinely different colours (navy
    // outline vs cream glazing bar) separate.
    const SEGMENT_COLOUR_CLUSTER_DIST_SQ = 400; // ~20 Lab units
    // Membership is tested against the cluster's IMMUTABLE SEED, never its
    // running mean, and additionally capped on lightness difference.
    //
    // The original tested against a mean that was mutated on every match,
    // with a first-match break. That chains: a black stroke matches a mid
    // grey within tolerance, the mean moves lighter, which brings a lighter
    // stroke into range, which moves the mean again -- the cluster walks up
    // the lightness axis and ends up pale, dragging every black stroke with
    // it. Measured live: all 324 segments detected from black handwriting
    // shared ONE cluster whose representative colour was pale putty grey
    // #D9D3C8 (pixSum 584 of 765). That is why no black was ever stamped,
    // and why grey spread across the whole chart -- the stamper was doing
    // its job correctly with a colour that existed nowhere in the artwork.
    //
    // Seed-anchoring keeps the original intent intact (several glazing bars
    // of the SAME physical colour still collapse to one thread, because they
    // all sit within tolerance of the first one seen) while making
    // transitive drift impossible. The lightness cap is a second, independent
    // guard: ink of markedly different darkness is never the same line
    // colour, whatever the Lab distance says.
    const SEGMENT_COLOUR_CLUSTER_MAX_DL = 12;
    const SEGMENT_COLOUR_CLUSTER_MAX_DHUE = 30; // degrees, coloured strokes only
    type SegColourCluster = { seedLab: [number, number, number]; lab: [number, number, number]; rgb: [number, number, number]; count: number };
    const segColourClusters: SegColourCluster[] = [];
    for (const seg of lineSegments) {
      const segLab = rgbToLab(seg.colour[0], seg.colour[1], seg.colour[2]);
      let matched: SegColourCluster | null = null;
      let bestD = Infinity;
      for (const cluster of segColourClusters) {
        const d = labDistSq(segLab, cluster.seedLab);
        if (d > SEGMENT_COLOUR_CLUSTER_DIST_SQ) continue;
        // Grey ink must not share a cluster (and so a thread) with a coloured
        // stroke: that is how handwriting came out in the flowers' mauve.
        if ((Math.hypot(segLab[1], segLab[2]) < NEUTRAL_SOURCE_CHROMA) !==
          (Math.hypot(cluster.seedLab[1], cluster.seedLab[2]) < NEUTRAL_SOURCE_CHROMA)) continue;
        if (Math.abs(segLab[0] - cluster.seedLab[0]) > SEGMENT_COLOUR_CLUSTER_MAX_DL) continue;
        // Two coloured strokes of clearly different hue are different inks
        // even when both are muted: a brown collar outline joined a green
        // oval's cluster and was stitched green.
        if (Math.hypot(segLab[1], segLab[2]) >= NEUTRAL_SOURCE_CHROMA) {
          const hA = Math.atan2(segLab[2], segLab[1]), hB = Math.atan2(cluster.seedLab[2], cluster.seedLab[1]);
          let dh = Math.abs(hA - hB) * 180 / Math.PI;
          if (dh > 180) dh = 360 - dh;
          if (dh > SEGMENT_COLOUR_CLUSTER_MAX_DHUE) continue;
        }
        // Nearest matching seed, not merely the first -- with a fixed seed
        // the first match is an arbitrary function of segment ordering.
        if (d < bestD) { bestD = d; matched = cluster; }
      }
      if (matched) {
        const n = matched.count + 1;
        matched.rgb = [
          Math.round((matched.rgb[0] * matched.count + seg.colour[0]) / n),
          Math.round((matched.rgb[1] * matched.count + seg.colour[1]) / n),
          Math.round((matched.rgb[2] * matched.count + seg.colour[2]) / n),
        ];
        matched.lab = rgbToLab(matched.rgb[0], matched.rgb[1], matched.rgb[2]);
        matched.count = n;
        (seg as any).clusterRef = matched;
      } else {
        const newCluster: SegColourCluster = { seedLab: segLab, lab: segLab, rgb: [...seg.colour], count: 1 };
        segColourClusters.push(newCluster);
        (seg as any).clusterRef = newCluster;
      }
    }
    console.log("segColourClusters:", segColourClusters.map(c => ({ rgb: c.rgb, count: c.count })));
    CHART_DIAG.segColourClusters = segColourClusters.map(c => ({ rgb: c.rgb, count: c.count, pixSum: c.rgb[0] + c.rgb[1] + c.rgb[2] }));
    console.log("rawClusters", clusterColoursRaw.map(c => ({ rgb: c.rgb, population: c.population })));
    const rawClusterSpatialStats = computeRawClusterSpatialStats(shadedRgb, gridW, gridH, clusterColoursRaw);
    console.log("rawClusterSpatialStats", clusterColoursRaw.map((c, i) => ({
      rgb: c.rgb,
      population: c.population,
      largestComponent: rawClusterSpatialStats[i].largestComponent,
      componentCount: rawClusterSpatialStats[i].componentCount,
    })));
    const clusterColoursMerged = mergeSimilarClusters(clusterColoursRaw, mergeThreshold, rawClusterSpatialStats);
    const clusterColoursCeil = enforceColourCeiling(clusterColoursMerged, ceiling);
    const topSurvivors = [...clusterColoursCeil].sort((a, b) => b.population - a.population).slice(0, 3)
      .map(c => ({ rgb: c.rgb, population: c.population }));
    console.log("mergeSimilarClusters", { shading: validShading, mergeThreshold, ceiling, postCluster: clusterColoursRaw.length, postThreshold: clusterColoursMerged.length, postCeiling: clusterColoursCeil.length, topSurvivors });
    console.log("postCeilingClusters", clusterColoursCeil.map(c => ({ rgb: c.rgb, population: c.population })));
    // Sort by population descending so dominant colours claim their
    // best-match thread first. Without this, a minor cluster could take
    // the ideal thread for the dominant colour, pushing it onto a poor match.
    // Sort clusters by population descending so dominant colours get first
    // pick of threads (unchanged from before).
    const sortedClusters = [...clusterColoursCeil].sort((a, b) => b.population - a.population);
    const clusterColours: Rgb[] = sortedClusters.map(c => c.rgb);
    const allowed = new Set<number>();
    if (hasPlainWhite) allowed.add(nearestPaletteIndex([255, 255, 255], palRgb));

    // Build cluster→thread mapping EXPLICITLY so pixel assignment can
    // use it. Clusters below MIN_CLUSTER_POP don't get their own distinct
    // thread — they map to nearest existing thread so their pixels blend
    // into the closest dominant colour rather than creating isolated noise
    // stitches of an otherwise-unused colour (F, G etc.).
    const MIN_CLUSTER_POP = 150;
    // Audit A4. MIN_CLUSTER_POP exists to stop NOISE creating isolated
    // stitches of an otherwise-unused thread. Noise is by definition
    // perceptually CLOSE to its surroundings (compression ringing around a
    // real colour); a genuine accent is perceptually DISTANT from everything
    // else. So a small cluster survives if it is far from every thread
    // already claimed -- the same reasoning that already exempts near-white
    // pith/salt, generalised beyond white. ACCENT_FLOOR still rejects literal
    // specks, so this cannot resurrect single-pixel noise.
    const ACCENT_MIN_DE = 25;
    const ACCENT_FLOOR = 24;
    const clusterDesignatedThreads: number[] = sortedClusters.map(cluster => {
      // Near-white clusters (salt rim, pith lines) are always small-population
      // by nature — they're thin detail features. Always give them a distinct
      // thread regardless of population so salt and pith survive into the palette.
      const isNearWhiteCluster = (cluster.rgb[0] + cluster.rgb[1] + cluster.rgb[2]) > 680;
      let isDistinctAccent = false;
      if (!isNearWhiteCluster && cluster.population >= ACCENT_FLOOR && cluster.population < MIN_CLUSTER_POP) {
        const cLab = rgbToLab(cluster.rgb[0], cluster.rgb[1], cluster.rgb[2]);
        let nearest = Infinity;
        for (const t of allowed) {
          const [tr, tg, tb] = palRgb[t];
          const d = ciede2000(cLab, rgbToLab(tr, tg, tb));
          if (d < nearest) nearest = d;
        }
        isDistinctAccent = nearest >= ACCENT_MIN_DE;
        if (isDistinctAccent) {
          console.log("accent survival:", JSON.stringify({
            rgb: cluster.rgb, population: cluster.population,
            nearestAllowedDE: Math.round(nearest * 100) / 100,
          }));
        }
      }
      if (
        (cluster.population < MIN_CLUSTER_POP && !isNearWhiteCluster && !isDistinctAccent && !cluster.protected) ||
        (allowed.size >= effectiveMaxColours && !cluster.protected)
      ) {
        return nearestPaletteIndex(cluster.rgb, palRgb);
      }
      // Prefer a thread no earlier cluster claimed, but NEVER at the cost of a
      // materially worse colour match. The unconditional exclude-set forced
      // same-family clusters (a green background, a sepia engraving's many
      // creams) progressively further from their true colour, across the
      // neutral axis into greys and blacks -- measured: a green cluster driven
      // from its correct green thread (dE00 8.51) onto a near-black (dE00
      // 15.97) purely because an earlier green had taken it. If two clusters
      // genuinely ARE the same colour, resolving both to the same thread is
      // the CORRECT answer; the near-duplicate merge passes below then collapse
      // them properly instead of inventing false variety here.
      // Family by hue, shade by lightness, distinctness within the family only.
      const thread = pickThreadInFamily(cluster.rgb, palette, palRgb, allowed);
      allowed.add(thread);
      return thread;
    });
    // Real hex of whichever thread(s) a reserved (vivid/dark-neutral)
    // cluster resolved to, captured now while cluster/thread lineage is
    // still directly available. Matched by VALUE against outPalette further
    // down rather than by index, because index positions do not survive the
    // remap/compaction the later merge passes perform.
    const protectedThreadHexes = new Set<string>();
    // Same set as palette INDICES. Needed because the output palette is built
    // from the usage map, which cannot see a thread that has zero cells yet.
    const protectedThreadIdx = new Set<number>();
    sortedClusters.forEach((cluster, i) => {
      if (cluster.protected) {
        protectedThreadHexes.add(palette[clusterDesignatedThreads[i]].hex);
        protectedThreadIdx.add(clusterDesignatedThreads[i]);
      }
    });
    console.log("protected clusters:", JSON.stringify(
      sortedClusters.map((c, i) => ({ rgb: c.rgb, pop: c.population, prot: !!c.protected, thread: palette[clusterDesignatedThreads[i]].hex }))
        .filter(x => x.prot)
    ));
    CHART_DIAG.protectedThreads = sortedClusters
      .map((c, i) => ({ rgb: c.rgb, pop: c.population, prot: !!c.protected, thread: palette[clusterDesignatedThreads[i]].hex }))
      .filter((x) => x.prot);
    // Cluster centroids for nearest-centroid lookup during pixel assignment.
    const clusterCentroidsRgb: Rgb[] = clusterColours;
    if (!allowed.size) allowed.add(nearestPaletteIndex([255, 255, 255], palRgb));
    const allowedIndexes = [...allowed];
    const allowedRgb = allowedIndexes.map((i) => palRgb[i]);

    // Map every output grid cell to a thread colour using majority-vote from
    // the full-resolution source image. For each cell, every source pixel in
    // the corresponding area votes for the nearest allowed thread; the thread
    // with the most votes wins. This produces clean solid fills and smooth
    // staircase outlines: a dark green glass wall covering 70% of a box
    // always wins cleanly, with no blending or ambiguity at boundaries.
    const idxArr = new Uint16Array(total);
    const usage = new Map<number, number>();
    const bgThreadIdx = allowedIndexes[nearestRgbIndex([255, 255, 255], allowedRgb)];
    const cellWhitePct = new Float32Array(total);
    const cellAllVotes = new Array<Map<number,number>>(gridW * gridH);

    // BFS flood fill from the source image border: marks every near-white
    // source pixel that is reachable from the image edge via white-only
    // neighbours as "canvas background". Interior white pixels (salt beads,
    // pith lines) are enclosed by dark pixels and are NOT reachable — so
    // they are correctly identified as genuine feature white without any
    // heuristic threshold on pixSum or cell context.
    const isCanvasBg = new Uint8Array(srcW * srcH);
    {
      const ffVis = new Uint8Array(srcW * srcH);
      const ffQ: number[] = [];
      for (let sy = 0; sy < srcH; sy++) {
        for (let sx = 0; sx < srcW; sx++) {
          if (sy > 0 && sy < srcH - 1 && sx > 0 && sx < srcW - 1) continue;
          const soff = (sy * srcW + sx) * 3;
          if (srcPixelRgb[soff] + srcPixelRgb[soff + 1] + srcPixelRgb[soff + 2] > 600) {
            const idx = sy * srcW + sx;
            if (!ffVis[idx]) { ffVis[idx] = 1; ffQ.push(idx); }
          }
        }
      }
      let qi = 0;
      while (qi < ffQ.length) {
        const pos = ffQ[qi++];
        isCanvasBg[pos] = 1;
        const fy = (pos / srcW) | 0, fx = pos % srcW;
        for (const [dy, dx] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
          const ny = fy + dy, nx = fx + dx;
          if (ny < 0 || ny >= srcH || nx < 0 || nx >= srcW) continue;
          const npos = ny * srcW + nx;
          if (ffVis[npos]) continue;
          const noff = npos * 3;
          if (srcPixelRgb[noff] + srcPixelRgb[noff + 1] + srcPixelRgb[noff + 2] > 600) {
            ffVis[npos] = 1; ffQ.push(npos);
          }
        }
      }
    }
    // Mirror-symmetric sampling boundaries (audit A2c). Built once, then
    // forced to satisfy b[n-k] === len - b[k] exactly, so cell k and its
    // mirror partner always sample mirror-image pixel windows. Monotonic
    // and exactly covering by construction. The only residual asymmetry is
    // the centre pair when the cell count is even and the source dimension
    // is odd -- an odd pixel cannot be split between two cells, so that one
    // is geometric, not algorithmic.
    const symmetricBounds = (cells: number, len: number): Int32Array => {
      const b = new Int32Array(cells + 1);
      for (let k = 0; k <= cells; k++) b[k] = Math.floor((k * len) / cells);
      for (let k = 0; k <= cells; k++) if (k < cells - k) b[cells - k] = len - b[k];
      return b;
    };
    // Black writing and its soft edges must never be stitched in a colour, so
    // a neutral source pixel may only vote for a neutral thread when the
    // palette has one.
    const neutralClusters: number[] = [];
    clusterDesignatedThreads.forEach((t, i) => {
      const l = rgbToLab(palRgb[t][0], palRgb[t][1], palRgb[t][2]);
      if (Math.hypot(l[1], l[2]) < NEUTRAL_THREAD_CHROMA) neutralClusters.push(i);
    });
    const neutralCentroids = neutralClusters.map((i) => clusterCentroidsRgb[i]);
    const voteCache = new Map<number, number>();
    const clusterForPixel = (r: number, g: number, b: number): number => {
      const key = (r << 16) | (g << 8) | b;
      const hit = voteCache.get(key);
      if (hit !== undefined) return hit;
      const l = rgbToLab(r, g, b);
      let ci = nearestRgbIndex([r, g, b] as Rgb, clusterCentroidsRgb);
      if (neutralClusters.length && Math.hypot(l[1], l[2]) < NEUTRAL_SOURCE_CHROMA) {
        const neutral = neutralClusters[nearestRgbIndex([r, g, b] as Rgb, neutralCentroids)];
        // Without this, a grey dog on a palette whose only neutral thread is
        // the near-white background is stitched as background and vanishes.
        const [tr, tg, tb] = palRgb[clusterDesignatedThreads[neutral]];
        if (Math.abs(rgbToLab(tr, tg, tb)[0] - l[0]) <= NEUTRAL_MAX_LIGHTNESS_GAP) ci = neutral;
      }
      voteCache.set(key, ci);
      return ci;
    };
    const colBound = symmetricBounds(rw, srcW);
    const rowBound = symmetricBounds(rh, srcH);
    for (let gy = 0; gy < gridH; gy++) {
      for (let gx = 0; gx < gridW; gx++) {
        const outputIdx = gy * gridW + gx;
        // Padding area (outside the centred source image) — assign to background.
        if (gx < ox || gx >= ox + rw || gy < oy || gy >= oy + rh) {
          idxArr[outputIdx] = bgThreadIdx;
          usage.set(bgThreadIdx, (usage.get(bgThreadIdx) ?? 0) + 1);
          continue;
        }
        // Source image region corresponding to this output cell, read from
        // the mirror-symmetric boundary tables built above. The old inline
        // floor-partition gave a cell and its mirror partner windows one
        // pixel out of step (audit A2c: measured EVERY cell mismatched in
        // 9 of 10 realistic grid/source combinations).
        const sx0 = colBound[gx - ox];
        const sx1 = Math.max(sx0 + 1, colBound[gx - ox + 1]);
        const sy0 = rowBound[gy - oy];
        const sy1 = Math.max(sy0 + 1, rowBound[gy - oy + 1]);
        // Single pass over source pixels: tally thread votes, count white
        // pixels (for salt/pith overlay) and dark pixels (for outline
        // boundary preservation), all in one loop for efficiency.
        const tally = new Map<number, number>();
        const darkTally = new Map<number, number>();
        let interiorWhite = 0, offWhite = 0, darkPixels = 0, totalPixels = 0;
        for (let sy = sy0; sy < Math.min(sy1, srcH); sy++) {
          for (let sx = sx0; sx < Math.min(sx1, srcW); sx++) {
            const off = (sy * srcW + sx) * 3;
            const sr = srcPixelRgb[off], sg = srcPixelRgb[off + 1], sb = srcPixelRgb[off + 2];
            // Map source pixel → nearest CLUSTER CENTROID → that cluster's
            // designated thread. This guarantees darker-liquid pixels vote
            // for the darker-liquid thread (not the dominant liquid thread),
            // so minority shades survive into the final palette.
            let voteThread: number;
            if (isPlainWhite(sr, sg, sb, whiteFloor)) {
              voteThread = bgThreadIdx;
            } else {
              voteThread = clusterDesignatedThreads[clusterForPixel(sr, sg, sb)];
            }
            const srcPixIdx = sy * srcW + sx;
            const voteWeight = thinLineMap[srcPixIdx] === 1 ? THIN_LINE_VOTE_WEIGHT : 1;
            tally.set(voteThread, (tally.get(voteThread) ?? 0) + voteWeight);
            const pixSum = sr + sg + sb;
            // interiorWhite: enclosed by dark pixels — not reachable from
            // border by BFS. Catches pith lines reliably.
            // offWhite: slightly off-white (not pure #FFFFFF) — catches
            // salt beads when the generator renders them as cream/off-white
            // rather than pure white. Used as fallback when interior is 0.
            const srcPos = srcPixIdx;
            if (pixSum > 680 && !isCanvasBg[srcPos]) interiorWhite += voteWeight;
            if (pixSum > 680 && pixSum < 756) offWhite += voteWeight;
            // Dark pixel: dark design colour — glass wall, stem, lime rind
            // (sum < 350 catches dark green [10,100,54]=164 and lime rind
            // [102,154,54]=310 without catching olive liquid [193,214,101]=508)
            if (pixSum < 350) {
              darkPixels += voteWeight;
              darkTally.set(voteThread, (darkTally.get(voteThread) ?? 0) + voteWeight);
            }
            totalPixels += voteWeight;
          }
        }

        // Majority vote.
        let bestThread = bgThreadIdx, bestN = 0;
        for (const [thread, count] of tally) {
          if (count > bestN) { bestN = count; bestThread = thread; }
        }
        cellAllVotes[outputIdx] = new Map(tally);

        // Dark-outline boundary preservation: if majority voted for background
        // but ≥8% of source pixels are dark design colours (glass wall pixels
        // or lime rind pixels at the curved boundary), override to the most
        // common dark thread. This closes gaps in outlines at curved edges
        // where the glass wall only covers ~10-30% of the boundary cell.
        // Track when this fires — white pixels in these cells are canvas
        // Dark-outline boundary preservation: majority background but ≥5%
        // dark pixels → override to the most common dark thread.
        if (bestThread === bgThreadIdx && totalPixels > 0 && darkPixels / totalPixels >= 0.05) {
          let darkBest = bgThreadIdx, darkBestN = 0;
          for (const [thread, count] of darkTally) {
            if (count > darkBestN) { darkBestN = count; darkBest = thread; }
          }
          if (darkBest !== bgThreadIdx) bestThread = darkBest;
        }

        // White-feature overlay (first pass — dark-majority cells only).
        // whitePixels now counts only interior white (salt beads, pith lines)
        // as determined by the pre-computed BFS flood fill — canvas background
        // pixels are excluded regardless of whether this is a boundary cell.
        {
          const [mt_r, mt_g, mt_b] = palRgb[bestThread];
          const effectiveWhite = Math.max(interiorWhite, offWhite);
          if (!isPlainWhite(mt_r, mt_g, mt_b, 220) && (mt_r + mt_g + mt_b) < 350 && totalPixels > 0 && effectiveWhite / totalPixels >= 0.22) {
            const nearWhite: Rgb = [235, 237, 235];
            let nwThread = bgThreadIdx;
            {
              let _bestD = Infinity;
              const _target = rgbToLab(235, 237, 235);
              for (let _i = 0; _i < allowedIndexes.length; _i++) {
                if (allowedIndexes[_i] === bgThreadIdx) continue;
                const _d = labDistSq(rgbToLab(allowedRgb[_i][0], allowedRgb[_i][1], allowedRgb[_i][2]), _target);
                if (_d < _bestD) { _bestD = _d; nwThread = allowedIndexes[_i]; }
              }
            }
            const [nw_r, nw_g, nw_b] = palRgb[nwThread];
            if (rgbToLab(nw_r, nw_g, nw_b)[0] >= 85) bestThread = nwThread;
          }
        }

        // Cache white fraction for second-pass pith detection.
        cellWhitePct[outputIdx] = totalPixels > 0 ? Math.max(interiorWhite, offWhite) / totalPixels : 0;

        idxArr[outputIdx] = bestThread;
        usage.set(bestThread, (usage.get(bestThread) ?? 0) + 1);
      }
    }




    // A reserved (dark-neutral / vivid) cluster's thread must reach the output
    // palette EVEN AT ZERO USAGE. At coarse mesh a sub-stitch black stroke
    // averages to mid-grey in every cell, so nothing votes for the black
    // thread -- but the line-segment stamper further down is precisely what
    // puts those stitches back, and it can only map to a thread that survived
    // into outPalette. Dropping it here made that stamper inert: it looked up
    // its thread, found it missing from oldToNew, and skipped every black
    // segment. Measured on a real 126x126 chart: Charcoal #2F3136 was
    // correctly chosen for the reserved cluster, held 0 cells, was dropped
    // here, and the finished chart contained no black at all.
    for (const t of protectedThreadIdx) if (!usage.has(t)) usage.set(t, 0);
    // Reduce to <= effectiveMaxColours by remapping rarest -> nearest of kept
    let kept = [...usage.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
    if (kept.length > effectiveMaxColours) {
      const keep = new Set(kept.slice(0, effectiveMaxColours));
      // Zero-usage protected threads sort last and would be cut by the slice.
      for (const t of protectedThreadIdx) keep.add(t);

      const palLabs = getLabs(palRgb);
      const remap = new Map<number, number>();
      for (const old of kept) {
        if (keep.has(old)) { remap.set(old, old); continue; }
        let best = -1, bestD = Infinity;
        for (const k of keep) {
          const d = labDistSq(palLabs[old], palLabs[k]);
          if (d < bestD) { bestD = d; best = k; }
        }
        remap.set(old, best);
      }
      usage.clear();
      for (let i = 0; i < total; i++) {
        const nv = remap.get(idxArr[i])!;
        idxArr[i] = nv;
        usage.set(nv, (usage.get(nv) ?? 0) + 1);
      }
      // usage was just rebuilt from cells, which drops zero-usage protected
      // threads again -- re-assert them for the same reason as above.
      for (const t of protectedThreadIdx) if (!usage.has(t)) usage.set(t, 0);
      kept = [...usage.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
    }

    // Build output palette (only used colours)
    const oldToNew = new Map<number, number>();
    const outPalette = kept.map((oldIdx, newIdx) => {
      oldToNew.set(oldIdx, newIdx);
      const p = palette[oldIdx];
      return { id: p.id, name: p.n, family: p.f, hex: p.hex };
    });
    console.log(
      "chart palette: effectiveMaxColours=", effectiveMaxColours,
      "clusterCount=", clusterCount,
      "palette=", outPalette.map((p) => `${p.id}:${p.hex}`).join(","),
    );
    const outUsage: Record<string, number> = {};
    for (const [oldIdx, count] of usage) {
      outUsage[String(oldToNew.get(oldIdx))] = count;
    }
    const outlineProtectedIndices = findOutlineProtectedIndices(outPalette, outUsage, total);
    if (outlineProtectedIndices.size) {
      console.log("outlineProtectedIndices", [...outlineProtectedIndices].map((i) => ({
        index: i,
        id: outPalette[i].id,
        hex: outPalette[i].hex,
        population: outUsage[String(i)],
      })));
    }
    // Outline protection is computed against the palette as it stands NOW,
    // but the three compaction passes below (two merges and a cull) each
    // COMPACT the palette afterward, shifting every index above an absorbed
    // entry. Without remapping, outlineProtectedIndices ends up pointing at
    // different colours (or past the end of the palette) by the time
    // despeckleGrid/cleanConfetti consume it -- protecting whatever now sits
    // at those slots and leaving the real outlines unprotected. Each pass
    // returns an oldToSurvivor map for exactly this; apply it after each one.
    const remapProtected = (set: Set<number>, oldToSurvivor: number[]) => {
      const next = new Set<number>();
      for (const i of set) {
        const m = oldToSurvivor[i];
        if (m !== undefined && m >= 0) next.add(m);
      }
      set.clear();
      for (const v of next) set.add(v);
    };
    // symbols by new index
    const symMap: Record<string, string> = {};
    outPalette.forEach((_, i) => { symMap[String(i)] = SYMBOLS[i % SYMBOLS.length]; });

    // sections grouped by family
    const sectionMap = new Map<string, number[]>();
    outPalette.forEach((p, i) => {
      const list = sectionMap.get(p.family) ?? [];
      list.push(i);
      sectionMap.set(p.family, list);
    });
    const sections = [...sectionMap.entries()].map(([name, paletteIndexes]) => ({
      name,
      paletteIndexes,
    }));

    // remap idxArr to new indices and RLE encode
    const remapped = new Uint16Array(total);
    for (let i = 0; i < total; i++) remapped[i] = oldToNew.get(idxArr[i])!;

    // Near-duplicate palette merge pre-pass.
    // Collapses palette entries that are numerically near-identical AND
    // hold a trivially-small minority share of their pair (quantization
    // noise like the 43-cell #46423D speckle across the 1238-cell #32363D
    // roof, or the 2-cell #D35C52 stray inside the 2032-cell #C93C2F
    // facade). Runs BEFORE structural passes so frame/divider detection
    // sees a clean palette, and BEFORE the pith overlay so nwCandThread
    // resolution runs against the collapsed palette. Sits at the correct
    // pipeline layer: the outPalette entries here are already the picked
    // DMC/Appletons threads, so merging near-duplicates fuses the small
    // number of redundant thread picks made by quantization rather than
    // altering thread-matching itself. See palette-merge.ts for calibration.
    {
      // Near-white consolidation, FIRST, before the general merge below.
      // The bgProtected set below deliberately protects every near-white
      // entry from merging so a structural near-white (window frame,
      // glazing bar) can never be absorbed into the background thread
      // (28.2). That protection is correct against NON-white colours, but
      // it also blocks two near-whites from merging with EACH OTHER --
      // which is how a palette spends three slots on one perceptual colour.
      // Measured on a real upload: #FCFCFC / #EBEBE9 / #EBE5DF, mutually
      // dE00 3.26 / 3.70 / 5.86 -- at or barely above the 2.3 JND, i.e.
      // threads a stitcher cannot tell apart -- took 3 of 9 slots while
      // genuine black ink got none, and speckled pale areas with off-white
      // confetti instead of reading as one clean colour.
      //
      // Ceiling 5.0 is deliberately well below the house fixture's 9.03
      // white/cream pair (a real distinction that must survive) -- a 1.8x
      // margin. Inverting the protection set restricts this pass to
      // white-vs-white pairs only; no non-white entry is a candidate.
      {
        // Candidates for this pass: near-white entries ONLY, and never the
        // background thread itself. Excluding only non-whites (as this first
        // shipped) let a structural near-white -- the white radish tips -- be
        // absorbed into the canvas background, which both erases the detail
        // and makes it impossible to recolour the background without the
        // tips moving with it. Two NON-background near-whites may still merge
        // with each other, which is all the original defect required.
        const nonWhite = new Set<number>();
        let bgIdx = -1, bgBright = -1;
        for (let i = 0; i < outPalette.length; i++) {
          const [r, g, b] = hexToRgb(outPalette[i].hex);
          if (!isPlainWhite(r, g, b, 230)) { nonWhite.add(i); continue; }
          const bright = r + g + b;
          if (bright > bgBright) { bgBright = bright; bgIdx = i; }
        }
        if (bgIdx >= 0) nonWhite.add(bgIdx);
        const whiteMerge = mergeNearDuplicatePaletteEntries(
          remapped, outPalette, outUsage, symMap, sections, oldToNew,
          { protectedIndices: nonWhite, deCeiling: 5.0, ignoreMinorityShare: true },
        );
        remapProtected(outlineProtectedIndices, whiteMerge.oldToSurvivor);
        if (whiteMerge.merged) {
          console.log("near-white consolidation:", JSON.stringify({
            merges: whiteMerge.merges.map((m) => ({ dE: Math.round(m.dE * 100) / 100 })),
            palettePost: outPalette.map((p, i) => `${p.hex}(${outUsage[String(i)] ?? 0})`),
          }));
        }
      }

      // Protect the background (plain-white) thread from absorbing structural
      // near-white colours: background population is canvas area, not paint
      // coverage, so structural whites always look like a trivial minority.
      const bgProtected = new Set<number>();
      for (let i = 0; i < outPalette.length; i++) {
        const [r, g, b] = hexToRgb(outPalette[i].hex);
        if (isPlainWhite(r, g, b, 230) || protectedThreadHexes.has(outPalette[i].hex)) bgProtected.add(i);
      }
      const mergeReport = mergeNearDuplicatePaletteEntries(
        remapped, outPalette, outUsage, symMap, sections, oldToNew,
        { protectedIndices: bgProtected },
      );
      remapProtected(outlineProtectedIndices, mergeReport.oldToSurvivor);
      // Flat art only. Median-cut splits single design colours into several
      // near-identical entries when the budget exceeds the artwork's real
      // colour count -- both halves keep substantial population, so the
      // first pass's minority-share gate cannot catch them. Tight 7.0
      // ceiling: must stay below the house fixture's 9.03 white/cream pair,
      // which is a genuine distinction and must survive.
      if (inputType !== "photo") {
        // Recompute protection against the POST-first-pass palette: indices
        // shifted when entries were absorbed and compacted.
        const bgProtected2 = new Set<number>();
        for (let i = 0; i < outPalette.length; i++) {
          const [r, g, b] = hexToRgb(outPalette[i].hex);
          if (isPlainWhite(r, g, b, 230) || protectedThreadHexes.has(outPalette[i].hex)) bgProtected2.add(i);
        }
        const splitMerge = mergeNearDuplicatePaletteEntries(
          remapped, outPalette, outUsage, symMap, sections, oldToNew,
          {
            protectedIndices: bgProtected2, deCeiling: 7.0, ignoreMinorityShare: true,
            // Audit A3: without population gating, this pass merged ANY two
            // design colours within dE 7. Require spatial interleaving too,
            // so a median-cut split (speckled together) still merges but two
            // genuinely different close colours in separate regions do not.
            spatialGate: { gridW, gridH, minInterleave: 0.35 },
          },
        );
        remapProtected(outlineProtectedIndices, splitMerge.oldToSurvivor);
        console.log("flat-art split-colour merge:", JSON.stringify({
          merged: splitMerge.merged,
          merges: splitMerge.merges.map((m) => ({
            survivorHex: outPalette[splitMerge.oldToSurvivor[m.survivor]]?.hex ?? "(gone)",
            dE: Math.round(m.dE * 100) / 100,
            minFrac: Math.round(m.minFrac * 10000) / 10000,
          })),
          palettePost: outPalette.map((p, i) => `${p.id}:${p.hex}(${outUsage[String(i)] ?? 0})`),
        }));
      }

      if (mergeReport.merged) {
        console.log("palette-merge:", JSON.stringify({
          merges: mergeReport.merges.map((m) => ({
            absorbedHex: outPalette[mergeReport.oldToSurvivor[m.absorbed]]?.hex ?? "(gone)",
            survivorHex: outPalette[mergeReport.oldToSurvivor[m.survivor]]?.hex ?? "(gone)",
            dE: Math.round(m.dE * 100) / 100,
            minFrac: Math.round(m.minFrac * 10000) / 10000,
          })),
          palettePost: outPalette.map((p) => `${p.id}:${p.hex}(${outUsage[String(outPalette.indexOf(p))] ?? 0})`),
        }));
      }

      // Unstitchable-remnant cull. A colour used for a handful of stitches is
      // noise, not design -- it adds a thread to the shopping list that nobody
      // would buy. Distance-gated merges cannot remove these (a stray brown is
      // colour-distant from everything), so this is deliberately distance-blind
      // and usage-gated instead. Runs last, after the near-duplicate passes.
      {
        const totalStitches = Object.values(outUsage).reduce((a, b) => a + b, 0);
        const REMNANT_FLOOR = Math.max(10, Math.round(totalStitches * 0.0008));
        // Recompute protection against the CURRENT palette: indices shifted
        // when earlier passes absorbed and compacted entries.
        const bgProtected3 = new Set<number>();
        for (let i = 0; i < outPalette.length; i++) {
          const [r, g, b] = hexToRgb(outPalette[i].hex);
          if (isPlainWhite(r, g, b, 230) || protectedThreadHexes.has(outPalette[i].hex)) bgProtected3.add(i);
        }
        const cullReport = cullTinyEntries(
          remapped, outPalette, outUsage, symMap, sections, oldToNew,
          REMNANT_FLOOR, { protectedIndices: bgProtected3 },
        );
        remapProtected(outlineProtectedIndices, cullReport.oldToSurvivor);
        if (cullReport.culled) {
          console.log("remnant cull:", JSON.stringify({
            floor: REMNANT_FLOOR,
            culls: cullReport.culls.map((c) => ({
              usage: c.usage,
              dE: Math.round(c.dE * 100) / 100,
              survivorHex: outPalette[cullReport.oldToSurvivor[c.survivor]]?.hex ?? "(gone)",
            })),
            palettePost: outPalette.map((p, i) => `${p.id}:${p.hex}(${outUsage[String(i)] ?? 0})`),
          }));
        }
      }
    }


    // Second-pass pith overlay with cascade (runs on remapped, new palette indices).
    // Initial pass: light-majority cells with ≥1 dark 8-neighbour AND ≥12% interior/
    // off-white source pixels → pith. Cascade passes (up to 4): light cells adjacent
    // to already-marked pith with ≥8% white content → also pith, extending pith lines
    // inward toward the lime centre.
    let nwCandThreadOld: number | undefined;
    {
      const nwCandRgb: Rgb = [235, 237, 235];
      // Find nearest light thread to use for pith/salt, explicitly excluding
      // the background thread so we don't write "invisible" white-on-white stitches.
      const bgNewIdx = oldToNew.get(bgThreadIdx) ?? 0;
      let nwCandIdx = -1;
      let nwCandBestD = Infinity;
      const nwCandTarget = rgbToLab(235, 237, 235);
      for (let _i = 0; _i < allowedIndexes.length; _i++) {
        if (allowedIndexes[_i] === bgThreadIdx) continue; // skip background
        const d = labDistSq(rgbToLab(allowedRgb[_i][0], allowedRgb[_i][1], allowedRgb[_i][2]), nwCandTarget);
        if (d < nwCandBestD) { nwCandBestD = d; nwCandIdx = _i; }
      }
      nwCandThreadOld = nwCandIdx >= 0 ? allowedIndexes[nwCandIdx] : allowedIndexes[nearestRgbIndex(nwCandRgb, allowedRgb)];
      let nwCandThread: number;
      if (oldToNew.has(nwCandThreadOld)) {
        nwCandThread = oldToNew.get(nwCandThreadOld)!;
      } else {
        // Near-white thread was culled in the effectiveMaxColours reduction step.
        // Re-add it to the output palette so pith/salt stitches have a valid index.
        nwCandThread = outPalette.length;
        const p = palette[nwCandThreadOld];
        outPalette.push({ id: p.id, name: p.n, family: p.f, hex: p.hex });
        oldToNew.set(nwCandThreadOld, nwCandThread);
        outUsage[String(nwCandThread)] = 0;
        symMap[String(nwCandThread)] = SYMBOLS[nwCandThread % SYMBOLS.length];
        const fam = p.f;
        let sec = sections.find(s => s.name === fam);
        if (!sec) { sec = { name: fam, paletteIndexes: [] }; sections.push(sec); }
        sec.paletteIndexes.push(nwCandThread);
      }
      const nwEntry = outPalette[nwCandThread];
      const [nwc_r, nwc_g, nwc_b] = hexToRgb(nwEntry.hex);
      const nwcLab = rgbToLab(nwc_r, nwc_g, nwc_b);
      console.log("pith nwCandThread resolved:", { id: nwEntry.id, hex: nwEntry.hex, labL: Math.round(nwcLab[0]), nwCandThreadOld, allowedIndexesConsidered: allowedIndexes.filter((i) => i !== bgThreadIdx).map((i) => palette[i].id) });
      if (nwcLab[0] >= 85) {
        let initialPithCount = 0;
        // Initial pass
        for (let gy = 0; gy < gridH; gy++) {
          for (let gx = 0; gx < gridW; gx++) {
            if (gx < ox || gx >= ox + rw || gy < oy || gy >= oy + rh) continue;
            const outputIdx = gy * gridW + gx;
            const ctNew = remapped[outputIdx];
            const [ct_r, ct_g, ct_b] = hexToRgb(outPalette[ctNew].hex);
            if (isPlainWhite(ct_r, ct_g, ct_b, 220)) continue;
            if ((ct_r + ct_g + ct_b) < 350) continue;
            if (cellWhitePct[outputIdx] < 0.12) continue;
            let darkN = 0;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nr = gy + dy, nc = gx + dx;
                if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
                const [nr2, ng2, nb2] = hexToRgb(outPalette[remapped[nr * gridW + nc]].hex);
                if ((nr2 + ng2 + nb2) < 350) darkN++;
              }
            }
            if (darkN >= 1) {
              outUsage[String(ctNew)] = Math.max(0, (outUsage[String(ctNew)] ?? 0) - 1);
              remapped[outputIdx] = nwCandThread;
              outUsage[String(nwCandThread)] = (outUsage[String(nwCandThread)] ?? 0) + 1;
              initialPithCount++;
            }
          }
        }
        console.log("pith initial pass stamped cells:", initialPithCount);
        // Cascade passes
        for (let pass = 0; pass < 4; pass++) {
          let anyAdded = false;
          for (let gy = 0; gy < gridH; gy++) {
            for (let gx = 0; gx < gridW; gx++) {
              if (gx < ox || gx >= ox + rw || gy < oy || gy >= oy + rh) continue;
              const outputIdx = gy * gridW + gx;
              if (remapped[outputIdx] === nwCandThread) continue;
              const ctNew = remapped[outputIdx];
              const [ct_r, ct_g, ct_b] = hexToRgb(outPalette[ctNew].hex);
              if (isPlainWhite(ct_r, ct_g, ct_b, 220)) continue;
              if ((ct_r + ct_g + ct_b) < 350) continue;
              if (cellWhitePct[outputIdx] < 0.08) continue;
              let pithN = 0;
              for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                  if (dx === 0 && dy === 0) continue;
                  const nr = gy + dy, nc = gx + dx;
                  if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
                  if (remapped[nr * gridW + nc] === nwCandThread) pithN++;
                }
              }
              if (pithN >= 1) {
                outUsage[String(ctNew)] = Math.max(0, (outUsage[String(ctNew)] ?? 0) - 1);
                remapped[outputIdx] = nwCandThread;
                outUsage[String(nwCandThread)] = (outUsage[String(nwCandThread)] ?? 0) + 1;
                anyAdded = true;
              }
            }
          }
          if (!anyAdded) break;
        }
      }
    }

    // Stamp detected line segments onto the grid as complete units.
    // Runs after pith overlay so structural cream lines (glazing bars,
    // door surrounds) are not overwritten by the pith cascade. Segments are
    // pre-filtered in detectLineSegments to only include elongated (line-shaped)
    // detections, so it's safe to let them correct any underlying cell —
    // noise blobs never reach this loop in the first place.
    // segmentStampedCells tracks every cell touched by a segment so later
    // cleanup passes (confetti, despeckle) never treat them as noise
    // candidates. This matters at crossing points (e.g. a window's
    // horizontal glazing bar crossing the vertical one) — the crossing
    // splits a stamped run into shorter pieces that could otherwise fall
    // under the confetti/run-length protection threshold and get dissolved
    // into the surrounding fill, even though they're known-real structural
    // stitches, not inferred ones.
    const segmentStampedCells = new Set<number>();
    const strokeRecords: Array<{ cells: Set<number>; thread: number }> = [];
    // Hoisted out of the stamping block so the final phantom-entry sweep can
    // protect segment-admitted threads.
    const segmentAdmittedHexes = new Set<string>();
    {
      const bgThreadIdxSet = new Set<number>();
      for (let i = 0; i < outPalette.length; i++) {
        const [r, g, b] = hexToRgb(outPalette[i].hex);
        if (isPlainWhite(r, g, b, 230)) bgThreadIdxSet.add(i);
      }

      // Caps on segment-admitted threads. Deliberately small: this is a
      // safety valve for linework the fill-oriented derivation cannot see,
      // not a second palette budget.
      const SEGMENT_ADMIT_DE = 12;        // an existing thread this close serves instead
      const DARK_INK_L = 20;              // a line darker than this has no hue worth matching
      const DARK_INK_MAX_DL = 30;         // ...and takes the darkest thread if it is this close in lightness
      const SEGMENT_ADMIT_MAX = 4;        // hard cap on newly admitted threads
      const SEGMENT_ADMIT_MIN_CELLS = 3;  // ignore 1-2 cell specks
      let segmentAdmitted = 0;

      // Long outlines (an oval or frame round a picture, a stem): a stroke
      // about one stitch wide rarely lines up with the stitch grid, so where
      // it straddles two rows the vote sees half ink, half ground and picks a
      // third, in-between thread (grey dots in a green oval), and where the
      // centreline jumps a row the line breaks. Both are fixed here using the
      // source pixels, and only for this stroke:
      //   * a cell the stroke's ink really passes through, whose filling
      //     rejoins two separated pieces of the line, takes the line colour;
      //   * a short run of an in-between thread lying only along the line,
      //     with little of the line's ink in it, goes back to the ground
      //     around it.
      // Thin strokes are never thickened: a cell is only added when it is
      // the one joining the line up.
      const OUTLINE_MIN_CELLS = 24;
      const OUTLINE_GROUND_SHARE = 0.9;
      const outlineShares: number[] = [];
      const INK_TOL = 90;
      let outlineBridged = 0, outlineSpecksCleared = 0;
      const inkFraction = (cell: number, ink: [number, number, number]): number => {
        const gx = cell % gridW - ox, gy = ((cell / gridW) | 0) - oy;
        if (gx < 0 || gy < 0 || gx >= rw || gy >= rh) return 0;
        const x0 = Math.ceil(gx * srcW / rw), x1 = Math.ceil((gx + 1) * srcW / rw);
        const y0 = Math.ceil(gy * srcH / rh), y1 = Math.ceil((gy + 1) * srcH / rh);
        let n = 0, t = 0;
        for (let y = y0; y < y1 && y < srcH; y++) {
          for (let x = x0; x < x1 && x < srcW; x++) {
            const o = (y * srcW + x) * 3;
            t++;
            if (Math.abs(srcPixelRgb[o] - ink[0]) + Math.abs(srcPixelRgb[o + 1] - ink[1]) + Math.abs(srcPixelRgb[o + 2] - ink[2]) <= INK_TOL) n++;
          }
        }
        return t ? n / t : 0;
      };
      const cellInkMean = (cell: number, ink: [number, number, number]): [number, number, number] => {
        const gx = cell % gridW - ox, gy = ((cell / gridW) | 0) - oy;
        const x0 = Math.ceil(gx * srcW / rw), x1 = Math.ceil((gx + 1) * srcW / rw);
        const y0 = Math.ceil(gy * srcH / rh), y1 = Math.ceil((gy + 1) * srcH / rh);
        let r = 0, g = 0, b = 0, t = 0;
        for (let y = Math.max(0, y0); y < y1 && y < srcH; y++) {
          for (let x = Math.max(0, x0); x < x1 && x < srcW; x++) {
            const o = (y * srcW + x) * 3;
            if (Math.abs(srcPixelRgb[o] - ink[0]) + Math.abs(srcPixelRgb[o + 1] - ink[1]) + Math.abs(srcPixelRgb[o + 2] - ink[2]) > INK_TOL) continue;
            r += srcPixelRgb[o]; g += srcPixelRgb[o + 1]; b += srcPixelRgb[o + 2]; t++;
          }
        }
        return t ? [r / t, g / t, b / t] : ink;
      };
      const RING: Array<[number, number]> = [[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]];
      // Number of separate pieces of `line` among a cell's 8 neighbours.
      const linePieces = (cell: number, line: Set<number>): number => {
        const cx = cell % gridW, cy = (cell / gridW) | 0;
        const on = RING.map(([dx, dy]) => {
          const x = cx + dx, y = cy + dy;
          return x >= 0 && y >= 0 && x < gridW && y < gridH && line.has(y * gridW + x);
        });
        // An edge neighbour joins its adjacent corners; count runs round the ring.
        let pieces = 0;
        for (let i = 0; i < 8; i++) if (on[i] && !on[(i + 7) % 8]) pieces++;
        if (pieces === 0 && on.every(Boolean)) pieces = 1;
        // Corners touching only through an edge neighbour that is off are
        // still 8-connected to each other only via that edge; treat a corner
        // and the next corner as separate, which is what the run count does.
        return pieces;
      };
      const tidyOutlineStroke = (line: Set<number>, thread: number, ink: [number, number, number]) => {
        let bridged = 0, cleared = 0;
        for (let pass = 0; pass < 2; pass++) {
          const candidates = new Set<number>();
          for (const cell of line) {
            const cx = cell % gridW, cy = (cell / gridW) | 0;
            for (const [dx, dy] of RING) {
              const x = cx + dx, y = cy + dy;
              if (x < 0 || y < 0 || x >= gridW || y >= gridH) continue;
              const n = y * gridW + x;
              if (!line.has(n) && remapped[n] !== thread) candidates.add(n);
            }
          }
          let changed = false;
          for (const cell of candidates) {
            if (segmentStampedCells.has(cell)) continue;
            if (linePieces(cell, line) >= 2 && inkFraction(cell, ink) >= 0.25) {
              const old = remapped[cell];
              outUsage[String(old)] = Math.max(0, (outUsage[String(old)] ?? 0) - 1);
              remapped[cell] = thread;
              outUsage[String(thread)] = (outUsage[String(thread)] ?? 0) + 1;
              line.add(cell);
              bridged++; changed = true;
            }
          }
          if (!changed) break;
        }
        // In-between specks lying along the line.
        const seen = new Set<number>();
        for (const cell of [...line]) {
          const cx = cell % gridW, cy = (cell / gridW) | 0;
          for (const [dx, dy] of RING) {
            const x = cx + dx, y = cy + dy;
            if (x < 0 || y < 0 || x >= gridW || y >= gridH) continue;
            const start = y * gridW + x;
            if (seen.has(start) || line.has(start)) continue;
            const colour = remapped[start];
            if (colour === thread || bgThreadIdxSet.has(colour)) continue;
            // 4-connected run of this colour, capped.
            const run = [start]; seen.add(start);
            let ok = true;
            for (let i = 0; i < run.length && ok; i++) {
              const c = run[i], rx = c % gridW, ry = (c / gridW) | 0;
              for (const [ex, ey] of [[1,0],[-1,0],[0,1],[0,-1]] as const) {
                const nx = rx + ex, ny = ry + ey;
                if (nx < 0 || ny < 0 || nx >= gridW || ny >= gridH) continue;
                const nn = ny * gridW + nx;
                if (remapped[nn] !== colour || seen.has(nn)) continue;
                seen.add(nn); run.push(nn);
                if (run.length > 3) { ok = false; break; }
              }
            }
            if (!ok) continue;
            // Every cell of the run must touch the line, and none may be
            // mostly ink (that would be the stroke itself) or protected.
            const ground: Record<number, number> = {};
            for (const c of run) {
              if (segmentStampedCells.has(c) || inkFraction(c, ink) >= 0.6) { ok = false; break; }
              const rx = c % gridW, ry = (c / gridW) | 0;
              let touches = false;
              for (const [ex, ey] of RING) {
                const nx = rx + ex, ny = ry + ey;
                if (nx < 0 || ny < 0 || nx >= gridW || ny >= gridH) continue;
                const nn = ny * gridW + nx;
                if (line.has(nn)) { touches = true; continue; }
                const v = remapped[nn];
                if (v !== colour) ground[v] = (ground[v] ?? 0) + 1;
              }
              if (!touches) { ok = false; break; }
            }
            if (!ok) continue;
            let to = -1, best = 0;
            for (const k in ground) if (ground[+k] > best) { best = ground[+k]; to = +k; }
            if (to < 0) continue;
            // Only a true in-between shade (part line, part ground) is a
            // blend speck; a stitch of another colour (an eye) stays.
            {
              const L = (i: number) => { const [r, g, b] = hexToRgb(outPalette[i].hex); return rgbToLab(r, g, b); };
              const sp = L(colour), ln = L(thread), gd = L(to);
              const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
              if (d(sp, ln) + d(sp, gd) > 1.3 * d(ln, gd)) continue;
            }
            for (const c of run) {
              outUsage[String(colour)] = Math.max(0, (outUsage[String(colour)] ?? 0) - 1);
              remapped[c] = to;
              outUsage[String(to)] = (outUsage[String(to)] ?? 0) + 1;
              cleared++;
            }
          }
        }
        return { bridged, cleared };
      };

      for (const seg of lineSegments) {

        // Use the shared cluster colour (from Fix 1) instead of this
        // segment's individual colour, so all segments in the same visual
        // cluster get the exact same thread.
        const clusterColour = (seg as any).clusterRef?.rgb ?? seg.colour;
        // Scope restriction: only light/near-white segments may stamp.
        // This is the segment system's original purpose (cream glazing bars,
        // window frames, door surrounds, pith lines) and keeps it from ever
        // touching dark/saturated fills (roof, chimney, door, bowl) — which
        // is where bleed and asymmetry have come from in every prior round.
        // Light segments (cream glazing bars, window frames, pith lines):
        // unchanged, stamp as before. Dark segments were previously rejected
        // outright here, which is why thin BLACK and DARK GREEN strokes could
        // never be restored after the resize averaged them into the paper.
        // A dark segment is now allowed, but only onto cells that are much
        // lighter than it -- which is exactly the "my stroke vanished into the
        // background" case, and never the "dark line beside a dark fill" case
        // the original gate was protecting against.
        const clusterPixSum = clusterColour[0] + clusterColour[1] + clusterColour[2];
        const isDarkSegment = clusterPixSum <= 600;
        // A truly grey stroke only ever takes a grey, black or white thread.
        const strokeLab = rgbToLab(clusterColour[0], clusterColour[1], clusterColour[2]);
        const colouredThreads = new Set<number>();
        if (Math.hypot(strokeLab[1], strokeLab[2]) < NEUTRAL_THREAD_CHROMA) {
          palette.forEach((p, i) => { if (!isNeutralHex(p.hex)) colouredThreads.add(i); });
        }
        const segThreadOld = keepHue(strokeLab, nearestPaletteIndex(clusterColour, palRgb, colouredThreads), palRgb);
        if (isDarkSegment) {
          const darkSegDiag = {
            clusterColour, pixSum: clusterPixSum,
            wantThread: palette[segThreadOld].hex,
            inAllowed: allowed.has(segThreadOld),
            inOldToNew: oldToNew.get(segThreadOld) !== undefined,
            cells: seg.outputCells.size,
          };
          console.log("darkSeg:", JSON.stringify(darkSegDiag));
          CHART_DIAG.darkSegments.push(darkSegDiag);
        }
        // NOTE: there is deliberately NO `allowed.has(segThreadOld)` gate here.
        // `allowed` only contains threads that palette derivation produced, and
        // derivation is structurally blind to linework (it samples flat regions
        // of the denoised source; a thin stroke has no flat interior). Gating on
        // `allowed` is exactly what discarded all 304 dark segments in the live
        // capture. Admission is instead bounded by the SEGMENT_ADMIT_* caps
        // below, which is a real limit on palette growth rather than a rule that
        // silently deletes the linework.
        // A detected line segment is direct evidence of a real design colour:
        // it was found on the UN-denoised source at full resolution, where the
        // ink is unambiguous. Palette derivation cannot see it, because it
        // samples only flat regions (3x3 range <= 8) of the DENOISED source --
        // and thin linework has essentially no flat interior. That is a
        // structural blind spot, not a tuning problem: measured live, 304 dark
        // segments were detected while reserveDarkNeutrals reported null,
        // because the black ink never reached the sample set to be reserved
        // from. Dropping the segment here is what erased every black stroke.
        //
        // So: if the segment's ideal thread is not already in the palette,
        // admit it -- but only when no existing entry is perceptually close
        // enough to serve, and only a few times, so this can never become an
        // uncapped palette leak.
        let segThread = oldToNew.get(segThreadOld);
        // A tinted stroke (a pale green stem) must not be stitched in grey or
        // khaki: use the thread already on the chart that is closest in hue.
        const inkLab = rgbToLab(clusterColour[0], clusterColour[1], clusterColour[2]);
        // Near-black ink has no real hue: a black line blended into an orange
        // fill reads as a faint red-brown, and matching that "hue" picked a
        // pale pink thread for a cat's whiskers and mouth (Delaney, 29 Dec
        // 2026). Such a line takes the chart's own darkest thread when one is
        // close in lightness.
        let darkInk = false;
        if (inkLab[0] < DARK_INK_L) {
          let darkest = -1, darkestL = Infinity;
          for (let i = 0; i < outPalette.length; i++) {
            if (bgThreadIdxSet.has(i)) continue;
            const [pr, pg, pb] = hexToRgb(outPalette[i].hex);
            const l = rgbToLab(pr, pg, pb)[0];
            if (l < darkestL) { darkestL = l; darkest = i; }
          }
          if (darkest >= 0 && darkestL - inkLab[0] <= DARK_INK_MAX_DL) { segThread = darkest; darkInk = true; }
        }
        if (!darkInk && Math.hypot(inkLab[1], inkLab[2]) >= NEUTRAL_SOURCE_CHROMA) {
          const turnTo = (hex: string) => {
            const [pr, pg, pb] = hexToRgb(hex);
            const l = rgbToLab(pr, pg, pb);
            const turn = Math.atan2(l[2], l[1]) - Math.atan2(inkLab[2], inkLab[1]);
            return {
              degrees: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180 / Math.PI,
              dL: Math.abs(l[0] - inkLab[0]),
            };
          };
          const wanted = palette[segThreadOld].hex;
          if (isNeutralHex(wanted) || turnTo(wanted).degrees > SEGMENT_HUE_DEGREES) {
            let sameHue = -1, sameHueCost = Infinity;
            for (let i = 0; i < outPalette.length; i++) {
              if (isNeutralHex(outPalette[i].hex)) continue;
              const t = turnTo(outPalette[i].hex);
              if (t.degrees > KEEP_HUE_DEGREES) continue;
              const cost = t.degrees + 0.5 * t.dL;
              if (cost < sameHueCost) { sameHueCost = cost; sameHue = i; }
            }
            if (sameHue >= 0) segThread = sameHue;
          }
        }
        if (segThread === undefined) {
          let nearestIdx = -1, nearestDE = Infinity;
          const segLab = rgbToLab(clusterColour[0], clusterColour[1], clusterColour[2]);
          for (let i = 0; i < outPalette.length; i++) {
            const [pr, pg, pb] = hexToRgb(outPalette[i].hex);
            const dE = ciede2000(segLab, rgbToLab(pr, pg, pb));
            if (dE < nearestDE) { nearestDE = dE; nearestIdx = i; }
          }
          // Neutral ink never borrows a coloured thread, however close.
          const [nr, ng, nb] = hexToRgb(outPalette[nearestIdx].hex);
          const near = rgbToLab(nr, ng, nb);
          const tintsInk = Math.hypot(segLab[1], segLab[2]) < NEUTRAL_SOURCE_CHROMA &&
            Math.hypot(near[1], near[2]) >= NEUTRAL_THREAD_CHROMA;
          if (nearestDE <= SEGMENT_ADMIT_DE && !tintsInk) {
            // An existing thread already represents this colour well enough.
            segThread = nearestIdx;
          } else if (segmentAdmitted < SEGMENT_ADMIT_MAX && seg.outputCells.size >= SEGMENT_ADMIT_MIN_CELLS) {
            const p = palette[segThreadOld];
            const newIdx = outPalette.length;
            outPalette.push({ id: p.id, name: p.n, family: p.f, hex: p.hex });
            oldToNew.set(segThreadOld, newIdx);
            let sec = sections.find((s) => s.name === p.f);
            if (!sec) { sec = { name: p.f, paletteIndexes: [] }; sections.push(sec); }
            sec.paletteIndexes.push(newIdx);
            outUsage[String(newIdx)] = 0;
            segmentAdmitted++;
            segmentAdmittedHexes.add(p.hex);
            segThread = newIdx;
            console.log("segment admitted thread:", JSON.stringify({ hex: p.hex, nearestDE: Math.round(nearestDE * 10) / 10, cells: seg.outputCells.size }));
          } else {
            continue;
          }
        }

        // Never stamp background colour as the segment's own colour
        if (bgThreadIdxSet.has(segThread)) continue;
        // First pass: stamp all cells and track which were actually changed.
        // Second pass: remove isolated stamped cells that have no stamped
        // neighbour — these are rogue skeleton pixels that mapped 1 cell
        // outside the actual feature region due to rounding at source edges.
        // Minimum lightness gap before a dark segment may overwrite a cell.
        // 150 (out of a 765 max) comfortably clears the real cases measured
        // on the failing chart -- a lost stroke sits on ground 390-440
        // lighter than the ink -- while a dark line running alongside a dark
        // fill differs by far less and is correctly left alone.
        const DARK_SEGMENT_MIN_CONTRAST = 150;
        const stampedThisSeg = new Set<number>();
        // Is this a standalone outline drawn across plain ground (an oval or
        // frame round a picture), or a line drawn inside a subject (a dog's
        // ear, a jaw, shading strokes)? Only the first gets the outline
        // repairs below: inside a subject the cells beside the line are real
        // detail -- an eye, a nose, a dark ear mark -- and must be kept.
        // Test: the cells either side of the line are almost all one or two
        // colours.
        let standaloneOutline = false;
        if (seg.outputCells.size >= OUTLINE_MIN_CELLS) {
          const ring = new Map<number, number>();
          let ringN = 0;
          for (const c of seg.outputCells) {
            const cx = c % gridW, cy = (c / gridW) | 0;
            for (const [dx, dy] of RING) {
              const x = cx + dx, y = cy + dy;
              if (x < 0 || y < 0 || x >= gridW || y >= gridH) continue;
              const n = y * gridW + x;
              if (seg.outputCells.has(n)) continue;
              ring.set(remapped[n], (ring.get(remapped[n]) ?? 0) + 1); ringN++;
            }
          }
          const top = [...ring.values()].sort((a, b) => b - a);
          const share = ringN ? ((top[0] ?? 0) + (top[1] ?? 0)) / ringN : 0;
          standaloneOutline = share >= OUTLINE_GROUND_SHARE;
          outlineShares.push(Math.round(share * 100));
        }
        for (const cell of seg.outputCells) {
          const old = remapped[cell];
          if (old === segThread) { stampedThisSeg.add(cell); continue; }
          // When most of the cell's source pixels are this line's own ink, the
          // cell IS the line, whatever thread the vote gave it (a green oval
          // voted to a dark grey because both are dark). The guards below
          // protect neighbouring fills from a line's halo, which this is not.
          // ...and only when that ink is nearer the line's own colour than the
          // thread already there, so a blended segment colour can never
          // replace a cell that already has the right colour. (The line keeps
          // one thread along its length: the comparison is with the line's
          // colour, not with the nearest thread to this one cell.)
          let cellIsInk = false;
          if (standaloneOutline && inkFraction(cell, clusterColour) >= 0.5) {
            const m = cellInkMean(cell, clusterColour);
            const [oR, oG, oB] = hexToRgb(outPalette[old].hex);
            const dLine = Math.abs(m[0] - clusterColour[0]) + Math.abs(m[1] - clusterColour[1]) + Math.abs(m[2] - clusterColour[2]);
            const dOld = Math.abs(m[0] - oR) + Math.abs(m[1] - oG) + Math.abs(m[2] - oB);
            cellIsInk = dLine < dOld;
          }
          // A faded grey edge must not wash out a stitch that already has colour.
          // Real black ink (pixSum under 250) still stamps over anything.
          if (!cellIsInk && clusterPixSum >= 250 && isNeutralHex(outPalette[segThread].hex) && !isNeutralHex(outPalette[old].hex)) continue;
          if (isDarkSegment && !cellIsInk) {
            const [oR, oG, oB] = hexToRgb(outPalette[old].hex);
            if ((oR + oG + oB) - clusterPixSum < DARK_SEGMENT_MIN_CONTRAST) continue;
          }
          outUsage[String(old)] = Math.max(0, (outUsage[String(old)] ?? 0) - 1);
          remapped[cell] = segThread;
          outUsage[String(segThread)] = (outUsage[String(segThread)] ?? 0) + 1;
          stampedThisSeg.add(cell);
        }
        // Trim isolated rogue cells: a stamped cell with no 4-connected
        // stamped neighbour is almost certainly a skeleton pixel that
        // drifted one cell outside the feature due to edge rounding.
        // Revert it to its prior majority-vote colour (background/navy/wall).
        for (const cell of stampedThisSeg) {
          const row = (cell / gridW) | 0;
          const col = cell % gridW;
          let hasStampedNeighbour = false;
          for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]] as const) {
            const nr = row + dr, nc = col + dc;
            if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
            if (stampedThisSeg.has(nr * gridW + nc)) { hasStampedNeighbour = true; break; }
          }
          if (!hasStampedNeighbour) {
            // Revert: restore the cell to what the majority vote put there.
            // Use the most common non-segment colour among 8 neighbours as
            // the revert target (same logic as confetti cleanup).
            const tally: Record<number, number> = {};
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nr = row + dy, nc = col + dx;
                if (nr < 0 || nr >= gridH || nc < 0 || nc >= gridW) continue;
                const nb = remapped[nr * gridW + nc];
                if (nb === segThread) continue;
                tally[nb] = (tally[nb] ?? 0) + 1;
              }
            }
            let revertTo = -1, revertN = 0;
            for (const k in tally) { if (tally[+k] > revertN) { revertN = tally[+k]; revertTo = +k; } }
            if (revertTo >= 0) {
              outUsage[String(segThread)] = Math.max(0, (outUsage[String(segThread)] ?? 0) - 1);
              outUsage[String(revertTo)] = (outUsage[String(revertTo)] ?? 0) + 1;
              remapped[cell] = revertTo;
              stampedThisSeg.delete(cell);
            }
          }
        }
        if (standaloneOutline && stampedThisSeg.size >= OUTLINE_MIN_CELLS) {
          const r = tidyOutlineStroke(stampedThisSeg, segThread, clusterColour);
          outlineBridged += r.bridged; outlineSpecksCleared += r.cleared;
        }
        for (const cell of stampedThisSeg) segmentStampedCells.add(cell);
        strokeRecords.push({ cells: stampedThisSeg, thread: segThread });
      }
      if (outlineBridged || outlineSpecksCleared) {
        console.log("outline tidy:", JSON.stringify({ bridged: outlineBridged, specksCleared: outlineSpecksCleared, groundShares: outlineShares }));
      }
      CHART_DIAG.segmentAdmitted = [...segmentAdmittedHexes];
      console.log("dark stamp summary:", JSON.stringify({

        paletteNow: outPalette.map((p, i) => `${p.hex}(${outUsage[String(i)] ?? 0})`),
      }));
      CHART_DIAG.paletteWithUsage = outPalette.map((p, i) => `${p.hex}(${outUsage[String(i)] ?? 0})`);
    }

    // Compute junction cells: any segment-stamped cell with stamped
    // neighbours in both a horizontal AND vertical direction is a line
    // intersection (e.g. a window's horizontal glazing bar crossing the
    // vertical one). These cells are structurally special — they belong to
    // two lines at once — and must never be trimmed, reverted, or shifted
    // by any downstream pass, or the crossing point develops a gap.
    const junctionCells = new Set<number>();
    for (const cell of segmentStampedCells) {
      const r = (cell / gridW) | 0, c = cell % gridW;
      const hasLeft = c > 0 && segmentStampedCells.has(cell - 1);
      const hasRight = c < gridW - 1 && segmentStampedCells.has(cell + 1);
      const hasUp = r > 0 && segmentStampedCells.has(cell - gridW);
      const hasDown = r < gridH - 1 && segmentStampedCells.has(cell + gridW);
      const hasHorizontal = hasLeft || hasRight;
      const hasVertical = hasUp || hasDown;
      if (hasHorizontal && hasVertical) junctionCells.add(cell);
    }
    console.log("junction cells detected:", junctionCells.size);

    // ---- PHASE 3 (LIVE): structural model renders frames directly. ----
    // Detects window/surround frames as objects, applies integer constraints
    // (pair congruence, parity snap, divider centring), and rasterises them
    // in one deterministic pass — replacing normaliseWindowFrameBorders,
    // enforcePairedRegionSymmetry and centreDividerLines (definitions kept
    // unreferenced for rollback). Free lines (pith, salt) are NOT rendered
    // by the model (renderFreeLines: false) — they stay with the existing
    // pith/segment machinery, which keeps organic motifs bit-identical.
    let structuralOwnedCells = new Set<number>();
    try {
      const structuralModel = runStructuralPass(
        remapped, gridW, gridH, outPalette, outUsage, segmentStampedCells,
        {
          renderFreeLines: false, canvasShape: shape,
          // A window frame is drawn with straight edges. Each of its four
          // sides must show in the source picture as one straight line of
          // the frame's colour along the whole side; chance clusters in a
          // busy pattern (toile, a mallet's band) do not (Delaney, 9 Dec 2026).
          verifyFrame: (f) => frameHasStraightEdges(srcPixelRgb, srcW, srcH, rw, rh, ox, oy, f),
        },
      );
      structuralOwnedCells = structuralModel.ownedCells;
      console.log("structural model (LIVE):", JSON.stringify({
        frames: structuralModel.frames.map((f) => ({
          rect: [f.r0, f.c0, f.r1, f.c1],
          frameColour: f.frameColour,
          paneColour: f.paneColour,
          hDividers: f.hDividers,
          vDividers: f.vDividers,
          pairId: f.pairId,
        })),
        freeLines: structuralModel.freeLines.map((l) => ({ colour: l.colour, cells: l.cells.length })),
        ownedCells: structuralModel.ownedCells.size,
        outermostRegion: identifyOutermostRegion(remapped, gridW, gridH),
      }));
    } catch (e) {
      console.log("structural model (LIVE) ERROR — grid untouched by model:", String(e));
    }

    // Model-owned cells (rendered frames) are structural: every subsequent
    // cleanup/fill pass (despeckle, confetti, hole-fill, gap-bridge) must
    // never treat them as noise nor overwrite them. Union with segment-stamped cells.
    const structuralProtected = new Set(segmentStampedCells);
    for (const c of structuralOwnedCells) structuralProtected.add(c);
    // Even out the stitch steps along each traced line. Runs after the
    // structural pass, so frames and bars it drew (and every crossing) are
    // protected and never moved.
    {
      let added = 0, removed = 0, runs = 0;
      for (const rec of strokeRecords) {
        // The drawn line is every cell of its thread on or beside the traced
        // centreline: the vote often supplies part of the width itself.
        const strokeCells = new Set<number>();
        for (const c of rec.cells) {
          const x = c % gridW, y = (c / gridW) | 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= gridW || ny >= gridH) continue;
            const n = ny * gridW + nx;
            if (remapped[n] === rec.thread) strokeCells.add(n);
          }
        }
        for (const c of rec.cells) segmentStampedCells.delete(c);
        const before = new Set(strokeCells);
        const r = evenStroke(remapped, gridW, gridH, strokeCells, rec.thread, (c) => segmentStampedCells.has(c) || structuralOwnedCells.has(c));
        for (const c of before) if (!strokeCells.has(c)) rec.cells.delete(c);
        for (const c of strokeCells) if (!before.has(c) || rec.cells.has(c)) rec.cells.add(c);
        for (const c of rec.cells) segmentStampedCells.add(c);
        added += r.added; removed += r.removed; runs += r.runs;
      }
      if (runs) {
        for (const k of Object.keys(outUsage)) outUsage[k] = 0;
        for (let i = 0; i < remapped.length; i++) outUsage[String(remapped[i])] = (outUsage[String(remapped[i])] ?? 0) + 1;
        console.log("line evening:", JSON.stringify({ runs, added, removed }));
      }
    }
    for (const c of segmentStampedCells) structuralProtected.add(c);

    // Confetti cleanup runs BEFORE border stamping, so deliberately-placed


    // border motifs are never dissolved as noise. Runs twice so stragglers
    // newly isolated by the first pass get caught too.
    let confettiRemoved = 0;
    let despeckled = 0;
    if (confettiMin > 0) {
      // Protect the near-white pith/salt thread from DESPECKLE only —
      // confetti cleanup relies on runProtectedPositions to shield real
      // pith/salt runs (≥2 stitches), while isolated lone stitches (e.g.
      // a stray D in the stem) should still be cleaned up by confetti.
      const nwProtectedForDespeckle = nwCandThreadOld !== undefined && oldToNew.has(nwCandThreadOld);
      if (nwProtectedForDespeckle) {
        outlineProtectedIndices.add(oldToNew.get(nwCandThreadOld!)!);
      }



      despeckled = despeckleGrid(remapped, gridW, gridH, outUsage, outlineProtectedIndices, structuralProtected);

      console.log("despeckled pixels:", despeckled);
      // Remove near-white thread protection before confetti — runProtectedPositions
      // will still shield real pith/salt runs, but isolated lone stitches can now
      // be cleaned up by confetti as intended.
      if (nwProtectedForDespeckle) {
        outlineProtectedIndices.delete(oldToNew.get(nwCandThreadOld!)!);
      }
      // Build run-length protection BEFORE confetti so continuous line
      // features (3+ stitches in H/V/diagonal) survive regardless of
      // region size — these are real design details, not noise.
      const runProtectedPositions = buildLinearRunProtection(remapped, gridW, gridH, 3);
      console.log("run-protected stitches:", runProtectedPositions.size, "segment-stamped stitches:", segmentStampedCells.size);
      // Merge segment-stamped cells into the protected-positions set so
      // short runs at line-crossing points (e.g. a window's horizontal bar
      // split by the vertical bar) are never dissolved as confetti.
      const allProtectedPositions = new Set(runProtectedPositions);
      for (const c of structuralProtected) allProtectedPositions.add(c);
      confettiRemoved += cleanConfetti(remapped, gridW, gridH, confettiMin, outUsage, outlineProtectedIndices, allProtectedPositions);
    }




    // Interior hole-fill: background pixels enclosed on 3+ sides (4-connectivity)
    // by non-background design stitches are fill gaps from the resize step, not
    // real canvas areas. Delegated to cleanup-passes.ts (adds border-reachable
    // background gating so deliberate open negative space is preserved).
    {
      const bgIds = new Set<number>();
      for (let i = 0; i < outPalette.length; i++) {
        const [r, g, b] = hexToRgb(outPalette[i].hex);
        if (isPlainWhite(r, g, b, 230)) bgIds.add(i);
      }
      const holesFilled = holeFill(remapped, gridW, gridH, outUsage, bgIds, structuralProtected);
      if (holesFilled > 0) console.log("interior holes filled:", holesFilled);
    }


    // Gap-bridge: 1-pixel gaps in axis-aligned linear runs are filled with the
    // surrounding colour. Delegated to cleanup-passes.ts (horizontal + vertical
    // only; diagonal pairs removed to avoid thickening staircase diagonals).
    {
      const bgIdsGap = new Set<number>();
      for (let i = 0; i < outPalette.length; i++) {
        const [r, g, b] = hexToRgb(outPalette[i].hex);
        if (isPlainWhite(r, g, b, 230)) bgIdsGap.add(i);
      }
      const gapBridged = gapBridge(remapped, gridW, gridH, outUsage, bgIdsGap, structuralProtected);
      if (gapBridged > 0) console.log("gap-bridged pixels:", gapBridged);
    }

    // Stem and base symmetry: enforce mirror symmetry for rows below the bowl
    // (the stem and base are symmetric structural elements). The bowl, garnish,
    // and any asymmetric design elements are left untouched.
    {
      const bgIdsym = new Set<number>();
      for (let i = 0; i < outPalette.length; i++) {
        const [r, g, b] = hexToRgb(outPalette[i].hex);
        if (isPlainWhite(r, g, b, 230)) bgIdsym.add(i);
      }
      const bgIdDefault = [...bgIdsym][0] ?? 0;

      // Per-row design extents
      const rowLeft = new Int16Array(gridH).fill(-1);
      const rowRight = new Int16Array(gridH).fill(-1);
      const colDensity = new Int32Array(gridW);
      for (let row = 0; row < gridH; row++) {
        for (let col = 0; col < gridW; col++) {
          if (!bgIdsym.has(remapped[row * gridW + col])) {
            if (rowLeft[row] === -1) rowLeft[row] = col;
            rowRight[row] = col;
            colDensity[col]++;
          }
        }
      }

      // Centre column: peak of 3-wide smoothed column density
      let centerCol = Math.round(gridW / 2);
      let bestDensity = -1;
      for (let col = 1; col < gridW - 1; col++) {
        const smoothed = colDensity[col - 1] + colDensity[col] + colDensity[col + 1];
        if (smoothed > bestDensity) { bestDensity = smoothed; centerCol = col; }
      }

      // Max bowl width in upper half
      let maxBowlWidth = 0;
      for (let row = 0; row < Math.floor(gridH / 2); row++) {
        if (rowLeft[row] !== -1) maxBowlWidth = Math.max(maxBowlWidth, rowRight[row] - rowLeft[row] + 1);
      }

      // Stem floor: first row below 45% height where width ≤ 35% of max bowl width
      let stemFloor = -1;
      for (let row = Math.floor(gridH * 0.45); row < gridH; row++) {
        const w = rowLeft[row] === -1 ? 0 : rowRight[row] - rowLeft[row] + 1;
        if (w > 0 && w <= maxBowlWidth * 0.35) { stemFloor = row; break; }
      }
      if (stemFloor === -1) stemFloor = Math.floor(gridH * 0.65);

      // Vessel-shape gate: this symmetry pass assumes a genuine stem/bowl
      // silhouette (bowl wide, stem narrow — a real width DROP at stemFloor).
      // A house or other architectural motif has roughly constant wall width
      // below the roofline, so there's no narrowing and this pass has no
      // valid axis to mirror around. Applying it anyway force-mirrors
      // unrelated regions (windows, chimney, base) across a meaningless
      // centre column. Require the width just below stemFloor to be a real
      // fraction of the max width — a genuine stem measures well under 35%;
      // constant-width silhouettes measure close to 100%.
      let widthAtStemFloor = 0;
      for (let row = stemFloor; row < Math.min(gridH, stemFloor + 5); row++) {
        const w = rowLeft[row] === -1 ? 0 : rowRight[row] - rowLeft[row] + 1;
        if (w > 0) widthAtStemFloor = Math.max(widthAtStemFloor, w);
      }
      const isVesselShape = maxBowlWidth > 0 && widthAtStemFloor > 0 && (widthAtStemFloor / maxBowlWidth) <= 0.4;
      console.log("stem symmetry vessel-shape check:", { maxBowlWidth, widthAtStemFloor, ratio: maxBowlWidth > 0 ? Math.round((widthAtStemFloor / maxBowlWidth) * 100) / 100 : null, isVesselShape });
      // Axis refinement + evidence gate: evaluate the seed axis and its two
      // half-column neighbours (axis2 = 2*axis, so odd axis2 = between
      // columns; the mirror of column c about axis2/2 is axis2 - c, an
      // integer for both cases). Enforce mirroring ONLY about the axis the
      // design already agrees with: symmetric-up-to-noise stems measure
      // near-1.0 agreement and get their noise repaired; a genuinely
      // asymmetric lower region (garnish, off-centre base) measures low and
      // is left untouched instead of gaining a phantom mirrored duplicate.
      const STEM_MIRROR_MIN_AGREEMENT = 0.85;
      let bestAxis2 = 2 * centerCol;
      let bestAgreement = -1;
      for (const axis2 of [2 * centerCol - 1, 2 * centerCol, 2 * centerCol + 1]) {
        let match = 0, considered = 0;
        for (let row = stemFloor; row < gridH; row++) {
          for (let lc = 0; 2 * lc < axis2; lc++) {
            const rc = axis2 - lc;
            if (rc >= gridW) continue;
            const lOn = !bgIdsym.has(remapped[row * gridW + lc]);
            const rOn = !bgIdsym.has(remapped[row * gridW + rc]);
            if (!lOn && !rOn) continue;
            considered++;
            if (lOn === rOn) match++;
          }
        }
        const agreement = considered > 0 ? match / considered : 0;
        if (agreement > bestAgreement) { bestAgreement = agreement; bestAxis2 = axis2; }
      }
      const hasMirrorEvidence = bestAgreement >= STEM_MIRROR_MIN_AGREEMENT;
      console.log("stem symmetry axis check:", { seedCol: centerCol, bestAxis2, bestAgreement: Math.round(bestAgreement * 100) / 100, hasMirrorEvidence });

      if (!isVesselShape || !hasMirrorEvidence) {
        // Not a vessel shape, or the region below the stem floor is not
        // already near-mirror-symmetric about any candidate axis — skip the
        // mirror pass entirely, leave the design exactly as the majority
        // vote / pith / segment stamp pipeline already resolved it.
      } else {


      // Mirror stem and base rows only
      // Identify all near-white palette indices by lightness — any thread with
      // Lab L* >= 85 is considered near-white (salt/pith thread) in this context.
      const nwIndices = new Set<number>();
      outPalette.forEach((p, i) => {
        const [pr, pg, pb] = hexToRgb(p.hex);
        if (rgbToLab(pr, pg, pb)[0] >= 85) nwIndices.add(i);
      });
      // Exclude the background itself from near-white set
      bgIdsym.forEach(i => nwIndices.delete(i));
      const maxHalf = Math.ceil(gridW / 4) + 2;
      for (let row = stemFloor; row < gridH; row++) {
        for (let lc = Math.max(0, Math.ceil(bestAxis2 / 2) - maxHalf); 2 * lc < bestAxis2; lc++) {
          const rc = bestAxis2 - lc;
          if (rc >= gridW) continue;
          const li = row * gridW + lc, ri = row * gridW + rc;
          const lv = remapped[li], rv = remapped[ri];
          if (lv === rv) continue;
          const lBg = bgIdsym.has(lv), rBg = bgIdsym.has(rv);
          if (!lBg && rBg) {
            // Left has design, right is background — mirror left to right
            remapped[ri] = lv;
            outUsage[String(bgIdDefault)] = Math.max(0, (outUsage[String(bgIdDefault)] ?? 0) - 1);
            outUsage[String(lv)] = (outUsage[String(lv)] ?? 0) + 1;
          } else if (lBg && !rBg) {
            // Right has design, left is background — mirror right to left
            remapped[li] = rv;
            outUsage[String(bgIdDefault)] = Math.max(0, (outUsage[String(bgIdDefault)] ?? 0) - 1);
            outUsage[String(rv)] = (outUsage[String(rv)] ?? 0) + 1;
          } else if (!lBg && !rBg && lv !== rv) {
            // Both sides have design pixels of different colours.
            // If either is the near-white pith/salt thread, replace with the other.
            // Otherwise leave both as-is — don't force conflicts in the stem.
            const lIsNw = nwIndices.has(lv), rIsNw = nwIndices.has(rv);
            if (lIsNw && !rIsNw) {
              remapped[li] = rv;
              outUsage[String(lv)] = Math.max(0, (outUsage[String(lv)] ?? 0) - 1);
              outUsage[String(rv)] = (outUsage[String(rv)] ?? 0) + 1;
            } else if (rIsNw && !lIsNw) {
              remapped[ri] = lv;
              outUsage[String(rv)] = Math.max(0, (outUsage[String(rv)] ?? 0) - 1);
              outUsage[String(lv)] = (outUsage[String(lv)] ?? 0) + 1;
            }
            // Both non-near-white and different — leave as-is
          }
        }
      }
      }
    }


    // Stamp border stitches directly onto the chart grid, using the user's
    // chosen flat thread colours. These stitches override any image pixel
    // underneath and are added to the palette/usage/sections so the colour
    // key and stitch counts reflect them.
    if (geometric === true) {
      const changedGeo = geometricClean(remapped, gridW, gridH) + removeSlivers(remapped, gridW, gridH) + fitShapes(remapped, gridW, gridH) + removeSlivers(remapped, gridW, gridH);
      const rep = exactRepeats(remapped, gridW, gridH, Number(mesh), (c) => {
        const h = outPalette[c]?.hex;
        return h && outPalette[c].id !== "BG" ? hexToRgb(h) : null;
      });
      geometricAdvice = rep.advice;
      console.log("geometric repeats:", JSON.stringify(rep));
      for (const k of Object.keys(outUsage)) outUsage[k] = 0;
      for (let i = 0; i < remapped.length; i++) outUsage[String(remapped[i])] = (outUsage[String(remapped[i])] ?? 0) + 1;
      console.log("geometric clean: stitches changed", changedGeo);
    }
    stampBorderOnGrid(
      remapped,
      gridW,
      gridH,
      border as BorderInput,
      palette,
      palRgb,
      outPalette,
      sections,
      outUsage,
      oldToNew,
      shape,
      finishedWidthInches,
      finishedHeightInches,
    );
    console.log("chart border applied:", (border as BorderInput)?.style ?? "none");

    // Assign symbols for any palette entries appended by the border stamp.
    outPalette.forEach((_, i) => {
      if (!symMap[String(i)]) symMap[String(i)] = SYMBOLS[i % SYMBOLS.length];
    });

    // Even up shapes that are meant to be symmetrical. Photographs are left
    // alone, as is the brick (five separate panels on one canvas).
    let mirrored: MirrorReport | null = null;
    if (inputType !== "photo" && shape !== "brick") {
      // The symmetrical parts of each shape first (a carrot's body, not its
      // leaves), at any of the four mirror lines a grid allows.
      mirrored = mirrorSymmetricParts(remapped, gridW, gridH, outPalette, outUsage);
      console.log("mirrored parts:", JSON.stringify(mirrored.parts));
      const symmetry = regularizeSymmetricShapes(remapped, gridW, gridH, outPalette, outUsage, mirrored.evened);
      console.log("symmetric shapes:", JSON.stringify(symmetry.shapes));
    }

    // Stitches placed on purpose by the steps below (lettering, drawn lines,
    // pale parts, eyes, kept details, windows): the final three-stitch
    // minimum (min-patch.ts) leaves them as placed.
    const placedOnPurpose = new Uint8Array(gridW * gridH);
    for (const c of structuralProtected) placedOnPurpose[c] = 1;
    const markPlaced = (before: Uint16Array) => {
      for (let i = 0; i < before.length; i++) if (remapped[i] !== before[i]) placedOnPurpose[i] = 1;
    };
    const beforeLettering = Uint16Array.from(remapped);

    // Small printed lettering is redrawn from the source pixels as one ink on
    // one ground. The source is laid out exactly as the grid was (contain,
    // centred, white padding).
    if (inputType !== "photo" && shape !== "brick") {
      const cw = img.width / rw, ch = img.height / rh;
      const lw = Math.round(gridW * cw), lh = Math.round(gridH * ch);
      if (lw * lh <= MAX_LETTERING_PIXELS) {
        const left = Math.round(ox * cw), top = Math.round(oy * ch);
        const full = new Uint8Array(lw * lh * 3).fill(255);
        for (let y = 0; y < img.height && y + top < lh; y++) {
          for (let x = 0; x < img.width && x + left < lw; x++) {
            const from = (y * img.width + x) * 4, to = ((y + top) * lw + x + left) * 3;
            const alpha = img.bitmap[from + 3] / 255;
            for (let c = 0; c < 3; c++) full[to + c] = Math.round(img.bitmap[from + c] * alpha + 255 * (1 - alpha));
          }
        }
        const lettering = redrawSmallLettering(full, lw, lh, remapped, gridW, gridH, outPalette, outUsage);
        console.log("lettering redrawn:", JSON.stringify(lettering));
      }
    }
    markPlaced(beforeLettering);

    // Fold lone near-shade stitches into their surroundings. Runs last so it
    // also catches strays left by the passes above; the user's cleanup "off"
    // setting is respected.
    if (confettiMin > 0) {
      const tidied = tidyStrayStitches(remapped, gridW, gridH, outPalette, outUsage, structuralProtected);
      console.log("near-shade strays tidied:", tidied);
      // Small islands, diagonal chains and ragged edges of close shades
      // (shade-tidy.ts), so shading reads as bands rather than confetti.
      const shading = tidyShading(remapped, gridW, gridH, outPalette, outUsage, structuralProtected);
      console.log("shading tidied:", JSON.stringify(shading));
    }

    if (confettiMin > 0) {
      const folded = foldRareShades(remapped, outPalette, outUsage);
      console.log("rare shades folded:", JSON.stringify(folded));
    }

    // A painted (Heritage) picture keeps every shade it was charted with; only
    // lone stitches and the soft fringe round each shape are tidied
    // (lone-stitches.ts). Its drawn lines, thinner than a stitch, are put
    // back (drawn-lines.ts), and so is a soft outline round a pale subject on
    // a pale ground (pale-lines.ts).
    if (artStyle === "heritage") {
      const edgeTally = new Map<number, number>();
      for (let x = 0; x < gridW; x++) for (const y of [0, gridH - 1]) { const v = remapped[y * gridW + x]; edgeTally.set(v, (edgeTally.get(v) ?? 0) + 1); }
      for (let y = 0; y < gridH; y++) for (const x of [0, gridW - 1]) { const v = remapped[y * gridW + x]; edgeTally.set(v, (edgeTally.get(v) ?? 0) + 1); }
      const edgeBg = [...edgeTally].sort((a, b) => b[1] - a[1])[0]?.[0];
      const lone = tidyLoneStitches(remapped, gridW, gridH, outPalette, outUsage, structuralProtected, edgeBg);
      console.log("heritage lone stitches:", JSON.stringify(lone));
      const beforeHeritageLines = Uint16Array.from(remapped);
      const prgb = outPalette.map((p) => (!p || p.id === "BG" || String(p.id).includes("NOT_STITCHABLE") ? null : hexToRgb(p.hex))) as ([number, number, number] | null)[];
      const threadFor = (rgb: [number, number, number]) => {
        const palIdx = nearestPaletteIndex(rgb, palRgb);
        const existing = oldToNew.get(palIdx);
        if (existing !== undefined) return existing;
        const newIdx = outPalette.length;
        const p = palette[palIdx];
        outPalette.push({ id: p.id, name: p.n, family: p.f, hex: p.hex });
        prgb.push(hexToRgb(p.hex));
        oldToNew.set(palIdx, newIdx);
        let sec = sections.find((sct) => sct.name === p.f);
        if (!sec) { sec = { name: p.f, paletteIndexes: [] }; sections.push(sec); }
        sec.paletteIndexes.push(newIdx);
        outUsage[String(newIdx)] = 0;
        symMap[String(newIdx)] = SYMBOLS[newIdx % SYMBOLS.length];
        return newIdx;
      };
      const drawn = traceDrawnLines(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, palRgb, (bi) => threadFor(palRgb[bi]), outUsage, structuralProtected);
      console.log("heritage drawn lines:", JSON.stringify(drawn));
      if (edgeBg !== undefined) {
        const soft = traceSoftLines(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, edgeBg, threadFor, outUsage, structuralProtected);
        console.log("heritage soft lines:", JSON.stringify(soft));
        // An outline the picture draws round a shape runs unbroken
        // (outline-close.ts); an outlined shape's outer edge then follows the
        // picture's own outline (silhouette-steps.ts) and its outline is put
        // back whole along the new edge.
        const closed = closeOutlines(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, edgeBg, palRgb, (bi) => threadFor(palRgb[bi]), outUsage, structuralProtected);
        console.log("heritage outlines closed:", JSON.stringify({ shapes: closed.shapes, stitches: closed.stitches }));
        if (closed.outlined.some((v) => v)) {
          const fitted = fitSilhouettes(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, edgeBg, outUsage, structuralProtected, closed.outlined);
          console.log("heritage edges fitted:", JSON.stringify(fitted));
          if (fitted.added || fitted.removed) {
            const again = closeOutlines(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, edgeBg, palRgb, (bi) => threadFor(palRgb[bi]), outUsage, structuralProtected, closed.outlined);
            console.log("heritage outlines redrawn:", JSON.stringify({ shapes: again.shapes, stitches: again.stitches }));
          }
        }
        // Every other shape's edge follows the picture too, so a straight
        // wall is one straight column and a roof's slope steps evenly
        // (Delaney, 27 Dec 2026: a house's walls and roof came out jagged,
        // with a pale fringe, because it had no drawn outline).
        const fittedRest = fitSilhouettes(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, edgeBg, outUsage, structuralProtected, undefined, closed.outlined);
        console.log("heritage edges fitted (no outline):", JSON.stringify(fittedRest));
      }
      markPlaced(beforeHeritageLines);
      // Symmetric shapes are evened up as in flat pictures (mirror-parts.ts,
      // subject-symmetry.ts), after their edges follow the picture.
      if (shape !== "brick") {
        const m = mirrorSymmetricParts(remapped, gridW, gridH, outPalette, outUsage);
        console.log("heritage mirrored parts:", JSON.stringify(m.parts));
        const sym = regularizeSymmetricShapes(remapped, gridW, gridH, outPalette, outUsage, m.evened);
        console.log("heritage symmetric shapes:", JSON.stringify(sym.shapes));
      }
    }

    // Pale parts of the subject that the background thread swallowed get
    // their own pale thread (pale-subject.ts). Before the eyes, which may
    // sit on such a face.
    const beforeDetails = Uint16Array.from(remapped);
    {
      // The background thread: the commonest stitch round the picture's edge.
      const tally = new Map<number, number>();
      const count = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= gridW || y >= gridH) return;
        const v = remapped[y * gridW + x];
        tally.set(v, (tally.get(v) ?? 0) + 1);
      };
      for (let x = ox; x < ox + rw; x++) { count(x, oy); count(x, oy + rh - 1); }
      for (let y = oy; y < oy + rh; y++) { count(ox, y); count(ox + rw - 1, y); }
      let bgIndex = -1, top = 0;
      for (const [v, c] of tally) if (c > top) { top = c; bgIndex = v; }
      // The picture may sit on a plain margin with its own thread; its
      // backdrop is then the commonest thread beside that margin. Both count
      // as background.
      const bgSet = new Set<number>([bgIndex]);
      {
        const beside = new Map<number, number>();
        for (let y = 0; y < gridH; y++) for (let x = 0; x < gridW; x++) {
          if (remapped[y * gridW + x] !== bgIndex) continue;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= gridW || ny >= gridH) continue;
            const v = remapped[ny * gridW + nx];
            if (v !== bgIndex) beside.set(v, (beside.get(v) ?? 0) + 1);
          }
        }
        let best = -1, most = 0;
        for (const [v, c] of beside) if (c > most) { most = c; best = v; }
        // Only a real backdrop: it must fill a good share of the picture.
        let cnt = 0;
        for (let i = 0; i < remapped.length; i++) if (remapped[i] === best) cnt++;
        if (best >= 0 && cnt > remapped.length * 0.15) bgSet.add(best);
      }
      const bgIds = new Set([...bgSet].map((v) => outPalette[v]?.id));
      // Photos have no drawn outlines to tell subject from backdrop.
      if (inputType !== "photo" && bgIndex >= 0 && !bgIds.has("NOT_STITCHABLE") && !bgIds.has("__NOT_STITCHABLE__")) {
        const exclude = new Set<number>();
        palette.forEach((p, i) => { if (bgIds.has(p.id)) exclude.add(i); });
        let paleAdded = 0;
        const kept = keepPaleSubject(
          srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, bgSet,
          (rgb) => {
            // Prefer a thread already in the chart; add one only when none is
            // close, so this never multiplies the colour count.
            const want = rgbToLab(rgb[0], rgb[1], rgb[2]);
            let near = -1, nearD = Infinity;
            outPalette.forEach((p, i) => {
              if (bgSet.has(i) || p.id === "BG" || p.id === "NOT_STITCHABLE" || p.id === "__NOT_STITCHABLE__") return;
              const [r, g, b] = hexToRgb(p.hex);
              const d = Math.sqrt(labDistSq(want, rgbToLab(r, g, b)));
              if (d < nearD) { nearD = d; near = i; }
            });
            if (near >= 0 && (nearD <= 8 || paleAdded >= 2)) return near;
            paleAdded++;
            console.log("pale thread added for", JSON.stringify(rgb.map(Math.round)), "nearest existing", near, nearD.toFixed(1));
            const palIdx = nearestPaletteIndex(rgb, palRgb, exclude);
            const existing = oldToNew.get(palIdx);
            if (existing !== undefined) return existing;
            const newIdx = outPalette.length;
            const p = palette[palIdx];
            outPalette.push({ id: p.id, name: p.n, family: p.f, hex: p.hex });
            oldToNew.set(palIdx, newIdx);
            let sec = sections.find((sct) => sct.name === p.f);
            if (!sec) { sec = { name: p.f, paletteIndexes: [] }; sections.push(sec); }
            sec.paletteIndexes.push(newIdx);
            outUsage[String(newIdx)] = 0;
            symMap[String(newIdx)] = SYMBOLS[newIdx % SYMBOLS.length];
            return newIdx;
          },
          mirrored?.outsideEvened,
          mirrored?.sourceOf,
        );
        if (kept.cells) {
          // Usage counts follow the grid.
          for (const k of Object.keys(outUsage)) outUsage[k] = 0;
          for (let i = 0; i < remapped.length; i++) outUsage[String(remapped[i])] = (outUsage[String(remapped[i])] ?? 0) + 1;
        }
        console.log("pale subject kept:", JSON.stringify(kept));
      }
    }

    // Eyes: make each one at least a stitch (eyes.ts). After every tidy pass,
    // so nothing folds it away again.
    const eyeCells = new Uint8Array(gridW * gridH);
    const beforeEyes = Uint16Array.from(remapped);
    {
      // A shape stood up straight (mirror-parts.ts) no longer lines up with
      // the picture, so its eyes are left as charted.
      const eyePoints = (await eyePointsPromise).filter((p) => {
        if (!mirrored) return true;
        const gx = Math.floor(p.x * rw) + ox, gy = Math.floor(p.y * rh) + oy;
        return !(gx >= 0 && gy >= 0 && gx < gridW && gy < gridH && mirrored.straightened[gy * gridW + gx]);
      });
      if (eyePoints.length) {
        const placedEyes = placeEyes(
          eyePoints, srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy,
          outPalette, outUsage, new Set(["NOT_STITCHABLE", "__NOT_STITCHABLE__"]),
          (rgb) => {
            const palIdx = nearestPaletteIndex(rgb, palRgb);
            const existing = oldToNew.get(palIdx);
            if (existing !== undefined) return existing;
            const newIdx = outPalette.length;
            const p = palette[palIdx];
            outPalette.push({ id: p.id, name: p.n, family: p.f, hex: p.hex });
            oldToNew.set(palIdx, newIdx);
            let sec = sections.find((sct) => sct.name === p.f);
            if (!sec) { sec = { name: p.f, paletteIndexes: [] }; sections.push(sec); }
            sec.paletteIndexes.push(newIdx);
            outUsage[String(newIdx)] = 0;
            symMap[String(newIdx)] = SYMBOLS[newIdx % SYMBOLS.length];
            return newIdx;
          },
        );
        console.log("eyes:", JSON.stringify({ found: eyePoints.length, placed: placedEyes.length }));
      }
    }
    for (let i = 0; i < beforeEyes.length; i++) if (remapped[i] !== beforeEyes[i]) eyeCells[i] = 1;

    // Interior line work: dark lines thinner than a stitch (interior-lines.ts).
    if (inputType !== "photo") {
      const prgb = outPalette.map((p) => (!p || p.id === "BG" || String(p.id).includes("NOT_STITCHABLE") ? null : hexToRgb(p.hex)));
      const n = traceInteriorLines(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, mirrored?.outsideEvened, mirrored?.sourceOf);
      console.log("interior lines:", n);
      console.log("one outline:", unifyOutline(remapped, gridW, gridH, prgb));
      // Every detail of the picture is kept, however small: lines thinner
      // than a stitch, small parts, parts kept apart (detail-keep.ts).
      if (!geometric && inputType === "generated") {
        const edgeTally = new Map<number, number>();
        for (let x = 0; x < gridW; x++) for (const y of [0, gridH - 1]) edgeTally.set(remapped[y * gridW + x], (edgeTally.get(remapped[y * gridW + x]) ?? 0) + 1);
        for (let y = 0; y < gridH; y++) for (const x of [0, gridW - 1]) edgeTally.set(remapped[y * gridW + x], (edgeTally.get(remapped[y * gridW + x]) ?? 0) + 1);
        const ground = [...edgeTally.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const locked = new Uint8Array(gridW * gridH);
        if (mirrored) for (let i = 0; i < locked.length; i++) locked[i] = mirrored.outsideEvened[i] || mirrored.straightened[i] ? 1 : 0;
        // What the steps so far placed on purpose, for the trim below.
        const placed = new Uint8Array(gridW * gridH);
        for (let i = 0; i < placed.length; i++) if (locked[i] || structuralProtected.has(i)) placed[i] = 1;
        const before = Uint16Array.from(remapped);
        const addThread = (rgb: [number, number, number]) => {
          const palIdx = nearestPaletteIndex(rgb, palRgb);
          const existing = oldToNew.get(palIdx);
          if (existing !== undefined) return existing;
          const newIdx = outPalette.length;
          const p = palette[palIdx];
          outPalette.push({ id: p.id, name: p.n, family: p.f, hex: p.hex });
          oldToNew.set(palIdx, newIdx);
          let sec = sections.find((sct) => sct.name === p.f);
          if (!sec) { sec = { name: p.f, paletteIndexes: [] }; sections.push(sec); }
          sec.paletteIndexes.push(newIdx);
          outUsage[String(newIdx)] = 0;
          symMap[String(newIdx)] = SYMBOLS[newIdx % SYMBOLS.length];
          prgb[newIdx] = hexToRgb(p.hex);
          return newIdx;
        };
        const kept = keepDetails(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, ground, outUsage, addThread, locked);
        console.log("details kept:", JSON.stringify(kept));
        markPlaced(beforeDetails);
        // Shapes trimmed back to the picture's own size (edge-trim.ts),
        // leaving alone every stitch the detail step just placed.
        for (let i = 0; i < placed.length; i++) if (remapped[i] !== before[i]) placed[i] = 1;
        console.log("edges trimmed to the picture:", JSON.stringify(trimToPicture(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, ground, outUsage, placed)));
        // On a small motif, an eye or spot smaller than a stitch gets a stitch
        // of its own, and a small part (a fin) the stitches its area is
        // worth (small-features.ts). After the trim, so it is not undone.
        const features = rescueSmallFeatures(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, prgb, ground, addThread, outUsage, placedOnPurpose, eyeCells);
        console.log("small features:", JSON.stringify(features));
      } else {
        markPlaced(beforeDetails);
      }
    } else {
      // Pale parts and eyes, for a photo.
      markPlaced(beforeDetails);
    }

    if (inputType !== "photo" && shape !== "brick" && !geometric) {
      // A flat picture's straight edges follow the picture, as a
      // Heritage picture's do (silhouette-steps.ts): a wall is one straight
      // column, not a stepping fringe of half-covered stitches (Delaney,
      // 28 Dec 2026). Last of the shape steps, so none of them steps it
      // again; shapes with a drawn dark outline are left to it.
      const et = new Map<number, number>();
      for (let x = 0; x < gridW; x++) for (const y of [0, gridH - 1]) { const v = remapped[y * gridW + x]; et.set(v, (et.get(v) ?? 0) + 1); }
      for (let y = 0; y < gridH; y++) for (const x of [0, gridW - 1]) { const v = remapped[y * gridW + x]; et.set(v, (et.get(v) ?? 0) + 1); }
      const flatBg = [...et].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (flatBg !== undefined) {
        const fprgb = outPalette.map((p) => (!p || p.id === "BG" || String(p.id).includes("NOT_STITCHABLE") ? null : hexToRgb(p.hex))) as ([number, number, number] | null)[];
        // No pale outline round the motif where the picture has only a soft
        // edge (soft-fringe.ts), before the edges are fitted.
        const fringe = clearSoftFringe(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, fprgb, flatBg, outUsage, eyeCells);
        if (fringe.stitches) console.log("soft fringe cleared:", JSON.stringify(fringe));
        const fitFlat = fitSilhouettes(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, fprgb, flatBg, outUsage, structuralProtected, undefined, new Uint8Array(gridW * gridH), true);
        console.log("flat straight edges fitted:", JSON.stringify(fitFlat));
      }
    }
    // Windows charted as windows: one stitch version per kind of window, the
    // same at every window of that kind, with straight frames and bars that
    // make equal panes (window-regularise.ts). Any picture but a geometric
    // design: a Heritage house is shaded, and a photo of a house has windows.
    if (!geometric) {
      try {
        const wprgb = outPalette.map((p) => (!p || p.id === "BG" || String(p.id).includes("NOT_STITCHABLE") ? null : hexToRgb(p.hex))) as ([number, number, number] | null)[];
        const win = regulariseWindows(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, wprgb, outUsage);
        if (win.found) console.log("windows:", JSON.stringify({ ...win, boxes: undefined }));
        // Other rectangles (a door, the panel above it, its doorcase and
        // steps) charted as rectangles, and blend stitches round every window
        // and rectangle given the wall's colour (rect-structures.ts). The
        // windows themselves are kept; their one-stitch margins may be tidied.
        const winMask = new Uint8Array(gridW * gridH);
        for (const b of win.boxes) {
          for (let y = Math.max(0, b.y0 + 1); y <= Math.min(gridH - 1, b.y1 - 1); y++) for (let x = Math.max(0, b.x0 + 1); x <= Math.min(gridW - 1, b.x1 - 1); x++) winMask[y * gridW + x] = 1;
        }
        // A window's panes and bars are drawn on purpose.
        for (const b of win.boxes) {
          for (let y = Math.max(0, b.y0); y <= Math.min(gridH - 1, b.y1); y++) for (let x = Math.max(0, b.x0); x <= Math.min(gridW - 1, b.x1); x++) placedOnPurpose[y * gridW + x] = 1;
        }
        const rects = rectStructures(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, wprgb, outUsage, winMask);
        if (rects.structures.length || rects.tidied) console.log("rectangles:", JSON.stringify({ structures: rects.structures, tidied: rects.tidied, stitches: rects.stitches }));
      } catch (e) {
        console.log("windows and rectangles: skipped after an error:", String(e));
      }
    }

    // Thin straight lines in flat artwork kept straight and whole
    // (straight-lines.ts): an eave's dark edge, the shadow under it, an
    // outline down a wall.
    if (inputType !== "photo" && shape !== "brick" && !geometric) {
      const et = new Map<number, number>();
      for (let x = 0; x < gridW; x++) for (const y of [0, gridH - 1]) { const v = remapped[y * gridW + x]; et.set(v, (et.get(v) ?? 0) + 1); }
      for (let y = 0; y < gridH; y++) for (const x of [0, gridW - 1]) { const v = remapped[y * gridW + x]; et.set(v, (et.get(v) ?? 0) + 1); }
      const lineBg = [...et].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
      const straight = straightenThinLines(remapped, gridW, gridH, outUsage, placedOnPurpose, lineBg);
      if (straight.stitches) console.log("thin lines straightened:", JSON.stringify(straight));
    }

    // Background as "B" (background.ts): the plain area round the design
    // becomes its own entry, separate from the design's threads, shown in the
    // colour found there until the stitcher chooses one.
    {
      const bgFound = findBackgroundCells(remapped, gridW, gridH);
      if (bgFound) {
        const from = bgFound.colour;
        const bgIdx = outPalette.length;
        outPalette.push({ id: BACKGROUND_CODE, name: "Background (your choice)", family: "Background", hex: outPalette[from].hex });
        sections.push({ name: "Background", paletteIndexes: [bgIdx] });
        for (const c of bgFound.cells) remapped[c] = bgIdx;
        outUsage[String(from)] = Math.max(0, (outUsage[String(from)] ?? 0) - bgFound.cells.length);
        outUsage[String(bgIdx)] = bgFound.cells.length;
        // "B" is the background's alone.
        for (const k of Object.keys(symMap)) {
          if (symMap[k] === BACKGROUND_SYMBOL) {
            const taken = new Set(Object.values(symMap));
            symMap[k] = SYMBOLS.find((g) => !taken.has(g) && g !== BACKGROUND_SYMBOL) ?? symMap[k];
          }
        }
        symMap[String(bgIdx)] = BACKGROUND_SYMBOL;
        console.log("background:", JSON.stringify({ stitches: bgFound.cells.length, shownAs: outPalette[from].hex }));
      }
    }

    // On a small flat motif whose lines are kept (not eased away above), a
    // line thinner than a stitch in the picture is charted one stitch wide, a
    // diagonal stepping one stitch at a time (thin-lines.ts; Delaney, 29 Dec
    // 2026: a small cat's outline overwhelmed it and its whiskers came out in
    // blocks). Eyes are left as placed.
    if (!outlinesEased && inputType !== "photo" && !geometric && artStyle !== "heritage") {
      const thin = thinChartedLines(srcPixelRgb, srcW, srcH, remapped, gridW, gridH, rw, rh, ox, oy, outPalette, outUsage, eyeCells, placedOnPurpose);
      console.log("thin lines:", JSON.stringify(thin));
    }

    // The number of colours asked for is the number given (min-patch.ts).
    if (userSetMaxColours) {
      const held = holdColourCount(remapped, outPalette, outUsage, maxColours, eyeCells);
      if (held.folded.length) console.log("colour count held:", JSON.stringify(held));
    }

    // A Heritage picture with no number of colours chosen drops the colours
    // that add nothing, with no fixed number (Delaney, 28 Dec 2026: a duck
    // came out with 21 colours, many very alike; "a reasonable amount where it
    // doesn't lose the holistic picture or any details without being
    // frivolous"). Shades that look the same once stitched are merged,
    // closest first; then a shade used for a sliver of the design takes its
    // near shade (in shaded artwork a patch of a near shade is a band of
    // shading, not a part of the picture, so patch size does not save it). A
    // colour that stands apart stays, however little it is used; eyes and the
    // background are never merged.
    if (artStyle === "heritage" && !userSetMaxColours) {
      const alike = holdColourCount(remapped, outPalette, outUsage, 1, eyeCells, HERITAGE_SAME_SHADE, Infinity);
      const minor = foldMinorShades(remapped, outPalette, outUsage, HERITAGE_SLIVER, HERITAGE_NEAR_SHADE, eyeCells);
      console.log("heritage colours:", JSON.stringify({ alike: alike.folded.length, minor: minor.folded.length, before: alike.before, after: minor.after }));
    }

    // A picture the stitcher uploads, with no number of colours chosen: shades
    // used for under 2% of the design fold into their nearest shade
    // (min-patch.ts; Delaney, 28 Dec 2026: a tulip went from 23 colours to
    // 10). Before the three-stitch minimum, which tidies after it.
    if (mode === "upload" && !userSetMaxColours && artStyle !== "heritage") {
      const minor = foldMinorShades(remapped, outPalette, outUsage, 0.02, 20, eyeCells, placedOnPurpose);
      console.log("minor shades folded:", JSON.stringify(minor));
    }
    // Flat artwork made in the app, with no number of colours chosen: a near
    // duplicate shade under 2% of the design, scattered in specks along
    // edges, folds into its twin. A shade that makes a part of the picture
    // (a patch of 12 stitches or more: a door, a chimney) stays, as does a
    // colour of its own (Delaney, 28 Dec 2026).
    else if (mode !== "upload" && inputType !== "photo" && !userSetMaxColours && !geometric) {
      const minor = foldMinorShades(remapped, outPalette, outUsage, 0.02, 10, eyeCells, placedOnPurpose, 12, gridW);
      if (minor.folded.length) console.log("near duplicate shades folded:", JSON.stringify(minor));
    }

    // No patch smaller than three stitches (min-patch.ts): last of all, so no
    // later step can leave a single stitch again. Stitches placed on purpose
    // (eyes, lettering, fine lines, kept details, windows, borders) stay. The
    // user's cleanup "off" setting is respected. A Heritage picture keeps its
    // own lone-stitch tidy (lone-stitches.ts) and is not touched again here:
    // its eyes and small features sit against outline and shading, where this
    // step folded a dog's eye into its outline (Delaney, 28 Dec 2026).
    if (confettiMin > 0 && artStyle !== "heritage") {
      // The ground: the "B" entry, or else the commonest stitch round the edge.
      let ground = outPalette.findIndex((p) => p?.id === BACKGROUND_CODE);
      if (ground < 0) {
        const et = new Map<number, number>();
        for (let x = 0; x < gridW; x++) for (const y of [0, gridH - 1]) { const v = remapped[y * gridW + x]; et.set(v, (et.get(v) ?? 0) + 1); }
        for (let y = 0; y < gridH; y++) for (const x of [0, gridW - 1]) { const v = remapped[y * gridW + x]; et.set(v, (et.get(v) ?? 0) + 1); }
        ground = [...et].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
      }
      const minPatch = enforceMinimumPatch(remapped, gridW, gridH, outPalette, outUsage, placedOnPurpose, ground >= 0 ? ground : undefined, 3, "features");
      console.log("three-stitch minimum:", JSON.stringify(minPatch));
    }

    // Final phantom-entry sweep. Five cleanup passes since the last
    // compaction (despeckle, confetti, hole-fill, gap-bridge, stem/base
    // symmetry) can each independently zero out a colour's remaining
    // population -- none of them re-run compaction. floor=1 catches ONLY
    // genuinely-zero entries, so no real design colour (however small) is
    // ever at risk.
    {
      const bgProtectedFinal = new Set<number>();
      for (let i = 0; i < outPalette.length; i++) {
        const [r, g, b] = hexToRgb(outPalette[i].hex);
        // A colour left with no stitches at all (for example the ground
        // colour, once the background has become its own "B" entry) is never
        // protected: it would show in the key with nothing to stitch.
        if ((outUsage[String(i)] ?? 0) <= 0) continue;
        if (isPlainWhite(r, g, b, 230) || segmentAdmittedHexes.has(outPalette[i].hex)) bgProtectedFinal.add(i);
      }
      const finalSweep = cullTinyEntries(
        remapped, outPalette, outUsage, symMap, sections, oldToNew,
        1, { protectedIndices: bgProtectedFinal },
      );
      if (finalSweep.culled) {
        console.log("final phantom-entry sweep:", JSON.stringify({
          removed: finalSweep.culls.map((c) => ({ usage: c.usage, dE: Math.round(c.dE * 100) / 100 })),
        }));
      }
    }





    const pixelsRLE: Array<[number, number]> = [];
    let runIdx = remapped[0], runLen = 1;
    for (let i = 1; i < total; i++) {
      if (remapped[i] === runIdx) { runLen++; }
      else { pixelsRLE.push([runIdx, runLen]); runIdx = remapped[i]; runLen = 1; }
    }
    pixelsRLE.push([runIdx, runLen]);

    // shading already applied above via posterisation + effectiveMaxColours.


    return new Response(
      JSON.stringify({
        width: gridW,
        height: gridH,
        palette: outPalette,
        symMap,
        usage: outUsage,
        sections,
        pixelsRLE,
        ...(geometricAdvice ? { geometricAdvice } : {}),
        confettiRemoved,
        despeckled,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("chart error", err);
    return new Response(
      JSON.stringify({ error: (err as Error).message ?? "Unexpected error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

function frameHasStraightEdges(
  src: Uint8Array, srcW: number, srcH: number, rw: number, rh: number, ox: number, oy: number,
  f: { r0: number; c0: number; r1: number; c1: number },
): boolean {
  const sx = srcW / rw, sy = srcH / rh;
  const X = (c: number) => Math.max(0, Math.min(srcW, Math.round((c - ox) * sx)));
  const Y = (r: number) => Math.max(0, Math.min(srcH, Math.round((r - oy) * sy)));
  // The frame's colour: the source pixels of its border cells.
  let R = 0, G = 0, B = 0, N = 0;
  const addCell = (r: number, c: number) => {
    for (let y = Y(r); y < Y(r + 1); y++) for (let x = X(c); x < X(c + 1); x++) {
      const o = (y * srcW + x) * 3; R += src[o]; G += src[o + 1]; B += src[o + 2]; N++;
    }
  };
  for (let c = f.c0; c <= f.c1; c++) { addCell(f.r0, c); addCell(f.r1, c); }
  for (let r = f.r0 + 1; r < f.r1; r++) { addCell(r, f.c0); addCell(r, f.c1); }
  if (!N) return false;
  R /= N; G /= N; B /= N;
  const near = (o: number) => Math.hypot(src[o] - R, src[o + 1] - G, src[o + 2] - B) < 60;
  // Best straight run along one side: any source row (or column) within the
  // side's stitch, give or take half a stitch, matching along 80% of it.
  const side = (horizontal: boolean, at: number, from: number, to: number) => {
    let best = 0;
    if (horizontal) {
      const x0 = X(from), x1 = X(to + 1);
      for (let y = Math.max(0, Y(at) - Math.round(sy / 2)); y < Math.min(srcH, Y(at + 1) + Math.round(sy / 2)); y++) {
        let hit = 0; for (let x = x0; x < x1; x++) if (near((y * srcW + x) * 3)) hit++;
        best = Math.max(best, hit / Math.max(1, x1 - x0));
      }
    } else {
      const y0 = Y(from), y1 = Y(to + 1);
      for (let x = Math.max(0, X(at) - Math.round(sx / 2)); x < Math.min(srcW, X(at + 1) + Math.round(sx / 2)); x++) {
        let hit = 0; for (let y = y0; y < y1; y++) if (near((y * srcW + x) * 3)) hit++;
        best = Math.max(best, hit / Math.max(1, y1 - y0));
      }
    }
    return best;
  };
  const scores = [side(true, f.r0, f.c0, f.c1), side(true, f.r1, f.c0, f.c1), side(false, f.c0, f.r0, f.r1), side(false, f.c1, f.r0, f.r1)];
  // A frame is a band: the pane inside it and the ground just outside it
  // are other colours, so the edges are edges and not part of a larger area.
  const share = (cells: [number, number][]) => {
    let hit = 0, all = 0;
    for (const [r, c] of cells) for (let y = Y(r); y < Y(r + 1); y++) for (let x = X(c); x < X(c + 1); x++) { all++; if (near((y * srcW + x) * 3)) hit++; }
    return all ? hit / all : 1;
  };
  const inner: [number, number][] = [], outer: [number, number][] = [];
  for (let r = f.r0 + 2; r <= f.r1 - 2; r++) for (let c = f.c0 + 2; c <= f.c1 - 2; c++) inner.push([r, c]);
  for (let c = f.c0 - 1; c <= f.c1 + 1; c++) { outer.push([f.r0 - 1, c]); outer.push([f.r1 + 1, c]); }
  for (let r = f.r0; r <= f.r1; r++) { outer.push([r, f.c0 - 1]); outer.push([r, f.c1 + 1]); }
  const pane = share(inner), ground = share(outer.filter(([r, c]) => r >= oy && c >= ox && r < oy + rh && c < ox + rw));
  console.log("frame straightness:", JSON.stringify({ f: [f.r0, f.c0, f.r1, f.c1], scores: scores.map((v) => +v.toFixed(2)), pane: +pane.toFixed(2), ground: +ground.toFixed(2) }));
  return scores.every((v) => v >= 0.8) && pane < 0.4 && ground < 0.5;
}

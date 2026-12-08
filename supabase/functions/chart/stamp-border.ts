// stamp-border.ts: moved out of index.ts unchanged.

import { hexToRgb, nearestPaletteIndex, type Raw, type Rgb } from "./colour-match.ts";
import { shapeMask } from "./shape-outline.ts";
import {
  depthsForMask,
  shapedFrameCells,
  accentsAroundShape,
  stampsAroundShape,
} from "./shape-aware-border.ts";

export type BorderInput = { style?: string; colors?: (string | null | undefined)[] } | null | undefined;

export function stampBorderOnGrid(
  remapped: Uint16Array,
  gridW: number,
  gridH: number,
  border: BorderInput,
  palette: Raw[],
  palRgb: Rgb[],
  outPalette: Array<{ id: string; name: string; family: string; hex: string }>,
  sections: Array<{ name: string; paletteIndexes: number[] }>,
  outUsage: Record<string, number>,
  oldToNew: Map<number, number>,
  shape: string | null,
  canvasWidthInches: number,
  canvasHeightInches: number,
) {
  const style = (border?.style ?? "none").toLowerCase();
  const supported = new Set(["simple", "double", "ornate", "star", "floral", "folk"]);
  if (!supported.has(style)) return;
  const rawColors = (border?.colors ?? []).filter(
    (c): c is string => typeof c === "string" && /^#?[0-9a-fA-F]{6}$/.test(c.replace("#", "")),
  );
  if (!rawColors.length) return;

  // Shape geometry -- mirrors border-layers.ts's borderToLayer exactly.
  // `unrestricted` is true for a rectangle (or no shape), which routes
  // every branch below back to the original, byte-identical rectangle code.
  const mask = shape && shape !== "rectangle"
    ? shapeMask(shape, gridW, gridH, canvasWidthInches, canvasHeightInches)
    : null;
  const { grid: shapeGrid, depths, unrestricted } = depthsForMask(mask, gridW, gridH);
  const shaped = !unrestricted;

  function ensureColor(hex: string): number {
    const rgb = hexToRgb(hex.startsWith("#") ? hex : `#${hex}`);
    const palIdx = nearestPaletteIndex(rgb, palRgb);
    const existing = oldToNew.get(palIdx);
    if (existing !== undefined) return existing;
    const newIdx = outPalette.length;
    const p = palette[palIdx];
    outPalette.push({ id: p.id, name: p.n, family: p.f, hex: p.hex });
    oldToNew.set(palIdx, newIdx);
    let sec = sections.find((s) => s.name === p.f);
    if (!sec) {
      sec = { name: p.f, paletteIndexes: [] };
      sections.push(sec);
    }
    sec.paletteIndexes.push(newIdx);
    outUsage[String(newIdx)] = 0;
    return newIdx;
  }

  function setPx(x: number, y: number, ci: number) {
    if (x < 0 || y < 0 || x >= gridW || y >= gridH) return;
    const i = y * gridW + x;
    const old = remapped[i];
    if (old === ci) return;
    remapped[i] = ci;
    const oldKey = String(old);
    outUsage[oldKey] = Math.max(0, (outUsage[oldKey] ?? 0) - 1);
    const newKey = String(ci);
    outUsage[newKey] = (outUsage[newKey] ?? 0) + 1;
  }

  /** Only paint where the shape allows. On a rectangle this is every cell. */
  function setPxInShape(x: number, y: number, ci: number) {
    if (x < 0 || y < 0 || x >= gridW || y >= gridH) return;
    if (shaped && depths[y * gridW + x] < 0) return;
    setPx(x, y, ci);
  }

  function drawFrame(inset: number, thickness: number, ci: number) {
    if (shaped) {
      for (const p of shapedFrameCells(depths, gridW, gridH, inset, thickness)) {
        setPx(p.x, p.y, ci);
      }
      return;
    }
    for (let t = 0; t < thickness; t++) {
      const o = inset + t;
      if (o * 2 + 1 >= gridW || o * 2 + 1 >= gridH) return;
      for (let x = o; x <= gridW - 1 - o; x++) {
        setPx(x, o, ci);
        setPx(x, gridH - 1 - o, ci);
      }
      for (let y = o; y <= gridH - 1 - o; y++) {
        setPx(o, y, ci);
        setPx(gridW - 1 - o, y, ci);
      }
    }
  }

  const thickness = Math.max(1, Math.min(2, Math.round(Math.min(gridW, gridH) / 120)));
  const inset = Math.max(2, Math.min(5, Math.round(Math.min(gridW, gridH) / 40)));

  if (style === "simple") {
    drawFrame(inset, thickness, ensureColor(rawColors[0]));
    return;
  }
  if (style === "double") {
    const c1 = ensureColor(rawColors[0]);
    const c2 = ensureColor(rawColors[1] ?? rawColors[0]);
    drawFrame(inset, thickness, c1);
    drawFrame(inset + thickness + 1, thickness, c2);
    return;
  }
  if (style === "ornate") {
    const c1 = ensureColor(rawColors[0]);
    const c2 = ensureColor(rawColors[1] ?? rawColors[0]);
    const c3 = ensureColor(rawColors[2] ?? rawColors[1] ?? rawColors[0]);
    // Outer frame thicker than inner, to match the preview.
    const outerThickness = Math.max(2, thickness + 1);
    const innerThickness = 1;
    drawFrame(inset, outerThickness, c1);
    drawFrame(inset + outerThickness + 1, innerThickness, c2);
    const r = 2;
    const stampDiamond = (cx: number, cy: number, fill: number, inner?: number) => {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) + Math.abs(dy) <= r) setPxInShape(cx + dx, cy + dy, fill);
        }
      }
      if (inner !== undefined) setPxInShape(cx, cy, inner);
    };
    if (shaped) {
      // A circle has no corners and no "edge midpoints", so the honest
      // generalisation of "4 corners + 4 midpoints" is 8 evenly spaced accents
      // around the ring. The alternating plain/centred pattern is preserved so
      // the style still reads as ornate rather than as a plain dotted ring.
      const accents = accentsAroundShape(shapeGrid, inset, 8);
      accents.points.forEach((p, i) => {
        if (i % 2 === 0) stampDiamond(p.x, p.y, c3);
        else stampDiamond(p.x, p.y, c3, c1);
      });
    } else {
      // Corner medallions
      const corners: Array<[number, number]> = [
        [inset, inset],
        [gridW - 1 - inset, inset],
        [inset, gridH - 1 - inset],
        [gridW - 1 - inset, gridH - 1 - inset],
      ];
      for (const [cx, cy] of corners) stampDiamond(cx, cy, c3);
      // Mid-edge baubles (centered on each side along the outer frame).
      const midX = Math.floor(gridW / 2);
      const midY = Math.floor(gridH / 2);
      stampDiamond(midX, inset, c3, c1);
      stampDiamond(midX, gridH - 1 - inset, c3, c1);
      stampDiamond(inset, midY, c3, c1);
      stampDiamond(gridW - 1 - inset, midY, c3, c1);
    }
    return;
  }

  // ---- Motif borders: spaced repeating stamps along each edge ----
  type Stamp = { w: number; h: number; cells: number[] };
  const STAMPS: Record<string, Stamp> = {
    // 8-point star: horizontal + vertical + 2 diagonals through the centre.
    star: {
      w: 7, h: 7, cells: [
        1,0,0,1,0,0,1,
        0,1,0,1,0,1,0,
        0,0,1,1,1,0,0,
        1,1,1,1,1,1,1,
        0,0,1,1,1,0,0,
        0,1,0,1,0,1,0,
        1,0,0,1,0,0,1,
      ],
    },
    flower: {
      w: 5, h: 5, cells: [
        0,0,1,0,0,
        0,1,1,1,0,
        1,1,2,1,1,
        0,1,1,1,0,
        0,0,1,0,0,
      ],
    },
    // Folk-art zigzag tooth (triangle).
    tooth: {
      w: 5, h: 5, cells: [
        0,0,1,0,0,
        0,1,1,1,0,
        0,1,1,1,0,
        1,1,1,1,1,
        1,1,1,1,1,
      ],
    },
    diamond: {
      w: 5, h: 5, cells: [
        0,0,1,0,0,
        0,1,1,1,0,
        1,1,1,1,1,
        0,1,1,1,0,
        0,0,1,0,0,
      ],
    },
  };

  function placeStamp(stamp: Stamp, cx: number, cy: number, palIdxs: number[]) {
    const x0 = cx - Math.floor(stamp.w / 2);
    const y0 = cy - Math.floor(stamp.h / 2);
    for (let y = 0; y < stamp.h; y++) {
      for (let x = 0; x < stamp.w; x++) {
        const v = stamp.cells[y * stamp.w + x];
        // Clipped to the shape so a stamp near a curved edge cannot spill
        // outside the canvas; on a rectangle setPxInShape === setPx.
        if (v > 0) setPxInShape(x0 + x, y0 + y, palIdxs[v - 1] ?? palIdxs[0]);
      }
    }
  }

  // Evenly distribute stamps along a single edge segment of `edgeLen` cells,
  // using a target pitch (stamp + gap) so spacing matches across axes.
  function distributeWithPitch(edgeLen: number, stampSize: number, targetPitch: number): number[] {
    if (edgeLen < stampSize) return [];
    const n = Math.max(0, Math.round((edgeLen - stampSize) / targetPitch) + 1);
    if (n <= 0) return [];
    if (n === 1) return [Math.floor(edgeLen / 2)];
    const step = (edgeLen - stampSize) / (n - 1);
    const positions: number[] = [];
    for (let i = 0; i < n; i++) {
      positions.push(Math.round(i * step) + Math.floor(stampSize / 2));
    }
    return positions;
  }

  // Build the sequence of stamps for each motif style. The first entry is also
  // used as the corner stamp (placed once, upright, at each corner). The
  // remaining edge stamps alternate through the full sequence.
  type StampEntry = { stamp: Stamp; palSlots: number[] };
  let cornerEntry: StampEntry | null = null;
  let edgeSequence: StampEntry[] = [];
  if (style === "star") {
    const c1 = ensureColor(rawColors[0]);
    const s: StampEntry = { stamp: STAMPS.star, palSlots: [c1] };
    cornerEntry = s;
    edgeSequence = [s];
  } else if (style === "floral") {
    const petal = ensureColor(rawColors[0]);
    const center = ensureColor(rawColors[1] ?? rawColors[0]);
    const s: StampEntry = { stamp: STAMPS.flower, palSlots: [petal, center] };
    cornerEntry = s;
    edgeSequence = [s];
  } else if (style === "folk") {
    const toothC = ensureColor(rawColors[0]);
    const diamondC = ensureColor(rawColors[1] ?? rawColors[0]);
    const motifInset = Math.max(2, Math.min(6, Math.round(Math.min(gridW, gridH) / 50)));
    const TW = 5; // tooth base width
    const TD = 3; // tooth depth
    // Build a tooth (triangle) row along an edge.
    // edge: 'top' | 'bottom' | 'left' | 'right'
    const stampTooth = (edge: string, base: number, pos: number) => {
      // pos = center along edge axis. base = outer row/col.
      for (let d = 0; d < TD; d++) {
        const halfW = Math.max(0, Math.floor((TW - 1) / 2) - d);
        for (let k = -halfW; k <= halfW; k++) {
          if (edge === "top") setPx(pos + k, base + d, toothC);
          else if (edge === "bottom") setPx(pos + k, base - d, toothC);
          else if (edge === "left") setPx(base + d, pos + k, toothC);
          else setPx(base - d, pos + k, toothC);
        }
      }
    };
    if (shaped) {
      // Folk's teeth are DIRECTIONAL — each one points inward from its edge.
      // On a curve "inward" rotates continuously, and quarter turns are the
      // only lossless rotation on a stitch grid: anything else resamples the
      // stamp and destroys it. Rather than emit teeth at wrong angles, the
      // shaped path draws only the non-directional diamond chain (same
      // decision as border-layers.ts's borderToLayer).
      const dInsetShaped = motifInset + TD + 2;
      const run = stampsAroundShape(shapeGrid, dInsetShaped, 5);
      const dRadiusShaped = 1;
      for (const p of run.points) {
        for (let dy = -dRadiusShaped; dy <= dRadiusShaped; dy++) {
          for (let dx = -dRadiusShaped; dx <= dRadiusShaped; dx++) {
            if (Math.abs(dx) + Math.abs(dy) <= dRadiusShaped) {
              setPxInShape(p.x + dx, p.y + dy, diamondC);
            }
          }
        }
      }
      return;
    }
    // Pack teeth tightly along each edge.
    const innerLeft = motifInset + Math.floor(TW / 2);
    const innerRight = gridW - 1 - motifInset - Math.floor(TW / 2);
    const innerTop = motifInset + Math.floor(TW / 2);
    const innerBot = gridH - 1 - motifInset - Math.floor(TW / 2);
    const hCount = Math.max(0, Math.floor((innerRight - innerLeft) / TW) + 1);
    const vCount = Math.max(0, Math.floor((innerBot - innerTop) / TW) + 1);
    const hStep = hCount > 1 ? (innerRight - innerLeft) / (hCount - 1) : 0;
    const vStep = vCount > 1 ? (innerBot - innerTop) / (vCount - 1) : 0;
    for (let i = 0; i < hCount; i++) {
      const x = Math.round(innerLeft + i * hStep);
      stampTooth("top", motifInset, x);
      stampTooth("bottom", gridH - 1 - motifInset, x);
    }
    for (let i = 0; i < vCount; i++) {
      const y = Math.round(innerTop + i * vStep);
      stampTooth("left", motifInset, y);
      stampTooth("right", gridW - 1 - motifInset, y);
    }
    // Inner row of small diamonds, inset further from the teeth.
    const dInset = motifInset + TD + 2;
    const dRadius = 1;
    const dPitch = 5;
    const drawDiamond = (cx: number, cy: number) => {
      for (let dy = -dRadius; dy <= dRadius; dy++) {
        for (let dx = -dRadius; dx <= dRadius; dx++) {
          if (Math.abs(dx) + Math.abs(dy) <= dRadius) setPx(cx + dx, cy + dy, diamondC);
        }
      }
    };
    const dLeft = dInset + dRadius + 2;
    const dRight = gridW - 1 - dInset - dRadius - 2;
    const dTop = dInset + dRadius + 2;
    const dBot = gridH - 1 - dInset - dRadius - 2;
    const dhCount = Math.max(0, Math.floor((dRight - dLeft) / dPitch) + 1);
    const dvCount = Math.max(0, Math.floor((dBot - dTop) / dPitch) + 1);
    const dhStep = dhCount > 1 ? (dRight - dLeft) / (dhCount - 1) : 0;
    const dvStep = dvCount > 1 ? (dBot - dTop) / (dvCount - 1) : 0;
    for (let i = 0; i < dhCount; i++) {
      const x = Math.round(dLeft + i * dhStep);
      drawDiamond(x, dInset);
      drawDiamond(x, gridH - 1 - dInset);
    }
    for (let i = 0; i < dvCount; i++) {
      const y = Math.round(dTop + i * dvStep);
      drawDiamond(dInset, y);
      drawDiamond(gridW - 1 - dInset, y);
    }
    return;
  }

  if (cornerEntry && edgeSequence.length) {
    const motifInset = Math.max(2, Math.min(6, Math.round(Math.min(gridW, gridH) / 50)));
    const sW = cornerEntry.stamp.w;
    const sH = cornerEntry.stamp.h;
    const stampSize = Math.max(sW, sH);
    const targetGap = 3;
    const targetPitch = stampSize + targetGap;

    if (shaped) {
      // Star and flower are ROTATIONALLY SYMMETRIC — they read the same
      // whichever way the contour is heading — so unlike folk's teeth they can
      // follow a curve with no rotation at all. Even spacing around the traced
      // contour replaces the four-corners-plus-edges layout, which has no
      // meaning on a shape without corners.
      const inwardFromEdge = motifInset + Math.floor(stampSize / 2);
      const run = stampsAroundShape(shapeGrid, inwardFromEdge, targetPitch);
      for (const p of run.points) {
        placeStamp(cornerEntry.stamp, p.x, p.y, cornerEntry.palSlots);
      }
      return;
    }

    // Corner stamps — one upright stamp in each corner.
    const cornerXs = [motifInset + Math.floor(sW / 2), gridW - 1 - motifInset - Math.floor(sW / 2)];
    const cornerYs = [motifInset + Math.floor(sH / 2), gridH - 1 - motifInset - Math.floor(sH / 2)];
    for (const cy of cornerYs) {
      for (const cx of cornerXs) {
        placeStamp(cornerEntry.stamp, cx, cy, cornerEntry.palSlots);
      }
    }

    // Edge stamps between the corners (no overlap with corner stamps).
    const innerXStart = cornerXs[0] + Math.ceil(sW / 2) + targetGap;
    const innerXEnd = cornerXs[1] - Math.ceil(sW / 2) - targetGap;
    const innerYStart = cornerYs[0] + Math.ceil(sH / 2) + targetGap;
    const innerYEnd = cornerYs[1] - Math.ceil(sH / 2) - targetGap;
    const innerW = Math.max(0, innerXEnd - innerXStart);
    const innerH = Math.max(0, innerYEnd - innerYStart);

    const xs = distributeWithPitch(innerW, sW, targetPitch).map((p) => innerXStart + p);
    const ys = distributeWithPitch(innerH, sH, targetPitch).map((p) => innerYStart + p);

    let seqIdx = 0;
    const nextStamp = () => {
      const s = edgeSequence[seqIdx % edgeSequence.length];
      seqIdx++;
      return s;
    };

    const topY = cornerYs[0];
    const botY = cornerYs[1];
    const leftX = cornerXs[0];
    const rightX = cornerXs[1];

    for (const x of xs) {
      const s = nextStamp();
      placeStamp(s.stamp, x, topY, s.palSlots);
    }
    for (const x of xs) {
      const s = nextStamp();
      placeStamp(s.stamp, x, botY, s.palSlots);
    }
    for (const y of ys) {
      const s = nextStamp();
      placeStamp(s.stamp, leftX, y, s.palSlots);
    }
    for (const y of ys) {
      const s = nextStamp();
      placeStamp(s.stamp, rightX, y, s.palSlots);
    }
  }
}

// Where a scene picture goes on the canvas, and what size of picture to ask for.
//
// A single motif is fitted inside a shape's safe area so nothing of it is cut
// off. A scene is different: like a hand-painted canvas it fills the whole
// shape, right into the toe and heel of a stocking, and the outline trims it
// (Delaney, 31 Dec 2026). On a stocking it stops at a plain cuff band kept for
// a name.
//
// All rects are fractions of the whole canvas (x, y, w, h in 0..1).

import type { CanvasShape } from "./canvasShapes";
import { outlineMarginFraction, shapeOutline } from "./canvasShapeOutline";

export type NormRect = { x: number; y: number; w: number; h: number };

/** Share of a stocking's height, from the top of its outline, kept as a plain
 *  cuff band for a name. Hand-painted stockings give the cuff about an
 *  eighth to a seventh of their height. */
export const STOCKING_CUFF = 0.14;

/** The box round the shape's outline (the whole canvas for a rectangle). */
function outlineBox(shape: CanvasShape, wIn: number, hIn: number): NormRect {
  const { mfx, mfy } = outlineMarginFraction(shape, wIn, hIn);
  return { x: mfx, y: mfy, w: 1 - 2 * mfx, h: 1 - 2 * mfy };
}

/** Rows of the stitch grid the cuff takes, and the row the scene starts on. */
function cuffRows(wIn: number, hIn: number, mesh: number): { top: number; bottom: number; gridH: number } {
  const box = outlineBox("stocking", wIn, hIn);
  const gridH = Math.max(1, Math.round(hIn * mesh));
  const top = Math.round(box.y * gridH);
  const rows = Math.max(1, Math.round(STOCKING_CUFF * box.h * gridH));
  return { top, bottom: top + rows, gridH };
}

/** The stocking's plain cuff band, whole stitches deep; null for other shapes. */
export function cuffBand(shape: CanvasShape, wIn: number, hIn: number, mesh: number): NormRect | null {
  if (shape !== "stocking" || !(wIn > 0) || !(hIn > 0) || !(mesh > 0)) return null;
  const box = outlineBox(shape, wIn, hIn);
  const { top, bottom, gridH } = cuffRows(wIn, hIn, mesh);
  return { x: box.x, y: top / gridH, w: box.w, h: (bottom - top) / gridH };
}

/**
 * The part of the canvas a scene covers. `free` is the area inside any border
 * (rectangles); shaped canvases use the box round their outline, and a
 * stocking leaves its cuff band plain. The cuff's edge falls between two rows
 * of stitches so the band ends in a clean straight line.
 */
export function sceneArea(shape: CanvasShape, wIn: number, hIn: number, mesh: number, free: NormRect): NormRect {
  if (shape === "rectangle" || shape === "brick") return free;
  const box = outlineBox(shape, wIn, hIn);
  if (shape !== "stocking" || !(mesh > 0)) return box;
  const { bottom, gridH } = cuffRows(wIn, hIn, mesh);
  const y = bottom / gridH;
  return { x: box.x, y, w: box.w, h: box.y + box.h - y };
}

/** Width over height of a canvas area, in inches. */
export function areaAspect(area: NormRect, wIn: number, hIn: number): number {
  return (area.w * wIn) / Math.max(1e-6, area.h * hIn);
}

/** The part of a picture shown when it covers an area of the given shape:
 *  the middle, with the overflow trimmed off equally on both sides. */
export function coverSource(imgW: number, imgH: number, aspect: number): { sx: number; sy: number; sw: number; sh: number } {
  if (!(imgW > 0) || !(imgH > 0) || !(aspect > 0)) return { sx: 0, sy: 0, sw: imgW, sh: imgH };
  if (imgW / imgH > aspect) {
    const sw = imgH * aspect;
    return { sx: (imgW - sw) / 2, sy: 0, sw, sh: imgH };
  }
  const sh = imgW / aspect;
  return { sx: 0, sy: (imgH - sh) / 2, sw: imgW, sh };
}

/**
 * The picture size to ask for so a scene needs little trimming: the area's own
 * proportions (held between 1:3 and 3:1), about 1.3 million pixels, each side
 * a multiple of 16. The generator falls back to the nearest standard size
 * where a model takes only those.
 */
export function generationSize(aspect: number): { width: number; height: number } {
  const a = Math.min(3, Math.max(1 / 3, aspect > 0 ? aspect : 1));
  const pixels = 1280 * 1024;
  const r16 = (v: number) => Math.max(256, Math.round(v / 16) * 16);
  let height = r16(Math.sqrt(pixels / a));
  let width = r16(height * a);
  // Rounding to 16s can tip a picture at the limit just past 1:3 or 3:1.
  while (width / height < 1 / 3) width += 16;
  while (width / height > 3) height += 16;
  return { width, height };
}

/** How the scene should be laid out for the shape it fills, in words for the
 *  image model. */
export function sceneComposition(shape: CanvasShape, aspect: number): string {
  const orient = aspect < 0.85 ? "tall upright" : aspect > 1.18 ? "wide" : "square";
  const fill = `The scene is composed for a ${orient} picture and fills it completely, right to every edge.`;
  if (shape === "stocking") {
    // The leg of the outline runs down the right; the foot points left along
    // the bottom. The top left beside the leg and the bottom right corner are
    // cut away.
    return `${fill} The left-hand side of the upper part and the bottom-right corner will be trimmed away, so keep the main subjects in the middle and right of the upper part and spread across the lower part, with the ground or sky carrying on everywhere.`;
  }
  if (shape === "circle" || shape === "oval") {
    return `${fill} The corners will be trimmed into a round shape, so keep the main subjects towards the middle, with the ground or sky carrying on into the corners.`;
  }
  return fill;
}

/** The middle of the stocking's cuff band (where a name goes), as a fraction
 *  of the canvas: halfway down the band and halfway across the outline there. */
export function cuffCentre(wIn: number, hIn: number, mesh: number): { x: number; y: number } | null {
  const band = cuffBand("stocking", wIn, hIn, mesh);
  const pts = shapeOutline("stocking");
  if (!band || !pts) return null;
  const box = outlineBox("stocking", wIn, hIn);
  const yMid = band.y + band.h / 2;
  const fy = (yMid - box.y) / box.h;
  const xs: number[] = [];
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [x1, y1] = pts[j], [x2, y2] = pts[i];
    if ((y1 > fy) !== (y2 > fy)) xs.push(x1 + ((fy - y1) * (x2 - x1)) / (y2 - y1));
  }
  if (xs.length < 2) return { x: box.x + box.w / 2, y: yMid };
  const fx = (Math.min(...xs) + Math.max(...xs)) / 2;
  return { x: box.x + fx * box.w, y: yMid };
}

/** Shapes whose scene is painted inside the outline (a rectangle fills its
 *  whole picture, so needs no outline). */
export function hasSceneOutline(shape: CanvasShape): boolean {
  return shape === "stocking" || shape === "circle" || shape === "oval";
}

/** Stitches the painted scene runs past the cut line, so the stitches along
 *  the outline are covered too. */
export const SCENE_BLEED_STITCHES = 2;

/**
 * The shape's outline in the pixels of a picture of `pxW` x `pxH` that covers
 * the scene area exactly: what the image model is asked to paint inside, and
 * how far past the outline it should run (in pixels). Points above the top of
 * the picture (a stocking's cuff) are kept; drawing clips them.
 */
export function sceneOutlinePx(
  shape: CanvasShape, wIn: number, hIn: number, mesh: number, area: NormRect, pxW: number, pxH: number,
): { points: [number, number][]; bleed: number } | null {
  if (!hasSceneOutline(shape)) return null;
  const pts = shapeOutline(shape);
  if (!pts) return null;
  const box = outlineBox(shape, wIn, hIn);
  const points = pts.map(([fx, fy]): [number, number] => [
    ((box.x + fx * box.w - area.x) / area.w) * pxW,
    ((box.y + fy * box.h - area.y) / area.h) * pxH,
  ]);
  const stitchPx = pxW / Math.max(1, area.w * wIn * mesh);
  return { points, bleed: SCENE_BLEED_STITCHES * stitchPx };
}

/**
 * The scene's shape as an SVG mask for a box covering the scene area, for the
 * small previews (CSS mask-image, sized 100% 100%): opaque inside the outline,
 * clear outside, so nothing of the picture shows past the edge of the canvas
 * shape (Delaney, 31 Dec 2026). `bleedStitches` widens it past the line.
 * Null for shapes with no outline (a rectangle shows its whole area).
 */
export function sceneMaskSvg(
  shape: CanvasShape, wIn: number, hIn: number, mesh: number, area: NormRect, bleedStitches = 0,
): string | null {
  const pxW = 1000;
  const pxH = Math.max(1, Math.round(pxW / Math.max(1e-6, areaAspect(area, wIn, hIn))));
  const outline = sceneOutlinePx(shape, wIn, hIn, mesh, area, pxW, pxH);
  if (!outline) return null;
  const d = outline.points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("") + "Z";
  const stroke = bleedStitches > 0
    ? ` stroke="#000" stroke-linejoin="round" stroke-width="${((2 * outline.bleed * bleedStitches) / SCENE_BLEED_STITCHES).toFixed(2)}"`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pxW} ${pxH}" preserveAspectRatio="none"><path d="${d}" fill="#000"${stroke}/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/**
 * Where the stitcher has placed the scene in its shape (Delaney, 31 Dec 2026:
 * let the user choose the part and size of the scene). `zoom` 1 fills the
 * shape's area exactly, as the picture was made for it; up to SCENE_MAX_ZOOM
 * enlarges it. `cx`, `cy` are the middle of the part shown, as fractions of
 * the picture. Smaller than 1 would leave bare canvas inside the shape.
 */
export type ScenePlace = { zoom: number; cx: number; cy: number };
export const SCENE_MAX_ZOOM = 3;

/** The part of the picture shown in an area of the given shape (width over
 *  height), for a placement; the whole cover-fit when there is none. Always
 *  inside the picture, so the area is always covered. */
export function placedSource(
  imgW: number, imgH: number, aspect: number, place: ScenePlace | null | undefined,
): { sx: number; sy: number; sw: number; sh: number } {
  const cover = coverSource(imgW, imgH, aspect);
  if (!place) return cover;
  const zoom = Math.min(SCENE_MAX_ZOOM, Math.max(1, place.zoom || 1));
  const sw = cover.sw / zoom, sh = cover.sh / zoom;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const sx = clamp(place.cx * imgW - sw / 2, 0, imgW - sw);
  const sy = clamp(place.cy * imgH - sh / 2, 0, imgH - sh);
  return { sx, sy, sw, sh };
}

/** The placement for a given part of the picture, kept within it: what a drag
 *  or a change of size becomes. */
export function placeFor(
  imgW: number, imgH: number, aspect: number, zoom: number, cx: number, cy: number,
): ScenePlace {
  const z = Math.min(SCENE_MAX_ZOOM, Math.max(1, zoom));
  const s = placedSource(imgW, imgH, aspect, { zoom: z, cx, cy });
  return { zoom: z, cx: (s.sx + s.sw / 2) / imgW, cy: (s.sy + s.sh / 2) / imgH };
}

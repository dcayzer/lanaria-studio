// The canvas shape, drawn for the image model, so a scene is painted inside
// it and composed for it rather than trimmed to it afterwards (Delaney,
// 31 Dec 2026: a farmyard on a stocking lost most of its barn and animals to
// the outline).
//
// Two PNGs the size of the picture asked for, covering the scene area
// exactly (scene-area.ts):
//  - the picture: white, with the shape filled in a pale grey so the model
//    can see it;
//  - the mask: opaque white, clear inside the shape. The model paints where
//    the mask is clear.
// The shape is drawn a couple of stitches larger than the cut line, so the
// stitches along the outline are painted too.

import type { CanvasShape } from "./canvasShapes";
import { sceneOutlinePx, type NormRect } from "./scene-area";

export interface SceneGuide {
  image: string; mask: string; width: number; height: number;
  /** The same picture, small: FLUX takes reference pictures under 512 px. */
  ref: string;
}

/** Longest side of the small reference picture, in 16s under 512. */
const REF_SIDE = 496;

export function sceneGuide(
  shape: CanvasShape, wIn: number, hIn: number, mesh: number, area: NormRect, width: number, height: number,
): SceneGuide | null {
  const outline = sceneOutlinePx(shape, wIn, hIn, mesh, area, width, height);
  if (!outline || typeof document === "undefined") return null;
  const draw = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    outline.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    // The bleed: a stroke twice as wide reaches that far past the line.
    ctx.lineWidth = outline.bleed * 2;
    ctx.lineJoin = "round";
    ctx.stroke();
  };
  const canvas = (fill: (ctx: CanvasRenderingContext2D) => void, w = width, h = height) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    fill(ctx);
    return c.toDataURL("image/png");
  };
  const paintShape = (w: number, h: number) => (ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.scale(w / width, h / height);
    ctx.fillStyle = ctx.strokeStyle = "#d8d8d8";
    draw(ctx);
  };
  const image = canvas(paintShape(width, height));
  const k = REF_SIDE / Math.max(width, height);
  const rw = Math.max(16, Math.round((width * k) / 16) * 16), rh = Math.max(16, Math.round((height * k) / 16) * 16);
  const ref = canvas(paintShape(rw, rh), rw, rh);
  const mask = canvas((ctx) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = ctx.strokeStyle = "#000000";
    draw(ctx);
  });
  return image && mask && ref ? { image, mask, width, height, ref } : null;
}

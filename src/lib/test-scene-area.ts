// bun run src/lib/test-scene-area.ts
import { areaAspect, coverSource, cuffBand, cuffCentre, generationSize, placedSource, placeFor, SCENE_MAX_ZOOM, sceneArea, sceneMaskSvg, sceneOutlinePx, STOCKING_CUFF } from "./scene-area";
import { shapeMask } from "./canvas-shape-mask";
import { outlineMarginFraction } from "./canvasShapeOutline";

let failed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { failed++; console.log("FAIL", msg); } else console.log("ok  ", msg); };
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) <= e;

const full = { x: 0, y: 0, w: 1, h: 1 };

// Rectangle: the area inside the border, unchanged.
{
  const free = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  const a = sceneArea("rectangle", 8, 8, 14, free);
  ok(a === free, "a rectangle's scene fills the area inside its border");
  ok(cuffBand("rectangle", 8, 8, 14) === null, "only a stocking has a cuff");
}

// Circle: the box round the outline.
{
  const { mfx, mfy } = outlineMarginFraction("circle", 8, 8);
  const a = sceneArea("circle", 8, 8, 14, full);
  ok(near(a.x, mfx) && near(a.y, mfy) && near(a.w, 1 - 2 * mfx) && near(a.h, 1 - 2 * mfy), "a round canvas's scene fills the box round its outline");
}

// Stocking: the scene starts below the cuff, both on a row boundary, and the
// two meet with no gap.
for (const [w, h, mesh] of [[6.9, 14, 14], [8, 18, 13], [5.3, 11, 18]] as const) {
  const cuff = cuffBand("stocking", w, h, mesh)!;
  const a = sceneArea("stocking", w, h, mesh, full);
  const gridH = Math.round(h * mesh);
  const { mfy } = outlineMarginFraction("stocking", w, h);
  ok(near(cuff.y + cuff.h, a.y), `cuff and scene meet (${w}x${h} @${mesh})`);
  ok(near((a.y * gridH) % 1, 0) || near((a.y * gridH) % 1, 1), `scene starts on a whole row (${w}x${h} @${mesh})`);
  const share = cuff.h / (1 - 2 * mfy);
  ok(Math.abs(share - STOCKING_CUFF) < 1.5 / (gridH * (1 - 2 * mfy)), `cuff is about ${STOCKING_CUFF} of the stocking (${share.toFixed(3)})`);
  ok(near(a.y + a.h, 1 - mfy), "scene runs to the sole");
}

// Cover: the middle of the picture, in the area's proportions.
{
  const s = coverSource(1024, 1536, 0.5);
  ok(near(s.sw / s.sh, 0.5) && near(s.sx, 128) && near(s.sy, 0), "a wider picture loses equal strips at both sides");
  const t = coverSource(1024, 1024, 2);
  ok(near(t.sw / t.sh, 2) && near(t.sy, 256), "a taller picture loses equal strips top and bottom");
}

// Picture size: the area's proportions, sides in 16s, within 1:3 to 3:1.
{
  for (const a of [0.3, 0.45, 1, 1.6, 4]) {
    const { width, height } = generationSize(a);
    const want = Math.min(3, Math.max(1 / 3, a));
    ok(width % 16 === 0 && height % 16 === 0, `size ${width}x${height} in 16s`);
    ok(Math.abs(width / height - want) < 0.03, `size ${width}x${height} is about ${want.toFixed(2)}`);
    ok(width * height >= 655360 && width * height <= 8294400, `size ${width}x${height} within the model's pixel limits`);
  }
}

// The cuff's middle sits inside the band, across the leg (to the right of the
// box's middle: the leg is on the right, the foot points left).
{
  const c = cuffCentre(6.9, 14, 14)!;
  const band = cuffBand("stocking", 6.9, 14, 14)!;
  ok(c.y > band.y && c.y < band.y + band.h, "the cuff's middle is inside the band");
  ok(c.x > 0.5 && c.x < band.x + band.w, `the cuff's middle is across the leg (${c.x.toFixed(3)})`);
}

// The outline the image model paints inside lines up with the chart's own
// outline: a stitch inside the chart's shape is inside the picture's outline,
// and the picture's outline is no more than a stitch or so off the chart's.
{
  const [w, h, mesh] = [6.9, 14, 14];
  const area = sceneArea("stocking", w, h, mesh, full);
  const pxW = 768, pxH = 1712;
  const o = sceneOutlinePx("stocking", w, h, mesh, area, pxW, pxH)!;
  const gw = Math.round(w * mesh), gh = Math.round(h * mesh);
  const m = shapeMask("stocking", gw, gh, w, h);
  const inside = (x: number, y: number) => {
    let c = false;
    for (let i = 0, j = o.points.length - 1; i < o.points.length; j = i++) {
      const [xi, yi] = o.points[i], [xj, yj] = o.points[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  let agree = 0, total = 0, outsideButMarked = 0;
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    // The stitch's middle, in the picture's pixels.
    const cx = ((gx + 0.5) / gw - area.x) / area.w * pxW, cy = ((gy + 0.5) / gh - area.y) / area.h * pxH;
    if (cy < 0 || cy > pxH || cx < 0 || cx > pxW) continue;
    total++;
    if (inside(cx, cy) === m[gy][gx]) agree++;
    else if (m[gy][gx]) outsideButMarked++;
  }
  ok(agree === total, `chart outline and picture outline agree on every stitch (${agree}/${total})`);
  ok(o.bleed > 0 && o.bleed < pxW / 10, `the paint runs a little past the outline (${o.bleed.toFixed(1)} px)`);
  ok(sceneOutlinePx("rectangle", 8, 8, 14, full, 1024, 1024) === null, "a rectangle needs no outline");
}

// The previews' mask: the outline, filled, over the scene area's own box.
{
  const area = sceneArea("stocking", 6.9, 14, 14, full);
  const css = sceneMaskSvg("stocking", 6.9, 14, 14, area)!;
  ok(css.startsWith('url("data:image/svg+xml,') && css.endsWith('")'), "the preview mask is an SVG for CSS");
  const svg = decodeURIComponent(css.slice(24, -2));
  const vb = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)!;
  ok(near(Number(vb[1]) / Number(vb[2]), areaAspect(area, 6.9, 14), 0.01), "the mask has the scene area's proportions");
  ok(svg.includes('fill="#000"') && !svg.includes("stroke-width"), "the previews cut at the line itself");
  ok(/stroke-width="[\d.]+"/.test(decodeURIComponent(sceneMaskSvg("stocking", 6.9, 14, 14, area, 2)!)), "a bleed widens it");
  // Some of the outline lies above the scene area (the cuff); the rest inside it.
  const ys = [...svg.matchAll(/[ML][\d.-]+ ([\d.-]+)/g)].map((m) => Number(m[1]));
  ok(Math.min(...ys) < 0 && Math.max(...ys) <= Number(vb[2]) + 0.5, "the outline runs up past the cuff and down to the toe");
  ok(sceneMaskSvg("rectangle", 8, 8, 14, full) === null, "a rectangle shows its whole area");
  ok(sceneMaskSvg("circle", 8, 8, 14, sceneArea("circle", 8, 8, 14, full)) !== null, "a round canvas is cut to its circle");
}

// The stitcher's placement: the part and size of the scene in its shape.
{
  const cover = coverSource(800, 1600, 0.5);
  const none = placedSource(800, 1600, 0.5, null);
  ok(JSON.stringify(none) === JSON.stringify(cover), "with no placement the scene fills the shape as made");
  const same = placedSource(800, 1600, 0.5, { zoom: 1, cx: 0.5, cy: 0.5 });
  ok(near(same.sw, 800) && near(same.sh, 1600) && near(same.sx, 0) && near(same.sy, 0), "size 100% in the middle shows the whole picture");
  const z2 = placedSource(800, 1600, 0.5, { zoom: 2, cx: 0.25, cy: 0.75 });
  ok(near(z2.sw, 400) && near(z2.sh, 800) && near(z2.sx, 0) && near(z2.sy, 800), "200% shows a quarter, centred where asked");
  ok(near(z2.sw / z2.sh, 0.5), "the part shown keeps the shape's proportions");
  const edge = placedSource(800, 1600, 0.5, { zoom: 2, cx: 1, cy: 0 });
  ok(near(edge.sx, 400) && near(edge.sy, 0), "the part shown never runs off the picture, so the shape stays covered");
  const tiny = placedSource(800, 1600, 0.5, { zoom: 0.4, cx: 0.5, cy: 0.5 });
  ok(near(tiny.sw, 800), "it cannot be made smaller than the shape");
  const big = placedSource(800, 1600, 0.5, { zoom: 9, cx: 0.5, cy: 0.5 });
  ok(near(big.sw, 800 / SCENE_MAX_ZOOM), `nor larger than ${SCENE_MAX_ZOOM * 100}%`);
  const p = placeFor(800, 1600, 0.5, 2, 0.95, 0.5);
  ok(near(p.cx, 0.75) && near(p.cy, 0.5) && p.zoom === 2, "a drag past the edge stops at the edge");
  const wide = placedSource(1000, 1000, 0.5, { zoom: 1, cx: 0.1, cy: 0.5 });
  ok(near(wide.sx, 0) && near(wide.sw, 500), "a picture wider than its shape can be slid sideways at 100%");
}

// Aspect in inches.
ok(near(areaAspect({ x: 0, y: 0, w: 0.5, h: 1 }, 10, 5), 1), "aspect is measured in inches");

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("all passed");

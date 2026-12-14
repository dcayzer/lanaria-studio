// Print files for printing a design straight onto needlepoint canvas with a
// desktop printer (an inkjet, or a craft machine such as the xTool M2 with
// its ink head).
//
// The hard part of printing on canvas is not colour, it is registration:
// every stitch's colour has to land on its own intersection of the canvas
// threads, across the whole design. Canvas is woven, so it is rarely exactly
// its nominal mesh and often not square (13 mesh may measure 13.2 one way and
// 12.9 the other), and a printer's own scale is a little off too. Two small
// errors like that add up to a whole stitch out of place within a few inches.
//
// So printing works in two steps:
//   1. An alignment test: a grid of thin lines, one line per canvas thread,
//      plus two 100 mm rulers. Printed on a scrap of the same canvas, it shows
//      at a glance whether the lines drift off the threads, and the rulers
//      measure the printer's own scale.
//   2. The print file: the design at its exact physical size, one colour
//      block per intersection, corrected by what the test measured.
//
// Everything is drawn in a PDF at true size (1 pt = 1/72 in) with print
// scaling switched off, so "Actual size" in the print dialog is all that is
// needed.

import { Page, writePdf, buildPdfModel } from "./chart-pdf";
import type { ChartData } from "./chart-data";

const PT_PER_MM = 72 / 25.4;
const BLACK: [number, number, number] = [0, 0, 0];
const GREY: [number, number, number] = [0.5, 0.5, 0.5];
const RED: [number, number, number] = [0.85, 0.1, 0.1];

export type PrintCalibration = {
  /** Nominal mesh, threads per inch. */
  mesh: number;
  /** Threads counted across 4 inches of this canvas, left to right and top to
   *  bottom. Default: exactly the nominal mesh. */
  threadsAcross4in: number;
  threadsDown4in: number;
  /** What the printer actually printed for the 100 mm rulers, in mm. */
  ruler100X: number;
  ruler100Y: number;
  /** Nudge of the whole print, in mm (right and down positive). */
  offsetXmm: number;
  offsetYmm: number;
};

export function defaultCalibration(mesh: number): PrintCalibration {
  return {
    mesh,
    threadsAcross4in: mesh * 4,
    threadsDown4in: mesh * 4,
    ruler100X: 100,
    ruler100Y: 100,
    offsetXmm: 0,
    offsetYmm: 0,
  };
}

/** Distance between neighbouring threads as the printer must be told to draw
 *  it, in points, after correcting for the canvas and the printer. */
export function printPitch(c: PrintCalibration): { x: number; y: number } {
  const across = c.threadsAcross4in > 0 ? c.threadsAcross4in : c.mesh * 4;
  const down = c.threadsDown4in > 0 ? c.threadsDown4in : c.mesh * 4;
  const realX = (4 * 72) / across; // points between threads on the canvas
  const realY = (4 * 72) / down;
  const sx = c.ruler100X > 0 ? 100 / c.ruler100X : 1; // printer prints 100 as ruler100
  const sy = c.ruler100Y > 0 ? 100 / c.ruler100Y : 1;
  return { x: realX * sx, y: realY * sy };
}

/** How far out the stitches at the far edge would land without correction,
 *  in stitches, so the stitcher can see whether calibrating matters. */
export function driftWithoutCorrection(c: PrintCalibration, widthSt: number, heightSt: number) {
  const p = printPitch(c);
  const nominal = 72 / c.mesh;
  return {
    x: Math.abs(widthSt * (nominal - p.x)) / p.x,
    y: Math.abs(heightSt * (nominal - p.y)) / p.y,
  };
}

function crossMark(pg: Page, x: number, y: number, r = 9) {
  pg.line(x - r, y, x + r, y, 0.6, BLACK);
  pg.line(x, y - r, x, y + r, 0.6, BLACK);
}

/**
 * Alignment test: one thin line per canvas thread over a square `inches` on a
 * side, every tenth line darker and numbered, the centre line red, two 100 mm
 * rulers, and corner crosses for squaring the canvas on the printer bed.
 */
export async function buildAlignmentTest(c: PrintCalibration, inches = 4): Promise<Uint8Array> {
  const p = printPitch(c);
  const margin = 18 * PT_PER_MM;
  const nx = Math.round(inches * c.mesh);
  const ny = Math.round(inches * c.mesh);
  const gridW = nx * p.x;
  const gridH = ny * p.y;
  const rulerLen = 100 * PT_PER_MM * (c.ruler100X > 0 ? 100 / c.ruler100X : 1);
  const rulerLenY = 100 * PT_PER_MM * (c.ruler100Y > 0 ? 100 / c.ruler100Y : 1);
  const pageW = margin * 2 + Math.max(gridW, rulerLen) + 30;
  const pageH = margin * 2 + gridH + 70 + Math.max(0, rulerLenY - gridH);
  const pg = new Page(pageW, pageH);
  const ox = margin + c.offsetXmm * PT_PER_MM;
  const oy = margin + 40 + c.offsetYmm * PT_PER_MM;

  pg.text(margin, margin - 2, `Lanaria alignment test - ${c.mesh} mesh`, 9, { bold: true });
  pg.text(
    margin,
    margin + 10,
    `Lines should sit on the canvas threads from edge to edge. Count threads across 4 in: now ${c.threadsAcross4in} x ${c.threadsDown4in}.`,
    7,
    { colour: GREY },
  );
  pg.text(margin, margin + 20, "Print at Actual size (100%). Measure both 100 mm rulers and enter what you get.", 7, {
    colour: GREY,
  });

  for (let i = 0; i <= nx; i++) {
    const x = ox + i * p.x;
    const major = i % 10 === 0;
    const centre = i === Math.round(nx / 2);
    pg.line(x, oy, x, oy + gridH, major ? 0.5 : 0.18, centre ? RED : major ? BLACK : GREY);
    if (major) pg.text(x, oy - 3, String(i), 5, { align: "centre", colour: GREY });
  }
  for (let j = 0; j <= ny; j++) {
    const y = oy + j * p.y;
    const major = j % 10 === 0;
    const centre = j === Math.round(ny / 2);
    pg.line(ox, y, ox + gridW, y, major ? 0.5 : 0.18, centre ? RED : major ? BLACK : GREY);
    if (major) pg.text(ox - 3, y + 2, String(j), 5, { align: "right", colour: GREY });
  }
  // Corner crosses just outside the grid, for squaring the canvas.
  const g = 8;
  crossMark(pg, ox - g, oy - g);
  crossMark(pg, ox + gridW + g, oy - g);
  crossMark(pg, ox - g, oy + gridH + g);
  crossMark(pg, ox + gridW + g, oy + gridH + g);

  // 100 mm rulers: along the bottom, and up the right-hand side.
  const ry = oy + gridH + 22;
  pg.line(ox, ry, ox + rulerLen, ry, 0.6);
  for (let mm = 0; mm <= 100; mm += 10) {
    const x = ox + (rulerLen * mm) / 100;
    pg.line(x, ry - (mm % 50 === 0 ? 5 : 3), x, ry, 0.4);
  }
  pg.text(ox + rulerLen / 2, ry + 9, "100 mm across - measure me", 6, { align: "centre" });
  const rx = ox + gridW + 22;
  pg.line(rx, oy, rx, oy + rulerLenY, 0.6);
  for (let mm = 0; mm <= 100; mm += 10) {
    const y = oy + (rulerLenY * mm) / 100;
    pg.line(rx, y, rx + (mm % 50 === 0 ? 5 : 3), y, 0.4);
  }
  pg.text(rx + 8, oy + rulerLenY / 2, "100 mm down", 6);
  return writePdf([pg]);
}

/**
 * The design at true size: one colour block per stitch, centred on its
 * intersection, with the same corner crosses as the test so the canvas goes
 * on the bed the same way. `bleed` widens each block a touch (0 = exactly one
 * thread spacing) so no bare canvas shows between neighbouring colours.
 */
export async function buildPrintFile(
  chart: ChartData,
  c: PrintCalibration,
  opts: { bleed?: number; title?: string; skipBackground?: boolean } = {},
): Promise<Uint8Array> {
  const m = buildPdfModel(chart);
  const p = printPitch(c);
  const margin = 18 * PT_PER_MM;
  const w = m.width * p.x;
  const h = m.height * p.y;
  const pg = new Page(w + margin * 2, h + margin * 2 + 16);
  const ox = margin + c.offsetXmm * PT_PER_MM;
  const oy = margin + 16 + c.offsetYmm * PT_PER_MM;
  const bleed = Math.max(0, Math.min(0.3, opts.bleed ?? 0.08));
  const bx = p.x * bleed, by = p.y * bleed;
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; ) {
      const ci = m.cells[y * m.width + x];
      let run = 1;
      while (x + run < m.width && m.cells[y * m.width + x + run] === ci) run++;
      if (ci >= 0 && !(opts.skipBackground && m.colours[ci].background)) {
        // Stitch (x, y) is centred on thread crossing (x, y): the same lines
        // the alignment test draws, so a canvas that passed the test lines up.
        pg.rect(
          ox + (x - 0.5) * p.x - bx / 2,
          oy + (y - 0.5) * p.y - by / 2,
          run * p.x + bx,
          p.y + by,
          m.colours[ci].rgb,
        );
      }
      x += run;
    }
  }
  // Outlines: a hole sits half a thread spacing before its stitch's crossing.
  for (const ln of m.lines) {
    const v = parseInt(ln.hex.replace("#", ""), 16);
    const rgb: [number, number, number] = [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
    for (let k = 0; k + 3 < ln.pts.length; k += 2) {
      pg.line(
        ox + (ln.pts[k] - 0.5) * p.x, oy + (ln.pts[k + 1] - 0.5) * p.y,
        ox + (ln.pts[k + 2] - 0.5) * p.x, oy + (ln.pts[k + 3] - 0.5) * p.y,
        Math.max(0.6, p.x * 0.22), rgb,
      );
    }
  }
  const g = 8;
  crossMark(pg, ox - g, oy - g);
  crossMark(pg, ox + w + g, oy - g);
  crossMark(pg, ox - g, oy + h + g);
  crossMark(pg, ox + w + g, oy + h + g);
  pg.text(
    margin,
    margin + 4,
    `${opts.title ?? "Design"} - ${m.width} x ${m.height} stitches on ${c.mesh} mesh. Print at Actual size (100%).`,
    7,
    { colour: GREY },
  );
  return writePdf([pg]);
}
